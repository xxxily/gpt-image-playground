use futures_util::StreamExt;
use reqwest::multipart;
use serde_json::{json, Map, Value};
use tauri::ipc::Channel;

use crate::proxy::commands::StreamingImageEventPayload;
use crate::proxy::dispatch::{resolve_image_streaming_protocol, ProxyProtocol};
use crate::proxy::error::ProxyError;
use crate::proxy::model_specs;
use crate::proxy::openai::validate_output_format;
use crate::proxy::security::validate_public_http_base_url;
use crate::proxy::sse_parser::parse_sse_events;
use crate::proxy::types::{ProxyImageMode, ProxyImagesRequest};
use crate::proxy::CONFIGURATION_REQUIRED_MESSAGE;

const MAX_UPLOAD_FILE_BYTES: usize = 50 * 1024 * 1024;

pub async fn proxy_images_streaming(
    client: &reqwest::Client,
    request: &ProxyImagesRequest,
    channel: Channel<StreamingImageEventPayload>,
) -> Result<(), ProxyError> {
    let protocol = validate_streaming_request(request)?;
    let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ProxyError::bad_request_code("missing_api_key", CONFIGURATION_REQUIRED_MESSAGE)
        })?;
    let base_url = validate_public_http_base_url(request.api_base_url.as_deref()).await?;

    match request.mode {
        ProxyImageMode::Generate => {
            stream_generate(client, protocol, request, api_key, &base_url, channel).await
        }
        ProxyImageMode::Edit => stream_edit(client, request, api_key, &base_url, channel).await,
    }
}

async fn stream_generate(
    client: &reqwest::Client,
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
    api_key: &str,
    base_url: &str,
    channel: Channel<StreamingImageEventPayload>,
) -> Result<(), ProxyError> {
    let url = format!("{base_url}/images/generations");
    let body = build_generate_body(protocol, request)?;

    let response = client
        .post(url)
        .bearer_auth(api_key)
        .header(reqwest::header::ACCEPT, "text/event-stream")
        .json(&body)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    read_streaming_response(response, channel).await
}

async fn stream_edit(
    client: &reqwest::Client,
    request: &ProxyImagesRequest,
    api_key: &str,
    base_url: &str,
    channel: Channel<StreamingImageEventPayload>,
) -> Result<(), ProxyError> {
    let url = format!("{base_url}/images/edits");
    let max_n = model_specs::image_max_output_count(&request.model, 10);
    let mut form = multipart::Form::new()
        .text("model", request.model.clone())
        .text("prompt", request.prompt.clone())
        .text("n", normalized_image_count(request.n, max_n).to_string())
        .text("stream", "true".to_string())
        .text(
            "partial_images",
            normalized_partial_images(request).to_string(),
        );

    if let Some(size) = optional_text(request.size.as_deref()) {
        if size != "auto" {
            form = form.text("size", size.to_string());
        }
    }
    if let Some(quality) = optional_text(request.quality.as_deref()) {
        if quality != "auto" {
            form = form.text("quality", quality.to_string());
        }
    }
    if let Some(complexity) = optional_text(request.complexity.as_deref()) {
        if model_specs::image_supports_complexity(&request.model)
            || model_specs::resolve_model_spec(&request.model).is_none()
        {
            form = form.text("complexity", complexity.to_string());
        }
    }
    if let Some(output_format) = optional_text(request.output_format.as_deref()) {
        form = form.text(
            "output_format",
            validate_output_format(output_format).to_string(),
        );
    }
    if let Some(background) = optional_text(request.background.as_deref()) {
        form = form.text("background", background.to_string());
    }

    form = append_provider_options_to_multipart(form, &request.provider_options);

    for image in &request.edit_images {
        let mime_type = optional_text(Some(&image.mime_type)).unwrap_or("application/octet-stream");
        let part = multipart::Part::bytes(image.bytes.clone())
            .file_name(image.name.clone())
            .mime_str(mime_type)
            .map_err(|error| {
                ProxyError::bad_request(format!("Invalid image MIME type: {error}"))
            })?;
        form = form.part("image", part);
    }

    if let Some(mask) = &request.edit_mask_file {
        let mime_type = optional_text(Some(&mask.mime_type)).unwrap_or("application/octet-stream");
        let part = multipart::Part::bytes(mask.bytes.clone())
            .file_name(mask.name.clone())
            .mime_str(mime_type)
            .map_err(|error| ProxyError::bad_request(format!("Invalid mask MIME type: {error}")))?;
        form = form.part("mask", part);
    }

    let response = client
        .post(url)
        .bearer_auth(api_key)
        .header(reqwest::header::ACCEPT, "text/event-stream")
        .multipart(form)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    read_streaming_response(response, channel).await
}

