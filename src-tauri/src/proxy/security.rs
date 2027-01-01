use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use tokio::net::lookup_host;
use url::Url;

use crate::proxy::error::ProxyError;

const BLOCKED_HOSTNAMES: &[&str] = &[
    "localhost",
    "localhost.localdomain",
    "metadata.google.internal",
    "metadata.goog",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedPublicTarget {
    pub host: String,
    pub raw_host: String,
    pub port: u16,
    pub addrs: Vec<SocketAddr>,
    pub is_ip_literal: bool,
}

pub fn normalize_hostname(hostname: &str) -> String {
    hostname
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase()
}

pub fn is_blocked_hostname(hostname: &str) -> bool {
    let normalized = normalize_hostname(hostname);
    normalized.is_empty()
        || normalized.contains('%')
        || BLOCKED_HOSTNAMES.contains(&normalized.as_str())
        || normalized.ends_with(".localhost")
}

pub async fn resolve_and_validate_url_target(url: &Url) -> Result<ResolvedPublicTarget, ProxyError> {
    let raw_host_str = url
        .host_str()
        .ok_or_else(|| ProxyError::security("URL 缺少主机名。"))?;
    let raw_host = raw_host_str
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();
    let hostname = normalize_hostname(raw_host_str);

    if is_blocked_hostname(&hostname) {
        return Err(ProxyError::security(
            "URL 不允许指向 localhost 或本机服务。",
        ));
    }

    let port = url.port_or_known_default().unwrap_or(443);

    if let Ok(ip) = hostname.parse::<IpAddr>() {
        if is_unsafe_ip(ip) {
            return Err(ProxyError::security(
                "URL 不允许指向私网、链路本地、回环或保留 IP 地址。",
            ));
        }
        return Ok(ResolvedPublicTarget {
            host: hostname,
            raw_host,
            port,
            addrs: vec![SocketAddr::new(ip, port)],
            is_ip_literal: true,
        });
    }

    let addresses = lookup_host((hostname.as_str(), port))
        .await
        .map_err(|_| ProxyError::security("URL 域名解析失败。"))?
        .collect::<Vec<_>>();

    if addresses.is_empty() {
        return Err(ProxyError::security("URL 域名解析结果为空。"));
    }

    if addresses.iter().any(|addr| is_unsafe_ip(addr.ip())) {
        return Err(ProxyError::security(
            "URL 域名不允许解析到私网、链路本地、回环或保留 IP 地址。",
        ));
    }

    Ok(ResolvedPublicTarget {
        host: hostname,
        raw_host,
        port,
        addrs: addresses,
        is_ip_literal: false,
    })
}

pub async fn validate_url_domain(url: &Url) -> Result<(), ProxyError> {
    resolve_and_validate_url_target(url).await.map(|_| ())
}

pub fn normalize_model_discovery_base_url(value: Option<&str>) -> Result<String, ProxyError> {
    let parsed = parse_model_discovery_base_url(value)?;
    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

pub async fn validate_public_http_base_url(value: Option<&str>) -> Result<String, ProxyError> {
    let parsed = parse_and_normalize_public_http_base_url(value)?;
    validate_url_domain(&parsed).await?;
    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

pub(crate) fn parse_and_normalize_public_http_base_url(
    value: Option<&str>,
) -> Result<Url, ProxyError> {
    let raw = value.unwrap_or("https://api.openai.com/v1").trim();
    if raw.is_empty() {
        return parse_and_normalize_public_http_base_url(None);
    }

    let parsed = Url::parse(raw)
        .or_else(|_| Url::parse(&format!("https://{raw}")))
        .map_err(|_| ProxyError::security("Base URL 格式无效。"))?;

    match parsed.scheme() {
        "http" | "https" => {}
        _ => {
            return Err(ProxyError::security(
                "Base URL 只支持 http 或 https 协议。",
            ))
        }
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(ProxyError::security("Base URL 不允许包含用户名或密码。"));
    }

    let hostname = parsed
        .host_str()
        .map(normalize_hostname)
        .ok_or_else(|| ProxyError::security("Base URL 缺少主机名。"))?;

    if is_blocked_hostname(&hostname) {
        return Err(ProxyError::security(
            "Base URL 不允许指向 localhost 或本机服务。",
        ));
    }

    if let Ok(ip) = hostname.parse::<IpAddr>() {
        if is_unsafe_ip(ip) {
            return Err(ProxyError::security(
                "Base URL 不允许指向私网、链路本地、回环或保留 IP 地址。",
            ));
        }
    }

    Ok(parsed)
}

fn parse_model_discovery_base_url(value: Option<&str>) -> Result<Url, ProxyError> {
    let raw = value.unwrap_or("https://api.openai.com/v1").trim();
    if raw.is_empty() {
        return parse_model_discovery_base_url(None);
    }

    let parsed = Url::parse(raw)
        .or_else(|_| Url::parse(&format!("https://{raw}")))
        .map_err(|_| ProxyError::security("Base URL 格式无效。"))?;

    match parsed.scheme() {
        "http" | "https" => {}
        _ => {
            return Err(ProxyError::security(
                "Base URL 只支持 http 或 https 协议。",
            ))
        }
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(ProxyError::security("Base URL 不允许包含用户名或密码。"));
    }

    let hostname = parsed
        .host_str()
        .map(normalize_hostname)
        .ok_or_else(|| ProxyError::security("Base URL 缺少主机名。"))?;

    if hostname.is_empty() {
        return Err(ProxyError::security("Base URL 缺少主机名。"));
    }

    Ok(parsed)
}

pub fn is_unsafe_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ipv4) => is_unsafe_ipv4(ipv4),
        IpAddr::V6(ipv6) => is_unsafe_ipv6(ipv6),
    }
}

