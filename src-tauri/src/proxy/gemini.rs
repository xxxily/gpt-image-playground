use base64::{engine::general_purpose, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::proxy::error::ProxyError;
use crate::proxy::model_specs;
use crate::proxy::security::validate_public_http_base_url;
use crate::proxy::types::{
    CompletedImage, ProviderUsage, ProxyImageMode, ProxyImagesRequest, ProxyImagesResponse,
};
use crate::proxy::CONFIGURATION_REQUIRED_MESSAGE;

pub const GEMINI_DEFAULT_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_MODEL_MAX_LEN: usize = 128;
const DEFAULT_GEMINI_REFERENCE_MAX_COUNT: usize = 14;
const DEFAULT_GEMINI_REFERENCE_MAX_BYTES: usize = 20 * 1024 * 1024;

#[derive(Debug, Deserialize)]
struct GeminiResponse {
    candidates: Option<Vec<GeminiCandidate>>,
    #[serde(rename = "usageMetadata", alias = "usage_metadata")]
    usage_metadata: Option<GeminiUsageMetadata>,
}

#[derive(Debug, Deserialize)]
struct GeminiCandidate {
    content: Option<GeminiContent>,
    #[serde(rename = "finishReason")]
    finish_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GeminiContent {
    parts: Option<Vec<GeminiPart>>,
}

#[derive(Debug, Deserialize, Clone)]
struct GeminiPart {
    #[serde(rename = "inlineData")]
    inline_data: Option<GeminiInlineData>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct GeminiInlineData {
    #[serde(rename = "mimeType")]
    mime_type: Option<String>,
    data: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GeminiUsageMetadata {
    #[serde(rename = "promptTokenCount")]
    prompt_token_count: Option<u64>,
    #[serde(rename = "candidatesTokenCount")]
    candidates_token_count: Option<u64>,
    #[serde(rename = "totalTokenCount")]
    total_token_count: Option<u64>,
}

#[derive(Debug, Serialize)]
struct GeminiPartInput {
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(rename = "inlineData", skip_serializing_if = "Option::is_none")]
    inline_data: Option<GeminiInlineData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_metadata: Option<Value>,
}

fn default_gemini_image_model() -> &'static str {
    model_specs::default_model_id_for_vendor_task("google", "image.generate")
        .unwrap_or("gemini-nano-banana-3")
}

fn resolve_gemini_image_model(raw_model: &str) -> &str {
    let trimmed = raw_model.trim();
    if trimmed.is_empty() {
        default_gemini_image_model()
    } else {
        trimmed
    }
}

pub async fn generate(
    client: &reqwest::Client,
    request: &ProxyImagesRequest,
) -> Result<ProxyImagesResponse, ProxyError> {
    let model = resolve_gemini_image_model(&request.model);
    validate_gemini_request(request, model)?;
    let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ProxyError::bad_request_code("missing_api_key", CONFIGURATION_REQUIRED_MESSAGE)
        })?;
    let base_url = validate_public_http_base_url(
        request
            .api_base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .or(Some(GEMINI_DEFAULT_BASE_URL)),
    )
    .await?;

    let url = build_gemini_generate_content_url(&base_url, model)?;

    let parts = vec![GeminiPartInput {
        text: Some(request.prompt.clone()),
        inline_data: None,
        image_metadata: None,
    }];

    let body = build_gemini_body(&parts, request, model)?;

    let response = client
        .post(&url)
        .header("x-goog-api-key", api_key)
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    parse_gemini_response(response).await
}

