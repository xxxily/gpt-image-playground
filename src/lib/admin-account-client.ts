import type { NewApiAuthMethodCapability, NewApiCapabilities } from '@/lib/new-api-account';

export type AdminConsoleRole = 'owner' | 'admin' | 'viewer';

export type AccountIntegrationAdmin = {
    id: string;
    name: string;
    publicBaseUrl: string;
    internalBaseUrl: string | null;
    enabled: boolean;
    active: boolean;
    integrationEpoch: number;
    adapterProfile: string;
    callbackMode: 'disabled' | 'same-origin-gateway' | 'headless-bridge';
    gatewayOrigin: string | null;
    adminTokenConfigured: boolean;
    adminTokenPrefix: string | null;
    capabilities: NewApiCapabilities | null;
    authMethods: NewApiAuthMethodCapability[];
    upstreamVersion: string | null;
    healthStatus: 'unknown' | 'healthy' | 'degraded' | 'unreachable' | 'incompatible' | 'retired';
    lastCheckedAt: number | null;
    lastError: string | null;
    activeSessionCount: number;
    unfinishedTaskCount: number;
    createdAt: number;
    updatedAt: number;
    updatedByUserId: string | null;
};

export type AccountAdminUserLocalState = {
    shadowUserId: string;
    provisionState: string;
    defaultUpstreamTokenId: string | null;
    tokenBindingState: string | null;
    taskCount: number;
    lastSyncedAt: number | null;
} | null;

export type AccountAdminUser = {
    id: string;
    username: string;
    displayName: string;
    emailMasked: string;
    role: number | null;
    status: number | null;
    group: string;
    quota: number;
    usedQuota: number;
    requestCount: number;
    createdAt: number | null;
    updatedAt: number | null;
    lastLoginAt: number | null;
    remark: string;
    local: AccountAdminUserLocalState;
};

export type AccountAdminUsersPage = {
    items: AccountAdminUser[];
    page: number;
    pageSize: number;
    total: number;
    actorRole: AdminConsoleRole;
    integration: {
        id: string;
        name: string;
        integrationEpoch: number;
        healthStatus: string;
    };
};

export class AdminAccountApiError extends Error {
    constructor(
        message: string,
        public readonly status: number,
        public readonly code: string
    ) {
        super(message);
    }
}

type AdminAccountTranslate = (key: string) => string;

const adminAccountErrorKeys: Record<string, string> = {
    account_integration_unavailable: 'admin.account.errors.integrationUnavailable',
    account_integration_admin_credential_missing: 'admin.account.errors.adminCredentialMissing',
    admin_authentication_required: 'admin.account.errors.authenticationRequired',
    admin_forbidden: 'admin.account.errors.forbidden'
};

export function adminAccountErrorMessage(error: unknown, t: AdminAccountTranslate): string {
    if (!(error instanceof AdminAccountApiError)) return t('admin.account.common.operationFailed');
    const messageKey = adminAccountErrorKeys[error.code];
    if (messageKey) return t(messageKey);
    if (error.status === 401) return t('admin.account.errors.authenticationRequired');
    if (error.status === 403) return t('admin.account.errors.forbidden');
    return t('admin.account.common.operationFailed');
}

export async function requestAdminAccountJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, {
        ...init,
        headers: {
            accept: 'application/json',
            ...(init?.body ? { 'content-type': 'application/json' } : {}),
            ...(init?.headers || {})
        }
    });
    const payload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
        const source = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
        const nestedError =
            source.error && typeof source.error === 'object' ? (source.error as Record<string, unknown>) : null;
        const message =
            typeof source.error === 'string'
                ? source.error
                : typeof nestedError?.message === 'string'
                  ? nestedError.message
                  : 'ADMIN_ACCOUNT_REQUEST_FAILED';
        const code =
            typeof source.code === 'string'
                ? source.code
                : typeof nestedError?.code === 'string'
                  ? nestedError.code
                  : 'admin_account_request_failed';
        throw new AdminAccountApiError(message, response.status, code);
    }
    return payload as T;
}
