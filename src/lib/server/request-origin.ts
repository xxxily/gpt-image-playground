type EnvLike = Record<string, string | undefined>;

const DEFAULT_LOCAL_ORIGIN = 'http://localhost:3000';
const ORIGIN_LIST_SEPARATOR = /[\s,]+/u;

export function firstHeaderValue(value: string | null): string {
    return value?.split(',')[0]?.trim() || '';
}

export function isTrustProxyHeadersEnabled(env: EnvLike = process.env): boolean {
    const normalized = env.TRUST_PROXY_HEADERS?.trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

export function normalizeOrigin(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    if (!trimmed) return null;

    if (!trimmed.includes('://')) {
        try {
            const parsed = new URL(`https://${trimmed}`);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
            return parsed.origin;
        } catch {
            return null;
        }
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.origin;
    } catch {
        return null;
    }
}

export function parseConfiguredOrigins(values: Array<string | null | undefined>): string[] {
    const origins = values.flatMap((value) =>
        (value || '')
            .split(ORIGIN_LIST_SEPARATOR)
            .map((item) => normalizeOrigin(item))
            .filter((origin): origin is string => Boolean(origin))
    );
    return Array.from(new Set(origins));
}

function normalizeHeaderHost(value: string | null): string {
    const host = firstHeaderValue(value);
    if (!host || /[\s/@\\]/u.test(host)) return '';
    return host;
}

function normalizeHeaderProto(value: string | null): 'http' | 'https' | null {
    const proto = firstHeaderValue(value).toLowerCase();
    return proto === 'http' || proto === 'https' ? proto : null;
}

function getRequestUrlProtocol(requestUrl: string): 'http' | 'https' | null {
    try {
        const protocol = new URL(requestUrl).protocol;
        return protocol === 'http:' || protocol === 'https:' ? (protocol.slice(0, -1) as 'http' | 'https') : null;
    } catch {
        return null;
    }
}

function getRequestUrlHost(requestUrl: string): string {
    try {
        return new URL(requestUrl).host;
    } catch {
        return '';
    }
}

function isLoopbackHost(host: string): boolean {
    const hostname = host.replace(/:\d+$/u, '').replace(/^\[|\]$/gu, '').toLowerCase();
    return hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.');
}

export function isLoopbackOrigin(origin: string): boolean {
    try {
        return isLoopbackHost(new URL(origin).host);
    } catch {
        return false;
    }
}

export function getConfiguredSiteOrigins(env: EnvLike = process.env): string[] {
    return parseConfiguredOrigins([
        env.PUBLIC_ALLOWED_ORIGINS,
        env.NEXT_PUBLIC_SITE_URL,
        env.NEXT_PUBLIC_APP_URL,
        env.AUTH_BASE_URL,
        env.AUTH_TRUSTED_ORIGINS
    ]);
}

export function getForwardedRequestOrigin(
    headers: Headers,
    requestUrl?: string,
    env: EnvLike = process.env
): string | null {
    if (!isTrustProxyHeadersEnabled(env)) {
        return null;
    }

    const host = normalizeHeaderHost(headers.get('x-forwarded-host')) || normalizeHeaderHost(headers.get('host'));
    if (!host) return null;

    const requestUrlProtocol = requestUrl ? getRequestUrlProtocol(requestUrl) : null;
    const requestUrlHost = requestUrl ? getRequestUrlHost(requestUrl) : '';
    const proto =
        normalizeHeaderProto(headers.get('x-forwarded-proto')) ||
        (requestUrlHost === host ? requestUrlProtocol : null) ||
        (isLoopbackHost(host) ? requestUrlProtocol || 'http' : 'https');
    const candidate = normalizeOrigin(`${proto}://${host}`);
    if (!candidate) return null;

    const configured = getConfiguredSiteOrigins(env);
    if (configured.length > 0 && !configured.includes(candidate)) {
        if (env.NODE_ENV !== 'production' && isLoopbackOrigin(candidate)) {
            return candidate;
        }
        return null;
    }
    return candidate;
}

export function getTrustedMutationOrigins(
    request: Request,
    extraOrigins: string[] = [],
    env: EnvLike = process.env
): Set<string> {
    const configured = getConfiguredSiteOrigins(env);
    const normalizedExtra = parseConfiguredOrigins(extraOrigins);
    const allowed = new Set<string>([...configured, ...normalizedExtra]);
    const isProduction = env.NODE_ENV === 'production';

    const requestUrlOrigin = normalizeOrigin(request.url);
    if (requestUrlOrigin) {
        if (allowed.has(requestUrlOrigin) || configured.length === 0 || (!isProduction && isLoopbackOrigin(requestUrlOrigin))) {
            allowed.add(requestUrlOrigin);
        }
    }

    // Never reflect untrusted X-Forwarded-Host into the allow-list:
    // even when TRUST_PROXY_HEADERS=true, only loopback in non-production or already allow-listed origins qualify.
    if (isTrustProxyHeadersEnabled(env)) {
        const forwarded = getForwardedRequestOrigin(request.headers, request.url, env);
        if (forwarded && (allowed.has(forwarded) || (!isProduction && isLoopbackOrigin(forwarded)))) {
            allowed.add(forwarded);
        }
    }

    return allowed;
}

export function getRequestPublicOrigin(request: Request, env: EnvLike = process.env): string {
    const configured = getConfiguredSiteOrigins(env);
    if (isTrustProxyHeadersEnabled(env)) {
        const forwarded = getForwardedRequestOrigin(request.headers, request.url, env);
        if (forwarded && (configured.length === 0 || configured.includes(forwarded))) {
            return forwarded;
        }
    }

    const requestOrigin = normalizeOrigin(request.url);
    if (requestOrigin) {
        if (configured.length === 0 || configured.includes(requestOrigin)) {
            return requestOrigin;
        }
        if (configured.length > 0) {
            return configured[0];
        }
    }

    return configured[0] || DEFAULT_LOCAL_ORIGIN;
}

export function getHeadersPublicOrigin(
    headers: Headers,
    fallbackOrigin = DEFAULT_LOCAL_ORIGIN,
    env: EnvLike = process.env
): string {
    const configured = getConfiguredSiteOrigins(env);
    if (isTrustProxyHeadersEnabled(env)) {
        const forwarded = getForwardedRequestOrigin(headers, undefined, env);
        if (forwarded && (configured.length === 0 || configured.includes(forwarded))) {
            return forwarded;
        }
    }

    const host = normalizeHeaderHost(headers.get('host'));
    if (host) {
        const hostOrigin = normalizeOrigin(`${isLoopbackHost(host) ? 'http' : 'https'}://${host}`);
        if (
            hostOrigin &&
            (configured.length === 0 ||
                configured.includes(hostOrigin) ||
                (env.NODE_ENV !== 'production' && isLoopbackOrigin(hostOrigin)))
        ) {
            return hostOrigin;
        }
    }

    return configured[0] || fallbackOrigin;
}
