use std::future::Future;
use std::net::IpAddr;
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::redirect::Policy;
use url::Url;

use crate::proxy::error::ProxyError;
use crate::proxy::security::{
    is_blocked_hostname, is_unsafe_ip, normalize_hostname, resolve_and_validate_url_target,
    ResolvedPublicTarget,
};

const MAX_IMAGE_BYTES: usize = 30 * 1024 * 1024;
const MAX_REDIRECTS: u8 = 5;

pub struct RemoteImageData {
    pub bytes: Vec<u8>,
    pub content_type: String,
}

pub async fn fetch_remote_image_with_proxy_check(
    url_str: &str,
    proxy_url: Option<&str>,
) -> Result<RemoteImageData, ProxyError> {
    let initial_url = validate_image_url(url_str)?;
    fetch_remote_image_inner(
        initial_url,
        proxy_url,
        validate_image_url,
        |hop_url| async move { resolve_and_validate_url_target(&hop_url).await },
    )
    .await
}

async fn fetch_remote_image_inner<V, R, Fut>(
    initial_url: Url,
    proxy_url: Option<&str>,
    validate_hop_url: V,
    resolve_hop: R,
) -> Result<RemoteImageData, ProxyError>
where
    V: Fn(&str) -> Result<Url, ProxyError>,
    R: Fn(Url) -> Fut,
    Fut: Future<Output = Result<ResolvedPublicTarget, ProxyError>>,
{
    let mut current_url = initial_url;

    for redirect_count in 0..=MAX_REDIRECTS {
        if redirect_count > 0 {
            current_url = validate_hop_url(current_url.as_str())?;
        }

        let target = resolve_hop(current_url.clone()).await?;
        let hop_client = build_hop_client(&target, proxy_url)?;

        let response = hop_client
            .get(current_url.as_str())
            .header(reqwest::header::ACCEPT, "image/*,*/*;q=0.8")
            .send()
            .await
            .map_err(|e| ProxyError::network(format!("远程图片请求失败: {e}")))?;

        let status = response.status();
        if status.is_redirection() {
            if redirect_count >= MAX_REDIRECTS {
                return Err(ProxyError::security("远程图片重定向次数过多。"));
            }

            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| ProxyError::security("远程图片重定向缺少目标地址。"))?;

            current_url = current_url
                .join(location)
                .map_err(|_| ProxyError::security("远程图片重定向地址无效。"))?;
            continue;
        }

        if !status.is_success() {
            return Err(ProxyError::security(format!(
                "远程图片请求失败: HTTP {}",
                status.as_u16()
            )));
        }

        if let Some(length) = response.content_length() {
            if length > MAX_IMAGE_BYTES as u64 {
                return Err(ProxyError::security("远程图片超过大小限制。"));
            }
        }

        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();

        if content_type == "image/svg+xml" {
            return Err(ProxyError::security("不允许代理 SVG 远程图片内容。"));
        }

        if !content_type.is_empty()
            && !content_type.starts_with("image/")
            && content_type != "application/octet-stream"
        {
            return Err(ProxyError::security("远程 URL 返回的不是图片内容。"));
        }

        let bytes = read_bounded_image_bytes(response, MAX_IMAGE_BYTES).await?;

        return Ok(RemoteImageData {
            bytes,
            content_type: if content_type.is_empty() {
                "application/octet-stream".to_string()
            } else {
                content_type
            },
        });
    }

    Err(ProxyError::security("远程图片重定向次数过多。"))
}

fn build_hop_client(
    target: &ResolvedPublicTarget,
    proxy_url: Option<&str>,
) -> Result<reqwest::Client, ProxyError> {
    let mut builder = reqwest::Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20));

    if let Some(url) = proxy_url {
        builder = builder.no_proxy().proxy(reqwest::Proxy::all(url).map_err(|_| {
            ProxyError::network("无法创建远程图片代理客户端，请检查代理地址与协议。")
        })?);
    } else {
        builder = builder.no_proxy();
        if !target.is_ip_literal && !target.addrs.is_empty() {
            builder = pin_target_addrs(builder, target);
        }
    }

    builder
        .build()
        .map_err(|e| ProxyError::network(format!("无法创建请求客户端: {e}")))
}

fn pin_target_addrs(
    mut builder: reqwest::ClientBuilder,
    target: &ResolvedPublicTarget,
) -> reqwest::ClientBuilder {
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
}

async fn read_bounded_image_bytes(
    response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, ProxyError> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| ProxyError::network(format!("读取远程图片失败: {e}")))?;
        if bytes.len().saturating_add(chunk.len()) > max_bytes {
            return Err(ProxyError::security("远程图片超过大小限制。"));
        }
        bytes.extend_from_slice(&chunk);
    }

    Ok(bytes)
}

