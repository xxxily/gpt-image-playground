use std::collections::HashMap;
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{CONTENT_LENGTH, CONTENT_TYPE};
use url::Url;

use crate::proxy::error::ProxyError;
use crate::proxy::security::{resolve_and_validate_url_target, ResolvedPublicTarget};
use crate::proxy::types::DesktopProxyConfig;
use crate::proxy::ProxyState;

const MAX_S3_UPLOAD_BYTES: usize = 100 * 1024 * 1024;
const MAX_S3_DOWNLOAD_BYTES: usize = 100 * 1024 * 1024;

async fn validate_presigned_url(url: &str) -> Result<(Url, ResolvedPublicTarget), ProxyError> {
    let parsed =
        Url::parse(url).map_err(|_| ProxyError::bad_request("S3 签名 URL 格式无效。"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(ProxyError::bad_request("S3 签名 URL 仅支持 HTTP/HTTPS。")),
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(ProxyError::security("S3 签名 URL 不允许包含认证信息。"));
    }
    let target = resolve_and_validate_url_target(&parsed).await?;
    Ok((parsed, target))
}

fn client_for_s3_request(
    state: &ProxyState,
    proxy_config: &DesktopProxyConfig,
    target: &ResolvedPublicTarget,
) -> Result<reqwest::Client, ProxyError> {
    if proxy_config.normalized_url()?.is_some() {
        return state.client_for_config(proxy_config);
    }

    if target.is_ip_literal || target.addrs.is_empty() {
        return Ok(state.client.clone());
    }

    let mut builder = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::none());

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

    builder
        .build()
        .map_err(|e| ProxyError::network(format!("无法创建 S3 安全请求客户端：{e}")))
}

async fn read_response_bytes_bounded(
    response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, ProxyError> {
    if let Some(content_length) = response.content_length() {
        if content_length > max_bytes as u64 {
            return Err(ProxyError::bad_request("S3 下载文件过大，最大支持 100MB。"));
        }
    }

    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| ProxyError::network(format!("读取 S3 响应失败：{e}")))?;
        if bytes.len().saturating_add(chunk.len()) > max_bytes {
            return Err(ProxyError::bad_request("S3 下载文件过大，最大支持 100MB。"));
        }
        bytes.extend_from_slice(&chunk);
    }

    Ok(bytes)
}