async fn read_streaming_response(
    response: reqwest::Response,
    channel: Channel<StreamingImageEventPayload>,
) -> Result<(), ProxyError> {
    let status = response.status();
    if !status.is_success() {
        let text = response
            .text()
            .await
            .unwrap_or_else(|_| "Streaming request failed.".to_string());
        return Err(ProxyError::provider_code(
            "provider_http_error",
            extract_error_message(&text),
            Some(status.as_u16()),
        ));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| {
            ProxyError::network(format!("Failed to read streaming response: {error}"))
        })?;
        let text = std::str::from_utf8(&chunk).map_err(|error| {
            ProxyError::parse(format!("Streaming response is not valid UTF-8: {error}"))
        })?;
        buffer.push_str(text);

        while let Some(separator_index) = buffer.find("\n\n") {
            let block = buffer[..separator_index].to_string();
            buffer = buffer[separator_index + 2..].to_string();
            forward_sse_block(&block, &channel)?;
        }
    }

    if !buffer.trim().is_empty() {
        forward_sse_block(&buffer, &channel)?;
    }

    Ok(())
}

fn forward_sse_block(
    block: &str,
    channel: &Channel<StreamingImageEventPayload>,
) -> Result<(), ProxyError> {
    for event in parse_sse_events(block) {
        let event_type = match event.event_type {
            crate::proxy::sse_parser::SseEventType::ImageGenerationPartialImage => {
                "image_generation.partial_image"
            }
            crate::proxy::sse_parser::SseEventType::ImageGenerationCompleted => {
                "image_generation.completed"
            }
            crate::proxy::sse_parser::SseEventType::ImageEditPartialImage => {
                "image_edit.partial_image"
            }
            crate::proxy::sse_parser::SseEventType::ImageEditCompleted => "image_edit.completed",
            crate::proxy::sse_parser::SseEventType::Error => "error",
            crate::proxy::sse_parser::SseEventType::Done => "done",
        };

        channel
            .send(StreamingImageEventPayload {
                event_type: event_type.to_string(),
                data: event.data,
            })
            .map_err(|error| {
                ProxyError::network(format!("Failed to send streaming event to frontend: {error}"))
            })?;
    }

    Ok(())
}

fn build_generate_body(
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
) -> Result<Value, ProxyError> {
    let provider_options = request.provider_options.as_object().ok_or_else(|| {
        ProxyError::bad_request_code(
            "invalid_provider_options",
            "providerOptions must be a JSON object.",
        )
    })?;
    let mut fields = Map::new();

    insert_json_field(&mut fields, "model", json!(request.model));
    insert_json_field(&mut fields, "prompt", json!(request.prompt));
    insert_json_field(
        &mut fields,
        "n",
        json!(normalized_image_count(
            request.n,
            protocol_max_images(&request.model, protocol)
        )),
    );

    if let Some(size) = optional_text(request.size.as_deref()) {
        insert_json_field(&mut fields, "size", json!(size));
    }
    if let Some(quality) = optional_text(request.quality.as_deref()) {
        insert_json_field(&mut fields, "quality", json!(quality));
    }
    if let Some(complexity) = optional_text(request.complexity.as_deref()) {
        if model_specs::image_supports_complexity(&request.model)
            || model_specs::resolve_model_spec(&request.model).is_none()
        {
            insert_json_field(&mut fields, "complexity", json!(complexity));
        }
    }
    if let Some(output_format) = optional_text(request.output_format.as_deref()) {
        insert_json_field(
            &mut fields,
            "output_format",
            json!(validate_output_format(output_format)),
        );
    }
    if let Some(compression) = request.output_compression {
        if matches!(request.output_format.as_deref(), Some("jpeg" | "webp")) {
            insert_json_field(
                &mut fields,
                "output_compression",
                json!(compression.min(100)),
            );
        }
    }
    if let Some(background) = optional_text(request.background.as_deref()) {
        insert_json_field(&mut fields, "background", json!(background));
    }
    if let Some(moderation) = optional_text(request.moderation.as_deref()) {
        insert_json_field(&mut fields, "moderation", json!(moderation));
    }
    merge_json_fields(&mut fields, provider_options);

    fields.insert("stream".to_string(), json!(true));
    fields.insert(
        "partial_images".to_string(),
        json!(normalized_partial_images(request)),
    );

    Ok(Value::Object(fields))
}

fn append_provider_options_to_multipart(
    mut form: multipart::Form,
    provider_options: &Value,
) -> multipart::Form {
    if let Some(options) = provider_options.as_object() {
        for (key, value) in options {
            if matches!(
                key.as_str(),
                "image" | "mask" | "stream" | "partial_images" | "complexity" | "output_format" | "background"
            ) {
                continue;
            }
            form = form.text(key.clone(), multipart_value_to_string(value));
        }
    }
    form
}

