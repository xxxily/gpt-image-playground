export const NEW_API_AUTH_METHODS = [
    'password',
    'passkey',
    'github',
    'discord',
    'linuxdo',
    'oidc',
    'telegram',
    'wechat',
    'custom-oauth'
] as const;

export type NewApiAuthMethod = (typeof NEW_API_AUTH_METHODS)[number];
export type NewApiCapabilityState = 'ready' | 'requires_configuration' | 'temporarily_unavailable' | 'unsupported';

export type NewApiAuthMethodCapability = {
    method: NewApiAuthMethod;
    state: NewApiCapabilityState;
    enabledByUpstream: boolean;
    reason?: string;
    displayName?: string;
    providerSlug?: string;
};

export type NewApiCustomOAuthProvider = {
    id: string;
    name: string;
    slug: string;
    icon?: string;
    clientId?: string;
    authorizationEndpoint?: string;
    scopes?: string;
};

export type NewApiCapabilities = {
    version: string;
    systemName: string;
    serverAddress: string;
    registerEnabled: boolean;
    passwordLoginEnabled: boolean;
    passwordRegisterEnabled: boolean;
    emailVerificationEnabled: boolean;
    turnstileEnabled: boolean;
    turnstileSiteKey: string;
    userAgreementEnabled: boolean;
    privacyPolicyEnabled: boolean;
    quotaPerUnit: number;
    quotaDisplayType: string;
    customCurrencySymbol: string;
    customCurrencyExchangeRate: number;
    passkey: {
        enabled: boolean;
        displayName: string;
        rpId: string;
        origins: string[];
        allowInsecure: boolean;
        userVerification: string;
        attachment: string;
    };
    oauth: {
        github: { enabled: boolean; clientId: string };
        discord: { enabled: boolean; clientId: string };
        linuxdo: { enabled: boolean; clientId: string };
        oidc: {
            enabled: boolean;
            clientId: string;
            authorizationEndpoint: string;
            displayName: string;
        };
        telegram: { enabled: boolean; botName: string };
        wechat: { enabled: boolean; qrCodeUrl: string };
        custom: NewApiCustomOAuthProvider[];
    };
    raw?: Record<string, unknown>;
};

export type NewApiUser = {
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
    raw: Record<string, unknown>;
};

export type NewApiLoginSession = {
    sid: string;
    loginMethod: string;
    createdAt: number | null;
    lastActiveAt: number | null;
    expiresAt: number | null;
    ip: string;
    userAgent: string;
};

export type NewApiAuthMaterial = {
    accessToken: string | null;
    accessExpiresAt: number | null;
    upstreamCookie: string | null;
    session: NewApiLoginSession | null;
    user: NewApiUser;
    profile: 'auth-bundle' | 'legacy-cookie';
};

export type NewApiAuthPending = {
    type: '2fa';
    flowToken: string;
    expiresAt: number | null;
};

export type NewApiPasskeyLoginOptions = {
    options: Record<string, unknown>;
    flowToken: string;
    expiresAt: number | null;
};

export type NewApiTelegramAuthorization = {
    id: string | number;
    auth_date: string | number;
    hash: string;
    first_name?: string;
    last_name?: string;
    username?: string;
    photo_url?: string;
    lang?: string;
};

export type NewApiLoginResult =
    | { kind: 'authenticated'; auth: NewApiAuthMaterial }
    | { kind: 'pending'; pending: NewApiAuthPending };

export type NewApiToken = {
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
    raw: Record<string, unknown>;
};

export type NewApiPage<T> = {
    items: T[];
    page: number;
    pageSize: number;
    total: number;
};

export type NewApiIntegrationPublicSummary = {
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
    authMethods: NewApiAuthMethodCapability[];
};

export type AccountSessionUser = NewApiUser & {
    shadowUserId: string;
    integrationId: string;
    integrationEpoch: number;
    provisionState: string;
    defaultUpstreamTokenId: string | null;
};