pub async fn edit(
    client: &reqwest::Client,
    request: &ProxyImagesRequest,
) -> Result<ProxyImagesResponse, ProxyError> {
    let model = resolve_gemini_image_model(&request.model);
    validate_gemini_request(request, model)?;
    let api_key = request
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            ProxyError::bad_request_code("missing_api_key", CONFIGURATION_REQUIRED_MESSAGE)
        })?;
    let base_url = validate_public_http_base_url(
        request
            .api_base_url
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .or(Some(GEMINI_DEFAULT_BASE_URL)),
    )
    .await?;

    let url = build_gemini_generate_content_url(&base_url, model)?;
    let parts = build_edit_parts(request);
    let body = build_gemini_body(&parts, request, model)?;

    let response = client
        .post(&url)
        .header("x-goog-api-key", api_key)
        .header("Content-Type", "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    parse_gemini_response(response).await
}

fn build_edit_parts(request: &ProxyImagesRequest) -> Vec<GeminiPartInput> {
    let has_mask = request.edit_mask_file.is_some();
    let mut parts: Vec<GeminiPartInput> = Vec::new();
    parts.push(GeminiPartInput {
        text: Some(request.prompt.clone()),
        inline_data: None,
        image_metadata: None,
    });

    for (index, image) in request.edit_images.iter().enumerate() {
        let encoded = general_purpose::STANDARD.encode(&image.bytes);
        let mime = normalized_reference_mime_type(image);
        let image_metadata = if has_mask {
            let reference_type = if index == 0 {
                "REFERENCE_TYPE_RAW"
            } else {
                "REFERENCE_TYPE_SUBJECT"
            };
            Some(json!({ "reference_type": reference_type }))
        } else {
            None
        };
        parts.push(GeminiPartInput {
            text: None,
            inline_data: Some(GeminiInlineData {
                mime_type: Some(mime),
                data: Some(encoded),
            }),
            image_metadata,
        });
    }

    if let Some(mask) = &request.edit_mask_file {
        let encoded = general_purpose::STANDARD.encode(&mask.bytes);
        let mime = normalized_reference_mime_type(mask);
        parts.push(GeminiPartInput {
            text: None,
            inline_data: Some(GeminiInlineData {
                mime_type: Some(mime),
                data: Some(encoded),
            }),
            image_metadata: Some(json!({ "reference_type": "REFERENCE_TYPE_MASK" })),
        });
    }

    parts
}

pub fn validate_and_encode_gemini_model(raw_model: &str) -> Result<String, ProxyError> {
    let model = resolve_gemini_image_model(raw_model);

    if model.len() > GEMINI_MODEL_MAX_LEN {
        return Err(ProxyError::bad_request_code(
            "invalid_model_id",
            "Gemini 模型名称过长。",
        ));
    }
    if model.contains("..") {
        return Err(ProxyError::bad_request_code(
            "invalid_model_id",
            "Gemini 模型名称包含非法路径序列。",
        ));
    }

    let mut chars = model.chars();
    let first = chars.next().ok_or_else(|| {
        ProxyError::bad_request_code("invalid_model_id", "Gemini 模型名称不能为空。")
    })?;
    if !first.is_ascii_alphanumeric() {
        return Err(ProxyError::bad_request_code(
            "invalid_model_id",
            "Gemini 模型名称必须以字母或数字开头。",
        ));
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '@' | '+')) {
        return Err(ProxyError::bad_request_code(
            "invalid_model_id",
            "Gemini 模型名称包含不允许的字符。",
        ));
    }

    Ok(percent_encode_path_segment(model))
}