fn resolved_requested_output_format(request: &ProxyImagesRequest) -> Option<&str> {
    request
        .provider_options
        .get("output_format")
        .and_then(Value::as_str)
        .or(request.output_format.as_deref())
        .map(validate_output_format)
}

fn validate_streaming_request(request: &ProxyImagesRequest) -> Result<ProxyProtocol, ProxyError> {
    let protocol = resolve_image_streaming_protocol(request)?;
    if !request.enable_streaming {
        return Err(ProxyError::bad_request_code(
            "streaming_not_enabled",
            "Streaming command requires enableStreaming=true.",
        ));
    }
    if request.prompt.trim().is_empty() {
        return Err(ProxyError::bad_request_code(
            "missing_prompt",
            "Missing required parameter: prompt",
        ));
    }
    if request.model.trim().is_empty() {
        return Err(ProxyError::bad_request_code(
            "missing_model",
            "Missing required parameter: model",
        ));
    }
    if !model_specs::image_supports_streaming(&request.model) {
        return Err(ProxyError::bad_request_code(
            "streaming_unsupported",
            format!("Model \"{}\" does not support streaming preview.", request.model),
        ));
    }

    // Disallow streaming for non-streaming output formats (e.g. svg / gif).
    if let Some(fmt) = resolved_requested_output_format(request) {
        let disallowed = model_specs::image_non_streaming_output_formats(&request.model);
        let is_non_streaming_fmt = disallowed
            .iter()
            .any(|item| item.eq_ignore_ascii_case(fmt))
            || matches!(fmt, "svg" | "gif");
        if is_non_streaming_fmt {
            return Err(ProxyError::bad_request_code(
                "streaming_unsupported_format",
                format!(
                    "Streaming preview is not supported for output_format \"{fmt}\". Disable streaming to generate {fmt}."
                ),
            ));
        }
    }

    // Validate transparent background format compatibility.
    if let Some(bg) = optional_text(request.background.as_deref()).or_else(|| {
        request
            .provider_options
            .get("background")
            .and_then(Value::as_str)
            .and_then(|v| optional_text(Some(v)))
    }) {
        if bg.eq_ignore_ascii_case("transparent") {
            if let Some(compatible) =
                model_specs::image_transparent_compatible_formats(&request.model)
            {
                let chosen = resolved_requested_output_format(request)
                    .unwrap_or_else(|| model_specs::image_default_output_format(&request.model, "png"));
                if !compatible
                    .iter()
                    .any(|fmt| fmt.eq_ignore_ascii_case(chosen))
                {
                    return Err(ProxyError::bad_request_code(
                        "incompatible_transparent_format",
                        format!(
                            "Transparent background requires one of [{}] output formats (got \"{chosen}\").",
                            compatible.join(", ")
                        ),
                    ));
                }
            }
        }
    }

    if request.mode == ProxyImageMode::Edit && request.edit_images.is_empty() {
        return Err(ProxyError::bad_request_code(
            "missing_edit_image",
            "No image file provided for editing.",
        ));
    }

    let max_reference_images = model_specs::image_reference_max_count(&request.model, request.n, 10);
    if request.mode == ProxyImageMode::Edit && request.edit_images.len() > max_reference_images {
        return Err(ProxyError::bad_request_code(
            "too_many_reference_images",
            format!("当前模型最多上传 {max_reference_images} 张参考图。"),
        ));
    }

    let max_file_bytes =
        model_specs::image_reference_max_file_bytes(&request.model, MAX_UPLOAD_FILE_BYTES);
    let allowed_mimes = model_specs::image_reference_allowed_mime_types(&request.model);

    for image in &request.edit_images {
        if image.bytes.len() > max_file_bytes {
            return Err(ProxyError::bad_request_code(
                "reference_image_too_large",
                format!(
                    "Image file '{}' exceeds the {}MB desktop upload limit.",
                    image.name,
                    max_file_bytes / (1024 * 1024)
                ),
            ));
        }
        let mime_type = normalized_reference_mime_type(image);
        let allowed = match allowed_mimes {
            Some(list) => list.iter().any(|item| item.eq_ignore_ascii_case(&mime_type)),
            None => matches!(mime_type.as_str(), "image/png" | "image/jpeg" | "image/webp"),
        };
        if !allowed {
            return Err(ProxyError::bad_request_code(
                "unsupported_reference_image_format",
                format!(
                    "参考图 {} 的格式不受当前模型支持，请使用 PNG/JPEG/WebP。",
                    image.name
                ),
            ));
        }
    }
    if let Some(mask) = &request.edit_mask_file {
        if mask.bytes.len() > max_file_bytes {
            return Err(ProxyError::bad_request_code(
                "mask_too_large",
                format!(
                    "Mask file '{}' exceeds the {}MB desktop upload limit.",
                    mask.name,
                    max_file_bytes / (1024 * 1024)
                ),
            ));
        }
    }
    Ok(protocol)
}

