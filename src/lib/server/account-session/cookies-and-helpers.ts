import type { AccountSessionUser, NewApiUser } from '@/lib/new-api-account';
import { AccountGatewayError } from '@/lib/server/account-errors';
import { getActiveAccountIntegration, type ActiveAccountIntegration } from '@/lib/server/account-integrations';
import { decryptAccountSecret } from '@/lib/server/account-secret';
import type { NewApiRequestAuth } from '@/lib/server/new-api-adapter';
import { getConfiguredSiteOrigins, getRequestPublicOrigin, normalizeOrigin } from '@/lib/server/request-origin';
import type { AccountSessionRuntime } from '@/lib/server/schema';
import {
    ACCOUNT_SESSION_COOKIE,
    AUTH_FLOW_TTL_MS,
    DEFAULT_SESSION_TTL_MS,
    MAX_SESSION_TTL_MS,
    MIN_SESSION_TTL_MS,
    type AccountSessionHandle,
    type AccountSessionRecord,
    type AccountSessionTokenSource,
    type ExternalAuthFlowMetadata,
    type ShadowUserRecord
} from './types';

function parseBooleanRuntime(value: string | null | undefined): AccountSessionRuntime {
    if (value === 'tauri-desktop' || value === 'tauri-android') return value;
    return 'web';
}

export function normalizeAccountRuntime(value: unknown): AccountSessionRuntime {
    return parseBooleanRuntime(typeof value === 'string' ? value : undefined);
}

export function sessionTtlMs(): number {
    const configured = Number(process.env.ACCOUNT_SESSION_TTL_DAYS || '');
    if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_SESSION_TTL_MS;
    return Math.max(MIN_SESSION_TTL_MS, Math.min(MAX_SESSION_TTL_MS, Math.floor(configured * 86_400_000)));
}

export function normalizeTimestampMs(value: number | null | undefined): number | null {
    if (!Number.isFinite(value ?? Number.NaN)) return null;
    const numeric = Number(value);
    return Math.abs(numeric) < 100_000_000_000 ? numeric * 1000 : numeric;
}

