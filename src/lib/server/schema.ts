import { sql } from 'drizzle-orm';
import { integer, index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const adminRoles = ['owner', 'admin', 'viewer'] as const;
export type AdminRole = (typeof adminRoles)[number];

export const adminStatuses = ['active', 'disabled'] as const;
export type AdminStatus = (typeof adminStatuses)[number];

export const promoScopes = ['global', 'share'] as const;
export type PromoScope = (typeof promoScopes)[number];

export const promoTransitions = ['fade', 'slide', 'none'] as const;
export type PromoTransition = (typeof promoTransitions)[number];

export const promoDevices = ['all', 'desktop', 'mobile'] as const;
export type PromoDevice = (typeof promoDevices)[number];

export const promoAspectRatioSources = ['preset', 'custom', 'legacySlot'] as const;
export type PromoAspectRatioSource = (typeof promoAspectRatioSources)[number];

export const promoKeyStatuses = ['active', 'disabled', 'revoked'] as const;
export type PromoKeyStatus = (typeof promoKeyStatuses)[number];

export const promoProfileStatuses = ['active', 'disabled'] as const;
export type PromoProfileStatus = (typeof promoProfileStatuses)[number];

export const shortLinkStatuses = ['active', 'disabled', 'deleted'] as const;
export type ShortLinkStatus = (typeof shortLinkStatuses)[number];

export const shortLinkPromoModes = ['inherit', 'none', 'override'] as const;
export type ShortLinkPromoMode = (typeof shortLinkPromoModes)[number];

export const shortLinkCreatedByTypes = ['admin', 'passphrase', 'public'] as const;
export type ShortLinkCreatedByType = (typeof shortLinkCreatedByTypes)[number];

export const shortLinkCreationModes = ['disabled', 'admin', 'passphrase', 'public'] as const;
export type ShortLinkCreationMode = (typeof shortLinkCreationModes)[number];

export const publicActionConfigKinds = ['api_key_purchase'] as const;
export type PublicActionConfigKind = (typeof publicActionConfigKinds)[number];

export const managedTaskServiceAuthModes = ['none', 'bearer'] as const;
export type ManagedTaskServiceAuthMode = (typeof managedTaskServiceAuthModes)[number];

export const managedTaskHealthStatuses = ['unknown', 'ok', 'degraded', 'unavailable'] as const;
export type ManagedTaskHealthStatus = (typeof managedTaskHealthStatuses)[number];

export const managedTaskExecutionModes = ['direct', 'proxy', 'managed-task', 'auto'] as const;
export type ManagedTaskExecutionMode = (typeof managedTaskExecutionModes)[number];

export const managedTaskFallbackModes = ['proxy', 'direct', 'fail-closed', 'ask-user'] as const;
export type ManagedTaskFallbackMode = (typeof managedTaskFallbackModes)[number];

export const newApiIntegrationHealthStatuses = [
    'unknown',
    'healthy',
    'degraded',
    'unreachable',
    'incompatible',
    'retired'
] as const;
export type NewApiIntegrationHealthStatus = (typeof newApiIntegrationHealthStatuses)[number];

export const newApiCallbackModes = ['disabled', 'same-origin-gateway', 'headless-bridge'] as const;
export type NewApiCallbackMode = (typeof newApiCallbackModes)[number];

export const accountProvisionStates = [
    'uninitialized',
    'checking_upstream',
    'adopted_upstream_default',
    'created_app_default',
    'ready',
    'user_removed',
    'blocked',
    'retryable_error'
] as const;
export type AccountProvisionState = (typeof accountProvisionStates)[number];

export const accountSessionStatuses = ['active', 'revoked', 'expired'] as const;
export type AccountSessionStatus = (typeof accountSessionStatuses)[number];

export const accountSessionRuntimes = ['web', 'tauri-desktop', 'tauri-android'] as const;
export type AccountSessionRuntime = (typeof accountSessionRuntimes)[number];

export const accountTokenBindingStates = ['active', 'unavailable', 'user-removed', 'revoked'] as const;
export type AccountTokenBindingState = (typeof accountTokenBindingStates)[number];

export const accountManagedTaskStatuses = [
    'submitting',
    'submitted',
    'accepted',
    'queued',
    'running',
    'provider_processing',
    'downloading_result',
    'succeeded',
    'failed',
    'retry_scheduled',
    'cancelling',
    'cancelled',
    'retained',
    'expired'
] as const;
export type AccountManagedTaskStatus = (typeof accountManagedTaskStatuses)[number];

export const showcaseTopicStatuses = ['draft', 'scheduled', 'published', 'unpublished', 'archived'] as const;
export type ShowcaseTopicStatus = (typeof showcaseTopicStatuses)[number];

export const showcaseAssetMimeTypes = ['image/webp'] as const;
export type ShowcaseAssetMimeType = (typeof showcaseAssetMimeTypes)[number];

export const showcaseAssetProvenanceTypes = ['licensed-source', 'ai-generated'] as const;
export type ShowcaseAssetProvenanceType = (typeof showcaseAssetProvenanceTypes)[number];

export const showcaseAssetReviewStatuses = ['not-required', 'pending', 'approved'] as const;
export type ShowcaseAssetReviewStatus = (typeof showcaseAssetReviewStatuses)[number];

export const showcaseEventNames = [
    'showcase_impression',
    'showcase_open',
    'showcase_case_open',
    'showcase_recipe_prepare',
    'showcase_recipe_apply',
    'showcase_generation_submit',
    'showcase_generation_success',
    'showcase_generation_failure'
] as const;
export type ShowcaseEventName = (typeof showcaseEventNames)[number];

const nowExpression = sql`(cast((julianday('now') - 2440587.5) * 86400000 as integer))`;

const timestampMs = (name: string) => integer(name, { mode: 'timestamp_ms' }).notNull().default(nowExpression);

export const schemaMigrations = sqliteTable('schema_migrations', {
    id: text('id').primaryKey(),
    appliedAt: text('applied_at').notNull()
});

export const authUsers = sqliteTable('user', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('emailVerified', { mode: 'boolean' }).notNull().default(false),
    image: text('image'),
    createdAt: timestampMs('createdAt'),
    updatedAt: timestampMs('updatedAt'),
    role: text('role').notNull().default('viewer'),
    status: text('status').notNull().default('active'),
    lastLoginAt: integer('lastLoginAt', { mode: 'timestamp_ms' })
});

