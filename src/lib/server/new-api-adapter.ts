import type {
    NewApiAuthMaterial,
    NewApiCapabilities,
    NewApiCustomOAuthProvider,
    NewApiLoginResult,
    NewApiLoginSession,
    NewApiPage,
    NewApiPasskeyLoginOptions,
    NewApiTelegramAuthorization,
    NewApiToken,
    NewApiUser
} from '@/lib/new-api-account';

export type NewApiConnection = {
    publicBaseUrl: string;
    internalBaseUrl?: string | null;
    gatewayOrigin?: string | null;
    timeoutMs?: number;
};

export type NewApiRequestAuth = {
    accessToken?: string | null;
    upstreamCookie?: string | null;
    upstreamSessionId?: string | null;
};

export class NewApiAdapterError extends Error {
    constructor(
        message: string,
        public readonly status: number,
        public readonly code: string,
        public readonly retryable: boolean,
        public readonly upstreamPayload?: unknown
    ) {
        super(message);
    }
}

type NewApiFetchOptions = {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    auth?: NewApiRequestAuth;
    headers?: Record<string, string>;
    timeoutMs?: number;
};

type NewApiFetchResult = {
    payload: Record<string, unknown>;
    upstreamCookie: string | null;
};

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
    return isRecord(value) ? value : {};
}

function stringValue(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
}

function numberValue(value: unknown, fallback = 0): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableNumber(value: unknown): number | null {
    const parsed = numberValue(value, Number.NaN);
    return Number.isFinite(parsed) ? parsed : null;
}

function booleanValue(value: unknown, fallback = false): boolean {
    if (typeof value === 'boolean') return value;
    if (value === 1 || value === '1' || value === 'true') return true;
    if (value === 0 || value === '0' || value === 'false') return false;
    return fallback;
}

function stringArray(value: unknown): string[] {
    if (Array.isArray(value)) return value.map(stringValue).filter(Boolean);
    if (typeof value !== 'string') return [];
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) return parsed.map(stringValue).filter(Boolean);
    } catch {
        // Fall through to comma-separated legacy values.
    }
    return trimmed
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
}

function baseUrl(connection: NewApiConnection): string {
    return (connection.internalBaseUrl || connection.publicBaseUrl).replace(/\/+$/u, '');
}

function pathnameWithQuery(pathname: string, query: Record<string, string | undefined>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        if (value) search.set(key, value);
    }
    const suffix = search.toString();
    return suffix ? `${pathname}?${suffix}` : pathname;
}

function responseCookies(headers: Headers): string[] {
    const extended = headers as Headers & { getSetCookie?: () => string[] };
    const values = extended.getSetCookie?.() ?? [];
    if (values.length > 0) return values;
    const combined = headers.get('set-cookie');
    return combined ? [combined] : [];
}

function extractCookiePair(headers: Headers): string | null {
    const cookies = responseCookies(headers);
    const preferred = cookies.find((value) => /(?:refresh|session)/iu.test(value.split('=', 1)[0] || '')) || cookies[0];
    if (!preferred) return null;
    const pair = preferred.split(';', 1)[0]?.trim();
    return pair && pair.includes('=') ? pair : null;
}

function upstreamMessage(payload: Record<string, unknown>, fallback: string): string {
    return stringValue(payload.message) || stringValue(payload.error) || fallback;
}

function upstreamCode(payload: Record<string, unknown>, status: number): string {
    const data = asRecord(payload.data);
    return (
        stringValue(payload.code) ||
        stringValue(data.code) ||
        (status === 429 ? 'upstream_rate_limited' : `upstream_${status || 'error'}`)
    );
}