pub fn is_unsafe_ipv4(ip: Ipv4Addr) -> bool {
    let value = u32::from(ip);
    is_ipv4_in_range(value, Ipv4Addr::new(0, 0, 0, 0), 8)
        || is_ipv4_in_range(value, Ipv4Addr::new(10, 0, 0, 0), 8)
        || is_ipv4_in_range(value, Ipv4Addr::new(100, 64, 0, 0), 10)
        || is_ipv4_in_range(value, Ipv4Addr::new(127, 0, 0, 0), 8)
        || is_ipv4_in_range(value, Ipv4Addr::new(169, 254, 0, 0), 16)
        || is_ipv4_in_range(value, Ipv4Addr::new(172, 16, 0, 0), 12)
        || is_ipv4_in_range(value, Ipv4Addr::new(192, 0, 0, 0), 24)
        || is_ipv4_in_range(value, Ipv4Addr::new(192, 0, 2, 0), 24)
        || is_ipv4_in_range(value, Ipv4Addr::new(192, 88, 99, 0), 24)
        || is_ipv4_in_range(value, Ipv4Addr::new(192, 168, 0, 0), 16)
        || is_ipv4_in_range(value, Ipv4Addr::new(198, 18, 0, 0), 15)
        || is_ipv4_in_range(value, Ipv4Addr::new(198, 51, 100, 0), 24)
        || is_ipv4_in_range(value, Ipv4Addr::new(203, 0, 113, 0), 24)
        || is_ipv4_in_range(value, Ipv4Addr::new(224, 0, 0, 0), 4)
        || is_ipv4_in_range(value, Ipv4Addr::new(240, 0, 0, 0), 4)
}

fn is_ipv4_in_range(ip: u32, base: Ipv4Addr, prefix_length: u32) -> bool {
    let mask = if prefix_length == 0 {
        0
    } else {
        u32::MAX << (32 - prefix_length)
    };
    (ip & mask) == (u32::from(base) & mask)
}

pub fn is_unsafe_ipv6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();

    // Unspecified (::/128), loopback (::1/128), multicast (ff00::/8)
    if ip.is_unspecified() || ip.is_loopback() || ip.is_multicast() {
        return true;
    }

    // Link-local (fe80::/10), deprecated site-local (fec0::/10), ULA (fc00::/7)
    if (s[0] & 0xffc0) == 0xfe80 || (s[0] & 0xffc0) == 0xfec0 || (s[0] & 0xfe00) == 0xfc00 {
        return true;
    }

    // NAT64 well-known prefix (64:ff9b::/96) and local-use prefix (64:ff9b:1::/48)
    if s[0] == 0x0064
        && s[1] == 0xff9b
        && ((s[2] == 0 && s[3] == 0 && s[4] == 0 && s[5] == 0) || s[2] == 0x0001)
    {
        return true;
    }

    // 6to4 (2002::/16)
    if s[0] == 0x2002 {
        return true;
    }

    // Documentation (2001:db8::/32) and Teredo (2001::/32)
    if s[0] == 0x2001 && (s[1] == 0x0db8 || s[1] == 0x0000) {
        return true;
    }

    // Discard-only (100::/64)
    if s[0] == 0x0100 && s[1] == 0 && s[2] == 0 && s[3] == 0 {
        return true;
    }

    // Deprecated IPv4-compatible (::/96) and SIIT IPv4-translated (::ffff:0:0:0/96)
    if s[0] == 0
        && s[1] == 0
        && s[2] == 0
        && s[3] == 0
        && (s[4] == 0 || s[4] == 0xffff)
        && s[5] == 0
    {
        return true;
    }

    // IPv4-mapped IPv6 (::ffff:0:0/96)
    if ip.to_ipv4_mapped().is_some_and(is_unsafe_ipv4) {
        return true;
    }

    false
}

#[cfg(test)]
mod tests {
    use std::net::Ipv6Addr;
    use url::Url;

    use super::{
        is_unsafe_ipv6, normalize_hostname, normalize_model_discovery_base_url,
        parse_and_normalize_public_http_base_url, resolve_and_validate_url_target,
    };