export const authSessions = sqliteTable(
    'session',
    {
        id: text('id').primaryKey(),
        expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull(),
        token: text('token').notNull().unique(),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        ipAddress: text('ipAddress'),
        userAgent: text('userAgent'),
        userId: text('userId')
            .notNull()
            .references(() => authUsers.id, { onDelete: 'cascade' })
    },
    (table) => ({
        userIdIdx: index('session_user_id_idx').on(table.userId)
    })
);

export const authAccounts = sqliteTable(
    'account',
    {
        id: text('id').primaryKey(),
        accountId: text('accountId').notNull(),
        providerId: text('providerId').notNull(),
        userId: text('userId')
            .notNull()
            .references(() => authUsers.id, { onDelete: 'cascade' }),
        accessToken: text('accessToken'),
        refreshToken: text('refreshToken'),
        idToken: text('idToken'),
        accessTokenExpiresAt: integer('accessTokenExpiresAt', { mode: 'timestamp_ms' }),
        refreshTokenExpiresAt: integer('refreshTokenExpiresAt', { mode: 'timestamp_ms' }),
        scope: text('scope'),
        password: text('password'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        providerAccountIdx: uniqueIndex('account_provider_account_idx').on(table.providerId, table.accountId),
        userIdIdx: index('account_user_id_idx').on(table.userId)
    })
);

export const authVerifications = sqliteTable(
    'verification',
    {
        id: text('id').primaryKey(),
        identifier: text('identifier').notNull(),
        value: text('value').notNull(),
        expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull(),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        identifierIdx: uniqueIndex('verification_identifier_idx').on(table.identifier)
    })
);

export const promoSlots = sqliteTable('promo_slots', {
    id: text('id').primaryKey(),
    key: text('key').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    defaultIntervalMs: integer('defaultIntervalMs').notNull().default(5000),
    defaultTransition: text('defaultTransition').notNull().default('fade'),
    createdAt: timestampMs('createdAt'),
    updatedAt: timestampMs('updatedAt')
});

export const adminPublicActionConfigs = sqliteTable(
    'admin_public_action_configs',
    {
        id: text('id').primaryKey(),
        kind: text('kind').notNull().$type<PublicActionConfigKind>(),
        name: text('name').notNull(),
        buttonLabel: text('buttonLabel').notNull(),
        targetUrl: text('targetUrl').notNull(),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
        active: integer('active', { mode: 'boolean' }).notNull().default(false),
        description: text('description'),
        sortOrder: integer('sortOrder').notNull().default(0),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        updatedByUserId: text('updatedByUserId').references(() => authUsers.id, { onDelete: 'set null' })
    },
    (table) => ({
        kindActiveIdx: index('admin_public_action_configs_kind_active_idx').on(table.kind, table.active),
        kindEnabledIdx: index('admin_public_action_configs_kind_enabled_idx').on(table.kind, table.enabled),
        updatedAtIdx: index('admin_public_action_configs_updated_at_idx').on(table.updatedAt)
    })
);

