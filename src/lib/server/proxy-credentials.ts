import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';

export type ServerProxyCredentialsInput = {
    clientApiKey?: string;
    clientApiBaseUrl?: string;
    envApiKey?: string;
    envApiBaseUrl?: string;
    officialDefaultBaseUrl: string;
    normalizeBaseUrl?: (value: string) => string;
};

export type ServerProxyCredentialsResult =
    | {
          ok: true;
          apiKey: string | undefined;
          apiBaseUrl: string | undefined;
          usesCustomBaseUrl: boolean;
          apiKeySource: 'client' | 'env' | 'none';
          baseUrlSource: 'client' | 'env' | 'default';
      }
    | {
          ok: false;
          code: 'custom_base_url_requires_client_api_key';
          error: string;
      };

function normalizeTrimmed(value: string | null | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}

function canonicalizeUrlForComparison(rawUrl: string, normalizeBaseUrl?: (value: string) => string): string | null {
    const candidate = normalizeBaseUrl ? normalizeBaseUrl(rawUrl) : rawUrl.trim();
    if (!candidate) return null;

    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//iu.test(candidate) ? candidate : `https://${candidate}`;
    try {
        const parsed = new URL(withProtocol);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        if (parsed.username || parsed.password) return null;
        const normalizedPathname = parsed.pathname.replace(/\/+$/u, '');
        return `${parsed.origin.toLowerCase()}${normalizedPathname}`;
    } catch {
        return null;
    }
}

export function isSameServerBaseUrl(
    candidateUrl: string,
    serverFixedBaseUrl: string,
    normalizeBaseUrl?: (value: string) => string
): boolean {
    const normalizedCandidate = canonicalizeUrlForComparison(candidateUrl, normalizeBaseUrl);
    const normalizedFixed = canonicalizeUrlForComparison(serverFixedBaseUrl, normalizeBaseUrl);
    if (!normalizedCandidate || !normalizedFixed) return false;
    return normalizedCandidate === normalizedFixed;
}

/**
 * Hard Server Key Isolation (C4):
 * - Server-side `process.env.*_API_KEY` may ONLY be used when the request targets the fixed
 *   server-configured base URL (`envApiBaseUrl`) or, if unset, the official default base URL.
 * - Whenever a client supplies a custom base URL that differs from the server's fixed base URL,
 *   the client MUST provide its own `apiKey`; falling back to server env keys is strictly forbidden.
 */
export function resolveServerProxyCredentials(
    input: ServerProxyCredentialsInput
): ServerProxyCredentialsResult {
    const clientApiKey = normalizeTrimmed(input.clientApiKey);
    const clientApiBaseUrl = normalizeTrimmed(input.clientApiBaseUrl);
    const envApiKey = normalizeTrimmed(input.envApiKey);
    const envApiBaseUrl = normalizeTrimmed(input.envApiBaseUrl);
    const serverFixedBaseUrl = envApiBaseUrl ?? input.officialDefaultBaseUrl;

    const usesCustomBaseUrl = Boolean(
        clientApiBaseUrl && !isSameServerBaseUrl(clientApiBaseUrl, serverFixedBaseUrl, input.normalizeBaseUrl)
    );

    if (usesCustomBaseUrl) {
        if (!clientApiKey) {
            return {
                ok: false,
                code: 'custom_base_url_requires_client_api_key',
                error: '使用自定义 API Base URL 时必须提供对应的客户端 API Key，禁止回退使用服务端环境变量密钥。'
            };
        }

        return {
            ok: true,
            apiKey: clientApiKey,
            apiBaseUrl: input.normalizeBaseUrl ? input.normalizeBaseUrl(clientApiBaseUrl!) : clientApiBaseUrl,
            usesCustomBaseUrl: true,
            apiKeySource: 'client',
            baseUrlSource: 'client'
        };
    }

    const effectiveRawBaseUrl = clientApiBaseUrl ?? envApiBaseUrl;
    const effectiveBaseUrl = effectiveRawBaseUrl
        ? input.normalizeBaseUrl
            ? input.normalizeBaseUrl(effectiveRawBaseUrl)
            : effectiveRawBaseUrl
        : undefined;

    const apiKey = clientApiKey ?? envApiKey;
    return {
        ok: true,
        apiKey,
        apiBaseUrl: effectiveBaseUrl,
        usesCustomBaseUrl: false,
        apiKeySource: clientApiKey ? 'client' : envApiKey ? 'env' : 'none',
        baseUrlSource: clientApiBaseUrl ? 'client' : envApiBaseUrl ? 'env' : 'default'
    };
}

export function normalizeOpenAIUrlForComparison(value: string): string {
    return normalizeOpenAICompatibleBaseUrl(value);
}
