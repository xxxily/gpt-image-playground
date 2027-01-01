use std::future::Future;
use std::time::Duration;

use base64::{engine::general_purpose, Engine as _};
use futures_util::StreamExt;
use reqwest::header::{AUTHORIZATION, CONTENT_TYPE, LOCATION};
use reqwest::redirect::Policy;
use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use url::Url;

use crate::proxy::error::ProxyError;
use crate::proxy::model_specs;
use crate::proxy::security::{
    resolve_and_validate_url_target, validate_public_http_base_url, ResolvedPublicTarget,
};
use crate::proxy::types::DesktopProxyConfig;
use crate::proxy::{ProxyState, CONFIGURATION_REQUIRED_MESSAGE};

const DEFAULT_DASHSCOPE_BASE_URL: &str = "https://dashscope.aliyuncs.com";
const DEFAULT_OPENAI_VIDEOS_BASE_URL: &str = "https://api.openai.com/v1";
const MAX_VIDEO_API_RESPONSE_BYTES: usize = 10 * 1024 * 1024;
const MAX_VIDEO_DOWNLOAD_BYTES: usize = 200 * 1024 * 1024;
const MAX_VIDEO_REDIRECTS: u8 = 5;
const MAX_VIDEO_JOB_ID_LEN: usize = 256;
const MAX_VIDEO_URL_LEN: usize = 8192;

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoEndpointPayload {
    #[allow(dead_code)]
    pub id: String,
    #[allow(dead_code)]
    pub provider: String,
    pub protocol: String,
    pub api_base_url: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoCreateRequest {
    pub endpoint: ProxyVideoEndpointPayload,
    pub catalog_entry_id: String,
    #[serde(default)]
    pub raw_model_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    pub task_mode: String,
    pub prompt: String,
    #[serde(default)]
    pub negative_prompt: Option<String>,
    #[serde(default)]
    pub parameters: Value,
    #[serde(default)]
    pub source_images: Value,
    #[serde(default)]
    pub callback_url: Option<String>,
    #[serde(default)]
    pub proxy_config: DesktopProxyConfig,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoPollRequest {
    pub endpoint: ProxyVideoEndpointPayload,
    #[serde(default)]
    #[allow(dead_code)]
    pub catalog_entry_id: Option<String>,
    pub provider_job_id: String,
    #[serde(default)]
    pub proxy_config: DesktopProxyConfig,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoDownloadRequest {
    pub endpoint: ProxyVideoEndpointPayload,
    #[serde(default)]
    pub provider_job_id: Option<String>,
    #[serde(default)]
    pub result_remote_url: Option<String>,
    #[serde(default)]
    pub proxy_config: DesktopProxyConfig,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoCancelRequest {
    pub endpoint: ProxyVideoEndpointPayload,
    pub provider_job_id: String,
    #[serde(default)]
    pub proxy_config: DesktopProxyConfig,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoSubmitResponse {
    pub provider_job_id: String,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_request_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_response: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoPollResponse {
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result_remote_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result_remote_url_expires_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumbnail_remote_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_response: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoDownloadResponse {
    pub bytes: Vec<u8>,
    pub mime_type: String,
    pub size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyVideoCancelResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum VideoProtocol {
    DashscopeVideoGeneration,
    OpenaiVideos,
}

impl VideoProtocol {
    fn parse(raw: &str) -> Result<Self, ProxyError> {
        match raw.trim() {
            "dashscope-video-generation" => Ok(Self::DashscopeVideoGeneration),
            "openai-videos" => Ok(Self::OpenaiVideos),
            other => Err(ProxyError::bad_request(format!(
                "Unsupported video provider protocol \"{other}\". Supported protocols: dashscope-video-generation, openai-videos."
            ))),
        }
    }

    fn default_base_url(self) -> &'static str {
        match self {
            Self::DashscopeVideoGeneration => DEFAULT_DASHSCOPE_BASE_URL,
            Self::OpenaiVideos => DEFAULT_OPENAI_VIDEOS_BASE_URL,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourceImagePayload {
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    public_url: Option<String>,
    #[serde(default)]
    base64: Option<String>,
    #[serde(default)]
    bytes: Option<Vec<u8>>,
    #[serde(default)]
    mime_type: Option<String>,
}

async fn validate_endpoint(endpoint: &ProxyVideoEndpointPayload) -> Result<String, ProxyError> {
    let protocol = VideoProtocol::parse(&endpoint.protocol)?;
    let raw_base = endpoint
        .api_base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(protocol.default_base_url());
    validate_public_http_base_url(Some(raw_base)).await
}

fn require_api_key(endpoint: &ProxyVideoEndpointPayload) -> Result<&str, ProxyError> {
    endpoint
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| ProxyError::bad_request(CONFIGURATION_REQUIRED_MESSAGE))
}

fn resolve_model_id(
    request: &ProxyVideoCreateRequest,
    protocol: VideoProtocol,
) -> Result<String, ProxyError> {
    let candidate = request
        .raw_model_id
        .as_deref()
        .or(request.model.as_deref())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| {
            let trimmed = request.catalog_entry_id.trim();
            if let Some((_, right)) = trimmed.rsplit_once("::") {
                if !right.trim().is_empty() {
                    return right.trim();
                }
            }
            if let Some((_, right)) = trimmed.rsplit_once(':') {
                if !right.trim().is_empty() {
                    return right.trim();
                }
            }
            trimmed
        });

    if candidate.is_empty() {
        if protocol == VideoProtocol::DashscopeVideoGeneration {
            let default_id =
                model_specs::default_model_id_for_vendor_task("aliyun", "video.generate")
                    .or_else(|| model_specs::default_model_id_for_task("video.generate"))
                    .unwrap_or("wan3.0-video");
            return Ok(default_id.to_string());
        }
        return Err(ProxyError::bad_request("Missing required video model id."));
    }
    Ok(candidate.to_string())
}

fn validate_and_encode_job_id(raw_job_id: &str) -> Result<String, ProxyError> {
    if raw_job_id.chars().any(|ch| ch.is_control()) {
        return Err(ProxyError::bad_request("视频任务 ID 格式无效。"));
    }
    let trimmed = raw_job_id.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_VIDEO_JOB_ID_LEN
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.chars().any(|ch| ch.is_whitespace())
    {
        return Err(ProxyError::bad_request("视频任务 ID 格式无效。"));
    }

    Ok(percent_encode_path_segment(trimmed))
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

fn normalize_status(value: Option<&str>) -> String {
    match value.unwrap_or("").trim().to_ascii_uppercase().as_str() {
        "PENDING" | "QUEUED" => "queued".to_string(),
        "RUNNING" | "PROCESSING" | "IN_PROGRESS" => "running".to_string(),
        "SUCCEEDED" | "SUCCESS" | "COMPLETED" => "succeeded".to_string(),
        "FAILED" | "ERROR" => "failed".to_string(),
        "CANCELED" | "CANCELLED" => "cancelled".to_string(),
        "EXPIRED" => "expired".to_string(),
        _ => "running".to_string(),
    }
}

fn clamp_progress(value: Option<&Value>) -> Option<f32> {
    let num = value?.as_f64()?;
    if !num.is_finite() {
        return None;
    }
    let normalized = if num > 1.0 { num / 100.0 } else { num };
    Some(normalized.clamp(0.0, 1.0) as f32)
}

fn parse_source_images(value: &Value) -> Vec<SourceImagePayload> {
    serde_json::from_value::<Vec<SourceImagePayload>>(value.clone()).unwrap_or_default()
}

fn pick_source_image<'a>(
    images: &'a [SourceImagePayload],
    role: &str,
) -> Option<&'a SourceImagePayload> {
    images
        .iter()
        .find(|image| image.role.as_deref() == Some(role))
}

fn source_image_to_public_or_data_url(image: &SourceImagePayload, allow_data_url: bool) -> Option<String> {
    if let Some(url) = image
        .public_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return Some(url.to_string());
    }
    if !allow_data_url {
        return None;
    }
    let mime = image
        .mime_type
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("image/png");
    if let Some(b64) = image
        .base64
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        if b64.starts_with("data:") {
            return Some(b64.to_string());
        }
        return Some(format!("data:{mime};base64,{b64}"));
    }
    if let Some(bytes) = &image.bytes {
        if !bytes.is_empty() {
            let encoded = general_purpose::STANDARD.encode(bytes);
            return Some(format!("data:{mime};base64,{encoded}"));
        }
    }
    None
}

fn dashscope_api_url(base_url: &str, api_v1_subpath: &str) -> Result<Url, ProxyError> {
    let trimmed = base_url.trim_end_matches('/');
    let suffix = api_v1_subpath.trim_start_matches('/');
    let full = if trimmed.ends_with("/api/v1") {
        format!("{trimmed}/{suffix}")
    } else {
        format!("{trimmed}/api/v1/{suffix}")
    };
    Url::parse(&full).map_err(|_| ProxyError::bad_request("DashScope 视频端点 URL 无效。"))
}

fn resolve_dashscope_submit_subpath(
    model_id: &str,
    task_mode: &str,
    parameters: &Value,
) -> String {
    if let Some(custom_path) = parameters
        .get("submitPath")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|path| {
            path.starts_with("/api/v1/services/aigc/")
                && !path.contains("..")
                && !path.contains('?')
                && !path.contains('#')
        })
    {
        return custom_path
            .trim_start_matches("/api/v1/")
            .to_string();
    }

    if let Some(spec_path) = model_specs::video_submit_path(model_id) {
        if spec_path.starts_with("/api/v1/") {
            return spec_path.trim_start_matches("/api/v1/").to_string();
        }
    }

    let lower = model_id.to_ascii_lowercase();
    let is_legacy_wan2 = lower.starts_with("wan2.1")
        || lower.starts_with("wan2.2")
        || lower.starts_with("wan2.5")
        || lower.starts_with("wan2.6")
        || lower.starts_with("wanx2.");

    if !is_legacy_wan2 {
        return "services/aigc/video-generation/video-synthesis".to_string();
    }

    if lower.contains("-r2v") || lower.contains("reference") {
        return "services/aigc/reference2video/video-synthesis".to_string();
    }
    if task_mode == "image-to-video" || lower.contains("-i2v") {
        return "services/aigc/image2video/video-synthesis".to_string();
    }
    "services/aigc/text2video/video-synthesis".to_string()
}

fn normalize_dashscope_resolution(parameters: &Value) -> Option<String> {
    let raw = parameters
        .get("resolution")
        .or_else(|| parameters.get("resolutionTier"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())?;
    Some(raw.to_ascii_uppercase())
}

fn build_dashscope_submit_body(
    request: &ProxyVideoCreateRequest,
    model_id: &str,
) -> Result<Value, ProxyError> {
    let prompt = request.prompt.trim();
    if prompt.is_empty() {
        return Err(ProxyError::bad_request("Missing required parameter: prompt."));
    }

    let mut wan_input = Map::new();
    wan_input.insert("prompt".to_string(), Value::String(prompt.to_string()));
    if let Some(negative) = request
        .negative_prompt
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        wan_input.insert(
            "negative_prompt".to_string(),
            Value::String(negative.to_string()),
        );
    }

    let source_images = parse_source_images(&request.source_images);
    if request.task_mode == "image-to-video" {
        let start_frame = pick_source_image(&source_images, "start_frame")
            .and_then(|img| source_image_to_public_or_data_url(img, true));
        let reference = pick_source_image(&source_images, "reference")
            .and_then(|img| source_image_to_public_or_data_url(img, true));
        let fallback = source_images
            .first()
            .and_then(|img| source_image_to_public_or_data_url(img, true));
        let end_frame = pick_source_image(&source_images, "end_frame")
            .and_then(|img| source_image_to_public_or_data_url(img, true));

        let first_frame = start_frame.or(reference).or(fallback).ok_or_else(|| {
            ProxyError::bad_request(
                "DashScope 图生视频需要提供参考图的公网 URL 或 Base64 数据。",
            )
        })?;
        wan_input.insert("img_url".to_string(), Value::String(first_frame));
        if let Some(last_frame) = end_frame {
            wan_input.insert("last_frame_img_url".to_string(), Value::String(last_frame));
        }
    }

    let mut params = Map::new();
    if let Some(resolution) = normalize_dashscope_resolution(&request.parameters) {
        params.insert("resolution".to_string(), Value::String(resolution));
    }
    if let Some(size) = request
        .parameters
        .get("size")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        params.insert("size".to_string(), Value::String(size.to_string()));
    }
    if let Some(aspect_ratio) = request
        .parameters
        .get("aspectRatio")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        params.insert(
            "aspect_ratio".to_string(),
            Value::String(aspect_ratio.to_string()),
        );
    }
    if let Some(duration) = request.parameters.get("durationSeconds").and_then(Value::as_u64) {
        params.insert("duration".to_string(), json!(duration));
    }
    if let Some(fps) = request.parameters.get("frameRate").and_then(Value::as_u64) {
        params.insert("fps".to_string(), json!(fps));
    }
    if let Some(seed) = request.parameters.get("seed").and_then(Value::as_i64) {
        params.insert("seed".to_string(), json!(seed));
    }
    if let Some(prompt_extend) = request
        .parameters
        .get("promptEnhanceEnabled")
        .and_then(Value::as_bool)
    {
        params.insert("prompt_extend".to_string(), Value::Bool(prompt_extend));
    }
    if let Some(audio) = request
        .parameters
        .get("nativeAudioEnabled")
        .and_then(Value::as_bool)
    {
        params.insert("audio".to_string(), Value::Bool(audio));
    }
    if let Some(watermark) = request
        .parameters
        .get("watermarkEnabled")
        .and_then(Value::as_bool)
    {
        params.insert("watermark".to_string(), Value::Bool(watermark));
    }
    if let Some(shot_type) = request
        .parameters
        .get("shotType")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        params.insert("shot_type".to_string(), Value::String(shot_type.to_string()));
    }

    Ok(json!({
        "model": model_id,
        "input": Value::Object(wan_input),
        "parameters": Value::Object(params),
    }))
}

fn openai_videos_url(base_url: &str, suffix: &str) -> Result<Url, ProxyError> {
    let trimmed = base_url.trim_end_matches('/');
    let base_videos = if trimmed.ends_with("/videos") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/videos")
    };
    let full = if suffix.is_empty() {
        base_videos
    } else {
        format!("{base_videos}/{}", suffix.trim_start_matches('/'))
    };
    Url::parse(&full).map_err(|_| ProxyError::bad_request("OpenAI Videos 端点 URL 无效。"))
}