export const promoConfigs = sqliteTable(
    'promo_configs',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull().default('展示组'),
        note: text('note'),
        slotId: text('slotId')
            .notNull()
            .references(() => promoSlots.id, { onDelete: 'cascade' }),
        scope: text('scope').notNull().$type<PromoScope>(),
        shareProfileId: text('shareProfileId').references(() => promoShareProfiles.id, {
            onDelete: 'set null'
        }),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
        intervalMs: integer('intervalMs'),
        transition: text('transition').$type<PromoTransition>(),
        aspectRatioWidth: integer('aspectRatioWidth'),
        aspectRatioHeight: integer('aspectRatioHeight'),
        aspectRatioLabel: text('aspectRatioLabel'),
        aspectRatioSource: text('aspectRatioSource').$type<PromoAspectRatioSource>(),
        constraintsJson: text('constraintsJson'),
        startsAt: integer('startsAt', { mode: 'timestamp_ms' }),
        endsAt: integer('endsAt', { mode: 'timestamp_ms' }),
        createdByUserId: text('createdByUserId').references(() => authUsers.id, { onDelete: 'set null' }),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        slotScopeIdx: index('promo_configs_slot_scope_idx').on(table.slotId, table.scope),
        shareProfileIdx: index('promo_configs_share_profile_idx').on(table.shareProfileId)
    })
);

export const promoItems = sqliteTable(
    'promo_items',
    {
        id: text('id').primaryKey(),
        configId: text('configId')
            .notNull()
            .references(() => promoConfigs.id, { onDelete: 'cascade' }),
        title: text('title').notNull(),
        alt: text('alt').notNull(),
        desktopImageUrl: text('desktopImageUrl').notNull(),
        mobileImageUrl: text('mobileImageUrl').notNull(),
        linkUrl: text('linkUrl').notNull(),
        device: text('device').notNull().default('all').$type<PromoDevice>(),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
        sortOrder: integer('sortOrder').notNull().default(0),
        weight: integer('weight').notNull().default(100),
        startsAt: integer('startsAt', { mode: 'timestamp_ms' }),
        endsAt: integer('endsAt', { mode: 'timestamp_ms' }),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        configSortIdx: index('promo_items_config_sort_idx').on(table.configId, table.sortOrder),
        configWeightIdx: index('promo_items_config_weight_idx').on(table.configId, table.weight)
    })
);

export const promoShareKeys = sqliteTable(
    'promo_share_keys',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(),
        note: text('note'),
        tokenPrefix: text('tokenPrefix').notNull(),
        tokenHash: text('tokenHash').notNull().unique(),
        status: text('status').notNull().default('active').$type<PromoKeyStatus>(),
        expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }),
        allowedSlotsJson: text('allowedSlotsJson').notNull().default('[]'),
        createdByUserId: text('createdByUserId').references(() => authUsers.id, {
            onDelete: 'set null'
        }),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        lastUsedAt: integer('lastUsedAt', { mode: 'timestamp_ms' })
    },
    (table) => ({
        statusIdx: index('promo_share_keys_status_idx').on(table.status),
        prefixIdx: index('promo_share_keys_prefix_idx').on(table.tokenPrefix)
    })
);

export const promoShareProfiles = sqliteTable(
    'promo_share_profiles',
    {
        id: text('id').primaryKey(),
        publicId: text('publicId').notNull().unique(),
        shareKeyId: text('shareKeyId').references(() => promoShareKeys.id, {
            onDelete: 'set null'
        }),
        name: text('name').notNull(),
        status: text('status').notNull().default('active').$type<PromoProfileStatus>(),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        lastPublishedAt: integer('lastPublishedAt', { mode: 'timestamp_ms' })
    },
    (table) => ({
        shareKeyIdx: index('promo_share_profiles_share_key_idx').on(table.shareKeyId)
    })
);

