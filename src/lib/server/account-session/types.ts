import type { AccountSessionUser, NewApiAuthMethod } from '@/lib/new-api-account';
import type { ActiveAccountIntegration } from '@/lib/server/account-integrations';
import type { NewApiRequestAuth } from '@/lib/server/new-api-adapter';
import type {
    accountAuthFlows,
    accountSessions,
    accountShadowUsers,
    AccountSessionRuntime,
    AccountSessionStatus
} from '@/lib/server/schema';

export const ACCOUNT_SESSION_COOKIE = 'gpt_image_account_session';

export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_SESSION_TTL_MS = 60 * 60 * 1000;
export const MAX_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const AUTH_FLOW_TTL_MS = 10 * 60 * 1000;
export const REFRESH_LEEWAY_MS = 60 * 1000;
export const USER_SYNC_INTERVAL_MS = 60 * 1000;

export function getDefaultAccountTokenName(): string {
    return process.env.ACCOUNT_DEFAULT_TOKEN_NAME?.trim() || 'GPT Image Playground 默认 API Key';
}

export type AccountSessionRecord = typeof accountSessions.$inferSelect;
export type ShadowUserRecord = typeof accountShadowUsers.$inferSelect;
export type AuthFlowRecord = typeof accountAuthFlows.$inferSelect;

export type AccountSessionRequestRuntime = AccountSessionRuntime;

export type AccountSessionTokenSource = 'cookie' | 'bearer';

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

export type ExternalAuthFlowMetadata = {
    runtime: AccountSessionRuntime;
    nextPath: string;
};

export type AccountLegalConsent = {
    userAgreementAccepted?: boolean;
    privacyPolicyAccepted?: boolean;
};
