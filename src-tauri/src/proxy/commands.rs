#[cfg(test)]
use std::path::Path;

use tauri::ipc::Channel;
use tauri::Manager;
use tauri::State;
use tokio::fs;

use crate::proxy::batch_plan::{BatchPlanRequest, BatchPlanResponse};
use crate::proxy::dispatch;
use crate::proxy::error::ProxyError;
use crate::proxy::local_image::{
    delete_safe_image_in_dir, get_authorized_storage_dir, image_base_dir,
    resolve_existing_image_path, resolve_storage_base_dir, set_authorized_storage_dir,
    validate_image_filename, write_safe_image_bytes_in_dir, MAX_SAVE_IMAGE_BYTES,
};
use crate::proxy::prompt_polish::{PromptPolishRequest, PromptPolishResponse};
use crate::proxy::remote_image::fetch_remote_image_with_proxy_check;
use crate::proxy::s3::{S3GetResponse, S3HeadResponse};
use crate::proxy::types::{
    DesktopProxyConfig, ProxyImagesRequest, ProxyImagesResponse, ProxyProviderModelsRequest,
    ProxyProviderModelsResponse, ProxyVisionTextRequest, ProxyVisionTextResponse,
};
use crate::proxy::ProxyState;

fn log_image_debug(request: &ProxyImagesRequest, command: &str) {
    if request.debug_mode {
        let protocol = request
            .endpoint
            .as_ref()
            .and_then(|e| e.protocol.as_deref())
            .or(request.protocol.as_deref())
            .unwrap_or("legacy");
        log::info!(
            target: "desktop_proxy",
            "{command}: protocol={protocol} provider={:?} mode={:?} streaming={} proxyMode={}",
            request.provider,
            request.mode,
            request.enable_streaming,
            request.proxy_config.mode()
        );
    }
}

fn log_prompt_debug(request: &PromptPolishRequest) {
    if request.debug_mode {
        log::info!(
            target: "desktop_proxy",
            "proxy_prompt_polish: model={} proxyMode={}",
            request.model_id.as_deref().unwrap_or("default"),
            request.proxy_config.mode()
        );
    }
}

fn log_batch_plan_debug(request: &BatchPlanRequest) {
    if request.debug_mode {
        log::info!(
            target: "desktop_proxy",
            "proxy_batch_plan: model={} proxyMode={}",
            request.model_id.as_deref().unwrap_or("default"),
            request.proxy_config.mode()
        );
    }
}