fn metadata_from_headers(headers: &reqwest::header::HeaderMap) -> HashMap<String, String> {
    let mut metadata = HashMap::new();
    for (name, value) in headers {
        let key = name.as_str().to_ascii_lowercase();
        if !key.starts_with("x-amz-meta-") {
            continue;
        }
        if let Ok(text) = value.to_str() {
            metadata.insert(
                key.trim_start_matches("x-amz-meta-").to_string(),
                text.to_string(),
            );
        }
    }
    metadata
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct S3HeadResponse {
    pub content_length: Option<u64>,
    pub metadata: HashMap<String, String>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct S3GetResponse {
    pub bytes: Vec<u8>,
    pub content_type: String,
}

pub async fn head(
    state: &ProxyState,
    url: String,
    proxy_config: DesktopProxyConfig,
) -> Result<S3HeadResponse, ProxyError> {
    let (parsed, target) = validate_presigned_url(&url).await?;
    let client = client_for_s3_request(state, &proxy_config, &target)?;
    let response = client
        .head(parsed.as_str())
        .send()
        .await
        .map_err(|e| ProxyError::network(format!("S3 HEAD 请求失败：{e}")))?;

    if !response.status().is_success() {
        return Err(ProxyError::provider(
            format!("S3 HEAD 请求失败：HTTP {}", response.status().as_u16()),
            Some(response.status().as_u16()),
        ));
    }

    let content_length = response
        .headers()
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());

    Ok(S3HeadResponse {
        content_length,
        metadata: metadata_from_headers(response.headers()),
    })
}

pub async fn get(
    state: &ProxyState,
    url: String,
    proxy_config: DesktopProxyConfig,
) -> Result<S3GetResponse, ProxyError> {
    let (parsed, target) = validate_presigned_url(&url).await?;
    let client = client_for_s3_request(state, &proxy_config, &target)?;
    let response = client
        .get(parsed.as_str())
        .send()
        .await
        .map_err(|e| ProxyError::network(format!("S3 GET 请求失败：{e}")))?;

    if !response.status().is_success() {
        return Err(ProxyError::provider(
            format!("S3 GET 请求失败：HTTP {}", response.status().as_u16()),
            Some(response.status().as_u16()),
        ));
    }

    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let bytes = read_response_bytes_bounded(response, MAX_S3_DOWNLOAD_BYTES).await?;

    Ok(S3GetResponse {
        bytes,
        content_type,
    })
}

pub async fn put(
    state: &ProxyState,
    url: String,
    bytes: Vec<u8>,
    content_type: String,
    sha256: Option<String>,
    proxy_config: DesktopProxyConfig,
) -> Result<(), ProxyError> {
    let (parsed, target) = validate_presigned_url(&url).await?;
    if bytes.len() > MAX_S3_UPLOAD_BYTES {
        return Err(ProxyError::bad_request("S3 上传文件过大，最大支持 100MB。"));
    }

    let client = client_for_s3_request(state, &proxy_config, &target)?;
    let mut request = client.put(parsed.as_str()).header(
        CONTENT_TYPE,
        if content_type.trim().is_empty() {
            "application/octet-stream"
        } else {
            content_type.trim()
        },
    );
    if let Some(hash) = sha256.filter(|value| !value.trim().is_empty()) {
        request = request.header("x-amz-meta-sha256", hash);
    }

    let response = request
        .body(bytes)
        .send()
        .await
        .map_err(|e| ProxyError::network(format!("S3 PUT 请求失败：{e}")))?;

    if !response.status().is_success() {
        return Err(ProxyError::provider(
            format!("S3 PUT 请求失败：HTTP {}", response.status().as_u16()),
            Some(response.status().as_u16()),
        ));
    }

    Ok(())
}

pub async fn delete(
    state: &ProxyState,
    url: String,
    proxy_config: DesktopProxyConfig,
) -> Result<(), ProxyError> {
    let (parsed, target) = validate_presigned_url(&url).await?;
    let client = client_for_s3_request(state, &proxy_config, &target)?;
    let response = client
        .delete(parsed.as_str())
        .send()
        .await
        .map_err(|e| ProxyError::network(format!("S3 DELETE 请求失败：{e}")))?;

    if !response.status().is_success() && response.status().as_u16() != 404 {
        return Err(ProxyError::provider(
            format!("S3 DELETE 请求失败：HTTP {}", response.status().as_u16()),
            Some(response.status().as_u16()),
        ));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::{read_response_bytes_bounded, validate_presigned_url};
    use crate::proxy::error::ProxyError;

    #[tokio::test]
    async fn validate_presigned_url_rejects_ssrf_targets() {
        let unsafe_urls = [
            "http://127.0.0.1:9000/bucket/key",
            "http://localhost:9000/bucket/key",
            "http://169.254.169.254/latest/meta-data/",
            "http://10.0.0.5:9000/bucket/key",
            "http://[::1]:9000/bucket/key",
            "http://[64:ff9b::7f00:1]/bucket/key",
            "http://[fe80::1]/bucket/key",
            "https://user:pass@1.1.1.1/bucket/key",
            "file:///etc/passwd",
        ];

        for raw in unsafe_urls {
            assert!(
                validate_presigned_url(raw).await.is_err(),
                "expected S3 presigned URL to be rejected: {raw}"
            );
        }
    }

    #[tokio::test]
    async fn validate_presigned_url_allows_public_ip_presigned_url() {
        let (parsed, target) = validate_presigned_url("https://1.1.1.1/bucket/object?X-Amz-Signature=abc")
            .await
            .unwrap();
        assert_eq!(parsed.scheme(), "https");
        assert!(target.is_ip_literal);
    }

    #[tokio::test]
    async fn read_response_bytes_bounded_rejects_oversized_stream() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut req_buf = [0u8; 512];
                let _ = socket.read(&mut req_buf).await;
                let resp = "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n14\r\n01234567890123456789\r\n0\r\n\r\n";
                let _ = socket.write_all(resp.as_bytes()).await;
                let _ = socket.shutdown().await;
            }
        });

        let response = reqwest::Client::builder()
            .no_proxy()
            .build()
            .unwrap()
            .get(format!("http://{addr}/blob"))
            .send()
            .await
            .unwrap();

        let err = read_response_bytes_bounded(response, 10)
            .await
            .unwrap_err();
        assert!(matches!(err, ProxyError::BadRequest { .. }));
    }

    #[tokio::test]
    async fn read_response_bytes_bounded_allows_payload_within_limit() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut req_buf = [0u8; 512];
                let _ = socket.read(&mut req_buf).await;
                let resp = "HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello";
                let _ = socket.write_all(resp.as_bytes()).await;
                let _ = socket.shutdown().await;
            }
        });

        let response = reqwest::Client::builder()
            .no_proxy()
            .build()
            .unwrap()
            .get(format!("http://{addr}/blob"))
            .send()
            .await
            .unwrap();

        let bytes = read_response_bytes_bounded(response, 10).await.unwrap();
        assert_eq!(bytes, b"hello");
    }
}
