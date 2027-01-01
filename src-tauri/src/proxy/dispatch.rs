use tauri::ipc::Channel;

use crate::proxy::batch_plan::{BatchPlanRequest, BatchPlanResponse};
use crate::proxy::commands::{StreamingImageEventPayload, StreamingVisionTextEventPayload};
use crate::proxy::error::ProxyError;
use crate::proxy::prompt_polish::{PromptPolishRequest, PromptPolishResponse};
use crate::proxy::types::{
    ProxyImageMode, ProxyImagesRequest, ProxyImagesResponse, ProxyProvider, ProxyVisionTextRequest,
    ProxyVisionTextResponse, ResolvedEndpointPayload,
};
use crate::proxy::video::{
    ProxyVideoCancelRequest, ProxyVideoCancelResponse, ProxyVideoCreateRequest,
    ProxyVideoDownloadRequest, ProxyVideoDownloadResponse, ProxyVideoEndpointPayload,
    ProxyVideoPollRequest, ProxyVideoPollResponse, ProxyVideoSubmitResponse,
};
use crate::proxy::ProxyState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProxyProtocol {
    OpenaiImages,
    GeminiGenerateContent,
    ArkImages,
    SensenovaImages,
    OpenaiResponses,
    OpenaiChatCompletions,
    AnthropicMessages,
    DashscopeVideoGeneration,
    OpenaiVideos,
}

impl ProxyProtocol {
    pub fn parse(raw: &str) -> Result<Self, ProxyError> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "openai-images" => Ok(Self::OpenaiImages),
            "gemini-generate-content" | "google-gemini" => Ok(Self::GeminiGenerateContent),
            "ark-images" | "ark-openai-compatible" => Ok(Self::ArkImages),
            "sensenova-images" | "sensenova-openai-compatible" => Ok(Self::SensenovaImages),
            "openai-responses" => Ok(Self::OpenaiResponses),
            "openai-chat-completions" | "chat-completions" => Ok(Self::OpenaiChatCompletions),
            "anthropic-messages" | "anthropic-compatible-messages" => Ok(Self::AnthropicMessages),
            "dashscope-video-generation" => Ok(Self::DashscopeVideoGeneration),
            "openai-videos" => Ok(Self::OpenaiVideos),
            other => Err(ProxyError::bad_request_code(
                "unsupported_protocol",
                format!("Unsupported proxy protocol \"{other}\"."),
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::OpenaiImages => "openai-images",
            Self::GeminiGenerateContent => "gemini-generate-content",
            Self::ArkImages => "ark-images",
            Self::SensenovaImages => "sensenova-images",
            Self::OpenaiResponses => "openai-responses",
            Self::OpenaiChatCompletions => "openai-chat-completions",
            Self::AnthropicMessages => "anthropic-messages",
            Self::DashscopeVideoGeneration => "dashscope-video-generation",
            Self::OpenaiVideos => "openai-videos",
        }
    }
}

fn non_empty_trimmed(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(ToOwned::to_owned)
}

fn endpoint_protocol_or_top_level(
    endpoint: Option<&ResolvedEndpointPayload>,
    top_level_protocol: Option<&str>,
) -> Option<String> {
    endpoint
        .and_then(|item| non_empty_trimmed(item.protocol.as_deref()))
        .or_else(|| non_empty_trimmed(top_level_protocol))
}

fn image_protocol_from_provider_name(provider: &str) -> Result<ProxyProtocol, ProxyError> {
    match provider.trim().to_ascii_lowercase().as_str() {
        "openai" | "openai-compatible" => Ok(ProxyProtocol::OpenaiImages),
        "google" | "google-gemini" => Ok(ProxyProtocol::GeminiGenerateContent),
        "seedream" | "volcengine-ark" | "ark" => Ok(ProxyProtocol::ArkImages),
        "sensenova" => Ok(ProxyProtocol::SensenovaImages),
        other => Err(ProxyError::bad_request_code(
            "unsupported_provider",
            format!("Unsupported image provider \"{other}\"."),
        )),
    }
}