#[tauri::command]
pub async fn proxy_images(
    request: ProxyImagesRequest,
    state: State<'_, ProxyState>,
) -> Result<ProxyImagesResponse, ProxyError> {
    log_image_debug(&request, "proxy_images");
    let client = state.client_for_config(&request.proxy_config)?;
    dispatch::dispatch_images(&client, request).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamingImageEventPayload {
    pub event_type: String,
    pub data: serde_json::Value,
}

#[tauri::command]
pub async fn proxy_images_streaming(
    request: ProxyImagesRequest,
    channel: Channel<StreamingImageEventPayload>,
    state: State<'_, ProxyState>,
) -> Result<(), ProxyError> {
    log_image_debug(&request, "proxy_images_streaming");
    let client = state.client_for_config(&request.proxy_config)?;
    dispatch::dispatch_images_streaming(&client, request, channel).await
}

#[tauri::command]
pub async fn proxy_prompt_polish(
    request: PromptPolishRequest,
    state: State<'_, ProxyState>,
) -> Result<PromptPolishResponse, ProxyError> {
    log_prompt_debug(&request);
    let client = state.client_for_config(&request.proxy_config)?;
    dispatch::dispatch_prompt_polish(&client, request).await
}

#[tauri::command]
pub async fn proxy_batch_plan(
    request: BatchPlanRequest,
    state: State<'_, ProxyState>,
) -> Result<BatchPlanResponse, ProxyError> {
    log_batch_plan_debug(&request);
    let client = state.client_for_config(&request.proxy_config)?;
    dispatch::dispatch_batch_plan(&client, request).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamingVisionTextEventPayload {
    pub event_type: String,
    pub data: serde_json::Value,
}

fn log_vision_text_debug(request: &ProxyVisionTextRequest, command: &str) {
    if request.debug_mode {
        log::info!(
            target: "desktop_proxy",
            "{command}: providerKind={} model={} stream={} proxyMode={}",
            request.provider_kind,
            request.model,
            request.streaming_enabled,
            request.proxy_config.mode()
        );
    }
}

#[tauri::command]
pub async fn proxy_image_to_text(
    request: ProxyVisionTextRequest,
    state: State<'_, ProxyState>,
) -> Result<ProxyVisionTextResponse, ProxyError> {
    log_vision_text_debug(&request, "proxy_image_to_text");
    let client = state.client_for_config(&request.proxy_config)?;
    dispatch::dispatch_vision_text(&client, request).await
}

#[tauri::command]
pub async fn proxy_image_to_text_streaming(
    request: ProxyVisionTextRequest,
    channel: Channel<StreamingVisionTextEventPayload>,
    state: State<'_, ProxyState>,
) -> Result<(), ProxyError> {
    log_vision_text_debug(&request, "proxy_image_to_text_streaming");
    let client = state.client_for_config(&request.proxy_config)?;
    dispatch::dispatch_vision_text_streaming(&client, request, channel).await
}

#[tauri::command]
pub async fn proxy_provider_models(
    request: ProxyProviderModelsRequest,
    state: State<'_, ProxyState>,
) -> Result<ProxyProviderModelsResponse, ProxyError> {
    if request.debug_mode {
        log::info!(
            target: "desktop_proxy",
            "proxy_provider_models: endpoint={} provider={} protocol={} proxyMode={}",
            request.endpoint.id,
            request.endpoint.provider,
            request.endpoint.protocol,
            request.proxy_config.mode()
        );
    }
    let client = state.client_for_config(&request.proxy_config)?;
    crate::proxy::provider_models::proxy_provider_models(&client, request).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteImageResponse {
    pub bytes: Vec<u8>,
    pub content_type: String,
}

#[tauri::command]
pub fn get_default_image_storage_dir(app: tauri::AppHandle) -> Result<String, ProxyError> {
    Ok(image_base_dir(&app)?.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_authorized_image_storage_dir(
    app: tauri::AppHandle,
) -> Result<Option<String>, ProxyError> {
    Ok(get_authorized_storage_dir(&app)?
        .map(|dir| dir.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn set_authorized_image_storage_dir(
    path: Option<String>,
    app: tauri::AppHandle,
) -> Result<Option<String>, ProxyError> {
    Ok(set_authorized_storage_dir(&app, path.as_deref())?
        .map(|dir| dir.to_string_lossy().to_string()))
}

#[tauri::command]
pub async fn proxy_remote_image(
    url: String,
    proxy_config: Option<DesktopProxyConfig>,
) -> Result<Vec<u8>, ProxyError> {
    let proxy_url = proxy_config.unwrap_or_default().normalized_url()?;
    let image_data = fetch_remote_image_with_proxy_check(&url, proxy_url.as_deref()).await?;
    Ok(image_data.bytes)
}

#[tauri::command]
pub async fn proxy_remote_image_with_type(
    url: String,
    proxy_config: Option<DesktopProxyConfig>,
) -> Result<RemoteImageResponse, ProxyError> {
    let proxy_url = proxy_config.unwrap_or_default().normalized_url()?;
    let image_data = fetch_remote_image_with_proxy_check(&url, proxy_url.as_deref()).await?;
    Ok(RemoteImageResponse {
        bytes: image_data.bytes,
        content_type: image_data.content_type,
    })
}

#[tauri::command]
pub async fn proxy_s3_head(
    url: String,
    proxy_config: Option<DesktopProxyConfig>,
    state: State<'_, ProxyState>,
) -> Result<S3HeadResponse, ProxyError> {
    crate::proxy::s3::head(&state, url, proxy_config.unwrap_or_default()).await
}

#[tauri::command]
pub async fn proxy_s3_get(
    url: String,
    proxy_config: Option<DesktopProxyConfig>,
    state: State<'_, ProxyState>,
) -> Result<S3GetResponse, ProxyError> {
    crate::proxy::s3::get(&state, url, proxy_config.unwrap_or_default()).await
}

#[tauri::command]
pub async fn proxy_s3_put(
    url: String,
    bytes: Vec<u8>,
    content_type: String,
    sha256: Option<String>,
    proxy_config: Option<DesktopProxyConfig>,
    state: State<'_, ProxyState>,
) -> Result<(), ProxyError> {
    crate::proxy::s3::put(
        &state,
        url,
        bytes,
        content_type,
        sha256,
        proxy_config.unwrap_or_default(),
    )
    .await
}

#[tauri::command]
pub async fn proxy_s3_delete(
    url: String,
    proxy_config: Option<DesktopProxyConfig>,
    state: State<'_, ProxyState>,
) -> Result<(), ProxyError> {
    crate::proxy::s3::delete(&state, url, proxy_config.unwrap_or_default()).await
}

#[tauri::command]
pub async fn serve_local_image(
    filename: String,
    custom_storage_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<Vec<u8>, ProxyError> {
    let image_path = resolve_existing_image_path(&app, &filename, custom_storage_path.as_deref())?;

    fs::read(&image_path)
        .await
        .map_err(|e| ProxyError::network(format!("Failed to read image: {e}")))
}

#[tauri::command]
pub async fn delete_local_images(
    filenames: Vec<String>,
    custom_storage_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<Vec<ImageDeletionResult>, ProxyError> {
    let base_dir = resolve_storage_base_dir(&app, custom_storage_path.as_deref())?;
    let mut results = Vec::new();

    for filename in filenames {
        if filename.is_empty() {
            results.push(ImageDeletionResult {
                filename,
                success: false,
                error: Some("Empty filename.".to_string()),
            });
            continue;
        }

        if let Err(e) = validate_image_filename(&filename) {
            results.push(ImageDeletionResult {
                filename: filename.clone(),
                success: false,
                error: Some(e.to_string()),
            });
            continue;
        }

        match delete_safe_image_in_dir(&base_dir, &filename) {
            Ok(()) => {
                results.push(ImageDeletionResult {
                    filename: filename.clone(),
                    success: true,
                    error: None,
                });
            }
            Err(e) => {
                results.push(ImageDeletionResult {
                    filename: filename.clone(),
                    success: false,
                    error: Some(e.to_string()),
                });
            }
        }
    }

    Ok(results)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageDeletionResult {
    pub filename: String,
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn save_local_image(
    filename: String,
    bytes: Vec<u8>,
    custom_storage_path: Option<String>,
    app: tauri::AppHandle,
) -> Result<SaveToDownloadsResult, ProxyError> {
    validate_image_filename(&filename)?;
    let base_dir = resolve_storage_base_dir(&app, custom_storage_path.as_deref())?;
    let (file_path, final_filename) =
        write_safe_image_bytes_in_dir(&base_dir, &filename, &bytes, MAX_SAVE_IMAGE_BYTES)?;

    Ok(SaveToDownloadsResult {
        path: file_path.to_string_lossy().to_string(),
        filename: final_filename,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveToDownloadsResult {
    pub path: String,
    pub filename: String,
}

#[cfg(test)]
fn collision_safe_filename(base_dir: &Path, filename: &str) -> String {
    let target = base_dir.join(filename);
    if !target.exists() {
        return filename.to_string();
    }

    let stem = Path::new(filename)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let extension = Path::new(filename)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    let mut counter = 1u32;
    loop {
        let candidate = format!("{stem}-{counter}{extension}");
        if !base_dir.join(&candidate).exists() {
            return candidate;
        }
        counter = counter.saturating_add(1);
    }
}

#[tauri::command]
pub async fn save_image_to_downloads(
    filename: String,
    bytes: Vec<u8>,
    app: tauri::AppHandle,
) -> Result<SaveToDownloadsResult, ProxyError> {
    validate_image_filename(&filename)?;

    let download_dir = app
        .path()
        .download_dir()
        .map_err(|e| ProxyError::network(format!("无法获取下载目录: {e}")))?;

    let (file_path, final_filename) =
        write_safe_image_bytes_in_dir(&download_dir, &filename, &bytes, MAX_SAVE_IMAGE_BYTES)?;

    Ok(SaveToDownloadsResult {
        path: file_path.to_string_lossy().to_string(),
        filename: final_filename,
    })
}

#[tauri::command]
pub async fn proxy_video_create(
    request: crate::proxy::video::ProxyVideoCreateRequest,
    state: State<'_, ProxyState>,
) -> Result<crate::proxy::video::ProxyVideoSubmitResponse, ProxyError> {
    dispatch::dispatch_video_create(&state, request).await
}

#[tauri::command]
pub async fn proxy_video_poll(
    request: crate::proxy::video::ProxyVideoPollRequest,
    state: State<'_, ProxyState>,
) -> Result<crate::proxy::video::ProxyVideoPollResponse, ProxyError> {
    dispatch::dispatch_video_poll(&state, request).await
}

#[tauri::command]
pub async fn proxy_video_download(
    request: crate::proxy::video::ProxyVideoDownloadRequest,
    state: State<'_, ProxyState>,
) -> Result<crate::proxy::video::ProxyVideoDownloadResponse, ProxyError> {
    dispatch::dispatch_video_download(&state, request).await
}

#[tauri::command]
pub async fn proxy_video_cancel(
    request: crate::proxy::video::ProxyVideoCancelRequest,
    state: State<'_, ProxyState>,
) -> Result<crate::proxy::video::ProxyVideoCancelResponse, ProxyError> {
    dispatch::dispatch_video_cancel(&state, request).await
}

#[cfg(test)]
mod tests {
    use super::collision_safe_filename;
    use crate::proxy::types::normalize_proxy_url;
    use tempfile::TempDir;

    #[test]
    fn test_validate_proxy_url_http() {
        assert!(normalize_proxy_url("http://127.0.0.1:7890").is_ok());
    }

    #[test]
    fn test_validate_proxy_url_https() {
        assert!(normalize_proxy_url("https://proxy.example.com:8080").is_ok());
    }

    #[test]
    fn test_validate_proxy_url_socks5() {
        assert!(normalize_proxy_url("socks5://127.0.0.1:1080").is_ok());
    }

    #[test]
    fn test_validate_proxy_url_socks5h() {
        assert!(normalize_proxy_url("socks5h://127.0.0.1:1080").is_ok());
    }

    #[test]
    fn test_validate_proxy_url_invalid_scheme() {
        assert!(normalize_proxy_url("ftp://proxy.example.com").is_err());
        assert!(normalize_proxy_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn test_validate_proxy_url_naked_host_port() {
        assert!(normalize_proxy_url("127.0.0.1:7890").is_ok());
    }

    #[test]
    fn test_collision_safe_filename_no_collision() {
        let temp_dir = TempDir::new().unwrap();
        let result = collision_safe_filename(temp_dir.path(), "image.png");
        assert_eq!(result, "image.png");
    }

    #[test]
    fn test_collision_safe_filename_with_collision() {
        let temp_dir = TempDir::new().unwrap();
        let original_path = temp_dir.path().join("image.png");
        std::fs::write(&original_path, b"test").unwrap();

        let result = collision_safe_filename(temp_dir.path(), "image.png");
        assert_eq!(result, "image-1.png");
    }

    #[test]
    fn test_collision_safe_filename_multiple_collisions() {
        let temp_dir = TempDir::new().unwrap();
        std::fs::write(temp_dir.path().join("image.png"), b"a").unwrap();
        std::fs::write(temp_dir.path().join("image-1.png"), b"b").unwrap();
        std::fs::write(temp_dir.path().join("image-2.png"), b"c").unwrap();

        let result = collision_safe_filename(temp_dir.path(), "image.png");
        assert_eq!(result, "image-3.png");
    }

    #[test]
    fn test_collision_safe_filename_no_extension() {
        let temp_dir = TempDir::new().unwrap();
        std::fs::write(temp_dir.path().join("myfile"), b"test").unwrap();

        let result = collision_safe_filename(temp_dir.path(), "myfile");
        assert_eq!(result, "myfile-1");
    }
}