export function timestampMs(value: Date | number | null | undefined): number | null {
    if (value instanceof Date) return value.getTime();
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parseJsonObject(value: string | null | undefined): Record<string, unknown> {
    if (!value) return {};
    try {
        const parsed = JSON.parse(value) as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

export function normalizeNextPath(value: unknown): string {
    if (typeof value !== 'string') return '/account';
    const candidate = value.trim();
    if (
        !candidate.startsWith('/') ||
        candidate.startsWith('//') ||
        candidate.includes('\\') ||
        /[\u0000-\u001f\u007f]/u.test(candidate) ||
        candidate.length > 2048
    ) {
        return '/account';
    }
    try {
        const parsed = new URL(candidate, 'https://placeholder.local');
        if (parsed.origin !== 'https://placeholder.local' || parsed.username || parsed.password) {
            return '/account';
        }
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
        return '/account';
    }
}

export function resolveAccountOAuthRedirectOrigin(request: Request, preferredOrigin?: string | null): string {
    return normalizeOrigin(preferredOrigin) || getConfiguredSiteOrigins()[0] || getRequestPublicOrigin(request);
}

export function externalFlowMetadata(value: string | null | undefined): ExternalAuthFlowMetadata {
    const parsed = parseJsonObject(value);
    return {
        runtime: normalizeAccountRuntime(parsed.runtime),
        nextPath: normalizeNextPath(parsed.nextPath)
    };
}

export function normalizeProviderSlug(value: unknown): string {
    const provider = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(provider)) {
        throw new AccountGatewayError('登录服务标识无效。', 400, 'invalid_request', false);
    }
    return provider;
}

export function snapshotForUser(user: NewApiUser): string {
    return JSON.stringify({
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        role: user.role,
        status: user.status,
        group: user.group,
        quota: user.quota,
        usedQuota: user.usedQuota,
        requestCount: user.requestCount,
        affiliateCode: user.affiliateCode,
        affiliateCount: user.affiliateCount,
        affiliateQuota: user.affiliateQuota
    });
}

export function userFromShadow(shadow: ShadowUserRecord): AccountSessionUser {
    const snapshot = parseJsonObject(shadow.snapshotJson);
    return {
        id: shadow.upstreamUserId,
        username: shadow.username,
        displayName: shadow.displayName,
        email: shadow.email || '',
        role: typeof shadow.upstreamRole === 'number' ? shadow.upstreamRole : null,
        status: typeof shadow.upstreamStatus === 'number' ? shadow.upstreamStatus : null,
        group: shadow.userGroup || '',
        quota: typeof snapshot.quota === 'number' ? snapshot.quota : 0,
        usedQuota: typeof snapshot.usedQuota === 'number' ? snapshot.usedQuota : 0,
        requestCount: typeof snapshot.requestCount === 'number' ? snapshot.requestCount : 0,
        affiliateCode: typeof snapshot.affiliateCode === 'string' ? snapshot.affiliateCode : '',
        affiliateCount: typeof snapshot.affiliateCount === 'number' ? snapshot.affiliateCount : 0,
        affiliateQuota: typeof snapshot.affiliateQuota === 'number' ? snapshot.affiliateQuota : 0,
        raw: {},
        shadowUserId: shadow.id,
        integrationId: shadow.integrationId,
        integrationEpoch: shadow.integrationEpoch,
        provisionState: shadow.provisionState,
        defaultUpstreamTokenId: shadow.defaultUpstreamTokenId
    };
}

export function requestIp(request: Request): string | null {
    return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip');
}

export function requestUserAgent(request: Request): string | null {
    return request.headers.get('user-agent')?.slice(0, 512) || null;
}

function cookieValue(request: Request, name: string): string | null {
    const header = request.headers.get('cookie');
    if (!header) return null;
    for (const segment of header.split(';')) {
        const separator = segment.indexOf('=');
        if (separator < 0) continue;
        const key = segment.slice(0, separator).trim();
        if (key === name) return decodeURIComponent(segment.slice(separator + 1).trim());
    }
    return null;
}

export function readAccountSessionToken(request: Request): {
    token: string | null;
    source: AccountSessionTokenSource | null;
} {
    const deviceHeader = request.headers.get('x-account-session')?.trim();
    if (deviceHeader) return { token: deviceHeader, source: 'bearer' };
    const authorization = request.headers.get('authorization')?.trim() || '';
    if (/^Bearer\s+/iu.test(authorization)) {
        const token = authorization.replace(/^Bearer\s+/iu, '').trim();
        if (token) return { token, source: 'bearer' };
    }
    const cookie = cookieValue(request, ACCOUNT_SESSION_COOKIE);
    return cookie ? { token: cookie, source: 'cookie' } : { token: null, source: null };
}

export function appendAccountSessionCookie(
    response: Response,
    token: string,
    expiresAt: number,
    request?: Request
): void {
    const secure = process.env.NODE_ENV === 'production' || request?.url.startsWith('https:');
    const attributes = [
        `${ACCOUNT_SESSION_COOKIE}=${encodeURIComponent(token)}`,
        'Path=/',
        'HttpOnly',
        'SameSite=Lax',
        `Max-Age=${Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))}`,
        `Expires=${new Date(expiresAt).toUTCString()}`
    ];
    if (secure) attributes.push('Secure');
    response.headers.append('Set-Cookie', attributes.join('; '));
}

export function appendClearedAccountSessionCookie(response: Response, request?: Request): void {
    const secure = process.env.NODE_ENV === 'production' || request?.url.startsWith('https:');
    const attributes = [`${ACCOUNT_SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
    if (secure) attributes.push('Secure');
    response.headers.append('Set-Cookie', attributes.join('; '));
}

export function upstreamAuthFromSession(session: AccountSessionRecord): NewApiRequestAuth {
    let accessToken: string | null = null;
    let upstreamCookie: string | null = null;
    try {
        accessToken = decryptAccountSecret(session.accessTokenCiphertext, `session-access:${session.id}`);
        upstreamCookie = decryptAccountSecret(session.upstreamCookieCiphertext, `session-cookie:${session.id}`);
    } catch {
        throw new AccountGatewayError('账户会话凭证无法解密。', 401, 'authentication_required', false);
    }
    if (!accessToken && !upstreamCookie && !session.upstreamSessionId) {
        throw new AccountGatewayError('账户会话已失效，请重新登录。', 401, 'authentication_required', false);
    }
    return { accessToken, upstreamCookie, upstreamSessionId: session.upstreamSessionId };
}

export function appExpiry(upstreamExpiry: number | null, now: number): number {
    const fallback = now + sessionTtlMs();
    if (!upstreamExpiry || upstreamExpiry <= now) return fallback;
    return Math.min(fallback, upstreamExpiry);
}

export async function buildSessionHandle(
    session: AccountSessionRecord,
    shadow: ShadowUserRecord,
    deviceToken?: string
): Promise<AccountSessionHandle> {
    return {
        sessionId: session.id,
        expiresAt: timestampMs(session.expiresAt) || Date.now(),
        user: userFromShadow(shadow),
        ...(deviceToken ? { deviceToken } : {})
    };
}

export function normalizeFlowExpiry(value: number | null, now = Date.now()): number {
    const upstream = normalizeTimestampMs(value);
    return upstream && upstream > now ? Math.min(upstream, now + AUTH_FLOW_TTL_MS) : now + AUTH_FLOW_TTL_MS;
}

function integrationUnavailable(active: ActiveAccountIntegration | null): AccountGatewayError | null {
    if (!active) return new AccountGatewayError('尚未配置可用的账户服务。', 503, 'integration_unavailable', true);
    if (active.record.healthStatus === 'retired' || active.record.healthStatus === 'incompatible') {
        return new AccountGatewayError('当前账户服务版本不兼容。', 502, 'integration_incompatible', false);
    }
    if (active.record.healthStatus === 'unreachable') {
        return new AccountGatewayError('账户服务暂时不可用。', 503, 'integration_unavailable', true);
    }
    return null;
}

export async function requireActiveIntegration(): Promise<ActiveAccountIntegration> {
    const active = await getActiveAccountIntegration();
    const error = integrationUnavailable(active);
    if (error) throw error;
    return active!;
}