async function fetchNewApiJson(
    connection: NewApiConnection,
    pathname: string,
    options: NewApiFetchOptions = {}
): Promise<NewApiFetchResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? connection.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    try {
        const response = await fetch(`${baseUrl(connection)}${pathname.startsWith('/') ? pathname : `/${pathname}`}`, {
            method: options.method ?? 'GET',
            headers: {
                accept: 'application/json',
                ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
                ...(options.auth?.accessToken ? { authorization: `Bearer ${options.auth.accessToken}` } : {}),
                ...(options.auth?.upstreamCookie ? { cookie: options.auth.upstreamCookie } : {}),
                ...(options.auth?.upstreamSessionId ? { 'x-auth-session': options.auth.upstreamSessionId } : {}),
                ...(connection.gatewayOrigin ? { origin: connection.gatewayOrigin } : {}),
                ...options.headers
            },
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            signal: controller.signal,
            cache: 'no-store',
            redirect: 'error'
        });

        const contentLength = Number(response.headers.get('content-length') || 0);
        if (contentLength > MAX_RESPONSE_BYTES) {
            throw new NewApiAdapterError('New API 响应过大。', 502, 'upstream_response_too_large', false);
        }
        const text = await response.text();
        if (Buffer.byteLength(text) > MAX_RESPONSE_BYTES) {
            throw new NewApiAdapterError('New API 响应过大。', 502, 'upstream_response_too_large', false);
        }

        let payload: Record<string, unknown> = {};
        if (text.trim()) {
            try {
                payload = asRecord(JSON.parse(text) as unknown);
            } catch {
                throw new NewApiAdapterError('New API 返回了无法解析的响应。', 502, 'upstream_invalid_json', true);
            }
        }

        if (!response.ok || payload.success === false) {
            const status = response.ok ? 400 : response.status;
            throw new NewApiAdapterError(
                upstreamMessage(payload, `New API 请求失败 (${status})。`),
                status,
                upstreamCode(payload, status),
                status === 408 || status === 425 || status === 429 || status >= 500,
                payload
            );
        }

        return { payload, upstreamCookie: extractCookiePair(response.headers) };
    } catch (error) {
        if (error instanceof NewApiAdapterError) throw error;
        if (error instanceof Error && error.name === 'AbortError') {
            throw new NewApiAdapterError('New API 请求超时。', 504, 'upstream_timeout', true);
        }
        throw new NewApiAdapterError(
            error instanceof Error ? error.message : '无法连接 New API。',
            502,
            'upstream_unreachable',
            true
        );
    } finally {
        clearTimeout(timer);
    }
}

function unwrapData(payload: Record<string, unknown>): unknown {
    return payload.data === undefined ? payload : payload.data;
}

function customOAuthProviders(value: unknown): NewApiCustomOAuthProvider[] {
    if (!Array.isArray(value)) return [];
    return value
        .map((item) => asRecord(item))
        .map((item) => ({
            id: stringValue(item.id),
            name: stringValue(item.name),
            slug: stringValue(item.slug),
            ...(stringValue(item.icon) ? { icon: stringValue(item.icon) } : {}),
            ...(stringValue(item.client_id) ? { clientId: stringValue(item.client_id) } : {}),
            ...(stringValue(item.authorization_endpoint)
                ? { authorizationEndpoint: stringValue(item.authorization_endpoint) }
                : {}),
            ...(stringValue(item.scopes) ? { scopes: stringValue(item.scopes) } : {})
        }))
        .filter((item) => item.name && item.slug);
}