fn build_openai_videos_submit_body(
    request: &ProxyVideoCreateRequest,
    model_id: &str,
) -> Result<Value, ProxyError> {
    let prompt = request.prompt.trim();
    if prompt.is_empty() {
        return Err(ProxyError::bad_request("Missing required parameter: prompt."));
    }

    let mut body = Map::new();
    body.insert("model".to_string(), Value::String(model_id.to_string()));
    body.insert("prompt".to_string(), Value::String(prompt.to_string()));

    if let Some(negative) = request
        .negative_prompt
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert(
            "negative_prompt".to_string(),
            Value::String(negative.to_string()),
        );
    }
    if let Some(seconds) = request.parameters.get("durationSeconds").and_then(Value::as_u64) {
        body.insert("seconds".to_string(), json!(seconds));
    }
    if let Some(size) = request
        .parameters
        .get("size")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert("size".to_string(), Value::String(size.to_string()));
    }
    if let Some(aspect_ratio) = request
        .parameters
        .get("aspectRatio")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert(
            "aspect_ratio".to_string(),
            Value::String(aspect_ratio.to_string()),
        );
    }
    if let Some(resolution) = request
        .parameters
        .get("resolution")
        .or_else(|| request.parameters.get("resolutionTier"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert(
            "resolution".to_string(),
            Value::String(resolution.to_string()),
        );
    }
    if let Some(seed) = request.parameters.get("seed").and_then(Value::as_i64) {
        body.insert("seed".to_string(), json!(seed));
    }
    if let Some(count) = request.parameters.get("count").and_then(Value::as_u64) {
        body.insert("n".to_string(), json!(count));
    }
    if let Some(audio) = request
        .parameters
        .get("nativeAudioEnabled")
        .and_then(Value::as_bool)
    {
        body.insert("audio".to_string(), Value::Bool(audio));
    }
    if let Some(watermark) = request
        .parameters
        .get("watermarkEnabled")
        .and_then(Value::as_bool)
    {
        body.insert("watermark".to_string(), Value::Bool(watermark));
    }
    if let Some(callback_url) = request
        .callback_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body.insert(
            "callback_url".to_string(),
            Value::String(callback_url.to_string()),
        );
    }

    if request.task_mode == "image-to-video" {
        let source_images = parse_source_images(&request.source_images);
        let reference = pick_source_image(&source_images, "start_frame")
            .or_else(|| pick_source_image(&source_images, "reference"))
            .or_else(|| source_images.first())
            .ok_or_else(|| {
                ProxyError::bad_request("图生视频至少需要提供一张参考图。")
            })?;
        let data_url = source_image_to_public_or_data_url(reference, true).ok_or_else(|| {
            ProxyError::bad_request("参考图需要提供 Base64 数据、字节或公网 URL。")
        })?;
        body.insert("input_reference".to_string(), Value::String(data_url));
    }

    Ok(Value::Object(body))
}