fn normalized_reference_mime_type(file: &crate::proxy::types::ProxyImageFile) -> String {
    let mime_type = file.mime_type.trim().to_ascii_lowercase();
    if mime_type == "image/jpg" {
        return "image/jpeg".to_string();
    }
    if !mime_type.is_empty() && mime_type != "application/octet-stream" {
        return mime_type;
    }

    match file
        .name
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png".to_string(),
        "jpg" | "jpeg" => "image/jpeg".to_string(),
        "webp" => "image/webp".to_string(),
        _ => "application/octet-stream".to_string(),
    }
}

fn insert_json_field(fields: &mut Map<String, Value>, key: &str, value: Value) {
    fields.insert(key.to_string(), value);
}

fn merge_json_fields(fields: &mut Map<String, Value>, overrides: &Map<String, Value>) {
    for (key, value) in overrides {
        if value != &Value::Null {
            fields.insert(key.clone(), value.clone());
        }
    }
}

fn optional_text(value: Option<&str>) -> Option<&str> {
    value.map(str::trim).filter(|value| !value.is_empty())
}

fn normalized_image_count(n: u32, max_images: u32) -> u32 {
    n.clamp(1, max_images.max(1))
}

fn normalized_partial_images(request: &ProxyImagesRequest) -> u8 {
    request.partial_images.unwrap_or(2).clamp(1, 3)
}

fn protocol_max_images(model: &str, protocol: ProxyProtocol) -> u32 {
    match protocol {
        ProxyProtocol::OpenaiImages => model_specs::image_max_output_count(model, 10),
        _ => 1,
    }
}

fn multipart_value_to_string(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        Value::Bool(flag) => flag.to_string(),
        Value::Null | Value::Array(_) | Value::Object(_) => value.to_string(),
    }
}

fn extract_error_message(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return "Provider request failed.".to_string();
    }

    if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
        if let Some(message) = find_error_message(&value) {
            return message;
        }
    }

    trimmed.chars().take(1200).collect()
}

fn find_error_message(value: &Value) -> Option<String> {
    if let Some(message) = value
        .as_str()
        .map(str::trim)
        .filter(|message| !message.is_empty())
    {
        return Some(message.to_string());
    }
    let object = value.as_object()?;
    for key in [
        "error",
        "message",
        "error_description",
        "detail",
        "reason",
        "title",
    ] {
        if let Some(message) = object.get(key).and_then(find_error_message) {
            return Some(message);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{build_generate_body, validate_streaming_request};
    use crate::proxy::dispatch::ProxyProtocol;
    use crate::proxy::types::{ProxyImageMode, ProxyImagesRequest, ProxyProvider};

    fn streaming_request() -> ProxyImagesRequest {
        ProxyImagesRequest {
            mode: ProxyImageMode::Generate,
            model: "gpt-image-2.6-sunburst".to_string(),
            prompt: "A neon city".to_string(),
            n: 1,
            size: Some("1024x1024".to_string()),
            quality: Some("xhigh".to_string()),
            complexity: Some("high".to_string()),
            output_format: Some("png".to_string()),
            output_compression: None,
            background: Some("transparent".to_string()),
            moderation: None,
            endpoint: None,
            protocol: Some("openai-images".to_string()),
            provider: Some(ProxyProvider::Openai),
            api_key: Some("sk-test".to_string()),
            api_base_url: None,
            provider_options: json!({}),
            edit_images: Vec::new(),
            edit_mask_file: None,
            enable_streaming: true,
            partial_images: Some(2),
            proxy_config: Default::default(),
            debug_mode: false,
        }
    }

    #[test]
    fn rejects_svg_and_gif_when_streaming_is_enabled() {
        for fmt in ["svg", "gif"] {
            let mut req = streaming_request();
            req.background = Some("auto".to_string());
            req.output_format = Some(fmt.to_string());
            let err = validate_streaming_request(&req).unwrap_err();
            assert_eq!(err.code(), Some("streaming_unsupported_format"));
        }
    }

    #[test]
    fn allows_png_with_transparent_and_complexity_in_streaming_body() {
        let req = streaming_request();
        assert_eq!(
            validate_streaming_request(&req).unwrap(),
            ProxyProtocol::OpenaiImages
        );
        let body = build_generate_body(ProxyProtocol::OpenaiImages, &req).unwrap();
        assert_eq!(body["stream"], true);
        assert_eq!(body["quality"], "xhigh");
        assert_eq!(body["complexity"], "high");
        assert_eq!(body["background"], "transparent");
    }
}
