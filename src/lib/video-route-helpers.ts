import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { formatApiError, getApiErrorStatus } from '@/lib/api-error';
import { isEnabledEnvFlag } from '@/lib/connection-policy';
import { appendDesktopAppGuidance } from '@/lib/desktop-guidance';
import {
    findModelCatalogEntry,
    type ModelCatalogConfig,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import { createSafeServerFetch, safeServerFetch, UpstreamFetchError } from '@/lib/server/upstream-fetch';
import { normalizeHostname, validatePublicHttpBaseUrl, validatePublicHttpUrl } from '@/lib/server-url-safety';
import { VideoAdapterError, type VideoFetcher } from '@/lib/video-providers/adapter';
import { bootstrapVideoAdapters, type SupportedVideoProtocol } from '@/lib/video-providers/bootstrap';
import { getVideoAdapter } from '@/lib/video-providers/registry';

export const VIDEO_API_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
export const VIDEO_DOWNLOAD_MAX_BYTES = 200 * 1024 * 1024;
export const VIDEO_API_TIMEOUT_MS = 60_000;
export const VIDEO_DOWNLOAD_TIMEOUT_MS = 120_000;

const SENSITIVE_AUTH_HEADERS = [
    'authorization',
    'x-goog-api-key',
    'x-api-key',
    'cookie',
    'proxy-authorization'
] as const;

const OFFICIAL_VIDEO_HOSTNAMES_BY_PROTOCOL: Partial<Record<SupportedVideoProtocol, readonly string[]>> = {
    'openai-videos': ['api.openai.com'],
    'dashscope-video-generation': [
        'dashscope.aliyuncs.com',
        'dashscope-intl.aliyuncs.com',
        'dashscope-us.aliyuncs.com'
    ]
};

const DEFAULT_VIDEO_BASE_URL_BY_PROTOCOL: Partial<Record<SupportedVideoProtocol, string>> = {
    'openai-videos': 'https://api.openai.com/v1',
    'dashscope-video-generation': 'https://dashscope.aliyuncs.com'
};

export type VideoRouteRequestBody = {
    endpoint?: unknown;
    catalogEntryId?: unknown;
    taskMode?: unknown;
    prompt?: unknown;
    negativePrompt?: unknown;
    parameters?: unknown;
    sourceImages?: unknown;
    callbackUrl?: unknown;
    providerJobId?: unknown;
    resultRemoteUrl?: unknown;
    catalogConfig?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function parseUrlOrigin(rawUrl: string | undefined): string | null {
    const trimmed = rawUrl?.trim();
    if (!trimmed) return null;
    try {
        return new URL(trimmed).origin;
    } catch {
        try {
            return new URL(`https://${trimmed}`).origin;
        } catch {
            return null;
        }
    }
}

function parseUrlHostname(rawUrl: string): string | null {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    try {
        return normalizeHostname(new URL(trimmed).hostname);
    } catch {
        try {
            return normalizeHostname(new URL(`https://${trimmed}`).hostname);
        } catch {
            return null;
        }
    }
}

const DASHSCOPE_WORKSPACE_HOSTNAME_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+\.maas\.aliyuncs\.com$/iu;

function isOfficialVideoEndpointBaseUrl(endpoint: ProviderEndpoint): boolean {
    const rawBaseUrl = endpoint.apiBaseUrl?.trim();
    if (!rawBaseUrl) return true;
    const hostname = parseUrlHostname(rawBaseUrl);
    if (!hostname) return false;
    if (
        endpoint.protocol === 'dashscope-video-generation' &&
        DASHSCOPE_WORKSPACE_HOSTNAME_PATTERN.test(hostname)
    ) {
        return true;
    }
    const allowedHosts = OFFICIAL_VIDEO_HOSTNAMES_BY_PROTOCOL[endpoint.protocol as SupportedVideoProtocol];
    if (!allowedHosts || allowedHosts.length === 0) return false;
    return allowedHosts.includes(hostname);
}

export function parseProviderEndpoint(value: unknown): ProviderEndpoint | null {
    if (!isRecord(value)) return null;
    if (typeof value.apiBaseUrl !== 'string' || typeof value.id !== 'string') return null;
    return value as ProviderEndpoint;
}

export function findCatalogEntryByPayload(
    body: VideoRouteRequestBody,
    endpoint: ProviderEndpoint
): ModelCatalogEntry | null {
    const catalogEntryId = normalizeOptionalString(body.catalogEntryId);
    if (!catalogEntryId) return null;
    const catalogConfig: ModelCatalogConfig = isRecord(body.catalogConfig)
        ? {
              providerEndpoints: [endpoint],
              modelCatalog: Array.isArray((body.catalogConfig as Record<string, unknown>).modelCatalog)
                  ? ((body.catalogConfig as Record<string, unknown>).modelCatalog as ModelCatalogEntry[])
                  : []
          }
        : { providerEndpoints: [endpoint], modelCatalog: [] };
    return findModelCatalogEntry(catalogConfig, { catalogEntryId });
}

export function ensureAdapter(endpoint: ProviderEndpoint) {
    bootstrapVideoAdapters();
    const adapter = getVideoAdapter(endpoint.protocol);
    if (!adapter) {
        return {
            error: NextResponse.json(
                {
                    error: `No video adapter is registered for protocol "${endpoint.protocol}".`,
                    code: 'adapter_not_registered'
                },
                { status: 501 }
            )
        };
    }
    return { adapter };
}

export function validateVideoDirectLinkPolicy(endpoint: ProviderEndpoint): NextResponse | null {
    const directLinkPriorityEnabled = isEnabledEnvFlag(
        process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
    );
    if (!directLinkPriorityEnabled) return null;

    if (!isOfficialVideoEndpointBaseUrl(endpoint)) {
        return NextResponse.json(
            {
                error: appendDesktopAppGuidance(
                    '当前部署启用了客户端直链优先（CLIENT_DIRECT_LINK_PRIORITY），不允许通过 Web 服务器代理非官方视频 API Base URL。请改用客户端直连或桌面端。'
                )
            },
            { status: 400 }
        );
    }

    return null;
}

export function validateEndpointUrl(endpoint: ProviderEndpoint): NextResponse | null {
    const directLinkError = validateVideoDirectLinkPolicy(endpoint);
    if (directLinkError) return directLinkError;

    if (!endpoint.apiBaseUrl) return null;
    const safety = validatePublicHttpBaseUrl(endpoint.apiBaseUrl);
    if (!safety.ok) {
        return NextResponse.json(
            { error: `Video provider API Base URL is unsafe: ${safety.reason}` },
            { status: 400 }
        );
    }
    return null;
}

export function validateVideoRemoteDownloadUrl(rawUrl: string): NextResponse | null {
    const safety = validatePublicHttpUrl(rawUrl, {
        allowImplicitHttps: false,
        allowedProtocols: ['https:'],
        allowedPorts: ['443'],
        maxLength: 8192
    });
    if (!safety.ok) {
        return NextResponse.json(
            { error: `Video resultRemoteUrl is unsafe: ${safety.reason}` },
            { status: 400 }
        );
    }
    return null;
}

export function isAllowedVideoDownloadContentType(contentType: string): boolean {
    const normalized = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!normalized) return true;
    if (normalized === 'application/octet-stream') return true;
    return /^video\/[a-z0-9.+-]+$/iu.test(normalized);
}

export function buildServerFetcher(
    endpoint: ProviderEndpoint,
    signal?: AbortSignal,
    options: { maxResponseBytes?: number; timeoutMs?: number } = {}
): VideoFetcher {
    const endpointOrigin = parseUrlOrigin(
        endpoint.apiBaseUrl?.trim() ||
            DEFAULT_VIDEO_BASE_URL_BY_PROTOCOL[endpoint.protocol as SupportedVideoProtocol]
    );
    const safeFetch = createSafeServerFetch({
        maxResponseBytes: options.maxResponseBytes ?? VIDEO_API_MAX_RESPONSE_BYTES,
        timeoutMs: options.timeoutMs ?? VIDEO_API_TIMEOUT_MS,
        maxRedirects: 5
    });

    return async (url: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers);
        const targetOrigin = parseUrlOrigin(url);
        const isSameOriginAsEndpoint = Boolean(endpointOrigin && targetOrigin && targetOrigin === endpointOrigin);

        if (isSameOriginAsEndpoint) {
            if (endpoint.apiKey && !headers.has('Authorization') && !headers.has('x-goog-api-key')) {
                if (endpoint.provider === 'google-gemini') {
                    headers.set('x-goog-api-key', endpoint.apiKey);
                } else {
                    headers.set('Authorization', `Bearer ${endpoint.apiKey}`);
                }
            }
        } else {
            // Never leak provider credentials to third-party origins (e.g. signed OSS/CDN download URLs).
            for (const headerName of SENSITIVE_AUTH_HEADERS) {
                headers.delete(headerName);
            }
        }

        return safeFetch(url, { ...init, headers, signal: init.signal ?? signal });
    };
}