export const shortLinkSettings = sqliteTable('short_link_settings', {
    id: text('id').primaryKey(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    creationMode: text('creationMode').notNull().default('disabled').$type<ShortLinkCreationMode>(),
    passphraseHash: text('passphraseHash'),
    codeLength: integer('codeLength').notNull().default(12),
    defaultExpiresInDays: integer('defaultExpiresInDays').notNull().default(90),
    maxTargetUrlLength: integer('maxTargetUrlLength').notNull().default(8192),
    allowSensitiveTargets: integer('allowSensitiveTargets', { mode: 'boolean' }).notNull().default(false),
    allowInlineSecurePassword: integer('allowInlineSecurePassword', { mode: 'boolean' }).notNull().default(false),
    allowedOriginsJson: text('allowedOriginsJson').notNull().default('[]'),
    visitRetentionDays: integer('visitRetentionDays').notNull().default(90),
    createdAt: timestampMs('createdAt'),
    updatedAt: timestampMs('updatedAt')
});

export const shortLinks = sqliteTable(
    'short_links',
    {
        id: text('id').primaryKey(),
        code: text('code').notNull().unique(),
        targetUrl: text('targetUrl').notNull(),
        targetUrlHash: text('targetUrlHash').notNull(),
        targetSummaryJson: text('targetSummaryJson').notNull().default('{}'),
        status: text('status').notNull().default('active').$type<ShortLinkStatus>(),
        promoMode: text('promoMode').notNull().default('inherit').$type<ShortLinkPromoMode>(),
        promoProfileId: text('promoProfileId').references(() => promoShareProfiles.id, {
            onDelete: 'set null'
        }),
        note: text('note'),
        createdByUserId: text('createdByUserId').references(() => authUsers.id, {
            onDelete: 'set null'
        }),
        createdByType: text('createdByType').notNull().default('passphrase').$type<ShortLinkCreatedByType>(),
        creationKeyHash: text('creationKeyHash'),
        expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }),
        maxVisits: integer('maxVisits'),
        visitCount: integer('visitCount').notNull().default(0),
        uniqueVisitorCount: integer('uniqueVisitorCount').notNull().default(0),
        lastVisitedAt: integer('lastVisitedAt', { mode: 'timestamp_ms' }),
        clientRequestId: text('clientRequestId'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        codeIdx: uniqueIndex('short_links_code_idx').on(table.code),
        targetHashIdx: index('short_links_target_hash_idx').on(table.targetUrlHash),
        statusIdx: index('short_links_status_idx').on(table.status),
        promoProfileIdx: index('short_links_promo_profile_idx').on(table.promoProfileId),
        clientRequestIdx: uniqueIndex('short_links_client_request_idx').on(table.clientRequestId),
        createdAtIdx: index('short_links_created_at_idx').on(table.createdAt),
        lastVisitedAtIdx: index('short_links_last_visited_at_idx').on(table.lastVisitedAt)
    })
);

export const shortLinkVisits = sqliteTable(
    'short_link_visits',
    {
        id: text('id').primaryKey(),
        shortLinkId: text('shortLinkId')
            .notNull()
            .references(() => shortLinks.id, { onDelete: 'cascade' }),
        visitedAt: timestampMs('visitedAt'),
        ipHash: text('ipHash').notNull(),
        userAgentHash: text('userAgentHash'),
        refererHost: text('refererHost'),
        deviceType: text('deviceType').notNull().default('unknown'),
        browser: text('browser'),
        os: text('os'),
        method: text('method').notNull().default('GET'),
        status: text('status').notNull().default('redirected')
    },
    (table) => ({
        shortLinkVisitedAtIdx: index('short_link_visits_link_visited_idx').on(table.shortLinkId, table.visitedAt),
        visitorIdx: index('short_link_visits_visitor_idx').on(table.shortLinkId, table.ipHash, table.userAgentHash),
        statusIdx: index('short_link_visits_status_idx').on(table.status)
    })
);

export const managedTaskServices = sqliteTable(
    'managed_task_services',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(),
        baseUrl: text('baseUrl').notNull(),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
        authMode: text('authMode').notNull().default('none').$type<ManagedTaskServiceAuthMode>(),
        authTokenCiphertext: text('authTokenCiphertext'),
        authTokenPrefix: text('authTokenPrefix'),
        healthCheckEnabled: integer('healthCheckEnabled', { mode: 'boolean' }).notNull().default(true),
        healthCheckIntervalSeconds: integer('healthCheckIntervalSeconds').notNull().default(60),
        healthStatus: text('healthStatus').notNull().default('unknown').$type<ManagedTaskHealthStatus>(),
        lastCheckedAt: integer('lastCheckedAt', { mode: 'timestamp_ms' }),
        healthSummaryJson: text('healthSummaryJson').notNull().default('{}'),
        capabilitiesSummaryJson: text('capabilitiesSummaryJson').notNull().default('{}'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        updatedByUserId: text('updatedByUserId').references(() => authUsers.id, { onDelete: 'set null' })
    },
    (table) => ({
        enabledIdx: index('managed_task_services_enabled_idx').on(table.enabled),
        updatedAtIdx: index('managed_task_services_updated_at_idx').on(table.updatedAt)
    })
);