fn image_protocol_from_legacy_provider(provider: ProxyProvider) -> ProxyProtocol {
    match provider {
        ProxyProvider::Openai => ProxyProtocol::OpenaiImages,
        ProxyProvider::Google => ProxyProtocol::GeminiGenerateContent,
        ProxyProvider::Seedream => ProxyProtocol::ArkImages,
        ProxyProvider::Sensenova => ProxyProtocol::SensenovaImages,
    }
}

fn legacy_provider_for_image_protocol(protocol: ProxyProtocol) -> Option<ProxyProvider> {
    match protocol {
        ProxyProtocol::OpenaiImages => Some(ProxyProvider::Openai),
        ProxyProtocol::GeminiGenerateContent => Some(ProxyProvider::Google),
        ProxyProtocol::ArkImages => Some(ProxyProvider::Seedream),
        ProxyProtocol::SensenovaImages => Some(ProxyProvider::Sensenova),
        _ => None,
    }
}

pub fn resolve_image_protocol(request: &ProxyImagesRequest) -> Result<ProxyProtocol, ProxyError> {
    let protocol = if let Some(explicit) =
        endpoint_protocol_or_top_level(request.endpoint.as_ref(), request.protocol.as_deref())
    {
        ProxyProtocol::parse(&explicit)?
    } else if let Some(provider_name) = request
        .endpoint
        .as_ref()
        .and_then(|item| non_empty_trimmed(item.provider.as_deref()))
    {
        image_protocol_from_provider_name(&provider_name)?
    } else if let Some(provider) = request.provider {
        image_protocol_from_legacy_provider(provider)
    } else {
        return Err(ProxyError::bad_request_code(
            "missing_protocol",
            "Missing required image proxy protocol or endpoint configuration.",
        ));
    };

    match protocol {
        ProxyProtocol::OpenaiImages
        | ProxyProtocol::GeminiGenerateContent
        | ProxyProtocol::ArkImages
        | ProxyProtocol::SensenovaImages => Ok(protocol),
        other => Err(ProxyError::bad_request_code(
            "unsupported_image_protocol",
            format!("Protocol \"{}\" does not support image generation or editing.", other.as_str()),
        )),
    }
}

pub fn normalize_image_request(
    mut request: ProxyImagesRequest,
) -> Result<(ProxyProtocol, ProxyImagesRequest), ProxyError> {
    let protocol = resolve_image_protocol(&request)?;

    if let Some(endpoint) = &request.endpoint {
        if let Some(key) = non_empty_trimmed(endpoint.api_key.as_deref()) {
            request.api_key = Some(key);
        }
        if let Some(base_url) = non_empty_trimmed(endpoint.api_base_url.as_deref()) {
            request.api_base_url = Some(base_url);
        }
        if request.model.trim().is_empty() {
            if let Some(raw_model_id) = non_empty_trimmed(endpoint.raw_model_id.as_deref()) {
                request.model = raw_model_id;
            }
        }
    }

    request.protocol = Some(protocol.as_str().to_string());
    request.provider = legacy_provider_for_image_protocol(protocol);

    Ok((protocol, request))
}

pub fn resolve_image_streaming_protocol(
    request: &ProxyImagesRequest,
) -> Result<ProxyProtocol, ProxyError> {
    let protocol = resolve_image_protocol(request)?;
    if protocol != ProxyProtocol::OpenaiImages {
        return Err(ProxyError::bad_request_code(
            "streaming_unsupported",
            format!(
                "Streaming image preview is only supported for protocol \"openai-images\" (got \"{}\").",
                protocol.as_str()
            ),
        ));
    }
    Ok(protocol)
}

