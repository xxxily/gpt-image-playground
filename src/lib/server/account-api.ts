import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import {
    appendAccountSessionCookie,
    readAccountSessionToken,
    type AccountLoginResult,
    type AccountRegisterResult
} from '@/lib/server/account-session';
import {
    getConfiguredSiteOrigins,
    getForwardedRequestOrigin,
    getRequestPublicOrigin,
    normalizeOrigin,
    parseConfiguredOrigins
} from '@/lib/server/request-origin';
import { checkInMemoryRateLimit, hashSha256Hex, randomToken } from '@/lib/server/security';
import { NextRequest, NextResponse } from 'next/server';
import type { z } from 'zod';

const CLIENT_ORIGINS_ENV = 'ACCOUNT_GATEWAY_CLIENT_ORIGINS';

function allowedOrigins(request: NextRequest): Set<string> {
    return new Set(
        [
            request.nextUrl.origin,
            getRequestPublicOrigin(request),
            getForwardedRequestOrigin(request.headers, request.url),
            ...getConfiguredSiteOrigins(),
            ...parseConfiguredOrigins([process.env[CLIENT_ORIGINS_ENV]])
        ].flatMap((origin) => (origin ? [origin] : []))
    );
}

function requestOrigin(request: NextRequest): string | null {
    return normalizeOrigin(request.headers.get('origin'));
}

export function assertAccountMutationOrigin(request: NextRequest): void {
    const fetchSite = request.headers.get('sec-fetch-site');
    const sessionSource = readAccountSessionToken(request).source;
    if (sessionSource === 'bearer') return;
    const rawOrigin = request.headers.get('origin');
    const origin = requestOrigin(request);
    if (rawOrigin && (!origin || !allowedOrigins(request).has(origin))) {
        throw new AccountGatewayError('请求来源不合法。', 403, 'invalid_request', false);
    }
    if (fetchSite === 'cross-site' && (!origin || !allowedOrigins(request).has(origin))) {
        throw new AccountGatewayError('请求来源不合法。', 403, 'invalid_request', false);
    }
}

function applyAccountHeaders(request: NextRequest, response: NextResponse, requestId: string): NextResponse {
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Request-Id', requestId);
    const origin = requestOrigin(request);
    if (origin && allowedOrigins(request).has(origin)) {
        response.headers.set('Access-Control-Allow-Origin', origin);
        response.headers.set('Access-Control-Allow-Credentials', 'true');
        response.headers.append('Vary', 'Origin');
    }
    return response;
}

export function accountJson<T>(request: NextRequest, body: T, init?: ResponseInit): NextResponse<T> {
    const requestId = request.headers.get('x-request-id')?.trim().slice(0, 128) || randomToken(12);
    return applyAccountHeaders(request, NextResponse.json(body, init), requestId) as NextResponse<T>;
}

export function accountJsonError(request: NextRequest, error: unknown): NextResponse {
    const mapped = toAccountGatewayError(error);
    const requestId = request.headers.get('x-request-id')?.trim().slice(0, 128) || randomToken(12);
    const response = NextResponse.json(
        {
            error: {
                code: mapped.code,
                retryable: mapped.retryable,
                messageKey: mapped.messageKey,
                message: mapped.message,
                requestId,
                ...(mapped.details ? { details: mapped.details } : {})
            }
        },
        { status: mapped.status }
    );
    return applyAccountHeaders(request, response, requestId);
}

export function accountLoginJson(request: NextRequest, result: AccountLoginResult, status = 200): NextResponse {
    if (result.kind === 'pending') return accountJson(request, result, { status });
    const response = accountJson(request, { kind: result.kind, session: result.session }, { status });
    if (!result.session.deviceToken) {
        appendAccountSessionCookie(response, result.sessionToken, result.session.expiresAt, request);
    }
    return response;
}

export function accountRegisterJson(request: NextRequest, result: AccountRegisterResult): NextResponse {
    const authentication = result.authentication;
    const response = accountJson(
        request,
        {
            registered: true,
            authentication:
                authentication?.kind === 'authenticated'
                    ? { kind: authentication.kind, session: authentication.session }
                    : authentication
        },
        { status: 201 }
    );
    if (authentication?.kind === 'authenticated' && !authentication.session.deviceToken) {
        appendAccountSessionCookie(response, authentication.sessionToken, authentication.session.expiresAt, request);
    }
    return response;
}

export function accountOptions(request: NextRequest): NextResponse {
    const requestId = randomToken(12);
    const response = new NextResponse(null, { status: 204 });
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    response.headers.set(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Account-Session, X-Request-Id, X-Turnstile-Token'
    );
    response.headers.set('Access-Control-Max-Age', '600');
    return applyAccountHeaders(request, response, requestId);
}

export async function parseAccountJson<TSchema extends z.ZodTypeAny>(
    request: NextRequest,
    schema: TSchema
): Promise<z.infer<TSchema>> {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
        throw new AccountGatewayError(
            parsed.error.issues[0]?.message || '请求参数无效。',
            400,
            'invalid_request',
            false
        );
    }
    return parsed.data;
}

function clientRateLimitKey(request: Request, scope: string, identity = ''): string {
    const ip =
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown';
    const userAgent = request.headers.get('user-agent')?.slice(0, 160) || '';
    return `account:${scope}:${hashSha256Hex(`${ip}|${userAgent}|${identity.toLowerCase()}`)}`;
}

export function enforceAccountRateLimit(
    request: Request,
    scope: string,
    limit: number,
    windowMs: number,
    identity = ''
): void {
    const result = checkInMemoryRateLimit(clientRateLimitKey(request, scope, identity), limit, windowMs);
    if (!result.ok) {
        throw new AccountGatewayError('请求过于频繁，请稍后重试。', 429, 'upstream_rate_limited', true, undefined, {
            retryAfterSeconds: Math.max(1, Math.ceil((result.retryAfterMs || 1000) / 1000))
        });
    }
}
