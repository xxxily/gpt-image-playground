import type {
    AccountSessionUser,
    NewApiAuthMaterial,
    NewApiAuthMethod,
    NewApiCapabilities,
    NewApiTelegramAuthorization,
    NewApiToken,
    NewApiUser
} from '@/lib/new-api-account';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import {
    getActiveAccountIntegration,
    getActiveAccountIntegrationCapabilities,
    getActiveAccountIntegrationPublicSummary,
    type ActiveAccountIntegration
} from '@/lib/server/account-integrations';
import { accountSecretFingerprint, decryptAccountSecret, encryptAccountSecret } from '@/lib/server/account-secret';
import { getServerDatabaseReady, getSqliteClient } from '@/lib/server/db';
import {
    beginNewApiPasskeyLogin,
    completeNewApiOAuth,
    createNewApiToken,
    createNewApiOAuthFlow,
    deleteNewApiToken,
    finishNewApiPasskeyLogin,
    getNewApiSelf,
    listNewApiTokens,
    loginNewApi,
    loginNewApiWithTelegram,
    loginNewApiWithWechat,
    logoutNewApi,
    refreshNewApiSession,
    registerNewApi,
    revealNewApiToken,
    verifyNewApi2FA,
    NewApiAdapterError,
    type NewApiRequestAuth
} from '@/lib/server/new-api-adapter';
import {
    accountAuthFlows,
    accountSessions,
    accountShadowUsers,
    accountTokenBindings,
    type AccountSessionRuntime,
    type AccountSessionStatus
} from '@/lib/server/schema';
import { hashSha256Hex, randomToken, sanitizePlainText } from '@/lib/server/security';
import { and, desc, eq, ne } from 'drizzle-orm';

export const ACCOUNT_SESSION_COOKIE = 'gpt_image_account_session';

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_SESSION_TTL_MS = 60 * 60 * 1000;
const MAX_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const AUTH_FLOW_TTL_MS = 10 * 60 * 1000;
const REFRESH_LEEWAY_MS = 60 * 1000;
const USER_SYNC_INTERVAL_MS = 60 * 1000;
const TOKEN_NAME = process.env.ACCOUNT_DEFAULT_TOKEN_NAME?.trim() || 'GPT Image Playground 默认 API Key';
const refreshPromises = new Map<string, Promise<AccountSessionRefreshResult>>();

type AccountSessionRecord = typeof accountSessions.$inferSelect;
type ShadowUserRecord = typeof accountShadowUsers.$inferSelect;
type AuthFlowRecord = typeof accountAuthFlows.$inferSelect;

export type AccountSessionRequestRuntime = AccountSessionRuntime;

export type AccountSessionHandle = {
    sessionId: string;
    expiresAt: number;
    user: AccountSessionUser;
    deviceToken?: string;
};

export type AccountLoginPending = {
    kind: 'pending';
    flowId: string;
    method: '2fa';
    expiresAt: number;
};

export type AccountLoginAuthenticated = {
    kind: 'authenticated';
    session: AccountSessionHandle;
    sessionToken: string;
};

export type AccountLoginResult = AccountLoginPending | AccountLoginAuthenticated;

export type AccountRegisterResult = {
    registered: true;
    authentication: AccountLoginResult | null;
};

export type AccountSessionContext = {
    session: AccountSessionRecord;
    shadowUser: ShadowUserRecord;
    user: AccountSessionUser;
    integration: ActiveAccountIntegration;
    upstreamAuth: NewApiRequestAuth;
    rawSessionToken: string;
};

export type AccountTokenCredential = {
    tokenId: string;
    apiKey: string;
    keyPrefix: string;
    fingerprint: string;
    integrationId: string;
    integrationEpoch: number;
};

export type AccountSessionSummary = {
    id: string;
    loginMethod: string;
    runtime: AccountSessionRuntime;
    status: AccountSessionStatus;
    ip: string | null;
    userAgent: string | null;
    createdAt: number;
    updatedAt: number;
    lastUsedAt: number;
    expiresAt: number;
    current: boolean;
};

export type AccountSessionRefreshResult = {
    token: string;
    context: AccountSessionContext;
};

export type AccountOAuthMethod = Extract<
    NewApiAuthMethod,
    'github' | 'discord' | 'linuxdo' | 'oidc' | 'custom-oauth'
>;

export type AccountOAuthStartResult = {
    authorizeUrl: string;
    expiresAt: number;
};

export type AccountPasskeyBeginResult = {
    flowId: string;
    expiresAt: number;
    options: Record<string, unknown>;
};

type ExternalAuthFlowMetadata = {
    runtime: AccountSessionRuntime;
    nextPath: string;
};

type AccountLegalConsent = {
    userAgreementAccepted?: boolean;
    privacyPolicyAccepted?: boolean;
};

function parseBooleanRuntime(value: string | null | undefined): AccountSessionRuntime {
    if (value === 'tauri-desktop' || value === 'tauri-android') return value;
    return 'web';
}

export function normalizeAccountRuntime(value: unknown): AccountSessionRuntime {
    return parseBooleanRuntime(typeof value === 'string' ? value : undefined);
}

function sessionTtlMs(): number {
    const configured = Number(process.env.ACCOUNT_SESSION_TTL_DAYS || '');
    if (!Number.isFinite(configured) || configured <= 0) return DEFAULT_SESSION_TTL_MS;
    return Math.max(MIN_SESSION_TTL_MS, Math.min(MAX_SESSION_TTL_MS, Math.floor(configured * 86_400_000)));
}

function normalizeTimestampMs(value: number | null | undefined): number | null {
    if (!Number.isFinite(value ?? Number.NaN)) return null;
    const numeric = Number(value);
    return Math.abs(numeric) < 100_000_000_000 ? numeric * 1000 : numeric;
}