pub fn resolve_vision_text_protocol(
    request: &ProxyVisionTextRequest,
) -> Result<ProxyProtocol, ProxyError> {
    let explicit = endpoint_protocol_or_top_level(request.endpoint.as_ref(), request.protocol.as_deref())
        .or_else(|| non_empty_trimmed(request.provider_protocol.as_deref()));

    let protocol = if let Some(raw) = explicit {
        ProxyProtocol::parse(&raw)?
    } else {
        let provider_hint = request
            .endpoint
            .as_ref()
            .and_then(|item| non_empty_trimmed(item.provider.as_deref()))
            .or_else(|| non_empty_trimmed(Some(&request.provider_kind)))
            .unwrap_or_default()
            .to_ascii_lowercase();

        if matches!(provider_hint.as_str(), "anthropic" | "anthropic-compatible") {
            ProxyProtocol::AnthropicMessages
        } else if matches!(provider_hint.as_str(), "google" | "google-gemini" | "gemini") {
            ProxyProtocol::GeminiGenerateContent
        } else if request.api_compatibility.trim().eq_ignore_ascii_case("chat-completions") {
            ProxyProtocol::OpenaiChatCompletions
        } else {
            ProxyProtocol::OpenaiResponses
        }
    };

    match protocol {
        ProxyProtocol::OpenaiResponses
        | ProxyProtocol::OpenaiChatCompletions
        | ProxyProtocol::AnthropicMessages
        | ProxyProtocol::GeminiGenerateContent => Ok(protocol),
        other => Err(ProxyError::bad_request_code(
            "unsupported_vision_text_protocol",
            format!("Protocol \"{}\" does not support vision-to-text.", other.as_str()),
        )),
    }
}

pub fn normalize_vision_text_request(
    mut request: ProxyVisionTextRequest,
) -> Result<(ProxyProtocol, ProxyVisionTextRequest), ProxyError> {
    let protocol = resolve_vision_text_protocol(&request)?;

    if let Some(endpoint) = &request.endpoint {
        if let Some(key) = non_empty_trimmed(endpoint.api_key.as_deref()) {
            request.api_key = Some(key);
        }
        if let Some(base_url) = non_empty_trimmed(endpoint.api_base_url.as_deref()) {
            request.api_base_url = Some(base_url);
        }
        if let Some(provider) = non_empty_trimmed(endpoint.provider.as_deref()) {
            request.provider_kind = provider;
        }
        if request.provider_instance_id.trim().is_empty() {
            if let Some(endpoint_id) = non_empty_trimmed(endpoint.endpoint_id.as_deref()) {
                request.provider_instance_id = endpoint_id;
            }
        }
        if request.model.trim().is_empty() {
            if let Some(raw_model_id) = non_empty_trimmed(endpoint.raw_model_id.as_deref()) {
                request.model = raw_model_id;
            }
        }
    }

    request.protocol = Some(protocol.as_str().to_string());
    request.provider_protocol = Some(protocol.as_str().to_string());
    request.api_compatibility = match protocol {
        ProxyProtocol::AnthropicMessages => "anthropic-messages".to_string(),
        ProxyProtocol::GeminiGenerateContent => "gemini-generate-content".to_string(),
        ProxyProtocol::OpenaiChatCompletions => "chat-completions".to_string(),
        ProxyProtocol::OpenaiResponses => "responses".to_string(),
        _ => request.api_compatibility,
    };
    if request.provider_kind.trim().is_empty() {
        request.provider_kind = match protocol {
            ProxyProtocol::AnthropicMessages => "anthropic".to_string(),
            ProxyProtocol::GeminiGenerateContent => "google-gemini".to_string(),
            _ => "openai".to_string(),
        };
    }

    Ok((protocol, request))
}

fn resolve_text_helper_protocol(
    endpoint: Option<&ResolvedEndpointPayload>,
    top_level_protocol: Option<&str>,
) -> Result<ProxyProtocol, ProxyError> {
    let explicit = endpoint_protocol_or_top_level(endpoint, top_level_protocol);
    let protocol = if let Some(raw) = explicit {
        ProxyProtocol::parse(&raw)?
    } else if let Some(provider) =
        endpoint.and_then(|item| non_empty_trimmed(item.provider.as_deref()))
    {
        match provider.to_ascii_lowercase().as_str() {
            "anthropic" | "anthropic-compatible" => ProxyProtocol::AnthropicMessages,
            "google" | "google-gemini" | "gemini" => ProxyProtocol::GeminiGenerateContent,
            "openai" | "openai-compatible" | "volcengine-ark" | "sensenova" => {
                ProxyProtocol::OpenaiChatCompletions
            }
            other => {
                return Err(ProxyError::bad_request_code(
                    "unsupported_text_protocol",
                    format!("Unsupported text helper provider \"{other}\"."),
                ))
            }
        }
    } else {
        ProxyProtocol::OpenaiChatCompletions
    };

    match protocol {
        ProxyProtocol::OpenaiChatCompletions
        | ProxyProtocol::OpenaiResponses
        | ProxyProtocol::AnthropicMessages
        | ProxyProtocol::GeminiGenerateContent => Ok(protocol),
        other => Err(ProxyError::bad_request_code(
            "unsupported_text_protocol",
            format!("Protocol \"{}\" does not support text generation helpers.", other.as_str()),
        )),
    }
}