    #[test]
    fn allows_public_https_base_url() {
        let result = parse_and_normalize_public_http_base_url(Some("https://api.openai.com/v1/"));
        assert_eq!(
            result.unwrap().as_str().trim_end_matches('/'),
            "https://api.openai.com/v1"
        );
    }

    #[test]
    fn normalizes_host_without_protocol() {
        let result = parse_and_normalize_public_http_base_url(Some("api.openai.com/v1"));
        assert_eq!(
            result.unwrap().as_str().trim_end_matches('/'),
            "https://api.openai.com/v1"
        );
    }

    #[test]
    fn rejects_localhost_and_trailing_dot() {
        assert!(parse_and_normalize_public_http_base_url(Some("http://localhost:11434/v1")).is_err());
        assert!(parse_and_normalize_public_http_base_url(Some("http://localhost./v1")).is_err());
        assert!(parse_and_normalize_public_http_base_url(Some("http://sub.localhost/v1")).is_err());
        assert!(
            parse_and_normalize_public_http_base_url(Some("http://metadata.google.internal/v1"))
                .is_err()
        );
    }

    #[test]
    fn rejects_private_ipv4() {
        assert!(parse_and_normalize_public_http_base_url(Some("http://192.168.1.10/v1")).is_err());
        assert!(parse_and_normalize_public_http_base_url(Some("http://10.0.0.1/v1")).is_err());
        assert!(parse_and_normalize_public_http_base_url(Some("http://172.16.0.5/v1")).is_err());
        assert!(parse_and_normalize_public_http_base_url(Some("http://100.64.0.1/v1")).is_err());
    }

    #[test]
    fn rejects_metadata_ipv4() {
        let result =
            parse_and_normalize_public_http_base_url(Some("http://169.254.169.254/latest"));
        assert!(result.is_err());
    }

    #[test]
    fn strips_ipv6_brackets_and_normalizes_hostname() {
        assert_eq!(normalize_hostname("[::1]"), "::1");
        assert_eq!(normalize_hostname("[FE80::1]"), "fe80::1");
        assert_eq!(normalize_hostname("LOCALHOST."), "localhost");
    }

    #[test]
    fn rejects_reserved_ipv6_ranges_and_brackets() {
        let unsafe_urls = [
            "http://[::1]/v1",
            "http://[::]/v1",
            "http://[fe80::1]/v1",
            "http://[febf::1]/v1",
            "http://[fec0::1]/v1",
            "http://[fc00::1]/v1",
            "http://[fd12:3456:789a::1]/v1",
            "http://[ff02::1]/v1",
            "http://[64:ff9b::7f00:1]/v1",
            "http://[64:ff9b::169.254.169.254]/v1",
            "http://[64:ff9b:1::1]/v1",
            "http://[2002:7f00:1::1]/v1",
            "http://[2001:db8::1]/v1",
            "http://[2001::1]/v1",
            "http://[100::1]/v1",
            "http://[::ffff:127.0.0.1]/v1",
            "http://[::ffff:169.254.169.254]/v1",
            "http://[::ffff:0:127.0.0.1]/v1",
            "http://[::127.0.0.1]/v1",
        ];

        for raw in unsafe_urls {
            assert!(
                parse_and_normalize_public_http_base_url(Some(raw)).is_err(),
                "expected unsafe IPv6 URL to be rejected: {raw}"
            );
        }
    }

    #[test]
    fn allows_public_ipv6_addresses() {
        let public_ipv6: Ipv6Addr = "2606:4700:4700::1111".parse().unwrap();
        assert!(!is_unsafe_ipv6(public_ipv6));
        assert!(
            parse_and_normalize_public_http_base_url(Some("https://[2606:4700:4700::1111]/v1"))
                .is_ok()
        );
    }

    #[tokio::test]
    async fn resolve_target_accepts_public_ip_and_rejects_bracketed_loopback() {
        let public_url = Url::parse("https://1.1.1.1/v1").unwrap();
        let target = resolve_and_validate_url_target(&public_url).await.unwrap();
        assert!(target.is_ip_literal);
        assert_eq!(target.addrs[0].ip().to_string(), "1.1.1.1");
        assert_eq!(target.port, 443);

        let loopback_v6 = Url::parse("http://[::1]:8080/secret").unwrap();
        assert!(resolve_and_validate_url_target(&loopback_v6).await.is_err());

        let nat64 = Url::parse("http://[64:ff9b::7f00:1]/secret").unwrap();
        assert!(resolve_and_validate_url_target(&nat64).await.is_err());
    }

    #[test]
    fn normalizes_private_network_base_urls_for_model_discovery() {
        let result = normalize_model_discovery_base_url(Some("http://192.168.1.10/v1/"));
        assert_eq!(result.unwrap(), "http://192.168.1.10/v1");
    }
}
