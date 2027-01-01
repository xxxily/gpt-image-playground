use std::time::{SystemTime, UNIX_EPOCH};

use base64::{engine::general_purpose, Engine as _};
use reqwest::multipart;
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::proxy::dispatch::{resolve_image_protocol, ProxyProtocol};
use crate::proxy::error::ProxyError;
use crate::proxy::model_specs;
use crate::proxy::security::validate_public_http_base_url;
use crate::proxy::types::{
    CompletedImage, ProviderUsage, ProxyImageFile, ProxyImageMode, ProxyImagesRequest,
    ProxyImagesResponse,
};
use crate::proxy::CONFIGURATION_REQUIRED_MESSAGE;

#[derive(Debug, Deserialize)]
struct OpenAIImagesResponse {
    data: Option<Vec<OpenAIImageData>>,
    usage: Option<ProviderUsage>,
}

#[derive(Debug, Deserialize)]
struct OpenAIImageData {
    b64_json: Option<String>,
    url: Option<String>,
}

#[allow(dead_code)]
pub async fn proxy_images(
    client: &reqwest::Client,
    request: ProxyImagesRequest,
) -> Result<ProxyImagesResponse, ProxyError> {
    let protocol = resolve_image_protocol(&request)?;
    proxy_images_with_protocol(client, protocol, request).await
}

pub async fn proxy_images_with_protocol(
    client: &reqwest::Client,
    protocol: ProxyProtocol,
    request: ProxyImagesRequest,
) -> Result<ProxyImagesResponse, ProxyError> {
    validate_request(&request, protocol)?;
    let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ProxyError::bad_request_code("missing_api_key", CONFIGURATION_REQUIRED_MESSAGE)
        })?;
    let base_url = validate_public_http_base_url(request.api_base_url.as_deref()).await?;

    let response = match request.mode {
        ProxyImageMode::Generate => {
            generate_image(client, protocol, &request, api_key, &base_url).await?
        }
        ProxyImageMode::Edit => edit_image(client, protocol, &request, api_key, &base_url).await?,
    };

    normalize_response(response, output_format_for_response(protocol, &request))
}

const OPENAI_REFERENCE_MAX_BYTES: usize = 50 * 1024 * 1024;
const SEEDREAM_REFERENCE_MAX_BYTES: usize = 30 * 1024 * 1024;
const DEFAULT_REFERENCE_MAX_BYTES: usize = 30 * 1024 * 1024;

fn validate_request(request: &ProxyImagesRequest, protocol: ProxyProtocol) -> Result<(), ProxyError> {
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
    if request.mode == ProxyImageMode::Edit && request.edit_images.is_empty() {
        return Err(ProxyError::bad_request_code(
            "missing_edit_image",
            "No image file provided for editing.",
        ));
    }

    validate_background_and_format_compatibility(protocol, request)?;

    if request.mode == ProxyImageMode::Edit {
        validate_reference_images(request, protocol)?;
    }
    if let Some(mask) = &request.edit_mask_file {
        if mask.bytes.len() > OPENAI_REFERENCE_MAX_BYTES {
            return Err(ProxyError::bad_request_code(
                "mask_too_large",
                format!(
                    "Mask file '{}' too large ({}MB > 50MB limit).",
                    mask.name,
                    mask.bytes.len() / (1024 * 1024)
                ),
            ));
        }
    }

    Ok(())
}

fn effective_background(request: &ProxyImagesRequest) -> Option<&str> {
    optional_text(request.background.as_deref()).or_else(|| {
        request
            .provider_options
            .get("background")
            .and_then(Value::as_str)
            .and_then(|v| optional_text(Some(v)))
    })
}

fn effective_complexity(request: &ProxyImagesRequest) -> Option<&str> {
    optional_text(request.complexity.as_deref()).or_else(|| {
        request
            .provider_options
            .get("complexity")
            .and_then(Value::as_str)
            .and_then(|v| optional_text(Some(v)))
    })
}