pub fn normalize_prompt_polish_request(
    mut request: PromptPolishRequest,
) -> Result<(ProxyProtocol, PromptPolishRequest), ProxyError> {
    let protocol =
        resolve_text_helper_protocol(request.endpoint.as_ref(), request.protocol.as_deref())?;

    if let Some(endpoint) = &request.endpoint {
        if let Some(key) = non_empty_trimmed(endpoint.api_key.as_deref()) {
            request.api_key = Some(key);
        }
        if let Some(base_url) = non_empty_trimmed(endpoint.api_base_url.as_deref()) {
            request.api_base_url = Some(base_url);
        }
        if non_empty_trimmed(request.model_id.as_deref()).is_none() {
            if let Some(raw_model_id) = non_empty_trimmed(endpoint.raw_model_id.as_deref()) {
                request.model_id = Some(raw_model_id);
            }
        }
    }

    request.protocol = Some(protocol.as_str().to_string());
    Ok((protocol, request))
}

pub fn normalize_batch_plan_request(
    mut request: BatchPlanRequest,
) -> Result<(ProxyProtocol, BatchPlanRequest), ProxyError> {
    let protocol =
        resolve_text_helper_protocol(request.endpoint.as_ref(), request.protocol.as_deref())?;

    if let Some(endpoint) = &request.endpoint {
        if let Some(key) = non_empty_trimmed(endpoint.api_key.as_deref()) {
            request.api_key = Some(key);
        }
        if let Some(base_url) = non_empty_trimmed(endpoint.api_base_url.as_deref()) {
            request.api_base_url = Some(base_url);
        }
        if non_empty_trimmed(request.model_id.as_deref()).is_none() {
            if let Some(raw_model_id) = non_empty_trimmed(endpoint.raw_model_id.as_deref()) {
                request.model_id = Some(raw_model_id);
            }
        }
    }

    request.protocol = Some(protocol.as_str().to_string());
    Ok((protocol, request))
}

pub fn resolve_video_protocol(
    endpoint: &ProxyVideoEndpointPayload,
) -> Result<ProxyProtocol, ProxyError> {
    let protocol = ProxyProtocol::parse(&endpoint.protocol)?;
    match protocol {
        ProxyProtocol::DashscopeVideoGeneration | ProxyProtocol::OpenaiVideos => Ok(protocol),
        other => Err(ProxyError::bad_request_code(
            "unsupported_video_protocol",
            format!("Protocol \"{}\" does not support video generation.", other.as_str()),
        )),
    }
}

pub async fn dispatch_images(
    client: &reqwest::Client,
    request: ProxyImagesRequest,
) -> Result<ProxyImagesResponse, ProxyError> {
    let (protocol, normalized) = normalize_image_request(request)?;
    match protocol {
        ProxyProtocol::GeminiGenerateContent => match normalized.mode {
            ProxyImageMode::Generate => crate::proxy::gemini::generate(client, &normalized).await,
            ProxyImageMode::Edit => crate::proxy::gemini::edit(client, &normalized).await,
        },
        ProxyProtocol::OpenaiImages
        | ProxyProtocol::ArkImages
        | ProxyProtocol::SensenovaImages => {
            crate::proxy::openai::proxy_images_with_protocol(client, protocol, normalized).await
        }
        other => Err(ProxyError::bad_request_code(
            "unsupported_image_protocol",
            format!("Protocol \"{}\" does not support image generation or editing.", other.as_str()),
        )),
    }
}