export const managedTaskPolicies = sqliteTable(
    'managed_task_policies',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
        priority: integer('priority').notNull().default(0),
        matchJson: text('matchJson').notNull().default('{}'),
        mode: text('mode').notNull().default('managed-task').$type<ManagedTaskExecutionMode>(),
        taskServiceId: text('taskServiceId').references(() => managedTaskServices.id, { onDelete: 'set null' }),
        fallbackMode: text('fallbackMode').notNull().default('fail-closed').$type<ManagedTaskFallbackMode>(),
        limitsJson: text('limitsJson').notNull().default('{}'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        updatedByUserId: text('updatedByUserId').references(() => authUsers.id, { onDelete: 'set null' })
    },
    (table) => ({
        enabledPriorityIdx: index('managed_task_policies_enabled_priority_idx').on(table.enabled, table.priority),
        serviceIdx: index('managed_task_policies_service_idx').on(table.taskServiceId),
        updatedAtIdx: index('managed_task_policies_updated_at_idx').on(table.updatedAt)
    })
);

export const newApiIntegrations = sqliteTable(
    'new_api_integrations',
    {
        id: text('id').primaryKey(),
        name: text('name').notNull(),
        publicBaseUrl: text('publicBaseUrl').notNull(),
        internalBaseUrl: text('internalBaseUrl'),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
        active: integer('active', { mode: 'boolean' }).notNull().default(false),
        integrationEpoch: integer('integrationEpoch').notNull().default(1),
        adapterProfile: text('adapterProfile').notNull().default('auto'),
        callbackMode: text('callbackMode').notNull().default('disabled').$type<NewApiCallbackMode>(),
        gatewayOrigin: text('gatewayOrigin'),
        adminTokenCiphertext: text('adminTokenCiphertext'),
        adminTokenPrefix: text('adminTokenPrefix'),
        capabilitiesJson: text('capabilitiesJson').notNull().default('{}'),
        upstreamVersion: text('upstreamVersion'),
        healthStatus: text('healthStatus').notNull().default('unknown').$type<NewApiIntegrationHealthStatus>(),
        lastCheckedAt: integer('lastCheckedAt', { mode: 'timestamp_ms' }),
        lastError: text('lastError'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        updatedByUserId: text('updatedByUserId').references(() => authUsers.id, { onDelete: 'set null' })
    },
    (table) => ({
        activeIdx: index('new_api_integrations_active_idx').on(table.active),
        enabledIdx: index('new_api_integrations_enabled_idx').on(table.enabled),
        updatedAtIdx: index('new_api_integrations_updated_at_idx').on(table.updatedAt)
    })
);

export const accountShadowUsers = sqliteTable(
    'account_shadow_users',
    {
        id: text('id').primaryKey(),
        integrationId: text('integrationId')
            .notNull()
            .references(() => newApiIntegrations.id, { onDelete: 'restrict' }),
        integrationEpoch: integer('integrationEpoch').notNull(),
        upstreamUserId: text('upstreamUserId').notNull(),
        username: text('username').notNull(),
        displayName: text('displayName').notNull(),
        email: text('email'),
        upstreamRole: integer('upstreamRole'),
        upstreamStatus: integer('upstreamStatus'),
        userGroup: text('userGroup'),
        snapshotJson: text('snapshotJson').notNull().default('{}'),
        provisionState: text('provisionState').notNull().default('uninitialized').$type<AccountProvisionState>(),
        defaultUpstreamTokenId: text('defaultUpstreamTokenId'),
        provisionError: text('provisionError'),
        lastSyncedAt: integer('lastSyncedAt', { mode: 'timestamp_ms' }),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        upstreamIdentityIdx: uniqueIndex('account_shadow_users_upstream_identity_idx').on(
            table.integrationId,
            table.integrationEpoch,
            table.upstreamUserId
        ),
        integrationIdx: index('account_shadow_users_integration_idx').on(table.integrationId, table.integrationEpoch),
        usernameIdx: index('account_shadow_users_username_idx').on(table.username)
    })
);