fn validate_video_http_url(raw: &str) -> Result<Url, ProxyError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_VIDEO_URL_LEN {
        return Err(ProxyError::security("视频 URL 无效或长度超限。"));
    }
    let parsed = Url::parse(trimmed).map_err(|_| ProxyError::security("视频 URL 格式无效。"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(ProxyError::security("视频 URL 仅支持 HTTP/HTTPS 协议。")),
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(ProxyError::security("视频 URL 不允许包含认证信息。"));
    }
    if parsed.host_str().unwrap_or_default().is_empty() {
        return Err(ProxyError::security("视频 URL 缺少主机名。"));
    }
    Ok(parsed)
}

fn build_pinned_client(
    target: &ResolvedPublicTarget,
    proxy_url: Option<&str>,
    timeout: Duration,
) -> Result<reqwest::Client, ProxyError> {
    let mut builder = reqwest::Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(timeout);

    if let Some(url) = proxy_url {
        builder = builder.no_proxy().proxy(reqwest::Proxy::all(url).map_err(|_| {
            ProxyError::network("无法创建视频代理客户端，请检查代理地址与协议。")
        })?);
    } else {
        builder = builder.no_proxy();
        if !target.is_ip_literal && !target.addrs.is_empty() {
            if target.addrs.len() == 1 {
                let addr = target.addrs[0];
                builder = builder.resolve(&target.host, addr);
                if target.raw_host != target.host {
                    builder = builder.resolve(&target.raw_host, addr);
                }
            } else {
                builder = builder.resolve_to_addrs(&target.host, &target.addrs);
                if target.raw_host != target.host {
                    builder = builder.resolve_to_addrs(&target.raw_host, &target.addrs);
                }
            }
        }
    }

    builder
        .build()
        .map_err(|error| ProxyError::network(format!("无法创建安全视频 HTTP 客户端：{error}")))
}

async fn read_bounded_bytes(
    response: reqwest::Response,
    max_bytes: usize,
    too_large_error: ProxyError,
) -> Result<Vec<u8>, ProxyError> {
    if let Some(content_length) = response.content_length() {
        if content_length > max_bytes as u64 {
            return Err(too_large_error);
        }
    }

    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| ProxyError::network(format!("读取视频响应失败：{error}")))?;
        if bytes.len().saturating_add(chunk.len()) > max_bytes {
            return Err(too_large_error);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

fn is_allowed_video_content_type(content_type: &str) -> bool {
    let normalized = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if normalized.is_empty() || normalized == "application/octet-stream" {
        return true;
    }
    normalized.starts_with("video/")
}

fn same_origin(left: &Url, right: &Url) -> bool {
    left.scheme() == right.scheme()
        && left.host_str().map(str::to_ascii_lowercase)
            == right.host_str().map(str::to_ascii_lowercase)
        && left.port_or_known_default() == right.port_or_known_default()
}

fn extract_provider_error_message(text: &str, fallback: &str) -> String {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return fallback.to_string();
    }
    if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
        if let Some(msg) = value
            .get("error")
            .and_then(|err| err.get("message").or(Some(err)))
            .and_then(Value::as_str)
            .or_else(|| value.get("message").and_then(Value::as_str))
            .map(str::trim)
            .filter(|msg| !msg.is_empty())
        {
            return msg.to_string();
        }
    }
    trimmed.chars().take(1024).collect()
}