fn validate_background_and_format_compatibility(
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
) -> Result<(), ProxyError> {
    let Some(bg) = effective_background(request) else {
        return Ok(());
    };
    if !bg.eq_ignore_ascii_case("transparent") {
        return Ok(());
    }

    // For ArkImages (Seedream 5.5), transparent automatically forces output_format="png".
    if protocol == ProxyProtocol::ArkImages {
        return Ok(());
    }

    // For OpenAI Images, validate transparent is paired with a compatible format (png/webp).
    if let Some(compatible) = model_specs::image_transparent_compatible_formats(&request.model) {
        let chosen_format = request
            .provider_options
            .get("output_format")
            .and_then(Value::as_str)
            .or(request.output_format.as_deref())
            .map(validate_output_format)
            .unwrap_or_else(|| model_specs::image_default_output_format(&request.model, "png"));
        if !compatible
            .iter()
            .any(|fmt| fmt.eq_ignore_ascii_case(chosen_format))
        {
            return Err(ProxyError::bad_request_code(
                "incompatible_transparent_format",
                format!(
                    "Transparent background requires one of [{}] output formats (got \"{chosen_format}\").",
                    compatible.join(", ")
                ),
            ));
        }
    }

    Ok(())
}

fn validate_reference_images(
    request: &ProxyImagesRequest,
    protocol: ProxyProtocol,
) -> Result<(), ProxyError> {
    let max_images = reference_image_limit(request, protocol);
    if request.edit_images.len() > max_images {
        if let Some(combined_limit) = model_specs::image_reference_combined_limit(&request.model) {
            return Err(ProxyError::bad_request_code(
                "too_many_reference_images",
                format!(
                    "当前模型最多上传 {max_images} 张参考图（参考图 + 输出图数量不能超过 {combined_limit}，当前输出图数量为 {}）。",
                    request.n.clamp(1, combined_limit as u32)
                ),
            ));
        }
        return Err(ProxyError::bad_request_code(
            "too_many_reference_images",
            format!("当前模型最多上传 {max_images} 张参考图。"),
        ));
    }

    let max_bytes = reference_image_max_bytes(&request.model, protocol);
    for image in &request.edit_images {
        if image.bytes.len() > max_bytes {
            return Err(ProxyError::bad_request_code(
                "reference_image_too_large",
                format!(
                    "参考图 {} 超过当前模型单图 {}MB 限制。",
                    image.name,
                    max_bytes / (1024 * 1024)
                ),
            ));
        }

        let mime_type = normalized_reference_mime_type(image);
        if !is_allowed_reference_mime_type(&request.model, protocol, &mime_type) {
            return Err(ProxyError::bad_request_code(
                "unsupported_reference_image_format",
                format!(
                    "参考图 {} 的格式不受当前模型支持，请使用 {}。",
                    image.name,
                    allowed_reference_type_label(protocol)
                ),
            ));
        }
    }

    Ok(())
}

fn reference_image_limit(request: &ProxyImagesRequest, protocol: ProxyProtocol) -> usize {
    let fallback = match protocol {
        ProxyProtocol::ArkImages => 14,
        _ => 10,
    };
    model_specs::image_reference_max_count(&request.model, request.n, fallback)
}

fn reference_image_max_bytes(model: &str, protocol: ProxyProtocol) -> usize {
    let fallback = match protocol {
        ProxyProtocol::OpenaiImages => OPENAI_REFERENCE_MAX_BYTES,
        ProxyProtocol::ArkImages => SEEDREAM_REFERENCE_MAX_BYTES,
        _ => DEFAULT_REFERENCE_MAX_BYTES,
    };
    model_specs::image_reference_max_file_bytes(model, fallback)
}

fn normalized_reference_mime_type(file: &ProxyImageFile) -> String {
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
        "bmp" => "image/bmp".to_string(),
        "tif" | "tiff" => "image/tiff".to_string(),
        "gif" => "image/gif".to_string(),
        "heic" => "image/heic".to_string(),
        "heif" => "image/heif".to_string(),
        _ => "application/octet-stream".to_string(),
    }
}

