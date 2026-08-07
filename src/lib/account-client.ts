import { loadConfig } from '@/lib/config';
import { desktopPublicRuntimeConfigFromAppConfig } from '@/lib/desktop-config';
import { invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import { normalizePublicRuntimeConfigUrl } from '@/lib/public-runtime-config';

export type AccountAuthMethod = {
    method: string;
    state: 'ready' | 'requires_configuration' | 'temporarily_unavailable' | 'unsupported';
    enabledByUpstream: boolean;
    reason?: string;
    displayName?: string;
    providerSlug?: string;
};

export type AccountCapabilities = {
    configured: boolean;
    integrationId: string | null;
    integrationEpoch: number | null;
    systemName: string;
    version: string;
    healthStatus: string;
    registerEnabled: boolean;
    passwordRegisterEnabled: boolean;
    emailVerificationEnabled: boolean;
    turnstileEnabled: boolean;
    turnstileSiteKey: string;
    userAgreementEnabled: boolean;
    privacyPolicyEnabled: boolean;
    telegramBotName: string;
    wechatQrCodeUrl: string;
    authMethods: AccountAuthMethod[];
};

export type AccountOAuthStartPayload = {
    authorizeUrl: string;
    expiresAt: number;
};

export type AccountPasskeyBeginPayload = {
    flowId: string;
    expiresAt: number;
    options: Record<string, unknown>;
};

export type AccountUser = {
    id: string;
    username: string;
    displayName: string;
    email: string;
    role: number | null;
    status: number | null;
    group: string;
    quota: number;
    usedQuota: number;
    requestCount: number;
    affiliateCode: string;
    affiliateCount: number;
    affiliateQuota: number;
    shadowUserId: string;
    integrationId: string;
    integrationEpoch: number;
    provisionState: string;
    defaultUpstreamTokenId: string | null;
};

export type AccountIntegrationInfo = {
    id: string;
    name: string;
    publicBaseUrl: string;
    integrationEpoch: number;
    healthStatus: string;
};

export type AccountModel = {
    id: string;
    label: string;
};

export type AccountMePayload = {
    user: AccountUser;
    integration: AccountIntegrationInfo;
};

export type AccountToken = {
    id: string;
    name: string;
    keyPrefix: string;
    status: number | null;
    createdTime: number | null;
    accessedTime: number | null;
    expiredTime: number | null;
    remainQuota: number;
    usedQuota: number;
    unlimitedQuota: boolean;
    modelLimitsEnabled: boolean;
    modelLimits: string[];
    allowIps: string[];
    group: string;
    defaultForWorkbench: boolean;
};

export type AccountPage<T> = {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
};

export type AccountSessionSummary = {
    id: string;
    loginMethod: string;
    runtime: 'web' | 'tauri-desktop' | 'tauri-android';
    status: string;
    ip: string | null;
    userAgent: string | null;
    createdAt: number;
    updatedAt: number;
    lastUsedAt: number;
    expiresAt: number;
    current: boolean;
};

export type AccountUsageLog = {
    id: string;
    createdAt: number | null;
    type: string;
    model: string;
    tokenName: string;
    group: string;
    inputTokens: number;
    outputTokens: number;
    quota: number;
    durationMs: number | null;
    status: string;
    requestId: string;
    upstreamRequestId: string;
    errorCategory: string;
};

export type AccountUsageStats = {
    quota: number;
    rpm: number;
    tpm: number;
};

export type AccountWallet = {
    quota: number;
    usedQuota: number;
    requestCount: number;
    quotaPerUnit: number;
    quotaDisplayType: string;
    customCurrencySymbol: string;
    customCurrencyExchangeRate: number;
    affiliateCode: string;
    affiliateCount: number;
    affiliateQuota: number;
    data: unknown;
};

export type AccountManagedTask = {
    id: string;
    managedTaskId: string | null;
    clientTaskId: string;
    taskServiceId: string | null;
    taskServiceName: string | null;
    taskType: string;
    providerEndpointId: string;
    rawModelId: string;
    promptPreview: string;
    status: string;
    retryable: boolean;
    cancellable: boolean;
    attempt: number;
    maxAttempts: number;
    progress: Record<string, unknown>;
    error: { code: string; message: string } | null;
    resultAvailable: boolean;
    createdAt: number;
    updatedAt: number;
    lastSyncedAt: number | null;
    startedAt: number | null;
    completedAt: number | null;
};

export type AccountSessionPayload = {
    sessionId: string;
    expiresAt: number;
    user: AccountUser;
    deviceToken?: string;
};

export type AccountLoginPayload =
    | { kind: 'pending'; flowId: string; method: '2fa'; expiresAt: number }
    | { kind: 'authenticated'; session: AccountSessionPayload };

export type AccountApiErrorBody = {
    error?: {
        code?: string;
        retryable?: boolean;
        messageKey?: string;
        message?: string;
        requestId?: string;
        details?: Record<string, unknown>;
    };
};

export class AccountClientError extends Error {
    constructor(
        message: string,
        public readonly status: number,
        public readonly code: string,
        public readonly retryable: boolean,
        public readonly messageKey: string,
        public readonly requestId: string,
        public readonly details?: Record<string, unknown>
    ) {
        super(message);
    }
}

let inMemoryDeviceToken: string | null = null;

export function getAccountClientRuntime(): 'web' | 'tauri-desktop' | 'tauri-android' {
    if (!isTauriDesktop()) return 'web';
    return typeof navigator !== 'undefined' && /Android/iu.test(navigator.userAgent)
        ? 'tauri-android'
        : 'tauri-desktop';
}

function desktopGatewayBaseUrl(): string {
    const explicit = normalizePublicRuntimeConfigUrl(process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL || '');
    if (explicit) return explicit;
    const runtimeConfig = desktopPublicRuntimeConfigFromAppConfig(loadConfig());
    if (!runtimeConfig.configUrl || !/^https?:\/\//iu.test(runtimeConfig.configUrl)) return '';
    try {
        return new URL(runtimeConfig.configUrl).origin;
    } catch {
        return '';
    }
}

export function getAccountGatewayBaseUrl(): string {
    return isTauriDesktop() ? desktopGatewayBaseUrl() : '';
}

async function readDeviceToken(): Promise<string | null> {
    if (!isTauriDesktop()) return null;
    try {
        const token = await invokeDesktopCommand<string | null>('get_account_session_token');
        inMemoryDeviceToken = token?.trim() || null;
    } catch (error) {
        console.warn('[account] secure device session read failed', error);
    }
    return inMemoryDeviceToken;
}

async function writeDeviceToken(token: string | null): Promise<void> {
    const normalizedToken = token?.trim() || null;
    if (!isTauriDesktop()) {
        inMemoryDeviceToken = normalizedToken;
        return;
    }
    if (!normalizedToken) inMemoryDeviceToken = null;
    await invokeDesktopCommand<void>('set_account_session_token', { token: normalizedToken });
    inMemoryDeviceToken = normalizedToken;
}

export async function clearAccountDeviceToken(): Promise<void> {
    await writeDeviceToken(null);
}

async function accountRequestHeaders(init?: RequestInit): Promise<Headers> {
    const headers = new Headers(init?.headers);
    headers.set('accept', 'application/json');
    const formDataBody = typeof FormData !== 'undefined' && init?.body instanceof FormData;
    if (init?.body !== undefined && !formDataBody && !headers.has('content-type')) {
        headers.set('content-type', 'application/json');
    }
    if (isTauriDesktop()) {
        const token = inMemoryDeviceToken || (await readDeviceToken());
        if (token) headers.set('x-account-session', token);
    }
    return headers;
}

export async function accountFetchResponse(pathname: string, init?: RequestInit): Promise<Response> {
    const baseUrl = getAccountGatewayBaseUrl();
    if (isTauriDesktop() && !baseUrl) {
        throw new AccountClientError(
            'Account Gateway is not configured.',
            503,
            'integration_unavailable',
            true,
            'account.errors.integration_unavailable',
            ''
        );
    }
    return fetch(`${baseUrl}${pathname.startsWith('/') ? pathname : `/${pathname}`}`, {
        ...init,
        headers: await accountRequestHeaders(init),
        credentials: isTauriDesktop() ? 'omit' : 'include',
        cache: 'no-store'
    });
}

export async function accountFetch<T>(pathname: string, init?: RequestInit): Promise<T> {
    const response = await accountFetchResponse(pathname, init);
    const body = (await response.json().catch(() => null)) as (T & AccountApiErrorBody) | null;
    if (!response.ok) {
        const error = body?.error;
        throw new AccountClientError(
            error?.message || `Account request failed (${response.status}).`,
            response.status,
            error?.code || 'upstream_error',
            error?.retryable === true,
            error?.messageKey || 'account.errors.upstream_error',
            error?.requestId || response.headers.get('x-request-id') || '',
            error?.details
        );
    }
    return (body || {}) as T;
}

export async function persistAccountLogin(payload: AccountLoginPayload): Promise<void> {
    if (payload.kind !== 'authenticated' || !isTauriDesktop()) return;
    const token = payload.session.deviceToken;
    if (!token) throw new Error('Tauri account login did not return a device session token.');
    await writeDeviceToken(token);
}

export async function persistAccountRefresh(payload: { session?: AccountSessionPayload }): Promise<void> {
    if (!isTauriDesktop()) return;
    const token = payload.session?.deviceToken;
    if (!token) throw new Error('Tauri account refresh did not return a device session token.');
    await writeDeviceToken(token);
}

export function accountTimestamp(value: number | null | undefined): number | null {
    if (!value || !Number.isFinite(value)) return null;
    return Math.abs(value) < 100_000_000_000 ? value * 1000 : value;
}

export function accountQuotaValue(
    quota: number,
    options: Pick<
        AccountWallet,
        'quotaPerUnit' | 'quotaDisplayType' | 'customCurrencySymbol' | 'customCurrencyExchangeRate'
    >
): number {
    const unit = Math.max(1, options.quotaPerUnit || 500_000);
    const exchange = Number.isFinite(options.customCurrencyExchangeRate) ? options.customCurrencyExchangeRate : 1;
    if (String(options.quotaDisplayType).toLowerCase() === 'quota') return quota;
    return (quota / unit) * exchange;
}