export const accountSessions = sqliteTable(
    'account_sessions',
    {
        id: text('id').primaryKey(),
        sessionTokenHash: text('sessionTokenHash').notNull().unique(),
        shadowUserId: text('shadowUserId')
            .notNull()
            .references(() => accountShadowUsers.id, { onDelete: 'cascade' }),
        integrationId: text('integrationId')
            .notNull()
            .references(() => newApiIntegrations.id, { onDelete: 'restrict' }),
        integrationEpoch: integer('integrationEpoch').notNull(),
        upstreamSessionId: text('upstreamSessionId'),
        accessTokenCiphertext: text('accessTokenCiphertext'),
        accessTokenExpiresAt: integer('accessTokenExpiresAt', { mode: 'timestamp_ms' }),
        upstreamCookieCiphertext: text('upstreamCookieCiphertext'),
        upstreamSessionExpiresAt: integer('upstreamSessionExpiresAt', { mode: 'timestamp_ms' }),
        loginMethod: text('loginMethod').notNull().default('unknown'),
        runtime: text('runtime').notNull().default('web').$type<AccountSessionRuntime>(),
        status: text('status').notNull().default('active').$type<AccountSessionStatus>(),
        ip: text('ip'),
        userAgent: text('userAgent'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        lastUsedAt: timestampMs('lastUsedAt'),
        revokedAt: integer('revokedAt', { mode: 'timestamp_ms' }),
        expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull()
    },
    (table) => ({
        tokenHashIdx: uniqueIndex('account_sessions_token_hash_idx').on(table.sessionTokenHash),
        shadowUserIdx: index('account_sessions_shadow_user_idx').on(table.shadowUserId),
        integrationStatusIdx: index('account_sessions_integration_status_idx').on(
            table.integrationId,
            table.integrationEpoch,
            table.status
        ),
        expiresAtIdx: index('account_sessions_expires_at_idx').on(table.expiresAt)
    })
);

export const accountTokenBindings = sqliteTable(
    'account_token_bindings',
    {
        id: text('id').primaryKey(),
        shadowUserId: text('shadowUserId')
            .notNull()
            .references(() => accountShadowUsers.id, { onDelete: 'cascade' }),
        integrationId: text('integrationId')
            .notNull()
            .references(() => newApiIntegrations.id, { onDelete: 'restrict' }),
        integrationEpoch: integer('integrationEpoch').notNull(),
        upstreamTokenId: text('upstreamTokenId').notNull(),
        purpose: text('purpose').notNull().default('workbench-default'),
        tokenCiphertext: text('tokenCiphertext'),
        tokenPrefix: text('tokenPrefix'),
        tokenFingerprint: text('tokenFingerprint'),
        state: text('state').notNull().default('active').$type<AccountTokenBindingState>(),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        shadowTokenIdx: uniqueIndex('account_token_bindings_shadow_token_idx').on(
            table.shadowUserId,
            table.upstreamTokenId
        ),
        defaultIdx: index('account_token_bindings_default_idx').on(table.shadowUserId, table.purpose, table.state),
        integrationIdx: index('account_token_bindings_integration_idx').on(table.integrationId, table.integrationEpoch)
    })
);

export const accountAuthFlows = sqliteTable(
    'account_auth_flows',
    {
        id: text('id').primaryKey(),
        integrationId: text('integrationId')
            .notNull()
            .references(() => newApiIntegrations.id, { onDelete: 'cascade' }),
        integrationEpoch: integer('integrationEpoch').notNull(),
        purpose: text('purpose').notNull(),
        provider: text('provider'),
        upstreamFlowCiphertext: text('upstreamFlowCiphertext'),
        metadataJson: text('metadataJson').notNull().default('{}'),
        expiresAt: integer('expiresAt', { mode: 'timestamp_ms' }).notNull(),
        consumedAt: integer('consumedAt', { mode: 'timestamp_ms' }),
        createdAt: timestampMs('createdAt')
    },
    (table) => ({
        integrationPurposeIdx: index('account_auth_flows_integration_purpose_idx').on(
            table.integrationId,
            table.integrationEpoch,
            table.purpose
        ),
        expiresAtIdx: index('account_auth_flows_expires_at_idx').on(table.expiresAt)
    })
);

export const accountManagedTasks = sqliteTable(
    'account_managed_tasks',
    {
        id: text('id').primaryKey(),
        shadowUserId: text('shadowUserId')
            .notNull()
            .references(() => accountShadowUsers.id, { onDelete: 'cascade' }),
        integrationId: text('integrationId')
            .notNull()
            .references(() => newApiIntegrations.id, { onDelete: 'restrict' }),
        integrationEpoch: integer('integrationEpoch').notNull(),
        upstreamTokenId: text('upstreamTokenId').notNull(),
        credentialFingerprint: text('credentialFingerprint').notNull(),
        taskServiceId: text('taskServiceId'),
        taskServiceName: text('taskServiceName'),
        managedTaskId: text('managedTaskId'),
        clientTaskId: text('clientTaskId').notNull(),
        idempotencyKey: text('idempotencyKey').notNull(),
        taskType: text('taskType').notNull(),
        providerEndpointId: text('providerEndpointId').notNull(),
        rawModelId: text('rawModelId').notNull(),
        promptPreview: text('promptPreview').notNull().default(''),
        status: text('status').notNull().default('submitting').$type<AccountManagedTaskStatus>(),
        retryable: integer('retryable', { mode: 'boolean' }).notNull().default(false),
        cancellable: integer('cancellable', { mode: 'boolean' }).notNull().default(false),
        attempt: integer('attempt').notNull().default(0),
        maxAttempts: integer('maxAttempts').notNull().default(1),
        progressJson: text('progressJson').notNull().default('{}'),
        errorCode: text('errorCode'),
        errorMessage: text('errorMessage'),
        resultAvailable: integer('resultAvailable', { mode: 'boolean' }).notNull().default(false),
        metadataJson: text('metadataJson').notNull().default('{}'),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt'),
        lastSyncedAt: integer('lastSyncedAt', { mode: 'timestamp_ms' }),
        startedAt: integer('startedAt', { mode: 'timestamp_ms' }),
        completedAt: integer('completedAt', { mode: 'timestamp_ms' })
    },
    (table) => ({
        serviceTaskIdx: uniqueIndex('account_managed_tasks_service_task_idx').on(
            table.taskServiceId,
            table.managedTaskId
        ),
        userIdempotencyIdx: uniqueIndex('account_managed_tasks_user_idempotency_idx').on(
            table.shadowUserId,
            table.idempotencyKey
        ),
        userCreatedIdx: index('account_managed_tasks_user_created_idx').on(table.shadowUserId, table.createdAt),
        userStatusIdx: index('account_managed_tasks_user_status_idx').on(table.shadowUserId, table.status),
        clientTaskIdx: index('account_managed_tasks_client_task_idx').on(table.shadowUserId, table.clientTaskId)
    })
);