pub async fn dispatch_images_streaming(
    client: &reqwest::Client,
    request: ProxyImagesRequest,
    channel: Channel<StreamingImageEventPayload>,
) -> Result<(), ProxyError> {
    let (protocol, normalized) = normalize_image_request(request)?;
    if protocol != ProxyProtocol::OpenaiImages {
        return Err(ProxyError::bad_request_code(
            "streaming_unsupported",
            format!(
                "Streaming image preview is only supported for protocol \"openai-images\" (got \"{}\").",
                protocol.as_str()
            ),
        ));
    }
    crate::proxy::openai_streaming::proxy_images_streaming(client, &normalized, channel).await
}

pub async fn dispatch_vision_text(
    client: &reqwest::Client,
    request: ProxyVisionTextRequest,
) -> Result<ProxyVisionTextResponse, ProxyError> {
    let (_, normalized) = normalize_vision_text_request(request)?;
    crate::proxy::vision_text::proxy_image_to_text(client, normalized).await
}

pub async fn dispatch_vision_text_streaming(
    client: &reqwest::Client,
    request: ProxyVisionTextRequest,
    channel: Channel<StreamingVisionTextEventPayload>,
) -> Result<(), ProxyError> {
    let (_, normalized) = normalize_vision_text_request(request)?;
    crate::proxy::vision_text::proxy_image_to_text_streaming(client, normalized, channel).await
}

pub async fn dispatch_prompt_polish(
    client: &reqwest::Client,
    request: PromptPolishRequest,
) -> Result<PromptPolishResponse, ProxyError> {
    let (_, normalized) = normalize_prompt_polish_request(request)?;
    crate::proxy::prompt_polish::prompt_polish(client, normalized).await
}

pub async fn dispatch_batch_plan(
    client: &reqwest::Client,
    request: BatchPlanRequest,
) -> Result<BatchPlanResponse, ProxyError> {
    let (_, normalized) = normalize_batch_plan_request(request)?;
    crate::proxy::batch_plan::batch_plan(client, normalized).await
}

pub async fn dispatch_video_create(
    state: &ProxyState,
    request: ProxyVideoCreateRequest,
) -> Result<ProxyVideoSubmitResponse, ProxyError> {
    resolve_video_protocol(&request.endpoint)?;
    crate::proxy::video::proxy_video_create(state, request).await
}

pub async fn dispatch_video_poll(
    state: &ProxyState,
    request: ProxyVideoPollRequest,
) -> Result<ProxyVideoPollResponse, ProxyError> {
    resolve_video_protocol(&request.endpoint)?;
    crate::proxy::video::proxy_video_poll(state, request).await
}

pub async fn dispatch_video_download(
    state: &ProxyState,
    request: ProxyVideoDownloadRequest,
) -> Result<ProxyVideoDownloadResponse, ProxyError> {
    resolve_video_protocol(&request.endpoint)?;
    crate::proxy::video::proxy_video_download(state, request).await
}