async fn send_pinned_api_json<R, Fut>(
    method: Method,
    url: &Url,
    api_key: &str,
    extra_headers: &[(&str, &str)],
    json_body: Option<&Value>,
    proxy_url: Option<&str>,
    resolve_hop: R,
) -> Result<(u16, Value), ProxyError>
where
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let target = resolve_hop(url.clone()).await?;
    let client = build_pinned_client(&target, proxy_url, Duration::from_secs(60))?;
    let mut req = client
        .request(method, url.as_str())
        .header(AUTHORIZATION, format!("Bearer {api_key}"));

    for (name, value) in extra_headers {
        req = req.header(*name, *value);
    }
    if let Some(body) = json_body {
        req = req.header(CONTENT_TYPE, "application/json").json(body);
    }

    let response = req
        .send()
        .await
        .map_err(|error| ProxyError::network(format!("视频接口请求失败：{error}")))?;

    let status = response.status().as_u16();
    let bytes = read_bounded_bytes(
        response,
        MAX_VIDEO_API_RESPONSE_BYTES,
        ProxyError::security("视频接口响应体超过 10MB 限制。"),
    )
    .await?;
    let text = String::from_utf8_lossy(&bytes).to_string();

    if !(200..300).contains(&status) {
        return Err(ProxyError::provider(
            extract_provider_error_message(&text, &format!("视频接口请求失败：HTTP {status}")),
            Some(status),
        ));
    }

    let value = if text.trim().is_empty() {
        Value::Null
    } else {
        serde_json::from_str::<Value>(&text)
            .map_err(|error| ProxyError::parse(format!("视频接口响应 JSON 解析失败：{error}")))?
    };

    Ok((status, value))
}

async fn download_video_with_manual_redirects<R, Fut>(
    initial_url: Url,
    same_origin_auth: Option<(Url, String)>,
    proxy_url: Option<&str>,
    max_bytes: usize,
    resolve_hop: R,
) -> Result<ProxyVideoDownloadResponse, ProxyError>
where
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let mut current_url = initial_url;

    for redirect_count in 0..=MAX_VIDEO_REDIRECTS {
        if redirect_count > 0 {
            current_url = validate_video_http_url(current_url.as_str())?;
        }

        let target = resolve_hop(current_url.clone()).await?;
        let client = build_pinned_client(&target, proxy_url, Duration::from_secs(120))?;
        let mut req = client.get(current_url.as_str());

        // Never leak endpoint credentials to third-party origins or across cross-origin redirects.
        if let Some((ref auth_origin, ref api_key)) = same_origin_auth {
            if same_origin(auth_origin, &current_url) {
                req = req.header(AUTHORIZATION, format!("Bearer {api_key}"));
            }
        }

        let response = req
            .send()
            .await
            .map_err(|error| ProxyError::network(format!("下载视频结果失败：{error}")))?;

        let status = response.status();
        if status.is_redirection() {
            if redirect_count >= MAX_VIDEO_REDIRECTS {
                return Err(ProxyError::security("视频结果下载重定向次数过多。"));
            }
            let location = response
                .headers()
                .get(LOCATION)
                .and_then(|value| value.to_str().ok())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| ProxyError::security("视频结果重定向缺少目标地址。"))?;
            current_url = current_url
                .join(location)
                .map_err(|_| ProxyError::security("视频结果重定向地址无效。"))?;
            continue;
        }

        if !status.is_success() {
            return Err(ProxyError::provider(
                format!("下载视频结果失败：HTTP {}", status.as_u16()),
                Some(status.as_u16()),
            ));
        }

        let raw_content_type = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("");
        if !is_allowed_video_content_type(raw_content_type) {
            return Err(ProxyError::security(
                "视频下载返回了不允许的 Content-Type。",
            ));
        }
        let mime_type = raw_content_type
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        let mime_type = if mime_type.is_empty() {
            "application/octet-stream".to_string()
        } else {
            mime_type
        };

        let bytes = read_bounded_bytes(
            response,
            max_bytes,
            ProxyError::security("视频下载文件超过 200MB 安全大小限制。"),
        )
        .await?;
        let size = bytes.len() as u64;

        return Ok(ProxyVideoDownloadResponse {
            bytes,
            mime_type,
            size,
        });
    }

    Err(ProxyError::security("视频结果下载重定向次数过多。"))
}

fn parse_dashscope_submit_response(value: Value) -> Result<ProxyVideoSubmitResponse, ProxyError> {
    let output = value.get("output");
    let task_id = output
        .and_then(|obj| obj.get("task_id"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .ok_or_else(|| {
            let msg = value
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("DashScope 响应缺少 task_id。");
            ProxyError::provider(msg.to_string(), None)
        })?
        .to_string();

    let status = normalize_status(
        output
            .and_then(|obj| obj.get("task_status"))
            .and_then(Value::as_str),
    );
    let progress = clamp_progress(output.and_then(|obj| obj.get("progress")));
    let provider_request_id = value
        .get("request_id")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);

    Ok(ProxyVideoSubmitResponse {
        provider_job_id: task_id,
        status,
        provider_request_id,
        progress,
        raw_response: Some(value),
    })
}

fn parse_dashscope_poll_response(value: Value) -> ProxyVideoPollResponse {
    let output = value.get("output");
    let status = normalize_status(
        output
            .and_then(|obj| obj.get("task_status"))
            .and_then(Value::as_str),
    );
    let progress = clamp_progress(output.and_then(|obj| obj.get("progress")));

    let result_remote_url = output
        .and_then(|obj| obj.get("video_url").and_then(Value::as_str))
        .or_else(|| {
            output
                .and_then(|obj| obj.get("results"))
                .and_then(Value::as_array)
                .and_then(|arr| arr.first())
                .and_then(|item| item.get("url").and_then(Value::as_str))
        })
        .map(ToOwned::to_owned);

    let thumbnail_remote_url = output
        .and_then(|obj| obj.get("cover_url").and_then(Value::as_str))
        .or_else(|| {
            output
                .and_then(|obj| obj.get("results"))
                .and_then(Value::as_array)
                .and_then(|arr| arr.first())
                .and_then(|item| item.get("cover_url").and_then(Value::as_str))
        })
        .map(ToOwned::to_owned);

    let mut error_code = output
        .and_then(|obj| obj.get("error_code").or_else(|| obj.get("code")))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let mut error_message = output
        .and_then(|obj| obj.get("error_message").or_else(|| obj.get("message")))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);

    if status == "failed" {
        if error_code.is_none() {
            error_code = value
                .get("code")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
        }
        if error_message.is_none() {
            error_message = value
                .get("message")
                .and_then(Value::as_str)
                .map(ToOwned::to_owned);
        }
    }

    ProxyVideoPollResponse {
        status,
        progress,
        result_remote_url,
        result_remote_url_expires_at: None,
        thumbnail_remote_url,
        error_code,
        error_message,
        raw_response: Some(value),
    }
}

fn parse_openai_submit_response(value: Value) -> Result<ProxyVideoSubmitResponse, ProxyError> {
    let job_id = value
        .get("id")
        .or_else(|| value.get("task_id"))
        .or_else(|| value.get("data").and_then(|data| data.get("id")))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .ok_or_else(|| ProxyError::provider("OpenAI Videos 响应缺少任务 id。", None))?
        .to_string();

    let status = normalize_status(value.get("status").and_then(Value::as_str));
    let progress = clamp_progress(value.get("progress"));

    Ok(ProxyVideoSubmitResponse {
        provider_job_id: job_id,
        status,
        provider_request_id: None,
        progress,
        raw_response: Some(value),
    })
}