fn is_allowed_reference_mime_type(model: &str, protocol: ProxyProtocol, mime_type: &str) -> bool {
    if let Some(allowed) = model_specs::image_reference_allowed_mime_types(model) {
        return allowed
            .iter()
            .any(|item| item.eq_ignore_ascii_case(mime_type));
    }

    match protocol {
        ProxyProtocol::ArkImages => matches!(
            mime_type,
            "image/jpeg"
                | "image/png"
                | "image/webp"
                | "image/bmp"
                | "image/tiff"
                | "image/gif"
                | "image/heic"
                | "image/heif"
        ),
        _ => matches!(mime_type, "image/png" | "image/jpeg" | "image/webp"),
    }
}

fn allowed_reference_type_label(protocol: ProxyProtocol) -> &'static str {
    match protocol {
        ProxyProtocol::ArkImages => "JPEG/PNG/WebP/BMP/TIFF/GIF/HEIC/HEIF",
        _ => "PNG/JPEG/WebP",
    }
}

async fn generate_image(
    client: &reqwest::Client,
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
    api_key: &str,
    base_url: &str,
) -> Result<OpenAIImagesResponse, ProxyError> {
    let url = format!("{base_url}/images/generations");
    let body = build_generate_body(protocol, request)?;

    let response = client
        .post(url)
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    read_provider_response(response).await
}

async fn edit_image(
    client: &reqwest::Client,
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
    api_key: &str,
    base_url: &str,
) -> Result<OpenAIImagesResponse, ProxyError> {
    if protocol == ProxyProtocol::ArkImages {
        return edit_image_as_generation_json(client, protocol, request, api_key, base_url).await;
    }

    let url = format!("{base_url}/images/edits");
    let max_n = protocol_max_images(&request.model, protocol);
    let mut form = multipart::Form::new()
        .text("model", request.model.clone())
        .text("prompt", request.prompt.clone())
        .text("n", normalized_image_count(request.n, max_n).to_string());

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
    if protocol == ProxyProtocol::OpenaiImages {
        if let Some(complexity) = effective_complexity(request) {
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
        if let Some(compression) = request.output_compression {
            if matches!(request.output_format.as_deref(), Some("jpeg" | "webp")) {
                form = form.text("output_compression", compression.min(100).to_string());
            }
        }
        if let Some(background) = optional_text(request.background.as_deref()) {
            form = form.text("background", background.to_string());
        }
        if let Some(moderation) = optional_text(request.moderation.as_deref()) {
            form = form.text("moderation", moderation.to_string());
        }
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
        .multipart(form)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    read_provider_response(response).await
}

async fn edit_image_as_generation_json(
    client: &reqwest::Client,
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
    api_key: &str,
    base_url: &str,
) -> Result<OpenAIImagesResponse, ProxyError> {
    let url = format!("{base_url}/images/generations");
    let body = build_generation_edit_body(protocol, request)?;

    let response = client
        .post(url)
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    read_provider_response(response).await
}

fn apply_seedream_protocol_rules(fields: &mut Map<String, Value>, request: &ProxyImagesRequest) {
    if model_specs::image_supports_background(&request.model) {
        if let Some(bg) = effective_background(request) {
            fields.insert("background".to_string(), json!(bg));
            if bg.eq_ignore_ascii_case("transparent") {
                if let Some(required_fmt) =
                    model_specs::image_transparent_requires_format(&request.model)
                {
                    fields.insert("output_format".to_string(), json!(required_fmt));
                }
            }
        }
    }

    // Never emit `sequential_image_generation*` for models that forbid it (e.g. Seedream 5.5 -> HTTP 400).
    if !model_specs::seedream_allows_sequential_generation(&request.model) {
        fields.remove("sequential_image_generation");
        fields.remove("sequential_image_generation_options");
    }
}

fn build_generate_body(
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
) -> Result<Value, ProxyError> {
    let provider_options = match request.provider_options.as_object() {
        Some(options) => options,
        None => {
            return Err(ProxyError::bad_request_code(
                "invalid_provider_options",
                "providerOptions must be a JSON object.",
            ))
        }
    };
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
    if protocol == ProxyProtocol::OpenaiImages {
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
    }

    merge_json_fields(&mut fields, provider_options);

    if protocol == ProxyProtocol::ArkImages {
        apply_seedream_protocol_rules(&mut fields, request);
    }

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
                "image"
                    | "mask"
                    | "complexity"
                    | "output_format"
                    | "output_compression"
                    | "background"
                    | "moderation"
            ) {
                continue;
            }
            form = form.text(key.clone(), multipart_value_to_string(value));
        }
    }
    form
}