export const showcaseTopics = sqliteTable(
    'showcase_topics',
    {
        id: text('id').primaryKey(),
        slug: text('slug').notNull().unique(),
        status: text('status').notNull().default('draft').$type<ShowcaseTopicStatus>(),
        featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
        sortOrder: integer('sortOrder').notNull().default(0),
        startsAt: integer('startsAt', { mode: 'timestamp_ms' }),
        endsAt: integer('endsAt', { mode: 'timestamp_ms' }),
        draftJson: text('draftJson').notNull(),
        draftRevision: integer('draftRevision').notNull().default(1),
        publishedPublicationId: text('publishedPublicationId'),
        publishedAt: integer('publishedAt', { mode: 'timestamp_ms' }),
        archivedAt: integer('archivedAt', { mode: 'timestamp_ms' }),
        createdByUserId: text('createdByUserId').references(() => authUsers.id, { onDelete: 'set null' }),
        updatedByUserId: text('updatedByUserId').references(() => authUsers.id, { onDelete: 'set null' }),
        createdAt: timestampMs('createdAt'),
        updatedAt: timestampMs('updatedAt')
    },
    (table) => ({
        statusSortIdx: index('showcase_topics_status_sort_idx').on(table.status, table.sortOrder),
        activePublicationIdx: index('showcase_topics_active_publication_idx').on(table.publishedPublicationId),
        updatedAtIdx: index('showcase_topics_updated_at_idx').on(table.updatedAt)
    })
);

export const showcaseAssets = sqliteTable(
    'showcase_assets',
    {
        id: text('id').primaryKey(),
        mimeType: text('mimeType').notNull().$type<ShowcaseAssetMimeType>(),
        width: integer('width').notNull(),
        height: integer('height').notNull(),
        byteSize: integer('byteSize').notNull(),
        thumbnailWidth: integer('thumbnailWidth').notNull(),
        thumbnailHeight: integer('thumbnailHeight').notNull(),
        thumbnailByteSize: integer('thumbnailByteSize').notNull(),
        checksum: text('checksum').notNull(),
        storageKey: text('storageKey').notNull().unique(),
        thumbnailStorageKey: text('thumbnailStorageKey').notNull().unique(),
        sourceLabel: text('sourceLabel').notNull(),
        licenseNote: text('licenseNote').notNull(),
        provenanceType: text('provenanceType')
            .notNull()
            .default('licensed-source')
            .$type<ShowcaseAssetProvenanceType>(),
        generationModelId: text('generationModelId'),
        generationRecipeVersion: integer('generationRecipeVersion'),
        generatedAt: integer('generatedAt', { mode: 'timestamp_ms' }),
        candidateCount: integer('candidateCount'),
        reviewStatus: text('reviewStatus').notNull().default('not-required').$type<ShowcaseAssetReviewStatus>(),
        reviewNote: text('reviewNote'),
        reviewedByUserId: text('reviewedByUserId'),
        reviewedAt: integer('reviewedAt', { mode: 'timestamp_ms' }),
        altZhCN: text('altZhCN').notNull(),
        altEnUS: text('altEnUS').notNull(),
        createdByUserId: text('createdByUserId').references(() => authUsers.id, { onDelete: 'set null' }),
        createdAt: timestampMs('createdAt')
    },
    (table) => ({
        checksumIdx: index('showcase_assets_checksum_idx').on(table.checksum),
        createdAtIdx: index('showcase_assets_created_at_idx').on(table.createdAt)
    })
);