export function buildSafeVideoDownloadFetcher(signal?: AbortSignal): VideoFetcher {
    return async (url: string, init: RequestInit = {}) => {
        const headers = new Headers(init.headers);
        // Never forward provider API keys or cookies to third-party resultRemoteUrl downloads.
        for (const headerName of SENSITIVE_AUTH_HEADERS) {
            headers.delete(headerName);
        }

        return safeServerFetch(
            url,
            {
                ...init,
                headers,
                signal: init.signal ?? signal
            },
            {
                allowedProtocols: ['https:'],
                allowedPorts: ['443'],
                maxUrlLength: 8192,
                maxRedirects: 5,
                maxResponseBytes: VIDEO_DOWNLOAD_MAX_BYTES,
                timeoutMs: VIDEO_DOWNLOAD_TIMEOUT_MS
            }
        );
    };
}

export function videoErrorResponse(error: unknown, fallback = 'Video request failed.'): NextResponse {
    if (error instanceof UpstreamFetchError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    if (error instanceof VideoAdapterError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status ?? 500 });
    }
    return NextResponse.json(
        { error: formatApiError(error, fallback) },
        { status: getApiErrorStatus(error, 500) }
    );
}

export async function parseJsonBody(request: NextRequest): Promise<VideoRouteRequestBody> {
    try {
        const value = await request.json();
        return isRecord(value) ? (value as VideoRouteRequestBody) : {};
    } catch {
        return {};
    }
}