fn parse_openai_poll_response(value: Value) -> ProxyVideoPollResponse {
    let status = normalize_status(value.get("status").and_then(Value::as_str));
    let progress = clamp_progress(value.get("progress"));

    let output = value.get("output");
    let result_remote_url = output
        .and_then(|obj| obj.get("url").and_then(Value::as_str))
        .or_else(|| value.get("video_url").and_then(Value::as_str))
        .or_else(|| value.get("url").and_then(Value::as_str))
        .map(ToOwned::to_owned);

    let thumbnail_remote_url = output
        .and_then(|obj| obj.get("thumbnail_url").and_then(Value::as_str))
        .map(ToOwned::to_owned);

    let result_remote_url_expires_at = output
        .and_then(|obj| obj.get("expires_at").and_then(Value::as_u64))
        .map(|ts| {
            if ts < 10_000_000_000 {
                ts.saturating_mul(1000)
            } else {
                ts
            }
        });

    let error_obj = value.get("error");
    let error_code = error_obj
        .and_then(|obj| obj.get("code").and_then(Value::as_str))
        .map(ToOwned::to_owned);
    let error_message = error_obj
        .and_then(|obj| {
            obj.get("message")
                .and_then(Value::as_str)
                .or_else(|| obj.as_str())
        })
        .map(ToOwned::to_owned);

    ProxyVideoPollResponse {
        status,
        progress,
        result_remote_url,
        result_remote_url_expires_at,
        thumbnail_remote_url,
        error_code,
        error_message,
        raw_response: Some(value),
    }
}

async fn proxy_video_create_inner<R, Fut>(
    request: ProxyVideoCreateRequest,
    base_url: String,
    resolve_hop: R,
) -> Result<ProxyVideoSubmitResponse, ProxyError>
where
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let protocol = VideoProtocol::parse(&request.endpoint.protocol)?;
    let api_key = require_api_key(&request.endpoint)?.to_string();
    let proxy_url = request.proxy_config.normalized_url()?;
    let model_id = resolve_model_id(&request, protocol)?;

    match protocol {
        VideoProtocol::DashscopeVideoGeneration => {
            let subpath =
                resolve_dashscope_submit_subpath(&model_id, &request.task_mode, &request.parameters);
            let url = dashscope_api_url(&base_url, &subpath)?;
            let body = build_dashscope_submit_body(&request, &model_id)?;
            let (_, value) = send_pinned_api_json(
                Method::POST,
                &url,
                &api_key,
                &[("X-DashScope-Async", "enable")],
                Some(&body),
                proxy_url.as_deref(),
                resolve_hop,
            )
            .await?;
            parse_dashscope_submit_response(value)
        }
        VideoProtocol::OpenaiVideos => {
            let url = openai_videos_url(&base_url, "")?;
            let body = build_openai_videos_submit_body(&request, &model_id)?;
            let (_, value) = send_pinned_api_json(
                Method::POST,
                &url,
                &api_key,
                &[],
                Some(&body),
                proxy_url.as_deref(),
                resolve_hop,
            )
            .await?;
            parse_openai_submit_response(value)
        }
    }
}

async fn proxy_video_poll_inner<R, Fut>(
    request: ProxyVideoPollRequest,
    base_url: String,
    resolve_hop: R,
) -> Result<ProxyVideoPollResponse, ProxyError>
where
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let protocol = VideoProtocol::parse(&request.endpoint.protocol)?;
    let api_key = require_api_key(&request.endpoint)?.to_string();
    let proxy_url = request.proxy_config.normalized_url()?;
    let encoded_job_id = validate_and_encode_job_id(&request.provider_job_id)?;

    match protocol {
        VideoProtocol::DashscopeVideoGeneration => {
            let url = dashscope_api_url(&base_url, &format!("tasks/{encoded_job_id}"))?;
            let (_, value) = send_pinned_api_json(
                Method::GET,
                &url,
                &api_key,
                &[],
                None,
                proxy_url.as_deref(),
                resolve_hop,
            )
            .await?;
            Ok(parse_dashscope_poll_response(value))
        }
        VideoProtocol::OpenaiVideos => {
            let url = openai_videos_url(&base_url, &encoded_job_id)?;
            let (_, value) = send_pinned_api_json(
                Method::GET,
                &url,
                &api_key,
                &[],
                None,
                proxy_url.as_deref(),
                resolve_hop,
            )
            .await?;
            Ok(parse_openai_poll_response(value))
        }
    }
}

async fn proxy_video_cancel_inner<R, Fut>(
    request: ProxyVideoCancelRequest,
    base_url: String,
    resolve_hop: R,
) -> Result<ProxyVideoCancelResponse, ProxyError>
where
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let protocol = VideoProtocol::parse(&request.endpoint.protocol)?;
    let api_key = require_api_key(&request.endpoint)?.to_string();
    let proxy_url = request.proxy_config.normalized_url()?;
    let encoded_job_id = validate_and_encode_job_id(&request.provider_job_id)?;

    let url = match protocol {
        VideoProtocol::DashscopeVideoGeneration => {
            dashscope_api_url(&base_url, &format!("tasks/{encoded_job_id}/cancel"))?
        }
        VideoProtocol::OpenaiVideos => {
            openai_videos_url(&base_url, &format!("{encoded_job_id}/cancel"))?
        }
    };

    match send_pinned_api_json(
        Method::POST,
        &url,
        &api_key,
        &[],
        None,
        proxy_url.as_deref(),
        resolve_hop,
    )
    .await
    {
        Ok(_) => Ok(ProxyVideoCancelResponse {
            ok: true,
            reason: None,
        }),
        Err(ProxyError::Provider {
            status: Some(404), ..
        }) => Ok(ProxyVideoCancelResponse {
            ok: true,
            reason: Some("Video job already completed or not found.".to_string()),
        }),
        Err(error) => Err(error),
    }
}

async fn proxy_video_download_inner<R, Fut>(
    request: ProxyVideoDownloadRequest,
    base_url: String,
    max_bytes: usize,
    resolve_hop: R,
) -> Result<ProxyVideoDownloadResponse, ProxyError>
where
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let protocol = VideoProtocol::parse(&request.endpoint.protocol)?;
    let proxy_url = request.proxy_config.normalized_url()?;

    if let Some(remote_url_raw) = request
        .result_remote_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let remote_url = validate_video_http_url(remote_url_raw)?;
        // Never attach endpoint.api_key when downloading third-party resultRemoteUrl.
        return download_video_with_manual_redirects(
            remote_url,
            None,
            proxy_url.as_deref(),
            max_bytes,
            resolve_hop,
        )
        .await;
    }

    match protocol {
        VideoProtocol::DashscopeVideoGeneration => Err(ProxyError::bad_request(
            "DashScope 视频下载需要提供轮询返回的 resultRemoteUrl。",
        )),
        VideoProtocol::OpenaiVideos => {
            let job_id = request
                .provider_job_id
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| {
                    ProxyError::bad_request(
                        "OpenAI Videos 下载需要提供 resultRemoteUrl 或 providerJobId。",
                    )
                })?;
            let api_key = require_api_key(&request.endpoint)?.to_string();
            let encoded_job_id = validate_and_encode_job_id(job_id)?;
            let download_url = openai_videos_url(&base_url, &format!("{encoded_job_id}/content"))?;
            let endpoint_origin = Url::parse(&base_url)
                .map_err(|_| ProxyError::bad_request("视频端点 Base URL 无效。"))?;

            download_video_with_manual_redirects(
                download_url,
                Some((endpoint_origin, api_key)),
                proxy_url.as_deref(),
                max_bytes,
                resolve_hop,
            )
            .await
        }
    }
}