fn build_generation_edit_body(
    protocol: ProxyProtocol,
    request: &ProxyImagesRequest,
) -> Result<Value, ProxyError> {
    let provider_options = match request.provider_options.as_object() {
        Some(options) => options,
        None => {
            return Err(ProxyError::bad_request_code(
                "invalid_provider_options",
                "providerOptions must be a JSON object.",
            ))
        }
    };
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
    insert_json_field(
        &mut fields,
        "image",
        json!(json_image_input(&request.edit_images)),
    );

    if let Some(size) = optional_text(request.size.as_deref()) {
        insert_json_field(&mut fields, "size", json!(size));
    }
    if let Some(quality) = optional_text(request.quality.as_deref()) {
        if quality != "auto" {
            insert_json_field(&mut fields, "quality", json!(quality));
        }
    }
    merge_json_fields(&mut fields, provider_options);

    if protocol == ProxyProtocol::ArkImages {
        apply_seedream_protocol_rules(&mut fields, request);
    }

    fields.remove("mask");
    Ok(Value::Object(fields))
}

fn json_image_input(files: &[ProxyImageFile]) -> Value {
    let images = files
        .iter()
        .map(file_to_data_uri)
        .map(Value::String)
        .collect::<Vec<_>>();

    if images.len() == 1 {
        images.into_iter().next().unwrap_or(Value::Null)
    } else {
        Value::Array(images)
    }
}

fn file_to_data_uri(file: &ProxyImageFile) -> String {
    let mime_type = optional_text(Some(&file.mime_type)).unwrap_or("application/octet-stream");
    let encoded = general_purpose::STANDARD.encode(&file.bytes);
    format!("data:{mime_type};base64,{encoded}")
}

async fn read_provider_response(
    response: reqwest::Response,
) -> Result<OpenAIImagesResponse, ProxyError> {
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    if !status.is_success() {
        return Err(ProxyError::provider_code(
            "provider_http_error",
            extract_error_message(&text),
            Some(status.as_u16()),
        ));
    }

    serde_json::from_str::<OpenAIImagesResponse>(&text)
        .map_err(|error| ProxyError::parse(format!("Provider response JSON parse failed: {error}")))
}