export const showcasePublications = sqliteTable(
    'showcase_publications',
    {
        id: text('id').primaryKey(),
        topicId: text('topicId')
            .notNull()
            .references(() => showcaseTopics.id, { onDelete: 'cascade' }),
        revision: integer('revision').notNull(),
        schemaVersion: integer('schemaVersion').notNull(),
        catalogRevision: text('catalogRevision').notNull().unique(),
        snapshotJson: text('snapshotJson').notNull(),
        contentHash: text('contentHash').notNull(),
        sourcePublicationId: text('sourcePublicationId'),
        publishedByUserId: text('publishedByUserId').references(() => authUsers.id, { onDelete: 'set null' }),
        publishedAt: timestampMs('publishedAt')
    },
    (table) => ({
        topicRevisionIdx: uniqueIndex('showcase_publications_topic_revision_idx').on(table.topicId, table.revision),
        topicPublishedAtIdx: index('showcase_publications_topic_published_at_idx').on(table.topicId, table.publishedAt),
        contentHashIdx: index('showcase_publications_content_hash_idx').on(table.contentHash)
    })
);

export const showcasePublicationAssets = sqliteTable(
    'showcase_publication_assets',
    {
        publicationId: text('publicationId')
            .notNull()
            .references(() => showcasePublications.id, { onDelete: 'cascade' }),
        assetId: text('assetId')
            .notNull()
            .references(() => showcaseAssets.id, { onDelete: 'restrict' }),
        createdAt: timestampMs('createdAt')
    },
    (table) => ({
        publicationAssetIdx: uniqueIndex('showcase_publication_assets_publication_asset_idx').on(
            table.publicationId,
            table.assetId
        ),
        assetIdx: index('showcase_publication_assets_asset_idx').on(table.assetId)
    })
);

export const showcaseEvents = sqliteTable(
    'showcase_events',
    {
        id: text('id').primaryKey(),
        eventName: text('eventName').notNull().$type<ShowcaseEventName>(),
        topicId: text('topicId').notNull(),
        caseId: text('caseId'),
        catalogRevision: text('catalogRevision'),
        position: integer('position'),
        entryPoint: text('entryPoint'),
        runtime: text('runtime').notNull(),
        recipeVersion: integer('recipeVersion'),
        modelId: text('modelId'),
        errorCategory: text('errorCategory'),
        createdAt: timestampMs('createdAt')
    },
    (table) => ({
        eventCreatedAtIdx: index('showcase_events_event_created_at_idx').on(table.eventName, table.createdAt),
        topicCreatedAtIdx: index('showcase_events_topic_created_at_idx').on(table.topicId, table.createdAt),
        caseCreatedAtIdx: index('showcase_events_case_created_at_idx').on(table.caseId, table.createdAt)
    })
);

export const auditLogs = sqliteTable(
    'audit_logs',
    {
        id: text('id').primaryKey(),
        actorUserId: text('actorUserId').references(() => authUsers.id, { onDelete: 'set null' }),
        actorType: text('actorType').notNull(),
        action: text('action').notNull(),
        targetType: text('targetType').notNull(),
        targetId: text('targetId').notNull(),
        ip: text('ip'),
        userAgent: text('userAgent'),
        metadataJson: text('metadataJson').notNull().default('{}'),
        createdAt: timestampMs('createdAt')
    },
    (table) => ({
        actorIdx: index('audit_logs_actor_idx').on(table.actorUserId),
        actionIdx: index('audit_logs_action_idx').on(table.action),
        createdAtIdx: index('audit_logs_created_at_idx').on(table.createdAt)
    })
);

export const serverSchema = {
    schema_migrations: schemaMigrations,
    user: authUsers,
    session: authSessions,
    account: authAccounts,
    verification: authVerifications,
    admin_public_action_configs: adminPublicActionConfigs,
    promo_slots: promoSlots,
    promo_configs: promoConfigs,
    promo_items: promoItems,
    promo_share_keys: promoShareKeys,
    promo_share_profiles: promoShareProfiles,
    short_link_settings: shortLinkSettings,
    short_links: shortLinks,
    short_link_visits: shortLinkVisits,
    managed_task_services: managedTaskServices,
    managed_task_policies: managedTaskPolicies,
    new_api_integrations: newApiIntegrations,
    account_shadow_users: accountShadowUsers,
    account_sessions: accountSessions,
    account_token_bindings: accountTokenBindings,
    account_auth_flows: accountAuthFlows,
    showcase_topics: showcaseTopics,
    showcase_assets: showcaseAssets,
    showcase_publications: showcasePublications,
    showcase_publication_assets: showcasePublicationAssets,
    showcase_events: showcaseEvents,
    audit_logs: auditLogs
} as const;

export type ServerSchema = typeof serverSchema;