fn percent_encode_path_segment(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

pub fn build_gemini_endpoint_url(
    base_url: &str,
    raw_model: &str,
    action: &str,
    query: Option<&str>,
) -> Result<String, ProxyError> {
    let encoded_model = validate_and_encode_gemini_model(raw_model)?;
    let trimmed_base = base_url.trim_end_matches('/');
    let url_str = match query {
        Some(q) if !q.is_empty() => {
            format!("{trimmed_base}/models/{encoded_model}:{action}?{q}")
        }
        _ => format!("{trimmed_base}/models/{encoded_model}:{action}"),
    };
    let parsed = url::Url::parse(&url_str)
        .map_err(|_| ProxyError::bad_request("生成的 Gemini 请求 URL 无效。"))?;
    if parsed.fragment().is_some() {
        return Err(ProxyError::security("Gemini 请求 URL 不允许注入片段。"));
    }
    if query.is_none() && parsed.query().is_some() {
        return Err(ProxyError::security(
            "Gemini 请求 URL 不允许注入查询参数。",
        ));
    }
    if !parsed.path().ends_with(&format!(":{action}")) {
        return Err(ProxyError::security("Gemini 请求 URL 路径异常。"));
    }
    Ok(parsed.to_string())
}

pub fn build_gemini_generate_content_url(
    base_url: &str,
    raw_model: &str,
) -> Result<String, ProxyError> {
    build_gemini_endpoint_url(base_url, raw_model, "generateContent", None)
}

fn validate_gemini_request(request: &ProxyImagesRequest, model: &str) -> Result<(), ProxyError> {
    if request.prompt.trim().is_empty() {
        return Err(ProxyError::bad_request_code(
            "missing_prompt",
            "Missing required parameter: prompt",
        ));
    }
    if request.mode == ProxyImageMode::Edit && request.edit_images.is_empty() {
        return Err(ProxyError::bad_request_code(
            "missing_edit_image",
            "No image file provided for editing.",
        ));
    }
    if request.edit_mask_file.is_some() && !model_specs::image_supports_mask(model) {
        return Err(ProxyError::bad_request_code(
            "mask_not_supported",
            format!("Model \"{model}\" does not support mask editing."),
        ));
    }
    if request.mode == ProxyImageMode::Edit {
        validate_gemini_reference_images(request, model)?;
    }
    Ok(())
}

fn validate_gemini_reference_images(
    request: &ProxyImagesRequest,
    model: &str,
) -> Result<(), ProxyError> {
    let max_count = model_specs::image_reference_max_count(
        model,
        request.n,
        DEFAULT_GEMINI_REFERENCE_MAX_COUNT,
    );
    if request.edit_images.len() > max_count {
        return Err(ProxyError::bad_request_code(
            "too_many_reference_images",
            format!("当前模型最多上传 {max_count} 张参考图。"),
        ));
    }

    let max_file_bytes =
        model_specs::image_reference_max_file_bytes(model, DEFAULT_GEMINI_REFERENCE_MAX_BYTES);
    let max_total_bytes = model_specs::image_reference_max_total_bytes(model)
        .unwrap_or(DEFAULT_GEMINI_REFERENCE_MAX_BYTES);

    let mut total_bytes: usize = request
        .edit_images
        .iter()
        .map(|image| image.bytes.len())
        .sum();
    if let Some(mask) = &request.edit_mask_file {
        if mask.bytes.len() > max_file_bytes {
            return Err(ProxyError::bad_request_code(
                "mask_too_large",
                format!(
                    "蒙版文件 {} 超过当前模型单图 {}MB 限制。",
                    mask.name,
                    max_file_bytes / (1024 * 1024)
                ),
            ));
        }
        total_bytes = total_bytes.saturating_add(mask.bytes.len());
    }

    if total_bytes > max_total_bytes {
        return Err(ProxyError::bad_request_code(
            "reference_images_total_too_large",
            format!(
                "参考图总大小超过当前模型 {}MB 限制。",
                max_total_bytes / (1024 * 1024)
            ),
        ));
    }

    let allowed_mimes = model_specs::image_reference_allowed_mime_types(model);
    for image in &request.edit_images {
        if image.bytes.len() > max_file_bytes {
            return Err(ProxyError::bad_request_code(
                "reference_image_too_large",
                format!(
                    "参考图 {} 超过当前模型单图 {}MB 限制。",
                    image.name,
                    max_file_bytes / (1024 * 1024)
                ),
            ));
        }

        let mime_type = normalized_reference_mime_type(image);
        let allowed = match allowed_mimes {
            Some(list) => list.iter().any(|item| item.eq_ignore_ascii_case(&mime_type)),
            None => matches!(
                mime_type.as_str(),
                "image/png" | "image/jpeg" | "image/webp" | "image/heic" | "image/heif"
            ),
        };
        if !allowed {
            return Err(ProxyError::bad_request_code(
                "unsupported_reference_image_format",
                format!(
                    "参考图 {} 的格式不受当前模型支持，请使用 PNG/JPEG/WebP/HEIC/HEIF。",
                    image.name
                ),
            ));
        }
    }

    Ok(())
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
        "heic" => "image/heic".to_string(),
        "heif" => "image/heif".to_string(),
        _ => "application/octet-stream".to_string(),
    }
}