fn normalize_response(
    response: OpenAIImagesResponse,
    output_format: String,
) -> Result<ProxyImagesResponse, ProxyError> {
    let data = response
        .data
        .filter(|items| !items.is_empty())
        .ok_or_else(|| ProxyError::provider("API 响应中没有有效的图片数据。", None))?;
    let timestamp = current_timestamp_millis();
    let images = data
        .into_iter()
        .enumerate()
        .filter_map(|(index, image)| {
            let filename = format!("{timestamp}-{index}.{output_format}");
            if let Some(b64_json) = image.b64_json {
                return Some(CompletedImage {
                    filename,
                    b64_json: Some(b64_json),
                    path: None,
                    output_format: output_format.clone(),
                });
            }
            image.url.map(|path| CompletedImage {
                filename,
                b64_json: None,
                path: Some(path),
                output_format: output_format.clone(),
            })
        })
        .collect::<Vec<_>>();

    if images.is_empty() {
        return Err(ProxyError::provider("API 响应中没有有效的图片数据。", None));
    }

    Ok(ProxyImagesResponse {
        images,
        usage: response.usage,
    })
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

fn protocol_max_images(model: &str, protocol: ProxyProtocol) -> u32 {
    let fallback = match protocol {
        ProxyProtocol::ArkImages => 15,
        _ => 10,
    };
    model_specs::image_max_output_count(model, fallback)
}

pub(crate) fn validate_output_format(value: &str) -> &str {
    match value.trim().to_ascii_lowercase().as_str() {
        "jpeg" | "jpg" => "jpeg",
        "webp" => "webp",
        "svg" => "svg",
        "gif" => "gif",
        _ => "png",
    }
}

fn output_format_for_response(protocol: ProxyProtocol, request: &ProxyImagesRequest) -> String {
    if protocol == ProxyProtocol::ArkImages
        && effective_background(request).is_some_and(|bg| bg.eq_ignore_ascii_case("transparent"))
    {
        if let Some(required_fmt) =
            model_specs::image_transparent_requires_format(&request.model)
        {
            return required_fmt.to_string();
        }
    }

    let provider_output_format = request
        .provider_options
        .get("output_format")
        .and_then(Value::as_str)
        .map(validate_output_format);

    if protocol == ProxyProtocol::ArkImages {
        return provider_output_format
            .unwrap_or_else(|| model_specs::image_default_output_format(&request.model, "jpeg"))
            .to_string();
    }

    if request.mode == ProxyImageMode::Edit {
        return provider_output_format
            .or(request.output_format.as_deref().map(validate_output_format))
            .unwrap_or("png")
            .to_string();
    }

    provider_output_format
        .or(request.output_format.as_deref().map(validate_output_format))
        .unwrap_or_else(|| model_specs::image_default_output_format(&request.model, "png"))
        .to_string()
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

fn current_timestamp_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{
        build_generate_body, build_generation_edit_body, output_format_for_response,
        reference_image_limit, validate_request,
    };
    use crate::proxy::dispatch::ProxyProtocol;
    use crate::proxy::types::{ProxyImageFile, ProxyImageMode, ProxyImagesRequest, ProxyProvider};

    fn generate_request() -> ProxyImagesRequest {
        ProxyImagesRequest {
            mode: ProxyImageMode::Generate,
            model: "gpt-image-2.6-sunburst".to_string(),
            prompt: "A test image".to_string(),
            n: 2,
            size: Some("1024x1024".to_string()),
            quality: Some("xhigh".to_string()),
            complexity: Some("high".to_string()),
            output_format: Some("webp".to_string()),
            output_compression: Some(80),
            background: Some("auto".to_string()),
            moderation: Some("auto".to_string()),
            endpoint: None,
            protocol: Some("openai-images".to_string()),
            provider: Some(ProxyProvider::Openai),
            api_key: Some("sk-test".to_string()),
            api_base_url: None,
            provider_options: json!({ "custom": true, "output_format": "jpeg" }),
            edit_images: Vec::new(),
            edit_mask_file: None,
            enable_streaming: false,
            partial_images: None,
            proxy_config: Default::default(),
            debug_mode: false,
        }
    }

    #[test]
    fn gpt_image_2_6_supports_xhigh_max_complexity_transparent_svg_gif_and_16_refs() {
        let mut request = generate_request();
        request.quality = Some("max".to_string());
        request.complexity = Some("medium".to_string());
        request.background = Some("transparent".to_string());
        request.output_format = Some("png".to_string());
        request.provider_options = json!({});

        assert!(validate_request(&request, ProxyProtocol::OpenaiImages).is_ok());
        let body = build_generate_body(ProxyProtocol::OpenaiImages, &request).unwrap();
        assert_eq!(body["model"], "gpt-image-2.6-sunburst");
        assert_eq!(body["quality"], "max");
        assert_eq!(body["complexity"], "medium");
        assert_eq!(body["background"], "transparent");
        assert_eq!(body["output_format"], "png");

        // Transparent + jpeg MUST be rejected
        request.output_format = Some("jpeg".to_string());
        let err = validate_request(&request, ProxyProtocol::OpenaiImages).unwrap_err();
        assert_eq!(err.code(), Some("incompatible_transparent_format"));

        // SVG & GIF pass through at protocol layer
        request.background = Some("auto".to_string());
        request.output_format = Some("svg".to_string());
        let svg_body = build_generate_body(ProxyProtocol::OpenaiImages, &request).unwrap();
        assert_eq!(svg_body["output_format"], "svg");

        request.output_format = Some("gif".to_string());
        let gif_body = build_generate_body(ProxyProtocol::OpenaiImages, &request).unwrap();
        assert_eq!(gif_body["output_format"], "gif");

        assert_eq!(reference_image_limit(&request, ProxyProtocol::OpenaiImages), 16);
    }

    #[test]
    fn build_generate_body_allows_provider_options_to_override_base_fields() {
        let request = generate_request();
        let body = build_generate_body(ProxyProtocol::OpenaiImages, &request).unwrap();
        assert_eq!(body["model"], "gpt-image-2.6-sunburst");
        assert_eq!(body["prompt"], "A test image");
        assert_eq!(body["n"], 2);
        assert_eq!(body["output_format"], "jpeg");
        assert_eq!(body["output_compression"], 80);
        assert_eq!(body["custom"], true);
    }

    #[test]
    fn seedream_5_5_omits_sequential_generation_forces_png_for_transparent_and_caps_10_refs() {
        for model in [
            "doubao-seedream-5-5-261028",
            "doubao-seedream-5-5",
            "dola-seedream-5-5-261028",
        ] {
            let mut request = generate_request();
            request.provider = Some(ProxyProvider::Seedream);
            request.protocol = Some("ark-images".to_string());
            request.model = model.to_string();
            request.size = Some("1.5K".to_string());
            request.background = Some("transparent".to_string());
            request.provider_options = json!({
                "sequential_image_generation": "auto",
                "sequential_image_generation_options": { "max_images": 4 },
                "watermark": false
            });

            let body = build_generate_body(ProxyProtocol::ArkImages, &request).unwrap();
            assert!(body.get("sequential_image_generation").is_none());
            assert!(body.get("sequential_image_generation_options").is_none());
            assert_eq!(body["background"], "transparent");
            assert_eq!(body["output_format"], "png");
            assert_eq!(body["size"], "1.5K");
            assert_eq!(
                output_format_for_response(ProxyProtocol::ArkImages, &request),
                "png"
            );
            assert_eq!(reference_image_limit(&request, ProxyProtocol::ArkImages), 10);

            // Edit mode with 11 reference images MUST be rejected (> 10 limit)
            request.mode = ProxyImageMode::Edit;
            request.edit_images = (0..11)
                .map(|i| ProxyImageFile {
                    name: format!("ref-{i}.png"),
                    mime_type: "image/png".to_string(),
                    bytes: vec![1, 2, 3],
                })
                .collect();
            let err = validate_request(&request, ProxyProtocol::ArkImages).unwrap_err();
            assert_eq!(err.code(), Some("too_many_reference_images"));

            // Edit JSON body also strips sequential_image_generation
            request.edit_images.truncate(10);
            let edit_body =
                build_generation_edit_body(ProxyProtocol::ArkImages, &request).unwrap();
            assert!(edit_body.get("sequential_image_generation").is_none());
            assert!(edit_body.get("sequential_image_generation_options").is_none());
            assert_eq!(edit_body["output_format"], "png");
        }
    }

    #[test]
    fn seedream_5_0_lite_retains_sequential_generation_and_combined_limit_15() {
        let mut request = generate_request();
        request.provider = Some(ProxyProvider::Seedream);
        request.protocol = Some("ark-images".to_string());
        request.model = "doubao-seedream-5.0-lite".to_string();
        request.n = 4;
        request.background = None;
        request.provider_options = json!({
            "sequential_image_generation": "auto",
            "sequential_image_generation_options": { "max_images": 4 }
        });

        let body = build_generate_body(ProxyProtocol::ArkImages, &request).unwrap();
        assert_eq!(body["sequential_image_generation"], "auto");
        assert_eq!(
            body["sequential_image_generation_options"]["max_images"],
            4
        );
        assert_eq!(reference_image_limit(&request, ProxyProtocol::ArkImages), 11);
    }

    #[test]
    fn seedream_response_format_defaults_to_jpeg() {
        let mut request = generate_request();
        request.provider = Some(ProxyProvider::Seedream);
        request.protocol = Some("ark-images".to_string());
        request.model = "doubao-seedream-5-0-260128".to_string();
        request.background = None;
        request.output_format = Some("png".to_string());
        request.provider_options = json!({});

        assert_eq!(
            output_format_for_response(ProxyProtocol::ArkImages, &request),
            "jpeg"
        );
    }
}