pub async fn proxy_video_create(
    _state: &ProxyState,
    request: ProxyVideoCreateRequest,
) -> Result<ProxyVideoSubmitResponse, ProxyError> {
    let base_url = validate_endpoint(&request.endpoint).await?;
    proxy_video_create_inner(request, base_url, |url| async move {
        resolve_and_validate_url_target(&url).await
    })
    .await
}

pub async fn proxy_video_poll(
    _state: &ProxyState,
    request: ProxyVideoPollRequest,
) -> Result<ProxyVideoPollResponse, ProxyError> {
    let base_url = validate_endpoint(&request.endpoint).await?;
    proxy_video_poll_inner(request, base_url, |url| async move {
        resolve_and_validate_url_target(&url).await
    })
    .await
}

pub async fn proxy_video_download(
    _state: &ProxyState,
    request: ProxyVideoDownloadRequest,
) -> Result<ProxyVideoDownloadResponse, ProxyError> {
    let base_url = validate_endpoint(&request.endpoint).await?;
    proxy_video_download_inner(request, base_url, MAX_VIDEO_DOWNLOAD_BYTES, |url| async move {
        resolve_and_validate_url_target(&url).await
    })
    .await
}

pub async fn proxy_video_cancel(
    _state: &ProxyState,
    request: ProxyVideoCancelRequest,
) -> Result<ProxyVideoCancelResponse, ProxyError> {
    let base_url = validate_endpoint(&request.endpoint).await?;
    proxy_video_cancel_inner(request, base_url, |url| async move {
        resolve_and_validate_url_target(&url).await
    })
    .await
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::{
        dashscope_api_url, proxy_video_cancel_inner, proxy_video_create, proxy_video_create_inner,
        proxy_video_download, proxy_video_download_inner, proxy_video_poll,
        proxy_video_poll_inner, resolve_dashscope_submit_subpath, validate_and_encode_job_id,
        validate_endpoint, ProxyVideoCancelRequest, ProxyVideoCreateRequest,
        ProxyVideoDownloadRequest, ProxyVideoEndpointPayload, ProxyVideoPollRequest,
        MAX_VIDEO_DOWNLOAD_BYTES,
    };
    use crate::proxy::error::ProxyError;
    use crate::proxy::security::{resolve_and_validate_url_target, ResolvedPublicTarget};
    use crate::proxy::types::DesktopProxyConfig;
    use crate::proxy::ProxyState;

    fn endpoint(protocol: &str, url: Option<&str>) -> ProxyVideoEndpointPayload {
        ProxyVideoEndpointPayload {
            id: "ep-1".to_string(),
            provider: "custom".to_string(),
            protocol: protocol.to_string(),
            api_base_url: url.map(ToOwned::to_owned),
            api_key: Some("sk-secret-video-key".to_string()),
        }
    }

    async fn spawn_mock_http_server(
        handler: impl Fn(String) -> Vec<u8> + Send + Sync + 'static,
    ) -> (std::net::SocketAddr, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let captured = Arc::new(Mutex::new(Vec::new()));
        let captured_clone = Arc::clone(&captured);
        let handler = Arc::new(handler);

        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let captured = Arc::clone(&captured_clone);
                let handler = Arc::clone(&handler);
                tokio::spawn(async move {
                    let mut raw = Vec::new();
                    let mut buf = [0u8; 2048];
                    let mut expected_total: Option<usize> = None;
                    while let Ok(n) = socket.read(&mut buf).await {
                        if n == 0 {
                            break;
                        }
                        raw.extend_from_slice(&buf[..n]);
                        if expected_total.is_none() {
                            if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                                let header_end = pos + 4;
                                let headers_str = String::from_utf8_lossy(&raw[..header_end]);
                                let content_length = headers_str
                                    .lines()
                                    .find_map(|line| {
                                        let (k, v) = line.split_once(':')?;
                                        if k.eq_ignore_ascii_case("content-length") {
                                            v.trim().parse::<usize>().ok()
                                        } else {
                                            None
                                        }
                                    })
                                    .unwrap_or(0);
                                expected_total = Some(header_end + content_length);
                            }
                        }
                        if let Some(total) = expected_total {
                            if raw.len() >= total {
                                break;
                            }
                        }
                    }
                    let req = String::from_utf8_lossy(&raw).to_string();
                    captured.lock().unwrap().push(req.clone());
                    let resp = handler(req);
                    let _ = socket.write_all(&resp).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        (addr, captured)
    }

    #[tokio::test]
    async fn validate_endpoint_does_not_panic_inside_async_tokio_runtime() {
        assert!(validate_endpoint(&endpoint("openai-videos", Some("https://1.1.1.1/v1")))
            .await
            .is_ok());

        let err = validate_endpoint(&endpoint(
            "dashscope-video-generation",
            Some("http://127.0.0.1:8080"),
        ))
        .await
        .unwrap_err();
        assert!(matches!(err, ProxyError::Security { .. }));

        let v6_err = validate_endpoint(&endpoint("openai-videos", Some("http://[::1]/v1")))
            .await
            .unwrap_err();
        assert!(matches!(v6_err, ProxyError::Security { .. }));

        let unsupported =
            validate_endpoint(&endpoint("unknown-video-proto", Some("https://1.1.1.1/v1")))
                .await
                .unwrap_err();
        assert!(matches!(unsupported, ProxyError::BadRequest { .. }));
    }

    #[test]
    fn resolves_dashscope_unified_and_legacy_paths_without_double_api_v1() {
        assert_eq!(
            resolve_dashscope_submit_subpath("wan3.0-video", "text-to-video", &json!({})),
            "services/aigc/video-generation/video-synthesis"
        );
        assert_eq!(
            resolve_dashscope_submit_subpath("wan3.0-video", "image-to-video", &json!({})),
            "services/aigc/video-generation/video-synthesis"
        );
        assert_eq!(
            resolve_dashscope_submit_subpath("wan2.6-i2v", "image-to-video", &json!({})),
            "services/aigc/image2video/video-synthesis"
        );
        assert_eq!(
            resolve_dashscope_submit_subpath("wan2.6-t2v", "text-to-video", &json!({})),
            "services/aigc/text2video/video-synthesis"
        );

        let regional = dashscope_api_url(
            "https://ws123.cn-beijing.maas.aliyuncs.com/api/v1",
            "services/aigc/video-generation/video-synthesis",
        )
        .unwrap();
        assert_eq!(
            regional.as_str(),
            "https://ws123.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis"
        );
    }

    #[test]
    fn rejects_malicious_provider_job_ids() {
        assert!(validate_and_encode_job_id("task-123_abc").is_ok());
        for bad in ["", "../other", "a/b", "job?admin=1", "job#frag", "job id", "job\n"] {
            assert!(
                validate_and_encode_job_id(bad).is_err(),
                "expected job id to be rejected: {bad:?}"
            );
        }
    }

    #[tokio::test]
    async fn dashscope_submit_poll_and_cancel_work_end_to_end() {
        let (addr, captured) = spawn_mock_http_server(|req| {
            let first_line = req.lines().next().unwrap_or("");
            if first_line
                .starts_with("POST /api/v1/services/aigc/video-generation/video-synthesis ")
            {
                let body = json!({
                    "request_id": "req-dash-1",
                    "output": {
                        "task_id": "dash-task-42",
                        "task_status": "PENDING",
                        "progress": 10
                    }
                })
                .to_string();
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                )
                .into_bytes()
            } else if first_line.starts_with("GET /api/v1/tasks/dash-task-42 ") {
                let body = json!({
                    "request_id": "req-dash-2",
                    "output": {
                        "task_id": "dash-task-42",
                        "task_status": "SUCCEEDED",
                        "progress": 100,
                        "video_url": "https://oss.example.com/out.mp4",
                        "cover_url": "https://oss.example.com/cover.jpg"
                    }
                })
                .to_string();
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                )
                .into_bytes()
            } else if first_line.starts_with("POST /api/v1/tasks/dash-task-42/cancel ") {
                b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}"
                    .to_vec()
            } else {
                b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
        })
        .await;

        let base_url = format!("http://ws1.cn-beijing.maas.aliyuncs.invalid:{}", addr.port());
        let resolver = move |_url: url::Url| async move {
            Ok(ResolvedPublicTarget {
                host: "ws1.cn-beijing.maas.aliyuncs.invalid".to_string(),
                raw_host: "ws1.cn-beijing.maas.aliyuncs.invalid".to_string(),
                port: addr.port(),
                addrs: vec![addr],
                is_ip_literal: false,
            })
        };

        let submit = proxy_video_create_inner(
            ProxyVideoCreateRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                catalog_entry_id: "ep-1::wan3.0-video".to_string(),
                raw_model_id: None,
                model: None,
                task_mode: "text-to-video".to_string(),
                prompt: "Ocean waves at sunrise".to_string(),
                negative_prompt: Some("blurry".to_string()),
                parameters: json!({
                    "resolutionTier": "1080p",
                    "durationSeconds": 10,
                    "nativeAudioEnabled": true
                }),
                source_images: json!([]),
                callback_url: None,
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            resolver,
        )
        .await
        .unwrap();

        assert_eq!(submit.provider_job_id, "dash-task-42");
        assert_eq!(submit.status, "queued");
        assert_eq!(submit.provider_request_id.as_deref(), Some("req-dash-1"));
        assert_eq!(submit.progress, Some(0.1));

        let poll = proxy_video_poll_inner(
            ProxyVideoPollRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                catalog_entry_id: None,
                provider_job_id: "dash-task-42".to_string(),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            resolver,
        )
        .await
        .unwrap();
        assert_eq!(poll.status, "succeeded");
        assert_eq!(poll.progress, Some(1.0));
        assert_eq!(
            poll.result_remote_url.as_deref(),
            Some("https://oss.example.com/out.mp4")
        );
        assert_eq!(
            poll.thumbnail_remote_url.as_deref(),
            Some("https://oss.example.com/cover.jpg")
        );

        let cancel = proxy_video_cancel_inner(
            ProxyVideoCancelRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                provider_job_id: "dash-task-42".to_string(),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url,
            resolver,
        )
        .await
        .unwrap();
        assert!(cancel.ok);

        let requests = captured.lock().unwrap();
        let submit_raw = &requests[0];
        let submit_lower = submit_raw.to_ascii_lowercase();
        assert!(submit_lower.contains("x-dashscope-async: enable"));
        assert!(submit_lower.contains("authorization: bearer sk-secret-video-key"));
        assert!(submit_raw.contains("\"model\":\"wan3.0-video\""));
        assert!(submit_raw.contains("\"resolution\":\"1080P\""));
    }

    #[tokio::test]
    async fn openai_videos_submit_poll_cancel_and_content_download_strip_auth_on_cross_origin_redirect()
    {
        let (cdn_addr, cdn_captured) = spawn_mock_http_server(|_| {
            b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 8\r\n\r\nMP4BYTES"
                .to_vec()
        })
        .await;

        let cdn_port = cdn_addr.port();
        let (api_addr, api_captured) = spawn_mock_http_server(move |req| {
            let first_line = req.lines().next().unwrap_or("");
            if first_line.starts_with("POST /v1/videos ") {
                let body = json!({
                    "id": "vid_123",
                    "status": "queued",
                    "progress": 0
                })
                .to_string();
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                )
                .into_bytes()
            } else if first_line.starts_with("GET /v1/videos/vid_123 ") {
                let body = json!({
                    "id": "vid_123",
                    "status": "completed",
                    "progress": 100,
                    "output": {
                        "url": format!("http://cdn.videos.invalid:{cdn_port}/final.mp4"),
                        "expires_at": 1800000000u64
                    }
                })
                .to_string();
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                )
                .into_bytes()
            } else if first_line.starts_with("GET /v1/videos/vid_123/content ") {
                format!(
                    "HTTP/1.1 302 Found\r\nLocation: http://cdn.videos.invalid:{cdn_port}/final.mp4\r\nContent-Length: 0\r\n\r\n"
                )
                .into_bytes()
            } else if first_line.starts_with("POST /v1/videos/vid_123/cancel ") {
                b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}".to_vec()
            } else {
                b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".to_vec()
            }
        })
        .await;

        let base_url = format!("http://gateway.videos.invalid:{}/v1", api_addr.port());
        let resolver = move |url: url::Url| async move {
            let host = url.host_str().unwrap_or("").to_string();
            let target_addr = if host == "cdn.videos.invalid" {
                cdn_addr
            } else {
                api_addr
            };
            Ok(ResolvedPublicTarget {
                host: host.clone(),
                raw_host: host,
                port: target_addr.port(),
                addrs: vec![target_addr],
                is_ip_literal: false,
            })
        };

        let submit = proxy_video_create_inner(
            ProxyVideoCreateRequest {
                endpoint: endpoint("openai-videos", Some(&base_url)),
                catalog_entry_id: "vid-model".to_string(),
                raw_model_id: Some("aggregate-video-v1".to_string()),
                model: None,
                task_mode: "text-to-video".to_string(),
                prompt: "A futuristic train".to_string(),
                negative_prompt: None,
                parameters: json!({ "durationSeconds": 8, "size": "1280x720" }),
                source_images: json!([]),
                callback_url: None,
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            resolver,
        )
        .await
        .unwrap();
        assert_eq!(submit.provider_job_id, "vid_123");
        assert_eq!(submit.status, "queued");

        let poll = proxy_video_poll_inner(
            ProxyVideoPollRequest {
                endpoint: endpoint("openai-videos", Some(&base_url)),
                catalog_entry_id: None,
                provider_job_id: "vid_123".to_string(),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            resolver,
        )
        .await
        .unwrap();
        assert_eq!(poll.status, "succeeded");
        assert_eq!(poll.result_remote_url_expires_at, Some(1_800_000_000_000));

        // Download via /content: API hop gets Authorization, cross-origin CDN redirect MUST NOT get Authorization
        let downloaded = proxy_video_download_inner(
            ProxyVideoDownloadRequest {
                endpoint: endpoint("openai-videos", Some(&base_url)),
                provider_job_id: Some("vid_123".to_string()),
                result_remote_url: None,
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            MAX_VIDEO_DOWNLOAD_BYTES,
            resolver,
        )
        .await
        .unwrap();
        assert_eq!(downloaded.bytes, b"MP4BYTES");
        assert_eq!(downloaded.mime_type, "video/mp4");
        assert_eq!(downloaded.size, 8);

        {
            let api_reqs = api_captured.lock().unwrap();
            assert!(api_reqs.iter().any(|req| {
                req.contains("GET /v1/videos/vid_123/content")
                    && req
                        .to_ascii_lowercase()
                        .contains("authorization: bearer sk-secret-video-key")
            }));

            let cdn_reqs = cdn_captured.lock().unwrap();
            assert_eq!(cdn_reqs.len(), 1);
            assert!(!cdn_reqs[0]
                .to_ascii_lowercase()
                .contains("authorization:"));
            assert!(!cdn_reqs[0].contains("sk-secret-video-key"));
        }

        let cancel = proxy_video_cancel_inner(
            ProxyVideoCancelRequest {
                endpoint: endpoint("openai-videos", Some(&base_url)),
                provider_job_id: "vid_123".to_string(),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url,
            resolver,
        )
        .await
        .unwrap();
        assert!(cancel.ok);
    }

    #[tokio::test]
    async fn result_remote_url_download_never_sends_api_key_and_enforces_ssrf_and_size_cap() {
        let (cdn_addr, cdn_captured) = spawn_mock_http_server(|req| {
            let first_line = req.lines().next().unwrap_or("");
            if first_line.starts_with("GET /ok.mp4 ") {
                b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 6\r\n\r\n012345"
                    .to_vec()
            } else if first_line.starts_with("GET /to-loopback ") {
                b"HTTP/1.1 302 Found\r\nLocation: http://[::1]/secret.mp4\r\nContent-Length: 0\r\n\r\n"
                    .to_vec()
            } else if first_line.starts_with("GET /html ") {
                b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 6\r\n\r\n<html>"
                    .to_vec()
            } else {
                b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nTransfer-Encoding: chunked\r\n\r\n14\r\n01234567890123456789\r\n0\r\n\r\n"
                    .to_vec()
            }
        })
        .await;

        let base_url = "https://dashscope.aliyuncs.com".to_string();
        let resolver = move |url: url::Url| async move {
            if url.host_str() == Some("oss.videos.invalid") {
                Ok(ResolvedPublicTarget {
                    host: "oss.videos.invalid".to_string(),
                    raw_host: "oss.videos.invalid".to_string(),
                    port: cdn_addr.port(),
                    addrs: vec![cdn_addr],
                    is_ip_literal: false,
                })
            } else {
                resolve_and_validate_url_target(&url).await
            }
        };

        // 1. Valid resultRemoteUrl download MUST NOT send endpoint.api_key
        let ok_res = proxy_video_download_inner(
            ProxyVideoDownloadRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                provider_job_id: None,
                result_remote_url: Some(format!(
                    "http://oss.videos.invalid:{}/ok.mp4",
                    cdn_addr.port()
                )),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            MAX_VIDEO_DOWNLOAD_BYTES,
            resolver,
        )
        .await
        .unwrap();
        assert_eq!(ok_res.bytes, b"012345");
        let first_req = cdn_captured.lock().unwrap()[0].clone();
        assert!(!first_req.to_ascii_lowercase().contains("authorization:"));
        assert!(!first_req.contains("sk-secret-video-key"));

        // 2. Redirect to IPv6 loopback MUST be blocked by SSRF check
        let ssrf_err = proxy_video_download_inner(
            ProxyVideoDownloadRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                provider_job_id: None,
                result_remote_url: Some(format!(
                    "http://oss.videos.invalid:{}/to-loopback",
                    cdn_addr.port()
                )),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            MAX_VIDEO_DOWNLOAD_BYTES,
            resolver,
        )
        .await
        .unwrap_err();
        assert!(matches!(ssrf_err, ProxyError::Security { .. }));

        // 3. Disallowed Content-Type (text/html) MUST be rejected
        let html_err = proxy_video_download_inner(
            ProxyVideoDownloadRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                provider_job_id: None,
                result_remote_url: Some(format!(
                    "http://oss.videos.invalid:{}/html",
                    cdn_addr.port()
                )),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url.clone(),
            MAX_VIDEO_DOWNLOAD_BYTES,
            resolver,
        )
        .await
        .unwrap_err();
        assert!(matches!(html_err, ProxyError::Security { .. }));

        // 4. Chunked response exceeding max_bytes MUST be rejected
        let size_err = proxy_video_download_inner(
            ProxyVideoDownloadRequest {
                endpoint: endpoint("dashscope-video-generation", Some(&base_url)),
                provider_job_id: None,
                result_remote_url: Some(format!(
                    "http://oss.videos.invalid:{}/huge.mp4",
                    cdn_addr.port()
                )),
                proxy_config: DesktopProxyConfig::Disabled,
            },
            base_url,
            10,
            resolver,
        )
        .await
        .unwrap_err();
        assert!(matches!(size_err, ProxyError::Security { .. }));
    }

    #[tokio::test]
    async fn top_level_video_commands_reject_ssrf_without_panic() {
        let state = ProxyState::new().unwrap();

        let create_err = proxy_video_create(
            &state,
            ProxyVideoCreateRequest {
                endpoint: endpoint("dashscope-video-generation", Some("http://127.0.0.1/api")),
                catalog_entry_id: "wan3.0-video".to_string(),
                raw_model_id: None,
                model: None,
                task_mode: "text-to-video".to_string(),
                prompt: "A cat".to_string(),
                negative_prompt: None,
                parameters: json!({}),
                source_images: json!([]),
                callback_url: None,
                proxy_config: DesktopProxyConfig::Disabled,
            },
        )
        .await
        .unwrap_err();
        assert!(matches!(create_err, ProxyError::Security { .. }));

        let poll_err = proxy_video_poll(
            &state,
            ProxyVideoPollRequest {
                endpoint: endpoint("openai-videos", Some("http://169.254.169.254/latest")),
                catalog_entry_id: None,
                provider_job_id: "job-1".to_string(),
                proxy_config: DesktopProxyConfig::Disabled,
            },
        )
        .await
        .unwrap_err();
        assert!(matches!(poll_err, ProxyError::Security { .. }));

        let download_err = proxy_video_download(
            &state,
            ProxyVideoDownloadRequest {
                endpoint: endpoint("dashscope-video-generation", Some("https://1.1.1.1")),
                provider_job_id: None,
                result_remote_url: Some("http://[::1]/evil.mp4".to_string()),
                proxy_config: DesktopProxyConfig::Disabled,
            },
        )
        .await
        .unwrap_err();
        assert!(matches!(download_err, ProxyError::Security { .. }));
    }
}