fn build_gemini_body(
    parts: &[GeminiPartInput],
    request: &ProxyImagesRequest,
    model: &str,
) -> Result<Value, ProxyError> {
    let mut body = Map::new();

    let contents = vec![json!({
        "parts": parts.iter().map(|p| {
            let mut part = Map::new();
            if let Some(text) = &p.text {
                part.insert("text".to_string(), Value::String(text.clone()));
            }
            if let Some(inline_data) = &p.inline_data {
                let mut inline = Map::new();
                if let Some(mime) = &inline_data.mime_type {
                    inline.insert("mimeType".to_string(), Value::String(mime.clone()));
                }
                if let Some(data) = &inline_data.data {
                    inline.insert("data".to_string(), Value::String(data.clone()));
                }
                part.insert("inlineData".to_string(), Value::Object(inline));
            }
            if let Some(metadata) = &p.image_metadata {
                part.insert("image_metadata".to_string(), metadata.clone());
            }
            Value::Object(part)
        }).collect::<Vec<_>>()
    })];
    body.insert("contents".to_string(), Value::Array(contents));

    let provider_options = request.provider_options.as_object();
    let mut generation_config = Map::new();

    // Merge user-supplied generationConfig extensions first so forbidden params can be stripped cleanly.
    if let Some(extra_gen_cfg) = provider_options
        .and_then(|opts| opts.get("generationConfig"))
        .and_then(Value::as_object)
    {
        for (key, value) in extra_gen_cfg {
            if !value.is_null() {
                generation_config.insert(key.clone(), value.clone());
            }
        }
    }

    generation_config.insert(
        "responseModalities".to_string(),
        Value::Array(vec![Value::String("IMAGE".to_string())]),
    );

    // Official Gemini image config lives under `generationConfig.imageConfig`.
    let mut image_config = generation_config
        .remove("imageConfig")
        .and_then(|v| match v {
            Value::Object(map) => Some(map),
            _ => None,
        })
        .unwrap_or_default();

    if let Some(extra_img_cfg) = provider_options
        .and_then(|opts| opts.get("imageConfig"))
        .and_then(Value::as_object)
    {
        for (key, value) in extra_img_cfg {
            if !value.is_null() {
                image_config.insert(key.clone(), value.clone());
            }
        }
    }

    if let Some(size) = &request.size {
        if let Some(config) = model_specs::resolve_gemini_image_config(size) {
            image_config
                .entry("aspectRatio".to_string())
                .or_insert_with(|| Value::String(config.aspect_ratio));
            image_config
                .entry("imageSize".to_string())
                .or_insert_with(|| Value::String(config.image_size));
        }
    }

    if let Some(aspect_ratio) = provider_options
        .and_then(|opts| opts.get("aspectRatio"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        image_config.insert(
            "aspectRatio".to_string(),
            Value::String(aspect_ratio.to_string()),
        );
    }

    if let Some(image_size) = provider_options
        .and_then(|opts| opts.get("imageSize"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        image_config.insert(
            "imageSize".to_string(),
            Value::String(image_size.to_string()),
        );
    }

    // Optional background under imageConfig when supported by the model spec.
    if model_specs::image_supports_background(model) {
        let background = request
            .background
            .as_deref()
            .or_else(|| {
                provider_options
                    .and_then(|opts| opts.get("background"))
                    .and_then(Value::as_str)
            })
            .map(str::trim)
            .filter(|value| !value.is_empty() && *value != "auto");
        if let Some(bg) = background {
            image_config.insert("background".to_string(), Value::String(bg.to_string()));
        }
    }

    // Optional task (e.g. UPSCALE / SVG_LAYERING) when declared in model spec.
    let allowed_tasks = model_specs::gemini_tasks(model);
    if !allowed_tasks.is_empty() {
        let requested_task = provider_options
            .and_then(|opts| opts.get("task"))
            .and_then(Value::as_str)
            .or_else(|| image_config.get("task").and_then(Value::as_str))
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        if let Some(task) = requested_task {
            if allowed_tasks
                .iter()
                .any(|allowed| allowed.eq_ignore_ascii_case(&task))
            {
                image_config.insert("task".to_string(), Value::String(task.to_ascii_uppercase()));
            } else {
                image_config.remove("task");
            }
        }
    }

    if !image_config.is_empty() {
        generation_config.insert("imageConfig".to_string(), Value::Object(image_config));
    }

    // Optional thinkingConfig when model spec declares geminiThinkingLevels.
    let allowed_thinking_levels = model_specs::gemini_thinking_levels(model);
    if !allowed_thinking_levels.is_empty() {
        let requested_level = provider_options
            .and_then(|opts| {
                opts.get("thinkingLevel")
                    .and_then(Value::as_str)
                    .or_else(|| {
                        opts.get("thinkingConfig")
                            .and_then(|cfg| cfg.get("thinkingLevel"))
                            .and_then(Value::as_str)
                    })
            })
            .map(str::trim)
            .filter(|value| !value.is_empty());

        if let Some(level) = requested_level {
            if let Some(canonical) = allowed_thinking_levels
                .iter()
                .find(|allowed| allowed.eq_ignore_ascii_case(level))
            {
                generation_config.insert(
                    "thinkingConfig".to_string(),
                    json!({ "thinkingLevel": canonical }),
                );
            }
        }
    }

    // Strip forbidden parameters (e.g. maxOutputTokens, temperature, topP, topK, seed, logprobs).
    for forbidden in model_specs::gemini_forbidden_params(model) {
        generation_config.remove(forbidden);
    }
    // Never emit legacy incorrect `responseFormat`.
    generation_config.remove("responseFormat");

    body.insert(
        "generationConfig".to_string(),
        Value::Object(generation_config),
    );

    // Optional Google Search grounding tool when enabled and supported.
    if model_specs::gemini_supports_google_search(model) {
        let google_search_enabled = provider_options
            .and_then(|opts| opts.get("googleSearch"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if google_search_enabled {
            body.insert("tools".to_string(), json!([{ "googleSearch": {} }]));
        } else if let Some(tools) = provider_options
            .and_then(|opts| opts.get("tools"))
            .and_then(Value::as_array)
            .filter(|arr| !arr.is_empty())
        {
            body.insert("tools".to_string(), Value::Array(tools.clone()));
        }
    }

    Ok(Value::Object(body))
}

async fn parse_gemini_response(
    response: reqwest::Response,
) -> Result<ProxyImagesResponse, ProxyError> {
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|error| ProxyError::network(error.to_string()))?;

    if !status.is_success() {
        return Err(ProxyError::provider_code(
            "provider_http_error",
            extract_gemini_error_message(&text),
            Some(status.as_u16()),
        ));
    }

    let gemini_response = serde_json::from_str::<GeminiResponse>(&text).map_err(|error| {
        ProxyError::parse(format!("Gemini response JSON parse failed: {error}"))
    })?;

    extract_gemini_images(&gemini_response)
}

fn extract_gemini_images(response: &GeminiResponse) -> Result<ProxyImagesResponse, ProxyError> {
    let parts: Vec<&GeminiPart> = response
        .candidates
        .as_ref()
        .map(|candidates| {
            candidates
                .iter()
                .filter_map(|c| c.content.as_ref())
                .filter_map(|content| content.parts.as_ref())
                .flatten()
                .collect()
        })
        .unwrap_or_default();

    let images: Vec<CompletedImage> = parts
        .iter()
        .enumerate()
        .filter_map(|(index, part)| {
            let inline_data = part.inline_data.as_ref()?;
            let data = inline_data.data.as_ref()?;
            if data.is_empty() {
                return None;
            }

            let (b64_json, output_format) = split_data_url(data, &inline_data.mime_type);
            let output_format = mime_to_output_format(&output_format);

            Some(CompletedImage {
                filename: format!("{}-{}.{}", current_timestamp_millis(), index, output_format),
                b64_json: Some(b64_json),
                path: None,
                output_format,
            })
        })
        .collect();

    if images.is_empty() {
        let finish_reason = response
            .candidates
            .as_ref()
            .and_then(|c| c.first())
            .and_then(|c| c.finish_reason.as_deref())
            .unwrap_or("unknown");
        return Err(ProxyError::provider_code(
            "gemini_no_image_returned",
            format!("Gemini 未返回图片数据，结束原因：{finish_reason}"),
            None,
        ));
    }

    let usage = response.usage_metadata.as_ref().map(to_provider_usage);

    Ok(ProxyImagesResponse { images, usage })
}

fn split_data_url(data: &str, mime_type: &Option<String>) -> (String, String) {
    if let Some(stripped) = data.strip_prefix("data:") {
        if let Some(pos) = stripped.find(";base64,") {
            let mime = &stripped[..pos];
            let base64_data = &stripped[pos + 8..];
            return (base64_data.to_string(), mime.to_string());
        }
    }
    (
        data.to_string(),
        mime_type.clone().unwrap_or_else(|| "image/png".to_string()),
    )
}

fn mime_to_output_format(mime: &str) -> String {
    match mime.trim().to_ascii_lowercase().as_str() {
        "image/jpeg" | "image/jpg" => "jpeg".to_string(),
        "image/webp" => "webp".to_string(),
        "image/svg+xml" => "svg".to_string(),
        "image/gif" => "gif".to_string(),
        _ => "png".to_string(),
    }
}

fn to_provider_usage(metadata: &GeminiUsageMetadata) -> ProviderUsage {
    let prompt_tokens = metadata.prompt_token_count.unwrap_or(0);
    let total_tokens = metadata.total_token_count.unwrap_or(0);
    let candidates_tokens = metadata
        .candidates_token_count
        .unwrap_or_else(|| total_tokens.saturating_sub(prompt_tokens));

    ProviderUsage {
        input_tokens_details: Some(crate::proxy::types::InputTokensDetails {
            text_tokens: Some(prompt_tokens),
            image_tokens: Some(0),
        }),
        output_tokens: Some(candidates_tokens),
    }
}

pub fn extract_gemini_error_message(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return "Gemini 请求失败。".to_string();
    }

    if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
        if let Some(message) = find_gemini_error_message(&value) {
            return message;
        }
    }

    trimmed.chars().take(1200).collect()
}

fn find_gemini_error_message(value: &Value) -> Option<String> {
    if let Some(message) = value
        .as_str()
        .map(str::trim)
        .filter(|message| !message.is_empty())
    {
        return Some(message.to_string());
    }

    let object = value.as_object()?;

    if let Some(error) = object.get("error") {
        return find_gemini_error_message(error);
    }

    for key in ["message", "error_description", "detail", "reason", "title"] {
        if let Some(message) = object.get(key).and_then(find_gemini_error_message) {
            return Some(message);
        }
    }

    None
}

fn current_timestamp_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proxy::types::ProxyImageFile;

    fn base_gemini_request(model: &str) -> ProxyImagesRequest {
        ProxyImagesRequest {
            mode: ProxyImageMode::Generate,
            model: model.to_string(),
            prompt: "A test image".to_string(),
            n: 1,
            size: Some("1024x1024".to_string()),
            quality: None,
            complexity: None,
            output_format: None,
            output_compression: None,
            background: None,
            moderation: None,
            endpoint: None,
            protocol: Some("gemini-generate-content".to_string()),
            provider: Some(crate::proxy::types::ProxyProvider::Google),
            api_key: Some("gemini-key".to_string()),
            api_base_url: None,
            provider_options: json!({}),
            edit_images: Vec::new(),
            edit_mask_file: None,
            enable_streaming: false,
            partial_images: None,
            proxy_config: crate::proxy::types::DesktopProxyConfig::Disabled,
            debug_mode: false,
        }
    }

    #[test]
    fn test_mime_to_output_format() {
        assert_eq!(mime_to_output_format("image/jpeg"), "jpeg");
        assert_eq!(mime_to_output_format("image/webp"), "webp");
        assert_eq!(mime_to_output_format("image/svg+xml"), "svg");
        assert_eq!(mime_to_output_format("image/png"), "png");
        assert_eq!(mime_to_output_format("image/unknown"), "png");
    }

    #[test]
    fn test_split_data_url_with_prefix() {
        let (data, mime) = split_data_url(
            "data:image/jpeg;base64,abc123",
            &Some("image/png".to_string()),
        );
        assert_eq!(data, "abc123");
        assert_eq!(mime, "image/jpeg");
    }

    #[test]
    fn test_split_data_url_without_prefix() {
        let (data, mime) = split_data_url("abc123", &Some("image/png".to_string()));
        assert_eq!(data, "abc123");
        assert_eq!(mime, "image/png");
    }

    #[test]
    fn test_find_gemini_error_message_from_error_object() {
        let value: Value = json!({
            "error": {
                "message": "API key not valid"
            }
        });
        assert_eq!(
            find_gemini_error_message(&value),
            Some("API key not valid".to_string())
        );
    }

    #[test]
    fn test_nano_banana_3_uses_image_config_8k_thinking_tools_and_strips_forbidden_params() {
        let mut request = base_gemini_request("gemini-nano-banana-3");
        request.size = Some("8192x8192".to_string());
        request.background = Some("transparent".to_string());
        request.provider_options = json!({
            "thinkingLevel": "high",
            "googleSearch": true,
            "task": "SVG_LAYERING",
            "generationConfig": {
                "temperature": 0.9,
                "maxOutputTokens": 4096,
                "topP": 0.95,
                "topK": 40,
                "seed": 42,
                "logprobs": true,
                "responseLogprobs": true
            }
        });
        let parts = vec![GeminiPartInput {
            text: Some("A logo".to_string()),
            inline_data: None,
            image_metadata: None,
        }];

        let body = build_gemini_body(&parts, &request, "gemini-nano-banana-3").unwrap();
        let gen_cfg = &body["generationConfig"];

        assert_eq!(gen_cfg["responseModalities"][0], "IMAGE");
        assert!(gen_cfg.get("responseFormat").is_none());
        assert_eq!(gen_cfg["imageConfig"]["aspectRatio"], "1:1");
        assert_eq!(gen_cfg["imageConfig"]["imageSize"], "8K");
        assert_eq!(gen_cfg["imageConfig"]["background"], "transparent");
        assert_eq!(gen_cfg["imageConfig"]["task"], "SVG_LAYERING");
        assert_eq!(gen_cfg["thinkingConfig"]["thinkingLevel"], "high");
        assert_eq!(body["tools"][0]["googleSearch"], json!({}));

        for forbidden in [
            "temperature",
            "maxOutputTokens",
            "topP",
            "topK",
            "seed",
            "logprobs",
            "responseLogprobs",
        ] {
            assert!(
                gen_cfg.get(forbidden).is_none(),
                "forbidden param {forbidden} must not be emitted"
            );
        }
    }

    #[test]
    fn test_nano_banana_3_allows_mask_and_attaches_reference_metadata_while_nano_banana_2_rejects() {
        let mut req = base_gemini_request("gemini-nano-banana-3");
        req.mode = ProxyImageMode::Edit;
        req.edit_images = vec![ProxyImageFile {
            name: "base.png".to_string(),
            mime_type: "image/png".to_string(),
            bytes: vec![1, 2, 3],
        }];
        req.edit_mask_file = Some(ProxyImageFile {
            name: "mask.png".to_string(),
            mime_type: "image/png".to_string(),
            bytes: vec![4, 5, 6],
        });

        assert!(validate_gemini_request(&req, "gemini-nano-banana-3").is_ok());
        let parts = build_edit_parts(&req);
        assert_eq!(parts.len(), 3);
        assert_eq!(
            parts[1].image_metadata.as_ref().unwrap()["reference_type"],
            "REFERENCE_TYPE_RAW"
        );
        assert_eq!(
            parts[2].image_metadata.as_ref().unwrap()["reference_type"],
            "REFERENCE_TYPE_MASK"
        );

        let err = validate_gemini_request(&req, "gemini-3.1-flash-image-preview").unwrap_err();
        assert_eq!(err.code(), Some("mask_not_supported"));
    }

    #[test]
    fn test_extract_gemini_images_supports_svg_inline_data() {
        let resp: GeminiResponse = serde_json::from_value(json!({
            "candidates": [{
                "content": {
                    "parts": [{
                        "inlineData": {
                            "mimeType": "image/svg+xml",
                            "data": "PHN2Zz48L3N2Zz4="
                        }
                    }]
                }
            }]
        }))
        .unwrap();

        let extracted = extract_gemini_images(&resp).unwrap();
        assert_eq!(extracted.images.len(), 1);
        assert_eq!(extracted.images[0].output_format, "svg");
        assert!(extracted.images[0].filename.ends_with(".svg"));
    }

    #[test]
    fn test_build_gemini_url_valid_default_and_encoded_models() {
        assert_eq!(
            build_gemini_generate_content_url(
                "https://generativelanguage.googleapis.com/v1beta/",
                "gemini-nano-banana-3"
            )
            .unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent"
        );
        assert_eq!(
            build_gemini_generate_content_url(
                "https://generativelanguage.googleapis.com/v1beta",
                "gemini-2.5@001+beta"
            )
            .unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5%40001%2Bbeta:generateContent"
        );
        assert_eq!(
            build_gemini_generate_content_url(
                "https://generativelanguage.googleapis.com/v1beta",
                ""
            )
            .unwrap(),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent"
        );
    }

    #[test]
    fn test_build_gemini_url_rejects_path_and_query_injection() {
        let malicious = [
            "../other",
            "models/gemini-2.5",
            "gemini-2.5?key=evil",
            "gemini-2.5#frag",
            "gemini-2.5:batchEmbed",
            "gemini-2.5%2F..%2Fadmin",
            "gemini 2.5",
            "gemini\n2.5",
            "-leading-dash",
            "gemini\\evil",
        ];

        for model in malicious {
            assert!(
                build_gemini_generate_content_url(
                    "https://generativelanguage.googleapis.com/v1beta",
                    model
                )
                .is_err(),
                "expected malicious model to be rejected: {model}"
            );
        }

        let too_long = "a".repeat(GEMINI_MODEL_MAX_LEN + 1);
        assert!(build_gemini_generate_content_url(
            "https://generativelanguage.googleapis.com/v1beta",
            &too_long
        )
        .is_err());
    }
}