pub async fn dispatch_video_cancel(
    state: &ProxyState,
    request: ProxyVideoCancelRequest,
) -> Result<ProxyVideoCancelResponse, ProxyError> {
    resolve_video_protocol(&request.endpoint)?;
    crate::proxy::video::proxy_video_cancel(state, request).await
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{
        normalize_batch_plan_request, normalize_image_request, normalize_prompt_polish_request,
        normalize_vision_text_request, resolve_image_protocol, resolve_image_streaming_protocol,
        resolve_video_protocol, ProxyProtocol,
    };
    use crate::proxy::batch_plan::BatchPlanRequest;
    use crate::proxy::prompt_polish::PromptPolishRequest;
    use crate::proxy::types::{
        DesktopProxyConfig, ProxyImageMode, ProxyImagesRequest, ProxyProvider,
        ProxyVisionTextRequest, ResolvedEndpointPayload,
    };
    use crate::proxy::video::ProxyVideoEndpointPayload;

    fn base_image_request() -> ProxyImagesRequest {
        ProxyImagesRequest {
            mode: ProxyImageMode::Generate,
            model: "gpt-image-2".to_string(),
            prompt: "a blue whale".to_string(),
            n: 1,
            size: None,
            quality: None,
            complexity: None,
            output_format: None,
            output_compression: None,
            background: None,
            moderation: None,
            endpoint: None,
            protocol: None,
            provider: None,
            api_key: Some("legacy-key".to_string()),
            api_base_url: Some("https://legacy.example.com/v1".to_string()),
            provider_options: json!({}),
            edit_images: Vec::new(),
            edit_mask_file: None,
            enable_streaming: false,
            partial_images: None,
            proxy_config: DesktopProxyConfig::Disabled,
            debug_mode: false,
        }
    }

    #[test]
    fn parses_all_canonical_and_alias_protocols() {
        assert_eq!(
            ProxyProtocol::parse("openai-images").unwrap(),
            ProxyProtocol::OpenaiImages
        );
        assert_eq!(
            ProxyProtocol::parse("gemini-generate-content").unwrap(),
            ProxyProtocol::GeminiGenerateContent
        );
        assert_eq!(
            ProxyProtocol::parse("ark-images").unwrap(),
            ProxyProtocol::ArkImages
        );
        assert_eq!(
            ProxyProtocol::parse("ark-openai-compatible").unwrap(),
            ProxyProtocol::ArkImages
        );
        assert_eq!(
            ProxyProtocol::parse("sensenova-images").unwrap(),
            ProxyProtocol::SensenovaImages
        );
        assert_eq!(
            ProxyProtocol::parse("openai-responses").unwrap(),
            ProxyProtocol::OpenaiResponses
        );
        assert_eq!(
            ProxyProtocol::parse("openai-chat-completions").unwrap(),
            ProxyProtocol::OpenaiChatCompletions
        );
        assert_eq!(
            ProxyProtocol::parse("anthropic-messages").unwrap(),
            ProxyProtocol::AnthropicMessages
        );
        assert_eq!(
            ProxyProtocol::parse("anthropic-compatible-messages").unwrap(),
            ProxyProtocol::AnthropicMessages
        );
        assert_eq!(
            ProxyProtocol::parse("dashscope-video-generation").unwrap(),
            ProxyProtocol::DashscopeVideoGeneration
        );
        assert_eq!(
            ProxyProtocol::parse("openai-videos").unwrap(),
            ProxyProtocol::OpenaiVideos
        );

        let err = ProxyProtocol::parse("mystery-protocol").unwrap_err();
        assert_eq!(err.code(), Some("unsupported_protocol"));
    }

    #[test]
    fn endpoint_takes_precedence_over_legacy_top_level_image_fields() {
        let mut req = base_image_request();
        req.provider = Some(ProxyProvider::Openai);
        req.protocol = Some("openai-images".to_string());
        req.model = String::new();
        req.endpoint = Some(ResolvedEndpointPayload {
            provider: Some("google-gemini".to_string()),
            protocol: Some("gemini-generate-content".to_string()),
            api_base_url: Some("https://generativelanguage.googleapis.com/v1beta".to_string()),
            api_key: Some("endpoint-gemini-key".to_string()),
            raw_model_id: Some("gemini-3.1-flash-image-preview".to_string()),
            ..Default::default()
        });

        let (protocol, normalized) = normalize_image_request(req).unwrap();
        assert_eq!(protocol, ProxyProtocol::GeminiGenerateContent);
        assert_eq!(normalized.provider, Some(ProxyProvider::Google));
        assert_eq!(normalized.api_key.as_deref(), Some("endpoint-gemini-key"));
        assert_eq!(
            normalized.api_base_url.as_deref(),
            Some("https://generativelanguage.googleapis.com/v1beta")
        );
        assert_eq!(normalized.model, "gemini-3.1-flash-image-preview");
    }

    #[test]
    fn falls_back_cleanly_to_legacy_provider_when_endpoint_is_omitted() {
        let mut req = base_image_request();
        req.provider = Some(ProxyProvider::Seedream);
        assert_eq!(resolve_image_protocol(&req).unwrap(), ProxyProtocol::ArkImages);

        req.provider = Some(ProxyProvider::Sensenova);
        assert_eq!(
            resolve_image_protocol(&req).unwrap(),
            ProxyProtocol::SensenovaImages
        );

        req.provider = None;
        let err = resolve_image_protocol(&req).unwrap_err();
        assert_eq!(err.code(), Some("missing_protocol"));
    }

    #[test]
    fn rejects_non_image_or_unknown_protocols_on_image_and_streaming_routes() {
        let mut req = base_image_request();
        req.protocol = Some("dashscope-video-generation".to_string());
        assert_eq!(
            resolve_image_protocol(&req).unwrap_err().code(),
            Some("unsupported_image_protocol")
        );

        req.protocol = Some("unknown-v99".to_string());
        assert_eq!(
            resolve_image_protocol(&req).unwrap_err().code(),
            Some("unsupported_protocol")
        );

        req.protocol = Some("gemini-generate-content".to_string());
        assert_eq!(
            resolve_image_streaming_protocol(&req).unwrap_err().code(),
            Some("streaming_unsupported")
        );

        req.protocol = Some("openai-images".to_string());
        assert_eq!(
            resolve_image_streaming_protocol(&req).unwrap(),
            ProxyProtocol::OpenaiImages
        );
    }

    #[test]
    fn normalizes_vision_text_prompt_polish_and_batch_plan_from_endpoint() {
        let vt_req = ProxyVisionTextRequest {
            endpoint: Some(ResolvedEndpointPayload {
                endpoint_id: Some("ep-claude".to_string()),
                provider: Some("anthropic".to_string()),
                protocol: Some("anthropic-messages".to_string()),
                api_base_url: Some("https://api.anthropic.com/v1".to_string()),
                api_key: Some("sk-ant-test".to_string()),
                raw_model_id: Some("claude-sonnet-5-6".to_string()),
                ..Default::default()
            }),
            protocol: None,
            provider_kind: String::new(),
            provider_protocol: None,
            provider_instance_id: String::new(),
            model: String::new(),
            prompt: "describe".to_string(),
            system_prompt: String::new(),
            task_type: "image_description".to_string(),
            detail: "auto".to_string(),
            response_format: "text".to_string(),
            streaming_enabled: false,
            structured_output_enabled: false,
            max_output_tokens: 1024,
            api_compatibility: String::new(),
            api_key: None,
            api_base_url: None,
            images: Vec::new(),
            proxy_config: DesktopProxyConfig::Disabled,
            debug_mode: false,
        };
        let (vt_proto, vt_norm) = normalize_vision_text_request(vt_req).unwrap();
        assert_eq!(vt_proto, ProxyProtocol::AnthropicMessages);
        assert_eq!(vt_norm.api_key.as_deref(), Some("sk-ant-test"));
        assert_eq!(vt_norm.api_compatibility, "anthropic-messages");
        assert_eq!(vt_norm.model, "claude-sonnet-5-6");
        assert_eq!(vt_norm.provider_instance_id, "ep-claude");

        let polish_req = PromptPolishRequest {
            endpoint: Some(ResolvedEndpointPayload {
                provider: Some("anthropic".to_string()),
                protocol: Some("anthropic-messages".to_string()),
                api_base_url: Some("https://api.anthropic.com/v1".to_string()),
                api_key: Some("sk-ant-polish".to_string()),
                raw_model_id: Some("claude-sonnet-5-6".to_string()),
                ..Default::default()
            }),
            prompt: "cat".to_string(),
            api_key: Some("old-key".to_string()),
            api_base_url: None,
            model_id: None,
            protocol: None,
            system_prompt: None,
            thinking_enabled: None,
            thinking_effort: None,
            thinking_effort_format: None,
            proxy_config: DesktopProxyConfig::Disabled,
            debug_mode: false,
        };
        let (polish_proto, polish_norm) = normalize_prompt_polish_request(polish_req).unwrap();
        assert_eq!(polish_proto, ProxyProtocol::AnthropicMessages);
        assert_eq!(polish_norm.api_key.as_deref(), Some("sk-ant-polish"));
        assert_eq!(polish_norm.model_id.as_deref(), Some("claude-sonnet-5-6"));

        let batch_req = BatchPlanRequest {
            endpoint: Some(ResolvedEndpointPayload {
                protocol: Some("openai-images".to_string()),
                ..Default::default()
            }),
            prompt: "plan 3 shots".to_string(),
            api_key: Some("k".to_string()),
            api_base_url: None,
            model_id: Some("m".to_string()),
            protocol: None,
            system_prompt: None,
            thinking_enabled: None,
            thinking_effort: None,
            thinking_effort_format: None,
            proxy_config: DesktopProxyConfig::Disabled,
            debug_mode: false,
        };
        assert_eq!(
            normalize_batch_plan_request(batch_req).unwrap_err().code(),
            Some("unsupported_text_protocol")
        );
    }

    #[test]
    fn routes_video_protocols_and_rejects_non_video_protocols() {
        let dash = ProxyVideoEndpointPayload {
            id: "v1".to_string(),
            provider: "aliyun".to_string(),
            protocol: "dashscope-video-generation".to_string(),
            api_base_url: None,
            api_key: None,
        };
        assert_eq!(
            resolve_video_protocol(&dash).unwrap(),
            ProxyProtocol::DashscopeVideoGeneration
        );

        let openai_vid = ProxyVideoEndpointPayload {
            id: "v2".to_string(),
            provider: "openai-compatible".to_string(),
            protocol: "openai-videos".to_string(),
            api_base_url: None,
            api_key: None,
        };
        assert_eq!(
            resolve_video_protocol(&openai_vid).unwrap(),
            ProxyProtocol::OpenaiVideos
        );

        let bad_vid = ProxyVideoEndpointPayload {
            id: "v3".to_string(),
            provider: "openai".to_string(),
            protocol: "openai-images".to_string(),
            api_base_url: None,
            api_key: None,
        };
        assert_eq!(
            resolve_video_protocol(&bad_vid).unwrap_err().code(),
            Some("unsupported_video_protocol")
        );
    }

    #[test]
    fn routes_gemini_native_vision_text_and_prompt_polish() {
        let vt_req = ProxyVisionTextRequest {
            endpoint: Some(ResolvedEndpointPayload {
                provider: Some("google-gemini".to_string()),
                protocol: Some("gemini-generate-content".to_string()),
                api_key: Some("AIza-test".to_string()),
                raw_model_id: Some("gemini-4-neon".to_string()),
                ..Default::default()
            }),
            protocol: None,
            provider_kind: String::new(),
            provider_protocol: None,
            provider_instance_id: String::new(),
            model: String::new(),
            prompt: "describe".to_string(),
            system_prompt: String::new(),
            task_type: "image_description".to_string(),
            detail: "auto".to_string(),
            response_format: "text".to_string(),
            streaming_enabled: false,
            structured_output_enabled: false,
            max_output_tokens: 2048,
            api_compatibility: String::new(),
            api_key: None,
            api_base_url: None,
            images: Vec::new(),
            proxy_config: DesktopProxyConfig::Disabled,
            debug_mode: false,
        };
        let (vt_proto, vt_norm) = normalize_vision_text_request(vt_req).unwrap();
        assert_eq!(vt_proto, ProxyProtocol::GeminiGenerateContent);
        assert_eq!(vt_norm.api_compatibility, "gemini-generate-content");
        assert_eq!(vt_norm.model, "gemini-4-neon");

        let polish_req = PromptPolishRequest {
            endpoint: Some(ResolvedEndpointPayload {
                provider: Some("google-gemini".to_string()),
                protocol: Some("gemini-generate-content".to_string()),
                api_key: Some("AIza-test".to_string()),
                raw_model_id: Some("gemini-4-neon".to_string()),
                ..Default::default()
            }),
            prompt: "sunrise".to_string(),
            api_key: None,
            api_base_url: None,
            model_id: None,
            protocol: None,
            system_prompt: None,
            thinking_enabled: Some(true),
            thinking_effort: Some("high".to_string()),
            thinking_effort_format: None,
            proxy_config: DesktopProxyConfig::Disabled,
            debug_mode: false,
        };
        let (polish_proto, polish_norm) = normalize_prompt_polish_request(polish_req).unwrap();
        assert_eq!(polish_proto, ProxyProtocol::GeminiGenerateContent);
        assert_eq!(polish_norm.model_id.as_deref(), Some("gemini-4-neon"));
    }
}
