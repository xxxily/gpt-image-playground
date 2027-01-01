import {
    formatApiError,
    getApiErrorStatus,
    type ApiErrorCode,
    type StructuredApiErrorPayload
} from '@/lib/api-error';
import {
    ProtocolError,
    serializedEndpointSchema,
    type SerializedEndpointPayload
} from '@/lib/protocols/types';
import {
    resolveServerProxyCredentials,
    type ServerProxyCredentialsInput
} from '@/lib/server/proxy-credentials';
import { checkInMemoryRateLimit, getRateLimitClientIp } from '@/lib/server/security';
import { createServerLogger } from '@/lib/server/server-logger';
import { UpstreamFetchError } from '@/lib/server/upstream-fetch';
import { validatePublicHttpBaseUrl } from '@/lib/server-url-safety';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export type ApiRouteErrorInput = {
    code: ApiErrorCode;
    message: string;
    status: number;
    params?: Record<string, string | number>;
    retryable?: boolean;
    headers?: HeadersInit;
    cause?: unknown;
};

export class ApiRouteError extends Error {
    readonly code: ApiErrorCode;
    readonly status: number;
    readonly params?: Record<string, string | number>;
    readonly retryable?: boolean;
    readonly headers?: HeadersInit;

    constructor(input: ApiRouteErrorInput) {
        super(input.message, input.cause ? { cause: input.cause } : undefined);
        this.name = 'ApiRouteError';
        this.code = input.code;
        this.status = input.status;
        this.params = input.params;
        this.retryable = input.retryable;
        this.headers = input.headers;
    }
}

export type ApiErrorResponseBody = {
    error: StructuredApiErrorPayload;
    code: ApiErrorCode;
};

export function createApiErrorResponse(input: {
    code: ApiErrorCode;
    message: string;
    status: number;
    params?: Record<string, string | number>;
    retryable?: boolean;
    headers?: HeadersInit;
}): NextResponse<ApiErrorResponseBody> {
    const payload: StructuredApiErrorPayload = {
        code: input.code,
        message: input.message,
        ...(input.params && Object.keys(input.params).length > 0 ? { params: input.params } : {}),
        ...(input.retryable !== undefined ? { retryable: input.retryable } : {})
    };
    return NextResponse.json(
        {
            error: payload,
            code: input.code
        },
        {
            status: input.status,
            ...(input.headers ? { headers: input.headers } : {})
        }
    );
}

export async function parseJsonWithSchema<TSchema extends z.ZodTypeAny>(
    request: NextRequest,
    schema: TSchema
): Promise<z.infer<TSchema>> {
    let raw: unknown;
    try {
        raw = await request.json();
    } catch {
        throw new ApiRouteError({
            code: 'invalid_request',
            message: 'Invalid JSON request body.',
            status: 400
        });
    }

    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new ApiRouteError({
            code: 'invalid_request',
            message: firstIssue?.message || 'Request payload validation failed.',
            status: 400,
            ...(firstIssue?.path.length ? { params: { field: firstIssue.path.join('.') } } : {})
        });
    }

    return parsed.data;
}

export function parseFormDataWithSchema<TSchema extends z.ZodTypeAny>(
    formData: FormData,
    schema: TSchema
): z.infer<TSchema> {
    const entries: Record<string, string> = {};
    for (const [key, value] of formData.entries()) {
        if (typeof value === 'string') {
            entries[key] = value;
        }
    }

    const parsed = schema.safeParse(entries);
    if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new ApiRouteError({
            code: 'invalid_request',
            message: firstIssue?.message || 'Form data validation failed.',
            status: 400,
            ...(firstIssue?.path.length ? { params: { field: firstIssue.path.join('.') } } : {})
        });
    }

    return parsed.data;
}

export function parseSerializedEndpointFormField(
    raw: FormDataEntryValue | null
): SerializedEndpointPayload | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    let parsedJson: unknown;
    try {
        parsedJson = JSON.parse(raw);
    } catch {
        throw new ApiRouteError({
            code: 'invalid_request',
            message: 'Invalid endpoint JSON payload.',
            status: 400,
            params: { field: 'endpoint' }
        });
    }

    const result = serializedEndpointSchema.safeParse(parsedJson);
    if (!result.success) {
        throw new ApiRouteError({
            code: 'invalid_request',
            message: result.error.issues[0]?.message || 'Invalid endpoint payload.',
            status: 400,
            params: { field: 'endpoint' }
        });
    }

    return result.data;
}