fn validate_image_url(raw: &str) -> Result<Url, ProxyError> {
    if raw.len() > 8192 {
        return Err(ProxyError::security("缺少或无效的图片 URL。"));
    }

    let url = Url::parse(raw)
        .or_else(|_| Url::parse(&format!("https://{raw}")))
        .map_err(|_| ProxyError::security("图片 URL 格式无效。"))?;

    match url.scheme() {
        "http" | "https" => {}
        _ => return Err(ProxyError::security("只支持代理 HTTP/HTTPS 图片 URL。")),
    }

    if !url.username().is_empty() || url.password().is_some() {
        return Err(ProxyError::security("图片 URL 不允许包含认证信息。"));
    }

    if let Some(port) = url.port() {
        if port != 80 && port != 443 {
            return Err(ProxyError::security("图片 URL 端口不受支持。"));
        }
    }

    let hostname = normalize_hostname(url.host_str().unwrap_or(""));
    if is_blocked_hostname(&hostname) {
        return Err(ProxyError::security("不允许代理本机地址。"));
    }

    if let Ok(ip) = hostname.parse::<IpAddr>() {
        if is_unsafe_ip(ip) {
            return Err(ProxyError::security("不允许代理内网或保留 IP 地址。"));
        }
    }

    Ok(url)
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;
    use url::Url;

    use super::{fetch_remote_image_inner, validate_image_url};
    use crate::proxy::error::ProxyError;
    use crate::proxy::security::ResolvedPublicTarget;

    async fn spawn_http_server(
        handler: impl Fn(String) -> Vec<u8> + Send + Sync + 'static,
    ) -> (std::net::SocketAddr, Arc<AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_clone = Arc::clone(&hits);
        let handler = Arc::new(handler);

        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                hits_clone.fetch_add(1, Ordering::SeqCst);
                let handler = Arc::clone(&handler);
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]).to_string();
                    let resp = handler(req);
                    let _ = socket.write_all(&resp).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        (addr, hits)
    }

    #[test]
    fn rejects_localhost() {
        assert!(validate_image_url("http://localhost:3000/image.png").is_err());
        assert!(validate_image_url("http://localhost./image.png").is_err());
    }

    #[test]
    fn rejects_private_ip_and_bracketed_ipv6() {
        assert!(validate_image_url("http://192.168.1.1/test.png").is_err());
        assert!(validate_image_url("http://[::1]/test.png").is_err());
        assert!(validate_image_url("http://[fe80::1]/test.png").is_err());
        assert!(validate_image_url("http://[64:ff9b::7f00:1]/test.png").is_err());
        assert!(validate_image_url("http://[ff02::1]/test.png").is_err());
        assert!(validate_image_url("http://[::ffff:127.0.0.1]/test.png").is_err());
    }

    #[test]
    fn rejects_non_http_scheme() {
        assert!(validate_image_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn rejects_url_with_auth() {
        assert!(validate_image_url("https://user:pass@example.com/img.png").is_err());
    }

    #[test]
    fn rejects_too_long_url() {
        let long_url = format!("https://example.com/{}", "a".repeat(9000));
        assert!(validate_image_url(&long_url).is_err());
    }

    #[test]
    fn allows_valid_https_url() {
        let result = validate_image_url("https://cdn.example.com/images/test.png");
        assert!(result.is_ok());
    }

    #[test]
    fn normalizes_url_without_scheme() {
        let result = validate_image_url("cdn.example.com/image.png");
        assert!(result.is_ok());
        assert_eq!(result.unwrap().scheme(), "https");
    }

    #[test]
    fn rejects_unsupported_port() {
        assert!(validate_image_url("https://cdn.example.com:8443/image.png").is_err());
    }

    #[tokio::test]
    async fn manual_redirect_blocks_ipv6_loopback_before_sending_second_request() {
        let (target_addr, target_hits) = spawn_http_server(|_| {
            b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\n\r\nPNG!".to_vec()
        })
        .await;

        let (redir_addr, redir_hits) = spawn_http_server(move |_| {
            b"HTTP/1.1 302 Found\r\nLocation: http://[::1]/secret.png\r\nContent-Length: 0\r\n\r\n"
                .to_vec()
        })
        .await;

        let initial_url = Url::parse(&format!("http://cdn.test:{}/start.png", redir_addr.port())).unwrap();
        let err = fetch_remote_image_inner(
            initial_url,
            None,
            validate_image_url,
            move |hop_url| async move {
                assert_eq!(hop_url.host_str(), Some("cdn.test"));
                Ok(ResolvedPublicTarget {
                    host: "cdn.test".to_string(),
                    raw_host: "cdn.test".to_string(),
                    port: redir_addr.port(),
                    addrs: vec![redir_addr],
                    is_ip_literal: false,
                })
            },
        )
        .await
        .err()
        .expect("redirect to [::1] should fail");

        assert!(matches!(err, ProxyError::Security { .. }));
        assert_eq!(redir_hits.load(Ordering::SeqCst), 1);
        assert_eq!(target_hits.load(Ordering::SeqCst), 0);
        let _ = target_addr;
    }

    #[tokio::test]
    async fn manual_redirect_pins_resolved_addr_and_follows_up_to_5_hops() {
        let (server_addr, hits) = spawn_http_server(move |req| {
            let first_line = req.lines().next().unwrap_or("");
            if first_line.starts_with("GET /hop0 ") {
                b"HTTP/1.1 302 Found\r\nLocation: /hop1\r\nContent-Length: 0\r\n\r\n".to_vec()
            } else if first_line.starts_with("GET /hop1 ") {
                b"HTTP/1.1 302 Found\r\nLocation: /hop2\r\nContent-Length: 0\r\n\r\n".to_vec()
            } else if first_line.starts_with("GET /hop2 ") {
                b"HTTP/1.1 302 Found\r\nLocation: /hop3\r\nContent-Length: 0\r\n\r\n".to_vec()
            } else if first_line.starts_with("GET /hop3 ") {
                b"HTTP/1.1 302 Found\r\nLocation: /hop4\r\nContent-Length: 0\r\n\r\n".to_vec()
            } else if first_line.starts_with("GET /hop4 ") {
                b"HTTP/1.1 302 Found\r\nLocation: /hop5\r\nContent-Length: 0\r\n\r\n".to_vec()
            } else {
                b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 4\r\n\r\nDATA"
                    .to_vec()
            }
        })
        .await;

        let initial_url =
            Url::parse(&format!("http://pinned-cdn.invalid:{}/hop0", server_addr.port())).unwrap();
        let data = fetch_remote_image_inner(
            initial_url,
            None,
            |raw| Url::parse(raw).map_err(|_| ProxyError::security("bad url")),
            move |_hop_url| async move {
                Ok(ResolvedPublicTarget {
                    host: "pinned-cdn.invalid".to_string(),
                    raw_host: "pinned-cdn.invalid".to_string(),
                    port: server_addr.port(),
                    addrs: vec![server_addr],
                    is_ip_literal: false,
                })
            },
        )
        .await
        .expect("5 hops to pinned SocketAddr should succeed");

        assert_eq!(data.bytes, b"DATA");
        assert_eq!(data.content_type, "image/png");
        assert_eq!(hits.load(Ordering::SeqCst), 6);
    }

    #[tokio::test]
    async fn manual_redirect_rejects_more_than_5_hops() {
        let (server_addr, hits) = spawn_http_server(|_| {
            b"HTTP/1.1 302 Found\r\nLocation: /loop\r\nContent-Length: 0\r\n\r\n".to_vec()
        })
        .await;

        let initial_url =
            Url::parse(&format!("http://loop.invalid:{}/loop", server_addr.port())).unwrap();
        let err = fetch_remote_image_inner(
            initial_url,
            None,
            |raw| Url::parse(raw).map_err(|_| ProxyError::security("bad url")),
            move |_hop_url| async move {
                Ok(ResolvedPublicTarget {
                    host: "loop.invalid".to_string(),
                    raw_host: "loop.invalid".to_string(),
                    port: server_addr.port(),
                    addrs: vec![server_addr],
                    is_ip_literal: false,
                })
            },
        )
        .await
        .err()
        .expect("6th redirect should be rejected");

        assert!(matches!(err, ProxyError::Security { .. }));
        assert_eq!(hits.load(Ordering::SeqCst), 6);
    }

    #[tokio::test]
    async fn rejects_svg_content_type() {
        let (server_addr, _) = spawn_http_server(|_| {
            b"HTTP/1.1 200 OK\r\nContent-Type: image/svg+xml\r\nContent-Length: 5\r\n\r\n<svg>"
                .to_vec()
        })
        .await;

        let initial_url =
            Url::parse(&format!("http://svg.invalid:{}/a.svg", server_addr.port())).unwrap();
        let err = fetch_remote_image_inner(
            initial_url,
            None,
            |raw| Url::parse(raw).map_err(|_| ProxyError::security("bad url")),
            move |_hop_url| async move {
                Ok(ResolvedPublicTarget {
                    host: "svg.invalid".to_string(),
                    raw_host: "svg.invalid".to_string(),
                    port: server_addr.port(),
                    addrs: vec![server_addr],
                    is_ip_literal: false,
                })
            },
        )
        .await
        .err()
        .expect("SVG response should be rejected");

        assert!(matches!(err, ProxyError::Security { .. }));
    }
}