export function normalizeNewApiCapabilities(payload: unknown): NewApiCapabilities {
    const envelope = asRecord(payload);
    const source = asRecord(envelope.data === undefined ? envelope : envelope.data);
    return {
        version: stringValue(source.version),
        systemName: stringValue(source.system_name) || 'New API',
        serverAddress: stringValue(source.server_address),
        registerEnabled: booleanValue(source.register_enabled, false),
        passwordLoginEnabled: booleanValue(source.password_login_enabled, true),
        passwordRegisterEnabled: booleanValue(
            source.password_register_enabled,
            booleanValue(source.register_enabled, false)
        ),
        emailVerificationEnabled: booleanValue(source.email_verification, false),
        turnstileEnabled: booleanValue(source.turnstile_check, false),
        turnstileSiteKey: stringValue(source.turnstile_site_key),
        userAgreementEnabled: booleanValue(source.user_agreement_enabled, false),
        privacyPolicyEnabled: booleanValue(source.privacy_policy_enabled, false),
        quotaPerUnit: Math.max(1, numberValue(source.quota_per_unit, 500_000)),
        quotaDisplayType:
            stringValue(source.quota_display_type) ||
            (booleanValue(source.display_in_currency, false) ? 'USD' : 'quota'),
        customCurrencySymbol: stringValue(source.custom_currency_symbol),
        customCurrencyExchangeRate: numberValue(source.custom_currency_exchange_rate, 1),
        passkey: {
            enabled: booleanValue(source.passkey_login, false),
            displayName: stringValue(source.passkey_display_name),
            rpId: stringValue(source.passkey_rp_id),
            origins: stringArray(source.passkey_origins),
            allowInsecure: booleanValue(source.passkey_allow_insecure, false),
            userVerification: stringValue(source.passkey_user_verification),
            attachment: stringValue(source.passkey_attachment)
        },
        oauth: {
            github: {
                enabled: booleanValue(source.github_oauth, false),
                clientId: stringValue(source.github_client_id)
            },
            discord: {
                enabled: booleanValue(source.discord_oauth, false),
                clientId: stringValue(source.discord_client_id)
            },
            linuxdo: {
                enabled: booleanValue(source.linuxdo_oauth, false),
                clientId: stringValue(source.linuxdo_client_id)
            },
            oidc: {
                enabled: booleanValue(source.oidc_enabled, false),
                clientId: stringValue(source.oidc_client_id),
                authorizationEndpoint: stringValue(source.oidc_authorization_endpoint),
                displayName: stringValue(source.oidc_display_name) || 'OIDC'
            },
            telegram: {
                enabled: booleanValue(source.telegram_oauth, false),
                botName: stringValue(source.telegram_bot_name)
            },
            wechat: {
                enabled: booleanValue(source.wechat_login, false),
                qrCodeUrl:
                    stringValue(source.wechat_qrcode) ||
                    stringValue(source.wechat_qr_code) ||
                    stringValue(source.wechat_qrcode_image_url)
            },
            custom: customOAuthProviders(source.custom_oauth_providers)
        },
        raw: source
    };
}

export function normalizeNewApiUser(value: unknown): NewApiUser {
    const source = asRecord(value);
    const upstreamId = stringValue(source.id);
    const username = stringValue(source.username) || stringValue(source.name);
    return {
        id: upstreamId,
        username,
        displayName: stringValue(source.display_name) || username,
        email: stringValue(source.email),
        role: nullableNumber(source.role),
        status: nullableNumber(source.status),
        group: stringValue(source.group),
        quota: numberValue(source.quota),
        usedQuota: numberValue(source.used_quota),
        requestCount: numberValue(source.request_count),
        affiliateCode: stringValue(source.aff_code),
        affiliateCount: numberValue(source.aff_count),
        affiliateQuota: numberValue(source.aff_quota),
        raw: source
    };
}

function normalizeLoginSession(value: unknown): NewApiLoginSession | null {
    const source = asRecord(value);
    const sid = stringValue(source.sid);
    if (!sid && Object.keys(source).length === 0) return null;
    return {
        sid,
        loginMethod: stringValue(source.login_method),
        createdAt: nullableNumber(source.created_at),
        lastActiveAt: nullableNumber(source.last_active_at),
        expiresAt: nullableNumber(source.expires_at),
        ip: stringValue(source.ip),
        userAgent: stringValue(source.user_agent)
    };
}

function authMaterialFromResult(result: NewApiFetchResult): NewApiAuthMaterial | null {
    const data = asRecord(unwrapData(result.payload));
    const accessToken = stringValue(data.access_token);
    const userSource = data.user === undefined ? data : data.user;
    const user = normalizeNewApiUser(userSource);
    if (!user.id || !user.username) return null;

    if (accessToken) {
        return {
            accessToken,
            accessExpiresAt: nullableNumber(data.access_expires_at),
            upstreamCookie: result.upstreamCookie,
            session: normalizeLoginSession(data.session),
            user,
            profile: 'auth-bundle'
        };
    }

    if (result.upstreamCookie) {
        return {
            accessToken: null,
            accessExpiresAt: null,
            upstreamCookie: result.upstreamCookie,
            session: normalizeLoginSession(data.session),
            user,
            profile: 'legacy-cookie'
        };
    }
    return null;
}

export async function probeNewApi(connection: NewApiConnection): Promise<NewApiCapabilities> {
    const result = await fetchNewApiJson(connection, '/api/status');
    return normalizeNewApiCapabilities(result.payload);
}

