type UnknownRecord = Record<string, unknown>;

export type ApiErrorCode =
    | 'invalid_request'
    | 'missing_parameter'
    | 'configuration_required'
    | 'custom_base_url_requires_client_api_key'
    | 'direct_link_priority_blocked'
    | 'unsafe_url'
    | 'unsafe_ip'
    | 'rate_limit_exceeded'
    | 'server_fs_storage_disabled'
    | 'unsupported_model'
    | 'unsupported_capability'
    | 'streaming_not_supported'
    | 'streaming_unsupported_format'
    | 'incompatible_transparent_format'
    | 'mask_not_supported'
    | 'editing_not_supported'
    | 'model_discovery_not_supported'
    | 'empty_upstream_response'
    | 'upstream_error'
    | 'internal_error'
    | (string & {});

export type StructuredApiErrorPayload = {
    code: ApiErrorCode;
    message: string;
    params?: Record<string, string | number>;
    retryable?: boolean;
};

const MAX_ERROR_MESSAGE_LENGTH = 1200;
const CONFIGURATION_REQUIRED_CODE = 'configuration_required';

function isRecord(value: unknown): value is UnknownRecord {
    return typeof value === 'object' && value !== null;
}

function getStringField(record: UnknownRecord, key: string): string | undefined {
    const value = record[key];
    return typeof value === 'string' ? normalizeTextMessage(value) : undefined;
}

function normalizeTextMessage(value: string): string | undefined {
    const trimmed = value.trim();
    if (!trimmed) return undefined;

    const readableText = trimmed
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, ' ')
        .replace(/<[^>]+>/gu, ' ')
        .replace(/\s+/gu, ' ')
        .trim();
    const message = readableText || trimmed;

    return message.length > MAX_ERROR_MESSAGE_LENGTH ? `${message.slice(0, MAX_ERROR_MESSAGE_LENGTH)}…` : message;
}

function extractArrayMessage(value: unknown): string | undefined {
    if (!Array.isArray(value)) return undefined;

    for (const item of value) {
        const message = extractMessage(item);
        if (message) return message;
    }

    return undefined;
}

function extractMessage(value: unknown): string | undefined {
    if (typeof value === 'string') {
        return normalizeTextMessage(value);
    }

    if (value instanceof Error) {
        const nestedFromError = isRecord(value) && 'error' in value ? extractMessage(value.error) : undefined;
        const nestedFromCause = isRecord(value) && 'cause' in value ? extractMessage(value.cause) : undefined;
        return nestedFromError || nestedFromCause || normalizeTextMessage(value.message);
    }

    if (!isRecord(value)) {
        return undefined;
    }

    if ('error' in value) {
        const nestedMessage = extractMessage(value.error);
        if (nestedMessage) return nestedMessage;
    }

    const nestedData = extractMessage(value.data) || extractMessage(value.response) || extractMessage(value.body) || extractMessage(value.cause);
    if (nestedData) return nestedData;

    const arrayMessage = extractArrayMessage(value.errors);
    if (arrayMessage) return arrayMessage;

    return (
        getStringField(value, 'message') ||
        getStringField(value, 'error_description') ||
        getStringField(value, 'detail') ||
        getStringField(value, 'reason') ||
        getStringField(value, 'title')
    );
}

function extractMetadata(value: unknown): string[] {
    const target = isRecord(value) && 'error' in value && isRecord(value.error) ? value.error : value;
    if (!isRecord(target)) return [];

    const metadata: string[] = [];
    const code = getStringField(target, 'code');
    const type = getStringField(target, 'type');

    if (code?.toLowerCase() === CONFIGURATION_REQUIRED_CODE) return [];

    if (code) metadata.push(`code: ${code}`);
    if (type) metadata.push(`type: ${type}`);

    return metadata;
}

export function formatApiError(value: unknown, fallback = 'An unexpected error occurred.'): string {
    const message = extractMessage(value) || fallback;
    const metadata = extractMetadata(value);

    if (metadata.length === 0 || metadata.every((item) => message.includes(item))) {
        return message;
    }

    return `${message} (${metadata.join(', ')})`;
}

export function hasApiErrorPayload(value: unknown): boolean {
    return isRecord(value) && 'error' in value && Boolean(extractMessage(value.error));
}

function extractStatus(value: unknown): number | undefined {
    if (!isRecord(value)) return undefined;

    const status = value.status;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
        return status;
    }

    const statusCode = value.statusCode;
    if (typeof statusCode === 'number' && Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599) {
        return statusCode;
    }

    if ('error' in value) {
        return extractStatus(value.error);
    }

    return undefined;
}

export function getApiErrorStatus(value: unknown, fallback = 500): number {
    return extractStatus(value) ?? fallback;
}

function looksLikeJson(value: string): boolean {
    const trimmed = value.trim();
    return trimmed.startsWith('{') || trimmed.startsWith('[');
}

export async function readApiResponseBody(response: Response): Promise<unknown> {
    let text: string;
    try {
        text = await response.text();
    } catch {
        return {};
    }

    const trimmed = text.trim();
    if (!trimmed) return {};

    const contentType = response.headers.get('content-type')?.toLowerCase() || '';
    if (contentType.includes('application/json') || looksLikeJson(trimmed)) {
        try {
            return JSON.parse(trimmed) as unknown;
        } catch {
            return trimmed;
        }
    }

    return trimmed;
}

export function extractStructuredApiError(value: unknown): StructuredApiErrorPayload | null {
    if (!isRecord(value)) return null;

    const nested = isRecord(value.error) ? value.error : null;
    if (nested) {
        const code = getStringField(nested, 'code') ?? getStringField(value, 'code');
        const message = getStringField(nested, 'message') ?? extractMessage(nested);
        if (code && message) {
            const rawParams = isRecord(nested.params) ? nested.params : undefined;
            const params: Record<string, string | number> | undefined = rawParams
                ? Object.fromEntries(
                      Object.entries(rawParams).filter(
                          (entry): entry is [string, string | number] =>
                              typeof entry[1] === 'string' || typeof entry[1] === 'number'
                      )
                  )
                : undefined;
            const retryable = typeof nested.retryable === 'boolean' ? nested.retryable : undefined;
            return {
                code,
                message,
                ...(params && Object.keys(params).length > 0 ? { params } : {}),
                ...(retryable !== undefined ? { retryable } : {})
            };
        }
    }

    const topCode = getStringField(value, 'code');
    const topMessage =
        getStringField(value, 'message') ?? (typeof value.error === 'string' ? normalizeTextMessage(value.error) : undefined);
    if (topCode && topMessage) {
        return { code: topCode, message: topMessage };
    }

    return null;
}

export function formatStructuredApiError(
    value: unknown,
    options: {
        translate?: (code: ApiErrorCode, params?: Record<string, string | number>) => string | null | undefined;
        fallback?: string;
    } = {}
): string {
    const structured = extractStructuredApiError(value);
    if (structured) {
        const translated = options.translate?.(structured.code, structured.params);
        if (typeof translated === 'string' && translated.trim()) {
            return translated.trim();
        }
        return structured.message;
    }

    return formatApiError(value, options.fallback);
}

export async function getApiResponseErrorMessage(response: Response, fallback: string): Promise<string> {
    const body = await readApiResponseBody(response);
    return formatApiError(body, response.statusText || fallback);
}