export function resolveValidatedServerProxyCredentials(
    input: ServerProxyCredentialsInput & { scopeLabel: string }
): {
    apiKey: string | undefined;
    apiBaseUrl: string | undefined;
    usesCustomBaseUrl: boolean;
    apiKeySource: 'client' | 'env' | 'none';
    baseUrlSource: 'client' | 'env' | 'default';
} {
    if (input.clientApiBaseUrl) {
        const safety = validatePublicHttpBaseUrl(input.clientApiBaseUrl);
        if (!safety.ok) {
            throw new ApiRouteError({
                code: 'unsafe_url',
                message: `${input.scopeLabel} API Base URL is unsafe: ${safety.reason}`,
                status: 400,
                params: { reason: safety.reason }
            });
        }
    }

    const resolved = resolveServerProxyCredentials(input);
    if (!resolved.ok) {
        throw new ApiRouteError({
            code: resolved.code,
            message: resolved.error,
            status: 400
        });
    }

    if (resolved.apiBaseUrl) {
        const safety = validatePublicHttpBaseUrl(resolved.apiBaseUrl);
        if (!safety.ok) {
            throw new ApiRouteError({
                code: 'unsafe_url',
                message: `${input.scopeLabel} API Base URL is unsafe: ${safety.reason}`,
                status: 400,
                params: { reason: safety.reason }
            });
        }
    }

    return {
        apiKey: resolved.apiKey,
        apiBaseUrl: resolved.apiBaseUrl,
        usesCustomBaseUrl: resolved.usesCustomBaseUrl,
        apiKeySource: resolved.apiKeySource,
        baseUrlSource: resolved.baseUrlSource
    };
}

export type ApiRouteRateLimitConfig = {
    bucket: string;
    limit: number;
    windowMs: number;
    key?: (request: NextRequest) => string;
};

export type ApiRouteContext = {
    request: NextRequest;
    logger: ReturnType<typeof createServerLogger>;
};

export type CreateApiRouteOptions = {
    loggerScope: string;
    rateLimit?: ApiRouteRateLimitConfig;
    directLinkCheck?: (request: NextRequest) => string | null | Promise<string | null>;
    fallbackErrorMessage?: string;
    handler: (ctx: ApiRouteContext) => Promise<Response> | Response;
};

function mapUnknownErrorToResponse(
    error: unknown,
    logger: ReturnType<typeof createServerLogger>,
    fallbackErrorMessage: string
): NextResponse<ApiErrorResponseBody> {
    if (error instanceof ApiRouteError) {
        return createApiErrorResponse({
            code: error.code,
            message: error.message,
            status: error.status,
            params: error.params,
            retryable: error.retryable,
            headers: error.headers
        });
    }

    if (error instanceof ProtocolError) {
        return createApiErrorResponse({
            code: error.code,
            message: error.message,
            status: error.status,
            params: error.params,
            retryable: error.retryable
        });
    }

    if (error instanceof UpstreamFetchError) {
        return createApiErrorResponse({
            code: error.code,
            message: error.message,
            status: error.status,
            retryable: error.status === 502 || error.status === 504
        });
    }

    if (error instanceof z.ZodError) {
        const firstIssue = error.issues[0];
        return createApiErrorResponse({
            code: 'invalid_request',
            message: firstIssue?.message || 'Request validation failed.',
            status: 400,
            ...(firstIssue?.path.length ? { params: { field: firstIssue.path.join('.') } } : {})
        });
    }

    logger.error('api route execution failed', { error });
    const status = getApiErrorStatus(error, 500);
    return createApiErrorResponse({
        code: status >= 500 ? 'internal_error' : 'upstream_error',
        message: formatApiError(error, fallbackErrorMessage),
        status,
        retryable: status === 429 || status >= 500
    });
}

export function createApiRoute(options: CreateApiRouteOptions): (request: NextRequest) => Promise<Response> {
    const logger = createServerLogger(options.loggerScope);
    const fallbackErrorMessage = options.fallbackErrorMessage || 'An unexpected error occurred.';

    return async (request: NextRequest): Promise<Response> => {
        try {
            if (options.rateLimit) {
                const key = options.rateLimit.key
                    ? options.rateLimit.key(request)
                    : `${options.rateLimit.bucket}:${getRateLimitClientIp(request)}`;
                const verdict = checkInMemoryRateLimit(key, options.rateLimit.limit, options.rateLimit.windowMs);
                if (!verdict.ok) {
                    const retryAfterSeconds = Math.max(1, Math.ceil((verdict.retryAfterMs ?? 1000) / 1000));
                    return createApiErrorResponse({
                        code: 'rate_limit_exceeded',
                        message: 'Too many requests. Please retry later.',
                        status: 429,
                        params: { retryAfterSeconds },
                        retryable: true,
                        headers: { 'Retry-After': String(retryAfterSeconds) }
                    });
                }
            }

            if (options.directLinkCheck) {
                const blockedMessage = await options.directLinkCheck(request);
                if (blockedMessage) {
                    return createApiErrorResponse({
                        code: 'direct_link_priority_blocked',
                        message: blockedMessage,
                        status: 400
                    });
                }
            }

            return await options.handler({ request, logger });
        } catch (error) {
            return mapUnknownErrorToResponse(error, logger, fallbackErrorMessage);
        }
    };
}