function timestampMs(value: Date | number | null | undefined): number | null {
    if (value instanceof Date) return value.getTime();
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseJsonObject(value: string | null | undefined): Record<string, unknown> {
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

function externalFlowMetadata(value: string | null | undefined): ExternalAuthFlowMetadata {
    const parsed = parseJsonObject(value);
    return {
        runtime: normalizeAccountRuntime(parsed.runtime),
        nextPath: normalizeNextPath(parsed.nextPath)
    };
}

function normalizeNextPath(value: unknown): string {
    if (typeof value !== 'string') return '/account';
    const candidate = value.trim();
    return candidate.startsWith('/') && !candidate.startsWith('//') && candidate.length <= 2048
        ? candidate
        : '/account';
}

function normalizeProviderSlug(value: unknown): string {
    const provider = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(provider)) {
        throw new AccountGatewayError('登录服务标识无效。', 400, 'invalid_request', false);
    }
    return provider;
}

function snapshotForUser(user: NewApiUser): string {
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

function userFromShadow(shadow: ShadowUserRecord): AccountSessionUser {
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

function requestIp(request: Request): string | null {
    return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip');
}

function requestUserAgent(request: Request): string | null {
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

export type AccountSessionTokenSource = 'cookie' | 'bearer';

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

function upstreamAuthFromSession(session: AccountSessionRecord): NewApiRequestAuth {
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

async function findShadowUser(
    integrationId: string,
    integrationEpoch: number,
    upstreamUserId: string
): Promise<ShadowUserRecord | null> {
    const db = await getServerDatabaseReady();
    const [shadow] = await db
        .select()
        .from(accountShadowUsers)
        .where(
            and(
                eq(accountShadowUsers.integrationId, integrationId),
                eq(accountShadowUsers.integrationEpoch, integrationEpoch),
                eq(accountShadowUsers.upstreamUserId, upstreamUserId)
            )
        )
        .limit(1);
    return shadow || null;
}

async function upsertShadowUser(
    integrationId: string,
    integrationEpoch: number,
    user: NewApiUser
): Promise<ShadowUserRecord> {
    const now = Date.now();
    const client = getSqliteClient();
    client
        .prepare(
            `INSERT INTO "account_shadow_users"
                ("id", "integrationId", "integrationEpoch", "upstreamUserId", "username", "displayName", "email",
                 "upstreamRole", "upstreamStatus", "userGroup", "snapshotJson", "lastSyncedAt", "updatedAt")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT ("integrationId", "integrationEpoch", "upstreamUserId") DO UPDATE SET
                "username" = excluded."username",
                "displayName" = excluded."displayName",
                "email" = excluded."email",
                "upstreamRole" = excluded."upstreamRole",
                "upstreamStatus" = excluded."upstreamStatus",
                "userGroup" = excluded."userGroup",
                "snapshotJson" = excluded."snapshotJson",
                "lastSyncedAt" = excluded."lastSyncedAt",
                "updatedAt" = excluded."updatedAt";`
        )
        .run(
            randomToken(16),
            integrationId,
            integrationEpoch,
            user.id,
            user.username || user.email || user.id,
            user.displayName || user.username || user.id,
            user.email || null,
            user.role,
            user.status,
            user.group || null,
            snapshotForUser(user),
            now,
            now
        );

    const shadow = await findShadowUser(integrationId, integrationEpoch, user.id);
    if (!shadow) throw new Error('无法建立账户影子身份。');
    return shadow;
}

async function updateShadowFromUser(shadow: ShadowUserRecord, user: NewApiUser): Promise<ShadowUserRecord> {
    const db = await getServerDatabaseReady();
    const [updated] = await db
        .update(accountShadowUsers)
        .set({
            username: user.username || user.email || shadow.username,
            displayName: user.displayName || user.username || shadow.displayName,
            email: user.email || null,
            upstreamRole: user.role,
            upstreamStatus: user.status,
            userGroup: user.group || null,
            snapshotJson: snapshotForUser(user),
            lastSyncedAt: new Date(),
            updatedAt: new Date()
        })
        .where(eq(accountShadowUsers.id, shadow.id))
        .returning();
    return updated || shadow;
}

function appExpiry(upstreamExpiry: number | null, now: number): number {
    const fallback = now + sessionTtlMs();
    if (!upstreamExpiry || upstreamExpiry <= now) return fallback;
    return Math.min(fallback, upstreamExpiry);
}

async function buildSessionHandle(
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

function normalizeFlowExpiry(value: number | null, now = Date.now()): number {
    const upstream = normalizeTimestampMs(value);
    return upstream && upstream > now ? Math.min(upstream, now + AUTH_FLOW_TTL_MS) : now + AUTH_FLOW_TTL_MS;
}

async function createAuthFlow(
    active: ActiveAccountIntegration,
    upstreamFlowToken: string,
    provider: string,
    request: Request,
    runtime: AccountSessionRuntime,
    expiresAt: number
): Promise<AccountLoginPending> {
    const id = randomToken(18);
    const db = await getServerDatabaseReady();
    await db.insert(accountAuthFlows).values({
        id,
        integrationId: active.record.id,
        integrationEpoch: active.record.integrationEpoch,
        purpose: 'login-2fa',
        provider,
        upstreamFlowCiphertext: encryptAccountSecret(upstreamFlowToken, `auth-flow:${id}`),
        metadataJson: JSON.stringify({
            runtime,
            ip: requestIp(request),
            userAgent: requestUserAgent(request)
        }),
        expiresAt: new Date(expiresAt),
        createdAt: new Date()
    });
    return { kind: 'pending', flowId: id, method: '2fa', expiresAt };
}

async function getAuthFlow(id: string): Promise<AuthFlowRecord | null> {
    const db = await getServerDatabaseReady();
    const [flow] = await db.select().from(accountAuthFlows).where(eq(accountAuthFlows.id, id)).limit(1);
    return flow || null;
}

async function consumeAuthFlow(flow: AuthFlowRecord): Promise<string> {
    const now = Date.now();
    if (flow.consumedAt || timestampMs(flow.expiresAt)! <= now) {
        throw new AccountGatewayError('验证流程已过期，请重新登录。', 410, 'authentication_required', false);
    }
    const client = getSqliteClient();
    const claimed = client
        .prepare(
            `UPDATE "account_auth_flows" SET "consumedAt" = ?
             WHERE "id" = ? AND "consumedAt" IS NULL AND "expiresAt" > ?;`
        )
        .run(-1, flow.id, now);
    if (!claimed.changes) {
        throw new AccountGatewayError('验证流程已被使用或已过期。', 409, 'conflict', false);
    }
    try {
        const secret = decryptAccountSecret(flow.upstreamFlowCiphertext, `auth-flow:${flow.id}`);
        if (!secret) throw new Error('missing flow secret');
        return secret;
    } catch {
        client
            .prepare(`UPDATE "account_auth_flows" SET "consumedAt" = NULL WHERE "id" = ? AND "consumedAt" = -1;`)
            .run(flow.id);
        throw new AccountGatewayError('验证流程已失效，请重新登录。', 410, 'authentication_required', false);
    }
}

async function finishClaimedAuthFlow(flowId: string): Promise<void> {
    const db = await getServerDatabaseReady();
    await db.update(accountAuthFlows).set({ consumedAt: new Date() }).where(eq(accountAuthFlows.id, flowId));
}

function oauthFlowId(state: string): string {
    return hashSha256Hex(`account-oauth:${state}`);
}

async function createExternalAuthFlow(
    active: ActiveAccountIntegration,
    input: {
        purpose: 'external-oauth' | 'passkey-login';
        provider: string;
        upstreamFlowToken: string;
        request: Request;
        runtime: AccountSessionRuntime;
        nextPath?: string;
        expiresAt: number;
        id?: string;
    }
): Promise<AuthFlowRecord> {
    const id = input.id || randomToken(18);
    const db = await getServerDatabaseReady();
    const [flow] = await db
        .insert(accountAuthFlows)
        .values({
            id,
            integrationId: active.record.id,
            integrationEpoch: active.record.integrationEpoch,
            purpose: input.purpose,
            provider: input.provider,
            upstreamFlowCiphertext: encryptAccountSecret(input.upstreamFlowToken, `auth-flow:${id}`),
            metadataJson: JSON.stringify({
                runtime: input.runtime,
                nextPath: normalizeNextPath(input.nextPath),
                ip: requestIp(input.request),
                userAgent: requestUserAgent(input.request)
            }),
            expiresAt: new Date(input.expiresAt),
            createdAt: new Date()
        })
        .returning();
    if (!flow) throw new Error('无法创建账户认证流程。');
    return flow;
}

async function requireExternalAuthFlow(
    id: string,
    purpose: 'external-oauth' | 'passkey-login',
    provider: string
): Promise<{ flow: AuthFlowRecord; active: ActiveAccountIntegration; metadata: ExternalAuthFlowMetadata }> {
    const flow = await getAuthFlow(id);
    if (!flow || flow.purpose !== purpose || flow.provider !== provider) {
        throw new AccountGatewayError('登录流程不存在或已失效。', 410, 'authentication_required', false);
    }
    const active = await requireActiveIntegration();
    if (flow.integrationId !== active.record.id || flow.integrationEpoch !== active.record.integrationEpoch) {
        throw new AccountGatewayError('登录流程所属的账户服务已切换。', 409, 'conflict', false);
    }
    return { flow, active, metadata: externalFlowMetadata(flow.metadataJson) };
}

function requireGatewayOrigin(active: ActiveAccountIntegration): string {
    if (active.record.callbackMode === 'disabled' || !active.record.gatewayOrigin) {
        throw new AccountGatewayError('当前登录方式尚未配置回调地址。', 409, 'callback_not_configured', false);
    }
    return active.record.gatewayOrigin;
}

async function requireReadyAuthMethod(method: NewApiAuthMethod, providerSlug?: string) {
    const [active, capabilities, summary] = await Promise.all([
        requireActiveIntegration(),
        getActiveAccountIntegrationCapabilities(),
        getActiveAccountIntegrationPublicSummary()
    ]);
    const available = summary.authMethods.some(
        (candidate) =>
            candidate.method === method &&
            candidate.state === 'ready' &&
            (method !== 'custom-oauth' || candidate.providerSlug === providerSlug)
    );
    if (!available || !capabilities) {
        throw new AccountGatewayError('当前登录方式尚未配置完成。', 409, 'callback_not_configured', false);
    }
    return { active, capabilities };
}

async function requireExternalLegalConsent(input: AccountLegalConsent): Promise<void> {
    const summary = await getActiveAccountIntegrationPublicSummary();
    if (summary.userAgreementEnabled && input.userAgreementAccepted !== true) {
        throw new AccountGatewayError('请先同意用户协议。', 400, 'invalid_request', false);
    }
    if (summary.privacyPolicyEnabled && input.privacyPolicyAccepted !== true) {
        throw new AccountGatewayError('请先同意隐私政策。', 400, 'invalid_request', false);
    }
}

function authorizationUrl(
    method: AccountOAuthMethod,
    provider: string,
    capabilities: NewApiCapabilities,
    gatewayOrigin: string,
    state: string
): string {
    const callbackUrl = new URL(`/oauth/${provider}`, gatewayOrigin).toString();
    let url: URL;
    if (method === 'github') {
        url = new URL('https://github.com/login/oauth/authorize');
        url.searchParams.set('client_id', capabilities.oauth.github.clientId);
        url.searchParams.set('scope', 'user:email');
    } else if (method === 'discord') {
        url = new URL('https://discord.com/oauth2/authorize');
        url.searchParams.set('client_id', capabilities.oauth.discord.clientId);
        url.searchParams.set('redirect_uri', callbackUrl);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('scope', 'identify openid');
    } else if (method === 'linuxdo') {
        url = new URL('https://connect.linux.do/oauth2/authorize');
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('client_id', capabilities.oauth.linuxdo.clientId);
    } else if (method === 'oidc') {
        url = new URL(capabilities.oauth.oidc.authorizationEndpoint);
        url.searchParams.set('client_id', capabilities.oauth.oidc.clientId);
        url.searchParams.set('redirect_uri', callbackUrl);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('scope', 'openid profile email');
    } else {
        const custom = capabilities.oauth.custom.find((candidate) => candidate.slug === provider);
        if (!custom?.authorizationEndpoint || !custom.clientId) {
            throw new AccountGatewayError('OAuth 服务配置不完整。', 409, 'callback_not_configured', false);
        }
        url = new URL(custom.authorizationEndpoint);
        url.searchParams.set('client_id', custom.clientId);
        url.searchParams.set('redirect_uri', callbackUrl);
        url.searchParams.set('response_type', 'code');
        if (custom.scopes) url.searchParams.set('scope', custom.scopes);
    }
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
        throw new AccountGatewayError('OAuth 授权地址不安全。', 409, 'callback_not_configured', false);
    }
    url.searchParams.set('state', state);
    return url.toString();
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

async function requireActiveIntegration(): Promise<ActiveAccountIntegration> {
    const active = await getActiveAccountIntegration();
    const error = integrationUnavailable(active);
    if (error) throw error;
    return active!;
}

function authMaterialForSession(session: AccountSessionRecord): NewApiRequestAuth {
    return upstreamAuthFromSession(session);
}

function refreshNeeded(session: AccountSessionRecord, now = Date.now()): boolean {
    const accessExpiry = timestampMs(session.accessTokenExpiresAt);
    const upstreamExpiry = timestampMs(session.upstreamSessionExpiresAt);
    return Boolean(
        (accessExpiry && accessExpiry <= now + REFRESH_LEEWAY_MS) ||
        (!accessExpiry && upstreamExpiry && upstreamExpiry <= now + REFRESH_LEEWAY_MS)
    );
}

async function resolveSessionByToken(
    token: string,
    options: { refresh: boolean; syncUser: boolean }
): Promise<AccountSessionContext> {
    const tokenHash = hashSha256Hex(token);
    const db = await getServerDatabaseReady();
    const [session] = await db
        .select()
        .from(accountSessions)
        .where(eq(accountSessions.sessionTokenHash, tokenHash))
        .limit(1);
    if (!session) throw new AccountGatewayError('需要登录账户。', 401, 'authentication_required', false);
    const now = Date.now();
    if (session.status !== 'active' || timestampMs(session.expiresAt)! <= now) {
        if (session.status === 'active') {
            await db
                .update(accountSessions)
                .set({ status: 'expired', updatedAt: new Date(), revokedAt: new Date() })
                .where(eq(accountSessions.id, session.id));
        }
        throw new AccountGatewayError('账户会话已过期，请重新登录。', 401, 'authentication_required', false);
    }

    const active = await getActiveAccountIntegration();
    if (
        !active ||
        active.record.id !== session.integrationId ||
        active.record.integrationEpoch !== session.integrationEpoch
    ) {
        await db
            .update(accountSessions)
            .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
            .where(eq(accountSessions.id, session.id));
        throw new AccountGatewayError('账户服务已切换，请重新登录。', 401, 'authentication_required', false);
    }

    const [shadow] = await db
        .select()
        .from(accountShadowUsers)
        .where(eq(accountShadowUsers.id, session.shadowUserId))
        .limit(1);
    if (
        !shadow ||
        shadow.integrationId !== active.record.id ||
        shadow.integrationEpoch !== active.record.integrationEpoch
    ) {
        throw new AccountGatewayError('账户映射已失效，请重新登录。', 401, 'authentication_required', false);
    }

    const upstreamAuth = authMaterialForSession(session);
    if (options.refresh && refreshNeeded(session)) {
        const refreshed = await refreshAccountSessionInternal(
            {
                session,
                shadowUser: shadow,
                user: userFromShadow(shadow),
                integration: active,
                upstreamAuth,
                rawSessionToken: token
            },
            false
        );
        return refreshed.context;
    }

    let currentShadow = shadow;
    if (
        options.syncUser &&
        (!shadow.lastSyncedAt || timestampMs(shadow.lastSyncedAt)! <= now - USER_SYNC_INTERVAL_MS)
    ) {
        try {
            const upstreamUser = await getNewApiSelf(active.connection, upstreamAuth);
            if (upstreamUser.id !== shadow.upstreamUserId) {
                throw new AccountGatewayError('上游用户身份不匹配。', 401, 'authentication_required', false);
            }
            currentShadow = await updateShadowFromUser(shadow, upstreamUser);
        } catch (error) {
            const mapped = toAccountGatewayError(error);
            if (mapped.code === 'authentication_required') throw mapped;
            // A stale read must not make the account page unusable during a transient upstream outage.
        }
    }

    if (!session.lastUsedAt || timestampMs(session.lastUsedAt)! <= now - 60_000) {
        await db
            .update(accountSessions)
            .set({ lastUsedAt: new Date(now), updatedAt: new Date(now) })
            .where(eq(accountSessions.id, session.id));
    }
    return {
        session,
        shadowUser: currentShadow,
        user: userFromShadow(currentShadow),
        integration: active,
        upstreamAuth,
        rawSessionToken: token
    };
}

export async function resolveAccountSession(
    request: Request,
    options: { refresh?: boolean; syncUser?: boolean } = {}
): Promise<AccountSessionContext> {
    const { token } = readAccountSessionToken(request);
    if (!token) throw new AccountGatewayError('需要登录账户。', 401, 'authentication_required', false);
    return resolveSessionByToken(token, { refresh: options.refresh !== false, syncUser: options.syncUser !== false });
}

async function createSessionFromAuth(
    active: ActiveAccountIntegration,
    auth: NewApiAuthMaterial,
    request: Request,
    runtime: AccountSessionRuntime,
    loginMethod: string
): Promise<AccountLoginAuthenticated> {
    const shadow = await upsertShadowUser(active.record.id, active.record.integrationEpoch, auth.user);
    const id = randomToken(18);
    const rawToken = randomToken(32);
    const now = Date.now();
    const upstreamSessionExpiry = normalizeTimestampMs(auth.session?.expiresAt);
    const expiresAt = appExpiry(upstreamSessionExpiry, now);
    const db = await getServerDatabaseReady();
    const [session] = await db
        .insert(accountSessions)
        .values({
            id,
            sessionTokenHash: hashSha256Hex(rawToken),
            shadowUserId: shadow.id,
            integrationId: active.record.id,
            integrationEpoch: active.record.integrationEpoch,
            upstreamSessionId: auth.session?.sid || null,
            accessTokenCiphertext: auth.accessToken
                ? encryptAccountSecret(auth.accessToken, `session-access:${id}`)
                : null,
            accessTokenExpiresAt: auth.accessExpiresAt
                ? new Date(normalizeTimestampMs(auth.accessExpiresAt) || now)
                : null,
            upstreamCookieCiphertext: auth.upstreamCookie
                ? encryptAccountSecret(auth.upstreamCookie, `session-cookie:${id}`)
                : null,
            upstreamSessionExpiresAt: upstreamSessionExpiry ? new Date(upstreamSessionExpiry) : null,
            loginMethod: sanitizePlainText(loginMethod) || 'unknown',
            runtime,
            status: 'active',
            ip: requestIp(request),
            userAgent: requestUserAgent(request),
            createdAt: new Date(now),
            updatedAt: new Date(now),
            lastUsedAt: new Date(now),
            expiresAt: new Date(expiresAt)
        })
        .returning();

    let finalShadow = shadow;
    try {
        finalShadow = await provisionDefaultTokenForSession(
            {
                session,
                shadowUser: shadow,
                user: userFromShadow(shadow),
                integration: active,
                upstreamAuth: {
                    accessToken: auth.accessToken,
                    upstreamCookie: auth.upstreamCookie,
                    upstreamSessionId: auth.session?.sid
                },
                rawSessionToken: rawToken
            },
            false
        );
    } catch {
        // Provision state is persisted by the helper; authentication itself remains valid.
    }
    finalShadow = (await findShadowUser(active.record.id, active.record.integrationEpoch, auth.user.id)) || finalShadow;

    return {
        kind: 'authenticated',
        session: await buildSessionHandle(session, finalShadow, runtime === 'web' ? undefined : rawToken),
        sessionToken: rawToken
    };
}

export async function loginAccountWithPassword(
    input: { username: string; password: string; turnstileToken?: string },
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginResult> {
    const active = await requireActiveIntegration();
    const summary = await getActiveAccountIntegrationPublicSummary();
    if (!summary.authMethods.some((method) => method.method === 'password' && method.state === 'ready')) {
        throw new AccountGatewayError('当前实例未启用密码登录。', 409, 'callback_not_configured', false);
    }
    try {
        const result = await loginNewApi(active.connection, input);
        if (result.kind === 'pending') {
            const expiresAt = normalizeFlowExpiry(result.pending.expiresAt);
            return createAuthFlow(active, result.pending.flowToken, 'password-2fa', request, runtime, expiresAt);
        }
        return createSessionFromAuth(active, result.auth, request, runtime, 'password');
    } catch (error) {
        if (error instanceof NewApiAdapterError && (error.status === 400 || error.status === 401)) {
            throw new AccountGatewayError('用户名或密码不正确。', 401, 'invalid_credentials', false);
        }
        throw toAccountGatewayError(error);
    }
}

export async function startAccountOAuthLogin(
    input: {
        method: AccountOAuthMethod;
        providerSlug?: string;
        affiliateCode?: string;
        nextPath?: string;
    } & AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountOAuthStartResult> {
    await requireExternalLegalConsent(input);
    const provider = normalizeProviderSlug(input.method === 'custom-oauth' ? input.providerSlug : input.method);
    const { active, capabilities } = await requireReadyAuthMethod(
        input.method,
        input.method === 'custom-oauth' ? provider : undefined
    );
    const gatewayOrigin = requireGatewayOrigin(active);
    try {
        const upstream = await createNewApiOAuthFlow(active.connection, {
            provider,
            affiliateCode: input.affiliateCode?.trim() || undefined
        });
        const expiresAt = normalizeFlowExpiry(upstream.expiresAt);
        await createExternalAuthFlow(active, {
            id: oauthFlowId(upstream.state),
            purpose: 'external-oauth',
            provider,
            upstreamFlowToken: upstream.state,
            request,
            runtime,
            nextPath: input.nextPath,
            expiresAt
        });
        return {
            authorizeUrl: authorizationUrl(input.method, provider, capabilities, gatewayOrigin, upstream.state),
            expiresAt
        };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function completeAccountOAuthLogin(
    input: {
        provider: string;
        state: string;
        code?: string;
        error?: string;
        errorDescription?: string;
    },
    request: Request
): Promise<{ authentication: AccountLoginAuthenticated; nextPath: string }> {
    const provider = normalizeProviderSlug(input.provider);
    const state = input.state.trim();
    if (!state || state.length > 4096) {
        throw new AccountGatewayError('OAuth state 无效。', 400, 'invalid_request', false);
    }
    const { flow, active, metadata } = await requireExternalAuthFlow(
        oauthFlowId(state),
        'external-oauth',
        provider
    );
    const upstreamState = await consumeAuthFlow(flow);
    if (upstreamState !== state) {
        await finishClaimedAuthFlow(flow.id);
        throw new AccountGatewayError('OAuth state 不匹配。', 409, 'conflict', false);
    }
    try {
        const auth = await completeNewApiOAuth(active.connection, {
            provider,
            state,
            code: input.code?.trim() || undefined,
            error: input.error?.trim() || undefined,
            errorDescription: input.errorDescription?.trim() || undefined
        });
        const authentication = await createSessionFromAuth(
            active,
            auth,
            request,
            metadata.runtime,
            auth.session?.loginMethod || provider
        );
        return { authentication, nextPath: metadata.nextPath };
    } catch (error) {
        throw toAccountGatewayError(error);
    } finally {
        await finishClaimedAuthFlow(flow.id);
    }
}

export async function beginAccountPasskeyLogin(
    input: { nextPath?: string } & AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountPasskeyBeginResult> {
    await requireExternalLegalConsent(input);
    const { active } = await requireReadyAuthMethod('passkey');
    try {
        const upstream = await beginNewApiPasskeyLogin(active.connection);
        const expiresAt = normalizeFlowExpiry(upstream.expiresAt);
        const flow = await createExternalAuthFlow(active, {
            purpose: 'passkey-login',
            provider: 'passkey',
            upstreamFlowToken: upstream.flowToken,
            request,
            runtime,
            nextPath: input.nextPath,
            expiresAt
        });
        return { flowId: flow.id, expiresAt, options: upstream.options };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function finishAccountPasskeyLogin(
    input: { flowId: string; credential: Record<string, unknown> },
    request: Request
): Promise<AccountLoginAuthenticated> {
    const { flow, active, metadata } = await requireExternalAuthFlow(
        sanitizePlainText(input.flowId),
        'passkey-login',
        'passkey'
    );
    const upstreamFlowToken = await consumeAuthFlow(flow);
    try {
        const auth = await finishNewApiPasskeyLogin(active.connection, {
            flowToken: upstreamFlowToken,
            credential: input.credential
        });
        return await createSessionFromAuth(
            active,
            auth,
            request,
            metadata.runtime,
            auth.session?.loginMethod || 'passkey'
        );
    } catch (error) {
        throw toAccountGatewayError(error);
    } finally {
        await finishClaimedAuthFlow(flow.id);
    }
}

export async function loginAccountWithWechat(
    input: { code: string } & AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginAuthenticated> {
    await requireExternalLegalConsent(input);
    const { active } = await requireReadyAuthMethod('wechat');
    try {
        const auth = await loginNewApiWithWechat(active.connection, input.code.trim());
        return await createSessionFromAuth(
            active,
            auth,
            request,
            runtime,
            auth.session?.loginMethod || 'wechat'
        );
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function loginAccountWithTelegram(
    authorization: NewApiTelegramAuthorization,
    consent: AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginAuthenticated> {
    await requireExternalLegalConsent(consent);
    const { active } = await requireReadyAuthMethod('telegram');
    try {
        const auth = await loginNewApiWithTelegram(active.connection, authorization);
        return await createSessionFromAuth(
            active,
            auth,
            request,
            runtime,
            auth.session?.loginMethod || 'telegram'
        );
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function registerAccountWithPassword(
    input: {
        username: string;
        password: string;
        email?: string;
        verificationCode?: string;
        affiliateCode?: string;
        turnstileToken?: string;
    },
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountRegisterResult> {
    const active = await requireActiveIntegration();
    const summary = await getActiveAccountIntegrationPublicSummary();
    if (!summary.registerEnabled || !summary.passwordRegisterEnabled) {
        throw new AccountGatewayError('当前实例未开放注册。', 403, 'upstream_forbidden', false);
    }
    try {
        await registerNewApi(active.connection, input);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
    try {
        return {
            registered: true,
            authentication: await loginAccountWithPassword(
                { username: input.username, password: input.password, turnstileToken: input.turnstileToken },
                request,
                runtime
            )
        };
    } catch (error) {
        const mapped = toAccountGatewayError(error);
        if (mapped.code === 'authentication_pending') throw mapped;
        return { registered: true, authentication: null };
    }
}

export async function completeAccountTwoFactor(
    flowId: string,
    code: string,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginAuthenticated> {
    const flow = await getAuthFlow(sanitizePlainText(flowId));
    if (!flow || flow.purpose !== 'login-2fa') {
        throw new AccountGatewayError('验证流程不存在。', 404, 'authentication_required', false);
    }
    const active = await requireActiveIntegration();
    if (flow.integrationId !== active.record.id || flow.integrationEpoch !== active.record.integrationEpoch) {
        throw new AccountGatewayError('验证流程已失效，请重新登录。', 409, 'conflict', false);
    }
    const upstreamFlowToken = await consumeAuthFlow(flow);
    let verified = false;
    try {
        const auth = await verifyNewApi2FA(active.connection, {
            flowToken: upstreamFlowToken,
            code: code.trim()
        });
        verified = true;
        const db = await getServerDatabaseReady();
        await db.update(accountAuthFlows).set({ consumedAt: new Date() }).where(eq(accountAuthFlows.id, flow.id));
        return await createSessionFromAuth(active, auth, request, runtime, 'password-2fa');
    } catch (error) {
        if (!verified) {
            getSqliteClient()
                .prepare(`UPDATE "account_auth_flows" SET "consumedAt" = NULL WHERE "id" = ? AND "consumedAt" = -1;`)
                .run(flow.id);
        }
        if (error instanceof NewApiAdapterError && (error.status === 400 || error.status === 401)) {
            throw new AccountGatewayError('验证码不正确。', 401, 'invalid_credentials', false);
        }
        throw toAccountGatewayError(error);
    }
}

async function refreshAccountSessionInternal(
    context: AccountSessionContext,
    rotateToken: boolean
): Promise<AccountSessionRefreshResult> {
    const existing = refreshPromises.get(context.session.id);
    if (existing) return existing;
    const promise = (async () => {
        try {
            const material = await refreshNewApiSession(context.integration.connection, context.upstreamAuth);
            if (material.user.id !== context.shadowUser.upstreamUserId) {
                throw new AccountGatewayError('刷新后的用户身份不匹配。', 401, 'authentication_required', false);
            }
            const db = await getServerDatabaseReady();
            const now = Date.now();
            const nextToken = rotateToken ? randomToken(32) : context.rawSessionToken;
            const upstreamSessionExpiry = normalizeTimestampMs(material.session?.expiresAt);
            const currentExpiry = timestampMs(context.session.expiresAt) || now;
            const expiresAt = Math.max(currentExpiry, appExpiry(upstreamSessionExpiry, now));
            await db
                .update(accountSessions)
                .set({
                    sessionTokenHash: hashSha256Hex(nextToken),
                    upstreamSessionId: material.session?.sid || context.session.upstreamSessionId,
                    accessTokenCiphertext: material.accessToken
                        ? encryptAccountSecret(material.accessToken, `session-access:${context.session.id}`)
                        : null,
                    accessTokenExpiresAt: material.accessExpiresAt
                        ? new Date(normalizeTimestampMs(material.accessExpiresAt) || now)
                        : null,
                    upstreamCookieCiphertext: material.upstreamCookie
                        ? encryptAccountSecret(material.upstreamCookie, `session-cookie:${context.session.id}`)
                        : context.session.upstreamCookieCiphertext,
                    upstreamSessionExpiresAt: upstreamSessionExpiry ? new Date(upstreamSessionExpiry) : null,
                    lastUsedAt: new Date(now),
                    updatedAt: new Date(now),
                    expiresAt: new Date(expiresAt)
                })
                .where(eq(accountSessions.id, context.session.id));
            const shadow = await updateShadowFromUser(context.shadowUser, material.user);
            const refreshedContext: AccountSessionContext = {
                ...context,
                session: {
                    ...context.session,
                    sessionTokenHash: hashSha256Hex(nextToken),
                    upstreamSessionId: material.session?.sid || context.session.upstreamSessionId,
                    accessTokenExpiresAt: material.accessExpiresAt
                        ? new Date(normalizeTimestampMs(material.accessExpiresAt) || now)
                        : null,
                    upstreamSessionExpiresAt: upstreamSessionExpiry ? new Date(upstreamSessionExpiry) : null,
                    lastUsedAt: new Date(now),
                    updatedAt: new Date(now),
                    expiresAt: new Date(expiresAt)
                },
                shadowUser: shadow,
                user: userFromShadow(shadow),
                upstreamAuth: {
                    accessToken: material.accessToken,
                    upstreamCookie: material.upstreamCookie || context.upstreamAuth.upstreamCookie,
                    upstreamSessionId: material.session?.sid || context.upstreamAuth.upstreamSessionId
                },
                rawSessionToken: nextToken
            };
            return { token: nextToken, context: refreshedContext };
        } catch (error) {
            const mapped = toAccountGatewayError(error);
            if (mapped.code === 'authentication_required') {
                const db = await getServerDatabaseReady();
                await db
                    .update(accountSessions)
                    .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
                    .where(eq(accountSessions.id, context.session.id));
            }
            throw mapped;
        } finally {
            refreshPromises.delete(context.session.id);
        }
    })();
    refreshPromises.set(context.session.id, promise);
    return promise;
}

export async function refreshAccountSession(request: Request): Promise<AccountSessionRefreshResult> {
    const context = await resolveAccountSession(request, { refresh: false, syncUser: false });
    return refreshAccountSessionInternal(context, true);
}

function tokenUsable(token: NewApiToken): boolean {
    return Boolean(token.id) && token.status !== 0 && token.status !== -1;
}

function likelyInitialToken(token: NewApiToken): boolean {
    return /^(初始|默认|default|initial|system|注册)/iu.test(token.name.trim());
}

async function getBindingForShadow(shadowUserId: string): Promise<typeof accountTokenBindings.$inferSelect | null> {
    const db = await getServerDatabaseReady();
    const [binding] = await db
        .select()
        .from(accountTokenBindings)
        .where(
            and(
                eq(accountTokenBindings.shadowUserId, shadowUserId),
                eq(accountTokenBindings.purpose, 'workbench-default'),
                eq(accountTokenBindings.state, 'active')
            )
        )
        .orderBy(desc(accountTokenBindings.updatedAt))
        .limit(1);
    return binding || null;
}

async function markProvisionFailure(shadow: ShadowUserRecord, error: unknown): Promise<void> {
    const message = sanitizePlainText(error instanceof Error ? error.message : '默认 API Key provision 失败。').slice(
        0,
        500
    );
    const mapped = toAccountGatewayError(error);
    const db = await getServerDatabaseReady();
    await db
        .update(accountShadowUsers)
        .set({
            provisionState: mapped.retryable ? 'retryable_error' : 'blocked',
            provisionError: message,
            updatedAt: new Date()
        })
        .where(eq(accountShadowUsers.id, shadow.id));
}

async function claimProvision(shadow: ShadowUserRecord, force: boolean): Promise<boolean> {
    const allowed = force
        ? ['uninitialized', 'retryable_error', 'blocked', 'user_removed']
        : ['uninitialized', 'retryable_error'];
    const placeholders = allowed.map(() => '?').join(',');
    const staleBefore = Date.now() - 5 * 60 * 1000;
    const result = getSqliteClient()
        .prepare(
            `UPDATE "account_shadow_users"
             SET "provisionState" = 'checking_upstream', "provisionError" = NULL, "updatedAt" = ?
             WHERE "id" = ? AND (
                "provisionState" IN (${placeholders})
                OR ("provisionState" = 'checking_upstream' AND "updatedAt" < ?)
             );`
        )
        .run(Date.now(), shadow.id, ...allowed, staleBefore);
    return result.changes > 0;
}

function chooseToken(tokens: NewApiToken[], shadow: ShadowUserRecord): NewApiToken | null {
    const usable = tokens.filter(tokenUsable);
    if (shadow.defaultUpstreamTokenId) {
        const preferred = usable.find((token) => token.id === shadow.defaultUpstreamTokenId);
        if (preferred) return preferred;
    }
    const named = usable.find((token) => token.name.trim() === TOKEN_NAME);
    if (named) return named;
    const initial = usable.find(likelyInitialToken);
    if (initial) return initial;
    return usable.length === 1 ? usable[0] : null;
}

async function saveTokenBinding(
    context: AccountSessionContext,
    token: NewApiToken,
    apiKey: string,
    state: 'adopted_upstream_default' | 'created_app_default'
): Promise<ShadowUserRecord> {
    const existing = await getBindingForShadow(context.shadowUser.id);
    const bindingId = existing?.id || randomToken(16);
    const db = await getServerDatabaseReady();
    await db
        .update(accountShadowUsers)
        .set({ provisionState: state, updatedAt: new Date() })
        .where(eq(accountShadowUsers.id, context.shadowUser.id));
    const secretValues = {
        upstreamTokenId: token.id,
        tokenCiphertext: encryptAccountSecret(apiKey, `account-token-binding:${bindingId}`),
        tokenPrefix: token.keyPrefix || apiKey.replace(/^sk-/u, '').slice(0, 8),
        tokenFingerprint: accountSecretFingerprint(apiKey),
        state: 'active' as const,
        updatedAt: new Date()
    };
    if (existing) {
        await db.update(accountTokenBindings).set(secretValues).where(eq(accountTokenBindings.id, existing.id));
    } else {
        await db.insert(accountTokenBindings).values({
            id: bindingId,
            shadowUserId: context.shadowUser.id,
            integrationId: context.integration.record.id,
            integrationEpoch: context.integration.record.integrationEpoch,
            purpose: 'workbench-default',
            createdAt: new Date(),
            ...secretValues
        });
    }
    const [updated] = await db
        .update(accountShadowUsers)
        .set({
            provisionState: 'ready',
            provisionError: null,
            defaultUpstreamTokenId: token.id,
            updatedAt: new Date()
        })
        .where(eq(accountShadowUsers.id, context.shadowUser.id))
        .returning();
    return updated || context.shadowUser;
}

export async function bindAccountTokenAsDefault(
    context: AccountSessionContext,
    token: NewApiToken,
    apiKey: string,
    state: 'adopted_upstream_default' | 'created_app_default' = 'adopted_upstream_default'
): Promise<AccountSessionUser> {
    const shadow = await saveTokenBinding(context, token, apiKey, state);
    return userFromShadow(shadow);
}

export async function provisionDefaultTokenForSession(
    context: AccountSessionContext,
    force = false
): Promise<ShadowUserRecord> {
    if (context.shadowUser.provisionState === 'user_removed' && !force) return context.shadowUser;
    const existingBinding = await getBindingForShadow(context.shadowUser.id);
    if (existingBinding?.tokenCiphertext && context.shadowUser.provisionState === 'ready' && !force) {
        return context.shadowUser;
    }
    if (!(await claimProvision(context.shadowUser, force))) {
        return context.shadowUser;
    }
    try {
        let page = await listNewApiTokens(context.integration.connection, context.upstreamAuth, 1, 100);
        let token = chooseToken(page.items, context.shadowUser);
        let state: 'adopted_upstream_default' | 'created_app_default' = 'adopted_upstream_default';
        if (!token) {
            await createNewApiToken(context.integration.connection, context.upstreamAuth, {
                name: TOKEN_NAME,
                unlimitedQuota: true,
                group: 'default'
            });
            state = 'created_app_default';
            page = await listNewApiTokens(context.integration.connection, context.upstreamAuth, 1, 100);
            token =
                page.items
                    .filter(tokenUsable)
                    .filter((candidate) => candidate.name.trim() === TOKEN_NAME)
                    .sort((a, b) => (b.createdTime || 0) - (a.createdTime || 0))[0] || null;
        }
        if (!token?.id) throw new AccountGatewayError('上游没有可用 API Key。', 409, 'token_unavailable', true);
        const apiKey = await revealNewApiToken(context.integration.connection, context.upstreamAuth, token.id);
        return await saveTokenBinding(context, token, apiKey, state);
    } catch (error) {
        await markProvisionFailure(context.shadowUser, error);
        throw toAccountGatewayError(error);
    }
}

export async function getAccountDefaultTokenCredential(
    context: AccountSessionContext,
    forceProvision = false
): Promise<AccountTokenCredential | null> {
    let shadow = context.shadowUser;
    let binding = await getBindingForShadow(shadow.id);
    if (!binding?.tokenCiphertext || forceProvision) {
        shadow = await provisionDefaultTokenForSession(context, forceProvision);
        binding = await getBindingForShadow(shadow.id);
    }
    if (!binding?.tokenCiphertext || binding.state !== 'active') return null;
    const apiKey = decryptAccountSecret(binding.tokenCiphertext, `account-token-binding:${binding.id}`);
    if (!apiKey) return null;
    return {
        tokenId: binding.upstreamTokenId,
        apiKey,
        keyPrefix: binding.tokenPrefix || apiKey.replace(/^sk-/u, '').slice(0, 8),
        fingerprint: binding.tokenFingerprint || accountSecretFingerprint(apiKey),
        integrationId: binding.integrationId,
        integrationEpoch: binding.integrationEpoch
    };
}

export async function markDefaultTokenRemoved(context: AccountSessionContext, tokenId: string): Promise<void> {
    const db = await getServerDatabaseReady();
    await db
        .update(accountTokenBindings)
        .set({ state: 'user-removed', tokenCiphertext: null, updatedAt: new Date() })
        .where(
            and(
                eq(accountTokenBindings.shadowUserId, context.shadowUser.id),
                eq(accountTokenBindings.upstreamTokenId, tokenId),
                eq(accountTokenBindings.purpose, 'workbench-default')
            )
        );
    await db
        .update(accountShadowUsers)
        .set({ provisionState: 'user_removed', defaultUpstreamTokenId: null, updatedAt: new Date() })
        .where(eq(accountShadowUsers.id, context.shadowUser.id));
}

function sessionToSummary(session: AccountSessionRecord, currentId: string): AccountSessionSummary {
    return {
        id: session.id,
        loginMethod: session.loginMethod,
        runtime: session.runtime,
        status: session.status,
        ip: session.ip,
        userAgent: session.userAgent,
        createdAt: timestampMs(session.createdAt) || 0,
        updatedAt: timestampMs(session.updatedAt) || 0,
        lastUsedAt: timestampMs(session.lastUsedAt) || 0,
        expiresAt: timestampMs(session.expiresAt) || 0,
        current: session.id === currentId
    };
}

export async function listAccountSessions(context: AccountSessionContext): Promise<AccountSessionSummary[]> {
    const db = await getServerDatabaseReady();
    const rows = await db
        .select()
        .from(accountSessions)
        .where(
            and(
                eq(accountSessions.shadowUserId, context.shadowUser.id),
                eq(accountSessions.integrationId, context.integration.record.id),
                eq(accountSessions.integrationEpoch, context.integration.record.integrationEpoch)
            )
        )
        .orderBy(desc(accountSessions.lastUsedAt))
        .limit(100);
    return rows.map((row) => sessionToSummary(row, context.session.id));
}

async function revokeSessionRecord(
    session: AccountSessionRecord,
    integration: ActiveAccountIntegration
): Promise<void> {
    try {
        await logoutNewApi(integration.connection, upstreamAuthFromSession(session));
    } catch {
        // Local revocation remains authoritative when the upstream is unavailable.
    }
    const db = await getServerDatabaseReady();
    await db
        .update(accountSessions)
        .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
        .where(eq(accountSessions.id, session.id));
}

export async function revokeAccountSession(context: AccountSessionContext, sessionId: string): Promise<boolean> {
    const db = await getServerDatabaseReady();
    const [session] = await db
        .select()
        .from(accountSessions)
        .where(
            and(
                eq(accountSessions.id, sanitizePlainText(sessionId)),
                eq(accountSessions.shadowUserId, context.shadowUser.id),
                eq(accountSessions.integrationId, context.integration.record.id),
                eq(accountSessions.integrationEpoch, context.integration.record.integrationEpoch)
            )
        )
        .limit(1);
    if (!session) return false;
    await revokeSessionRecord(session, context.integration);
    return true;
}

export async function revokeOtherAccountSessions(context: AccountSessionContext): Promise<number> {
    const db = await getServerDatabaseReady();
    const sessions = await db
        .select()
        .from(accountSessions)
        .where(
            and(
                eq(accountSessions.shadowUserId, context.shadowUser.id),
                ne(accountSessions.id, context.session.id),
                eq(accountSessions.status, 'active')
            )
        )
        .limit(100);
    for (const session of sessions) await revokeSessionRecord(session, context.integration);
    return sessions.length;
}

export async function logoutAccountSession(context: AccountSessionContext): Promise<void> {
    await revokeSessionRecord(context.session, context.integration);
}

export async function deleteAccountTokenForUser(context: AccountSessionContext, tokenId: string): Promise<void> {
    try {
        await deleteNewApiToken(context.integration.connection, context.upstreamAuth, tokenId);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
    if (tokenId === context.shadowUser.defaultUpstreamTokenId) await markDefaultTokenRemoved(context, tokenId);
}