export async function loginNewApi(
    connection: NewApiConnection,
    input: { username: string; password: string; turnstileToken?: string }
): Promise<NewApiLoginResult> {
    const result = await fetchNewApiJson(
        connection,
        pathnameWithQuery('/api/user/login', { turnstile: input.turnstileToken }),
        {
            method: 'POST',
            body: { username: input.username, password: input.password }
        }
    );
    const data = asRecord(unwrapData(result.payload));
    if (booleanValue(data.require_2fa, false)) {
        const flowToken = stringValue(data.flow_token);
        if (!flowToken) {
            throw new NewApiAdapterError('New API 2FA 流程缺少 flow token。', 502, 'upstream_invalid_auth', false);
        }
        return {
            kind: 'pending',
            pending: { type: '2fa', flowToken, expiresAt: nullableNumber(data.expires_at) }
        };
    }

    const auth = authMaterialFromResult(result);
    if (!auth) {
        throw new NewApiAdapterError('New API 登录响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return { kind: 'authenticated', auth };
}

export async function createNewApiOAuthFlow(
    connection: NewApiConnection,
    input: { provider: string; affiliateCode?: string }
): Promise<{ state: string; expiresAt: number | null }> {
    const result = await fetchNewApiJson(connection, '/api/oauth/state', {
        method: 'POST',
        body: {
            provider: input.provider,
            intent: 'login',
            ...(input.affiliateCode ? { aff: input.affiliateCode } : {})
        }
    });
    const data = unwrapData(result.payload);
    const source = asRecord(data);
    const state = stringValue(data) || stringValue(source.flow_token);
    if (!state) {
        throw new NewApiAdapterError('New API OAuth 流程缺少 state。', 502, 'upstream_invalid_auth', false);
    }
    return { state, expiresAt: nullableNumber(source.expires_at) };
}

export async function completeNewApiOAuth(
    connection: NewApiConnection,
    input: {
        provider: string;
        state: string;
        code?: string;
        error?: string;
        errorDescription?: string;
    }
): Promise<NewApiAuthMaterial> {
    const result = await fetchNewApiJson(
        connection,
        pathnameWithQuery(`/api/oauth/${encodeURIComponent(input.provider)}`, {
            state: input.state,
            code: input.code,
            error: input.error,
            error_description: input.errorDescription
        })
    );
    const auth = authMaterialFromResult(result);
    if (!auth) {
        throw new NewApiAdapterError('New API OAuth 响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return auth;
}

export async function beginNewApiPasskeyLogin(
    connection: NewApiConnection
): Promise<NewApiPasskeyLoginOptions> {
    const result = await fetchNewApiJson(connection, '/api/user/passkey/login/begin', { method: 'POST' });
    const data = asRecord(unwrapData(result.payload));
    const options = asRecord(data.options ?? data);
    const flowToken = stringValue(data.flow_token);
    if (!flowToken || Object.keys(options).length === 0) {
        throw new NewApiAdapterError('New API Passkey 流程参数不完整。', 502, 'upstream_invalid_auth', false);
    }
    return { options, flowToken, expiresAt: nullableNumber(data.expires_at) };
}

export async function finishNewApiPasskeyLogin(
    connection: NewApiConnection,
    input: { flowToken: string; credential: Record<string, unknown> }
): Promise<NewApiAuthMaterial> {
    const result = await fetchNewApiJson(connection, '/api/user/passkey/login/finish', {
        method: 'POST',
        body: { flow_token: input.flowToken, credential: input.credential }
    });
    const auth = authMaterialFromResult(result);
    if (!auth) {
        throw new NewApiAdapterError('New API Passkey 响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return auth;
}

export async function loginNewApiWithWechat(
    connection: NewApiConnection,
    code: string
): Promise<NewApiAuthMaterial> {
    const result = await fetchNewApiJson(connection, pathnameWithQuery('/api/oauth/wechat', { code }));
    const auth = authMaterialFromResult(result);
    if (!auth) {
        throw new NewApiAdapterError('New API 微信登录响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return auth;
}

export async function loginNewApiWithTelegram(
    connection: NewApiConnection,
    authorization: NewApiTelegramAuthorization
): Promise<NewApiAuthMaterial> {
    const result = await fetchNewApiJson(
        connection,
        pathnameWithQuery('/api/oauth/telegram/login', {
            id: String(authorization.id),
            auth_date: String(authorization.auth_date),
            hash: authorization.hash,
            first_name: authorization.first_name,
            last_name: authorization.last_name,
            username: authorization.username,
            photo_url: authorization.photo_url,
            lang: authorization.lang
        })
    );
    const auth = authMaterialFromResult(result);
    if (!auth) {
        throw new NewApiAdapterError('New API Telegram 登录响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return auth;
}

export async function verifyNewApi2FA(
    connection: NewApiConnection,
    input: { flowToken: string; code: string }
): Promise<NewApiAuthMaterial> {
    const result = await fetchNewApiJson(connection, '/api/user/login/2fa', {
        method: 'POST',
        body: { flow_token: input.flowToken, code: input.code }
    });
    const auth = authMaterialFromResult(result);
    if (!auth) {
        throw new NewApiAdapterError('New API 2FA 响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return auth;
}

export async function registerNewApi(
    connection: NewApiConnection,
    input: {
        username: string;
        password: string;
        email?: string;
        verificationCode?: string;
        affiliateCode?: string;
        turnstileToken?: string;
    }
): Promise<void> {
    await fetchNewApiJson(connection, pathnameWithQuery('/api/user/register', { turnstile: input.turnstileToken }), {
        method: 'POST',
        body: {
            username: input.username,
            password: input.password,
            ...(input.email ? { email: input.email } : {}),
            ...(input.verificationCode ? { verification_code: input.verificationCode } : {}),
            ...(input.affiliateCode ? { aff_code: input.affiliateCode } : {})
        }
    });
}

export async function sendNewApiEmailVerification(
    connection: NewApiConnection,
    input: { email: string; turnstileToken?: string }
): Promise<void> {
    await fetchNewApiJson(
        connection,
        pathnameWithQuery('/api/verification', {
            email: input.email,
            turnstile: input.turnstileToken
        })
    );
}

export async function sendNewApiPasswordResetEmail(
    connection: NewApiConnection,
    input: { email: string; turnstileToken?: string }
): Promise<void> {
    await fetchNewApiJson(
        connection,
        pathnameWithQuery('/api/reset_password', {
            email: input.email,
            turnstile: input.turnstileToken
        })
    );
}

export async function confirmNewApiPasswordReset(
    connection: NewApiConnection,
    input: { email: string; token: string }
): Promise<string> {
    const result = await fetchNewApiJson(connection, '/api/user/reset', {
        method: 'POST',
        body: { email: input.email, token: input.token }
    });
    const data = unwrapData(result.payload);
    const password = stringValue(data) || stringValue(asRecord(data).password);
    if (!password || password.length > 512) {
        throw new NewApiAdapterError('New API 重置响应缺少新密码。', 502, 'upstream_invalid_auth', false);
    }
    return password;
}

export async function refreshNewApiSession(
    connection: NewApiConnection,
    auth: NewApiRequestAuth
): Promise<NewApiAuthMaterial> {
    const result = await fetchNewApiJson(connection, '/api/user/auth/refresh', {
        method: 'POST',
        auth
    });
    const material = authMaterialFromResult({
        ...result,
        upstreamCookie: result.upstreamCookie || auth.upstreamCookie || null
    });
    if (!material) {
        throw new NewApiAdapterError('New API refresh 响应缺少用户会话。', 502, 'upstream_invalid_auth', false);
    }
    return material;
}

export async function logoutNewApi(connection: NewApiConnection, auth: NewApiRequestAuth): Promise<void> {
    await fetchNewApiJson(connection, '/api/user/auth/logout', { method: 'POST', auth });
}

export async function getNewApiSelf(connection: NewApiConnection, auth: NewApiRequestAuth): Promise<NewApiUser> {
    const result = await fetchNewApiJson(connection, '/api/user/self', { auth });
    return normalizeNewApiUser(unwrapData(result.payload));
}

function normalizeNewApiToken(value: unknown): NewApiToken {
    const source = asRecord(value);
    const rawKey = stringValue(source.key);
    return {
        id: stringValue(source.id),
        name: stringValue(source.name),
        keyPrefix:
            stringValue(source.key_prefix) ||
            stringValue(source.keyPrefix) ||
            (rawKey ? rawKey.replace(/^sk-/u, '').slice(0, 8) : ''),
        status: nullableNumber(source.status),
        createdTime: nullableNumber(source.created_time),
        accessedTime: nullableNumber(source.accessed_time),
        expiredTime: nullableNumber(source.expired_time),
        remainQuota: numberValue(source.remain_quota),
        usedQuota: numberValue(source.used_quota),
        unlimitedQuota: booleanValue(source.unlimited_quota, false),
        modelLimitsEnabled: booleanValue(source.model_limits_enabled, false),
        modelLimits: stringArray(source.model_limits),
        allowIps: stringArray(source.allow_ips),
        group: stringValue(source.group),
        raw: source
    };
}

function normalizePage<T>(value: unknown, mapItem: (value: unknown) => T): NewApiPage<T> {
    const data = value;
    if (Array.isArray(data)) {
        return { items: data.map(mapItem), page: 1, pageSize: data.length, total: data.length };
    }
    const source = asRecord(data);
    const candidates = source.items ?? source.data ?? source.tokens ?? source.logs ?? [];
    const items = Array.isArray(candidates) ? candidates.map(mapItem) : [];
    return {
        items,
        page: Math.max(1, numberValue(source.page, numberValue(source.current_page, 1))),
        pageSize: Math.max(1, numberValue(source.page_size, numberValue(source.size, items.length || 10))),
        total: Math.max(items.length, numberValue(source.total, numberValue(source.total_count, items.length)))
    };
}

export async function listNewApiTokens(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    page = 1,
    pageSize = 100
): Promise<NewApiPage<NewApiToken>> {
    const result = await fetchNewApiJson(
        connection,
        `/api/token/?p=${Math.max(1, page)}&page_size=${Math.max(1, Math.min(100, pageSize))}`,
        { auth }
    );
    return normalizePage(unwrapData(result.payload), normalizeNewApiToken);
}

export async function createNewApiToken(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    input: {
        name: string;
        expiredTime?: number;
        remainQuota?: number;
        unlimitedQuota?: boolean;
        group?: string;
        modelLimitsEnabled?: boolean;
        modelLimits?: string[];
        allowIps?: string[];
    }
): Promise<void> {
    await fetchNewApiJson(connection, '/api/token/', {
        method: 'POST',
        auth,
        body: {
            name: input.name,
            expired_time: input.expiredTime ?? -1,
            remain_quota: input.remainQuota ?? 0,
            unlimited_quota: input.unlimitedQuota ?? true,
            model_limits_enabled: input.modelLimitsEnabled === true,
            model_limits: (input.modelLimits || []).join(','),
            allow_ips: (input.allowIps || []).join(','),
            group: input.group || 'default'
        }
    });
}

export async function updateNewApiToken(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    input: {
        id: string;
        name: string;
        status?: number | null;
        expiredTime?: number | null;
        remainQuota?: number;
        unlimitedQuota?: boolean;
        group?: string;
        modelLimitsEnabled?: boolean;
        modelLimits?: string[];
        allowIps?: string[];
    }
): Promise<void> {
    await fetchNewApiJson(connection, '/api/token/', {
        method: 'PUT',
        auth,
        body: {
            id: input.id,
            name: input.name,
            status: input.status ?? 1,
            expired_time: input.expiredTime ?? -1,
            remain_quota: input.remainQuota ?? 0,
            unlimited_quota: input.unlimitedQuota ?? true,
            model_limits_enabled: input.modelLimitsEnabled === true,
            model_limits: (input.modelLimits || []).join(','),
            allow_ips: (input.allowIps || []).join(','),
            group: input.group || 'default'
        }
    });
}

export async function revealNewApiToken(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    tokenId: string
): Promise<string> {
    const result = await fetchNewApiJson(connection, `/api/token/${encodeURIComponent(tokenId)}/key`, {
        method: 'POST',
        auth
    });
    const data = asRecord(unwrapData(result.payload));
    const key = stringValue(data.key) || stringValue(unwrapData(result.payload));
    if (!key) throw new NewApiAdapterError('New API 未返回完整 API Key。', 502, 'upstream_token_missing', false);
    return key.startsWith('sk-') ? key : `sk-${key}`;
}

export async function deleteNewApiToken(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    tokenId: string
): Promise<void> {
    await fetchNewApiJson(connection, `/api/token/${encodeURIComponent(tokenId)}`, {
        method: 'DELETE',
        auth
    });
}

export async function getNewApiModels(connection: NewApiConnection, auth: NewApiRequestAuth): Promise<unknown[]> {
    const result = await fetchNewApiJson(connection, '/api/user/models', { auth });
    const data = unwrapData(result.payload);
    if (Array.isArray(data)) return data;
    const source = asRecord(data);
    const items = source.items ?? source.data ?? source.models ?? [];
    return Array.isArray(items) ? items : [];
}

export async function getNewApiUserLogs(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    query: URLSearchParams
): Promise<NewApiPage<Record<string, unknown>>> {
    const result = await fetchNewApiJson(connection, `/api/log/self?${query.toString()}`, { auth });
    return normalizePage(unwrapData(result.payload), asRecord);
}

export async function getNewApiUserLogStats(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    query?: URLSearchParams
): Promise<Record<string, unknown>> {
    const suffix = query && query.size > 0 ? `?${query.toString()}` : '';
    const result = await fetchNewApiJson(connection, `/api/log/self/stat${suffix}`, { auth });
    return asRecord(unwrapData(result.payload));
}

export async function getNewApiQuotaData(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    query?: URLSearchParams
): Promise<unknown> {
    const suffix = query && query.size > 0 ? `?${query.toString()}` : '';
    const result = await fetchNewApiJson(connection, `/api/data/self${suffix}`, { auth });
    return unwrapData(result.payload);
}

export async function redeemNewApiQuota(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    key: string
): Promise<number> {
    const result = await fetchNewApiJson(connection, '/api/user/topup', {
        method: 'POST',
        auth,
        body: { key }
    });
    return numberValue(unwrapData(result.payload));
}

export async function getNewApiUserAgreement(connection: NewApiConnection): Promise<unknown> {
    const result = await fetchNewApiJson(connection, '/api/user-agreement');
    return unwrapData(result.payload);
}

export async function getNewApiPrivacyPolicy(connection: NewApiConnection): Promise<unknown> {
    const result = await fetchNewApiJson(connection, '/api/privacy-policy');
    return unwrapData(result.payload);
}

export async function listNewApiAdminUsers(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    input: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        group?: string;
        role?: string;
        status?: string;
        sortBy?: string;
        sortOrder?: 'asc' | 'desc';
    } = {}
): Promise<NewApiPage<NewApiUser>> {
    const query = new URLSearchParams({
        p: String(Math.max(1, input.page || 1)),
        page_size: String(Math.max(1, Math.min(100, input.pageSize || 20)))
    });
    if (input.keyword?.trim()) query.set('keyword', input.keyword.trim());
    if (input.group?.trim()) query.set('group', input.group.trim());
    if (input.role?.trim()) query.set('role', input.role.trim());
    if (input.status?.trim()) query.set('status', input.status.trim());
    if (input.sortBy?.trim()) query.set('sort_by', input.sortBy.trim());
    if (input.sortOrder) query.set('sort_order', input.sortOrder);
    const search = Boolean(input.keyword?.trim() || input.group?.trim() || input.role?.trim() || input.status?.trim());
    const result = await fetchNewApiJson(connection, `${search ? '/api/user/search' : '/api/user/'}?${query}`, {
        auth
    });
    return normalizePage(unwrapData(result.payload), normalizeNewApiUser);
}

export async function getNewApiAdminUser(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    userId: string
): Promise<NewApiUser> {
    const result = await fetchNewApiJson(connection, `/api/user/${encodeURIComponent(userId)}`, { auth });
    return normalizeNewApiUser(unwrapData(result.payload));
}

export async function manageNewApiAdminUser(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    input: {
        userId: number;
        action: 'enable' | 'disable' | 'add_quota';
        mode?: 'add' | 'subtract' | 'override';
        value?: number;
    }
): Promise<void> {
    await fetchNewApiJson(connection, '/api/user/manage', {
        method: 'POST',
        auth,
        body: {
            id: input.userId,
            action: input.action,
            ...(input.action === 'add_quota' ? { mode: input.mode, value: input.value } : {})
        }
    });
}

export async function resetNewApiAdminUserPasskey(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    userId: string
): Promise<void> {
    await fetchNewApiJson(connection, `/api/user/${encodeURIComponent(userId)}/reset_passkey`, {
        method: 'DELETE',
        auth
    });
}

export async function resetNewApiAdminUserTwoFactor(
    connection: NewApiConnection,
    auth: NewApiRequestAuth,
    userId: string
): Promise<void> {
    await fetchNewApiJson(connection, `/api/user/${encodeURIComponent(userId)}/2fa`, {
        method: 'DELETE',
        auth
    });
}
