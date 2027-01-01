import type {
    NewApiAuthMethodCapability,
    NewApiCapabilities,
    NewApiIntegrationPublicSummary
} from '@/lib/new-api-account';
import { validatePublicHttpBaseUrl } from '@/lib/server-url-safety';
import { decryptAccountSecret, encryptAccountSecret } from '@/lib/server/account-secret';
import { recordAuditLog } from '@/lib/server/audit';
import { getServerDatabaseReady, getSqliteClient } from '@/lib/server/db';
import { NewApiAdapterError, probeNewApi, type NewApiConnection } from '@/lib/server/new-api-adapter';
import {
    accountAuthFlows,
    accountManagedTasks,
    accountSessions,
    accountShadowUsers,
    accountTokenBindings,
    newApiIntegrations,
    type NewApiCallbackMode,
    type NewApiIntegrationHealthStatus
} from '@/lib/server/schema';
import { randomToken, sanitizePlainText } from '@/lib/server/security';
import { asc, count, desc, eq, max, notInArray } from 'drizzle-orm';

export type AccountIntegrationAdminActor = {
    userId: string;
    email: string;
    role: string;
    request: Request;
};

export type AccountIntegrationAdminInput = {
    name: string;
    publicBaseUrl: string;
    internalBaseUrl?: string | null;
    enabled?: boolean;
    callbackMode?: NewApiCallbackMode;
    gatewayOrigin?: string | null;
    adminToken?: string | null;
};

export type AccountIntegrationAdminUpdateInput = Partial<AccountIntegrationAdminInput> & {
    clearAdminToken?: boolean;
    reason?: string;
};

export type AccountIntegrationLifecycleInput = {
    confirmName: string;
    reason: string;
};

type AccountIntegrationRecord = typeof newApiIntegrations.$inferSelect;

export type AccountIntegrationAdminDto = {
    id: string;
    name: string;
    publicBaseUrl: string;
    internalBaseUrl: string | null;
    enabled: boolean;
    active: boolean;
    integrationEpoch: number;
    adapterProfile: string;
    callbackMode: NewApiCallbackMode;
    gatewayOrigin: string | null;
    adminTokenConfigured: boolean;
    adminTokenPrefix: string | null;
    capabilities: NewApiCapabilities | null;
    authMethods: NewApiAuthMethodCapability[];
    upstreamVersion: string | null;
    healthStatus: NewApiIntegrationHealthStatus;
    lastCheckedAt: number | null;
    lastError: string | null;
    activeSessionCount: number;
    unfinishedTaskCount: number;
    createdAt: number;
    updatedAt: number;
    updatedByUserId: string | null;
};

export type ActiveAccountIntegration = {
    record: AccountIntegrationRecord;
    connection: NewApiConnection;
};

const NAME_MAX_LENGTH = 120;
const ERROR_MAX_LENGTH = 500;
const TOKEN_PREFIX_LENGTH = 8;
const INTERNAL_URL_ENV = 'ACCOUNT_GATEWAY_ALLOW_INTERNAL_BASE_URLS';
const INTERNAL_ALLOWLIST_ENV = 'ACCOUNT_GATEWAY_INTERNAL_BASE_URL_ALLOWLIST';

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

function normalizeName(value: string): string {
    const normalized = sanitizePlainText(value);
    if (!normalized) throw new Error('集成名称不能为空。');
    if (normalized.length > NAME_MAX_LENGTH) throw new Error(`集成名称不能超过 ${NAME_MAX_LENGTH} 个字符。`);
    return normalized;
}

function normalizeOptionalText(value: string | null | undefined): string | null {
    const normalized = value?.trim() || '';
    return normalized || null;
}

function normalizePublicBaseUrl(value: string): string {
    const validation = validatePublicHttpBaseUrl(value);
    if (!validation.ok) throw new Error(validation.reason.replace(/^Base URL/u, 'New API 公共地址'));
    const parsed = new URL(validation.normalizedUrl);
    if (parsed.search || parsed.hash) throw new Error('New API 公共地址不能包含查询参数或片段。');
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
        throw new Error('生产环境只允许保存 https New API 公共地址。');
    }
    return parsed.toString().replace(/\/+$/u, '');
}

function isEnabledEnv(value: string | undefined): boolean {
    return ['1', 'true', 'yes', 'on'].includes(value?.trim().toLowerCase() || '');
}

function normalizedAllowedInternalOrigins(): Set<string> {
    const configured = process.env[INTERNAL_ALLOWLIST_ENV] || '';
    const origins = new Set<string>();
    for (const entry of configured.split(/[\s,]+/u)) {
        if (!entry) continue;
        try {
            const parsed = new URL(entry);
            if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password) {
                origins.add(parsed.origin.toLowerCase());
            }
        } catch {
            // Invalid allowlist entries are ignored instead of widening access.
        }
    }
    return origins;
}

export function normalizeInternalBaseUrl(value: string | null | undefined): string | null {
    const normalized = normalizeOptionalText(value);
    if (!normalized) return null;
    if (!isEnabledEnv(process.env[INTERNAL_URL_ENV])) {
        throw new Error(`配置 internalBaseUrl 前必须显式启用 ${INTERNAL_URL_ENV}。`);
    }

    let parsed: URL;
    try {
        parsed = new URL(normalized);
    } catch {
        throw new Error('New API 内网地址格式无效。');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('New API 内网地址只支持 http 或 https 协议。');
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
        throw new Error('New API 内网地址不能包含凭证、查询参数或片段。');
    }
    if (!normalizedAllowedInternalOrigins().has(parsed.origin.toLowerCase())) {
        throw new Error(`New API 内网地址 Origin 不在 ${INTERNAL_ALLOWLIST_ENV} 中。`);
    }
    return parsed.toString().replace(/\/+$/u, '');
}

function normalizeGatewayOrigin(value: string | null | undefined): string | null {
    const normalized = normalizeOptionalText(value);
    if (!normalized) return null;
    const validation = validatePublicHttpBaseUrl(normalized);
    if (!validation.ok) throw new Error(validation.reason.replace(/^Base URL/u, 'Account Gateway Origin'));
    const parsed = new URL(validation.normalizedUrl);
    if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
        throw new Error('Account Gateway Origin 只能包含协议、主机名和端口。');
    }
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
        throw new Error('生产环境只允许使用 https Account Gateway Origin。');
    }
    return parsed.origin;
}

function normalizeCallbackConfiguration(
    callbackMode: NewApiCallbackMode | undefined,
    gatewayOrigin: string | null | undefined
): { callbackMode: NewApiCallbackMode; gatewayOrigin: string | null } {
    const mode = callbackMode || 'disabled';
    const origin = normalizeGatewayOrigin(gatewayOrigin);
    if (mode !== 'disabled' && !origin) {
        throw new Error('启用扩展登录回调前必须配置 Account Gateway Origin。');
    }
    return { callbackMode: mode, gatewayOrigin: origin };
}

function tokenPrefix(value: string): string {
    const trimmed = value.trim();
    return trimmed.length <= TOKEN_PREFIX_LENGTH ? trimmed : trimmed.slice(0, TOKEN_PREFIX_LENGTH);
}

function safeCapabilities(value: NewApiCapabilities): NewApiCapabilities {
    const { raw, ...capabilities } = value;
    void raw;
    return capabilities;
}

function parseCapabilities(value: string): NewApiCapabilities | null {
    const parsed = parseJsonObject(value);
    return Object.keys(parsed).length > 0 ? (parsed as NewApiCapabilities) : null;
}

function passkeyCallbackReady(
    capabilities: NewApiCapabilities,
    record: Pick<AccountIntegrationRecord, 'callbackMode' | 'gatewayOrigin'>
): boolean {
    if (!callbackReady(record) || !record.gatewayOrigin) return false;
    try {
        const gateway = new URL(record.gatewayOrigin);
        const rpId = capabilities.passkey.rpId.trim().toLowerCase();
        const rpMatches = Boolean(
            rpId && (gateway.hostname.toLowerCase() === rpId || gateway.hostname.toLowerCase().endsWith(`.${rpId}`))
        );
        const originMatches = capabilities.passkey.origins.some((origin) => {
            try {
                return new URL(origin).origin === gateway.origin;
            } catch {
                return false;
            }
        });
        return rpMatches && originMatches;
    } catch {
        return false;
    }
}

function adapterProfileFor(capabilities: NewApiCapabilities): string {
    return capabilities.version ? `new-api:${capabilities.version}` : 'new-api:unknown';
}

function callbackReady(record: Pick<AccountIntegrationRecord, 'callbackMode' | 'gatewayOrigin'>): boolean {
    return record.callbackMode !== 'disabled' && Boolean(record.gatewayOrigin);
}

function capability(
    method: NewApiAuthMethodCapability['method'],
    enabled: boolean,
    ready: boolean,
    options: Pick<NewApiAuthMethodCapability, 'displayName' | 'providerSlug'> = {}
): NewApiAuthMethodCapability {
    if (!enabled) return { method, state: 'unsupported', enabledByUpstream: false, ...options };
    if (!ready) {
        return {
            method,
            state: 'requires_configuration',
            enabledByUpstream: true,
            reason: 'callback_not_configured',
            ...options
        };
    }
    return { method, state: 'ready', enabledByUpstream: true, ...options };
}

export function deriveNewApiAuthMethods(
    capabilities: NewApiCapabilities | null,
    record: Pick<AccountIntegrationRecord, 'callbackMode' | 'gatewayOrigin'>
): NewApiAuthMethodCapability[] {
    if (!capabilities) return [];
    const bridgeReady = callbackReady(record);
    const methods: NewApiAuthMethodCapability[] = [
        capability('password', capabilities.passwordLoginEnabled, true),
        capability('passkey', capabilities.passkey.enabled, passkeyCallbackReady(capabilities, record), {
            displayName: capabilities.passkey.displayName || 'Passkey'
        }),
        capability('github', capabilities.oauth.github.enabled, bridgeReady && Boolean(capabilities.oauth.github.clientId), {
            displayName: 'GitHub'
        }),
        capability('discord', capabilities.oauth.discord.enabled, bridgeReady && Boolean(capabilities.oauth.discord.clientId), {
            displayName: 'Discord'
        }),
        capability('linuxdo', capabilities.oauth.linuxdo.enabled, bridgeReady && Boolean(capabilities.oauth.linuxdo.clientId), {
            displayName: 'Linux DO'
        }),
        capability(
            'oidc',
            capabilities.oauth.oidc.enabled,
            bridgeReady &&
                Boolean(capabilities.oauth.oidc.clientId) &&
                Boolean(capabilities.oauth.oidc.authorizationEndpoint),
            { displayName: capabilities.oauth.oidc.displayName || 'OIDC' }
        ),
        capability('telegram', capabilities.oauth.telegram.enabled, Boolean(capabilities.oauth.telegram.botName), {
            displayName: 'Telegram'
        }),
        capability('wechat', capabilities.oauth.wechat.enabled, true, { displayName: '微信' })
    ];
    for (const provider of capabilities.oauth.custom) {
        methods.push(
            capability('custom-oauth', true, bridgeReady && Boolean(provider.clientId && provider.authorizationEndpoint), {
                displayName: provider.name,
                providerSlug: provider.slug
            })
        );
    }
    return methods;
}

function getRequestIp(request: Request): string | null {
    return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip');
}

async function writeAudit(
    actor: AccountIntegrationAdminActor,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>
): Promise<void> {
    await recordAuditLog({
        actorUserId: actor.userId,
        actorType: 'user',
        action,
        targetType: 'new_api_integration',
        targetId,
        ip: getRequestIp(actor.request),
        userAgent: actor.request.headers.get('user-agent'),
        metadata
    });
}

function assertOwner(actor: AccountIntegrationAdminActor, action: string): void {
    if (actor.role !== 'owner') throw new Error(`只有 Owner 可以${action}。`);
}

function summarizeRecord(record: AccountIntegrationRecord): Record<string, unknown> {
    return {
        name: record.name,
        publicHost: new URL(record.publicBaseUrl).host,
        internalOriginConfigured: Boolean(record.internalBaseUrl),
        enabled: record.enabled,
        active: record.active,
        integrationEpoch: record.integrationEpoch,
        callbackMode: record.callbackMode,
        gatewayOriginConfigured: Boolean(record.gatewayOrigin),
        adminTokenConfigured: Boolean(record.adminTokenCiphertext),
        healthStatus: record.healthStatus
    };
}

async function getIntegrationRecord(id: string): Promise<AccountIntegrationRecord | null> {
    const db = await getServerDatabaseReady();
    const [record] = await db
        .select()
        .from(newApiIntegrations)
        .where(eq(newApiIntegrations.id, sanitizePlainText(id)))
        .limit(1);
    return record || null;
}

async function activeSessionCounts(): Promise<Map<string, number>> {
    const db = await getServerDatabaseReady();
    const rows = await db
        .select({ integrationId: accountSessions.integrationId, count: count() })
        .from(accountSessions)
        .where(eq(accountSessions.status, 'active'))
        .groupBy(accountSessions.integrationId);
    return new Map(rows.map((row) => [row.integrationId, Number(row.count || 0)]));
}

async function getAccountIntegrationUnfinishedTaskCounts(): Promise<Map<string, number>> {
    const db = await getServerDatabaseReady();
    const rows = await db
        .select({ integrationId: accountManagedTasks.integrationId, count: count() })
        .from(accountManagedTasks)
        .where(notInArray(accountManagedTasks.status, ['succeeded', 'failed', 'cancelled', 'retained', 'expired']))
        .groupBy(accountManagedTasks.integrationId);
    return new Map(rows.map((row) => [row.integrationId, Number(row.count || 0)]));
}

function recordToConnection(record: AccountIntegrationRecord): NewApiConnection {
    return {
        publicBaseUrl: record.publicBaseUrl,
        internalBaseUrl: record.internalBaseUrl,
        gatewayOrigin: record.gatewayOrigin
    };
}

function recordToDto(
    record: AccountIntegrationRecord,
    sessionCount: number,
    unfinishedTaskCount = 0
): AccountIntegrationAdminDto {
    const capabilities = parseCapabilities(record.capabilitiesJson);
    return {
        id: record.id,
        name: record.name,
        publicBaseUrl: record.publicBaseUrl,
        internalBaseUrl: record.internalBaseUrl,
        enabled: record.enabled,
        active: record.active,
        integrationEpoch: record.integrationEpoch,
        adapterProfile: record.adapterProfile,
        callbackMode: record.callbackMode,
        gatewayOrigin: record.gatewayOrigin,
        adminTokenConfigured: Boolean(record.adminTokenCiphertext),
        adminTokenPrefix: record.adminTokenPrefix,
        capabilities,
        authMethods: deriveNewApiAuthMethods(capabilities, record),
        upstreamVersion: record.upstreamVersion,
        healthStatus: record.healthStatus,
        lastCheckedAt: record.lastCheckedAt ? Number(record.lastCheckedAt) : null,
        lastError: record.lastError,
        activeSessionCount: sessionCount,
        unfinishedTaskCount,
        createdAt: Number(record.createdAt),
        updatedAt: Number(record.updatedAt),
        updatedByUserId: record.updatedByUserId
    };
}

export async function listAccountIntegrationsAdmin(): Promise<AccountIntegrationAdminDto[]> {
    const db = await getServerDatabaseReady();
    const [records, sessionCounts, unfinishedTaskCounts] = await Promise.all([
        db
            .select()
            .from(newApiIntegrations)
            .orderBy(desc(newApiIntegrations.active), desc(newApiIntegrations.enabled), asc(newApiIntegrations.name)),
        activeSessionCounts(),
        getAccountIntegrationUnfinishedTaskCounts()
    ]);
    return records.map((record) =>
        recordToDto(record, sessionCounts.get(record.id) || 0, unfinishedTaskCounts.get(record.id) || 0)
    );
}

export async function getAccountIntegrationAdmin(id: string): Promise<AccountIntegrationAdminDto | null> {
    const record = await getIntegrationRecord(id);
    if (!record) return null;
    const [sessionCounts, unfinishedTaskCounts] = await Promise.all([
        activeSessionCounts(),
        getAccountIntegrationUnfinishedTaskCounts()
    ]);
    return recordToDto(
        record,
        sessionCounts.get(record.id) || 0,
        unfinishedTaskCounts.get(record.id) || 0
    );
}

export async function createAccountIntegrationAdmin(
    input: AccountIntegrationAdminInput,
    actor: AccountIntegrationAdminActor
): Promise<AccountIntegrationAdminDto> {
    if (input.adminToken?.trim()) assertOwner(actor, '配置 New API 管理凭证');
    const callback = normalizeCallbackConfiguration(input.callbackMode, input.gatewayOrigin);
    const id = randomToken(12);
    const adminToken = input.adminToken?.trim() || '';
    const now = Date.now();
    const values = {
        id,
        name: normalizeName(input.name),
        publicBaseUrl: normalizePublicBaseUrl(input.publicBaseUrl),
        internalBaseUrl: normalizeInternalBaseUrl(input.internalBaseUrl),
        enabled: input.enabled === true,
        active: false,
        integrationEpoch: 0,
        adapterProfile: 'auto',
        callbackMode: callback.callbackMode,
        gatewayOrigin: callback.gatewayOrigin,
        adminTokenCiphertext: adminToken ? encryptAccountSecret(adminToken, `integration-admin-token:${id}`) : null,
        adminTokenPrefix: adminToken ? tokenPrefix(adminToken) : null,
        capabilitiesJson: '{}',
        upstreamVersion: null,
        healthStatus: 'unknown' as const,
        lastCheckedAt: null,
        lastError: null,
        updatedByUserId: actor.userId,
        createdAt: new Date(now),
        updatedAt: new Date(now)
    };
    const db = await getServerDatabaseReady();
    const [created] = await db.insert(newApiIntegrations).values(values).returning();
    await writeAudit(actor, 'new_api_integration_create', id, { after: summarizeRecord(created) });
    return recordToDto(created, 0);
}

function identityFieldsChanged(
    before: AccountIntegrationRecord,
    after: Pick<AccountIntegrationRecord, 'publicBaseUrl' | 'internalBaseUrl' | 'callbackMode' | 'gatewayOrigin'>
): boolean {
    return (
        before.publicBaseUrl !== after.publicBaseUrl ||
        before.internalBaseUrl !== after.internalBaseUrl ||
        before.callbackMode !== after.callbackMode ||
        before.gatewayOrigin !== after.gatewayOrigin
    );
}

export async function updateAccountIntegrationAdmin(
    id: string,
    input: AccountIntegrationAdminUpdateInput,
    actor: AccountIntegrationAdminActor
): Promise<AccountIntegrationAdminDto | null> {
    const before = await getIntegrationRecord(id);
    if (!before) return null;
    if (before.active && input.enabled === false) {
        throw new Error('活动身份域不能直接停用，请使用退役操作。');
    }
    if ((input.adminToken !== undefined || input.clearAdminToken) && actor.role !== 'owner') {
        throw new Error('只有 Owner 可以轮换 New API 管理凭证。');
    }

    const callback = normalizeCallbackConfiguration(
        input.callbackMode ?? before.callbackMode,
        input.gatewayOrigin === undefined ? before.gatewayOrigin : input.gatewayOrigin
    );
    const adminToken = input.adminToken?.trim() || '';
    const next = {
        name: input.name === undefined ? before.name : normalizeName(input.name),
        publicBaseUrl:
            input.publicBaseUrl === undefined ? before.publicBaseUrl : normalizePublicBaseUrl(input.publicBaseUrl),
        internalBaseUrl:
            input.internalBaseUrl === undefined
                ? before.internalBaseUrl
                : normalizeInternalBaseUrl(input.internalBaseUrl),
        enabled: input.enabled === undefined ? before.enabled : input.enabled,
        callbackMode: callback.callbackMode,
        gatewayOrigin: callback.gatewayOrigin
    };
    const semanticChange = identityFieldsChanged(before, next);
    if (semanticChange && before.active) assertOwner(actor, '修改活动身份域连接配置');

    let probedCapabilities: NewApiCapabilities | null = null;
    if (semanticChange && before.active) {
        probedCapabilities = await probeNewApi({
            publicBaseUrl: next.publicBaseUrl,
            internalBaseUrl: next.internalBaseUrl,
            gatewayOrigin: next.gatewayOrigin
        });
    }

    const now = Date.now();
    const values = {
        ...next,
        ...(input.clearAdminToken
            ? { adminTokenCiphertext: null, adminTokenPrefix: null }
            : adminToken
              ? {
                    adminTokenCiphertext: encryptAccountSecret(adminToken, `integration-admin-token:${before.id}`),
                    adminTokenPrefix: tokenPrefix(adminToken)
                }
              : {}),
        ...(semanticChange
            ? probedCapabilities
                ? {
                      capabilitiesJson: JSON.stringify(safeCapabilities(probedCapabilities)),
                      upstreamVersion: probedCapabilities.version || null,
                      adapterProfile: adapterProfileFor(probedCapabilities),
                      healthStatus: (probedCapabilities.version
                          ? 'healthy'
                          : 'degraded') as NewApiIntegrationHealthStatus,
                      lastCheckedAt: now,
                      lastError: null
                  }
                : {
                      capabilitiesJson: '{}',
                      upstreamVersion: null,
                      adapterProfile: 'auto',
                      healthStatus: 'unknown' as NewApiIntegrationHealthStatus,
                      lastCheckedAt: null,
                      lastError: null
                  }
            : {}),
        integrationEpoch:
            semanticChange && before.active
                ? Math.max(before.integrationEpoch + 1, (await getMaxAccountIntegrationEpoch()) + 1)
                : before.integrationEpoch,
        updatedByUserId: actor.userId,
        updatedAt: now
    };

    const client = getSqliteClient();
    client
        .transaction(() => {
            client
                .prepare(
                    `UPDATE "new_api_integrations"
                     SET "name" = ?, "publicBaseUrl" = ?, "internalBaseUrl" = ?, "enabled" = ?,
                         "callbackMode" = ?, "gatewayOrigin" = ?,
                         "adminTokenCiphertext" = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(?, "adminTokenCiphertext") END,
                         "adminTokenPrefix" = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(?, "adminTokenPrefix") END,
                         "capabilitiesJson" = ?, "upstreamVersion" = ?, "adapterProfile" = ?, "healthStatus" = ?,
                         "lastCheckedAt" = ?, "lastError" = ?, "integrationEpoch" = ?, "updatedByUserId" = ?, "updatedAt" = ?
                     WHERE "id" = ?;`
                )
                .run(
                    values.name,
                    values.publicBaseUrl,
                    values.internalBaseUrl,
                    values.enabled ? 1 : 0,
                    values.callbackMode,
                    values.gatewayOrigin,
                    input.clearAdminToken ? 1 : 0,
                    'adminTokenCiphertext' in values ? values.adminTokenCiphertext : null,
                    input.clearAdminToken ? 1 : 0,
                    'adminTokenPrefix' in values ? values.adminTokenPrefix : null,
                    'capabilitiesJson' in values ? values.capabilitiesJson : before.capabilitiesJson,
                    'upstreamVersion' in values ? values.upstreamVersion : before.upstreamVersion,
                    'adapterProfile' in values ? values.adapterProfile : before.adapterProfile,
                    'healthStatus' in values ? values.healthStatus : before.healthStatus,
                    'lastCheckedAt' in values ? values.lastCheckedAt : before.lastCheckedAt?.getTime() || null,
                    'lastError' in values ? values.lastError : before.lastError,
                    values.integrationEpoch,
                    actor.userId,
                    now,
                    before.id
                );
            if (semanticChange && before.active) {
                client
                    .prepare(
                        `UPDATE "account_sessions" SET "status" = 'revoked', "revokedAt" = ?, "updatedAt" = ?
                         WHERE "status" = 'active';`
                    )
                    .run(now, now);
            }
        })
        .immediate();

    const updated = await getIntegrationRecord(before.id);
    if (!updated) return null;
    await writeAudit(actor, 'new_api_integration_update', before.id, {
        before: summarizeRecord(before),
        after: summarizeRecord(updated),
        semanticChange,
        reason: sanitizePlainText(input.reason || '') || undefined,
        adminTokenChanged: Boolean(input.clearAdminToken || adminToken)
    });
    return recordToDto(updated, 0);
}

export async function probeAccountIntegrationAdmin(
    id: string,
    actor: AccountIntegrationAdminActor
): Promise<AccountIntegrationAdminDto | null> {
    const record = await getIntegrationRecord(id);
    if (!record) return null;
    const now = Date.now();
    try {
        const capabilities = safeCapabilities(await probeNewApi(recordToConnection(record)));
        const healthStatus: NewApiIntegrationHealthStatus = capabilities.version ? 'healthy' : 'degraded';
        const db = await getServerDatabaseReady();
        const [updated] = await db
            .update(newApiIntegrations)
            .set({
                capabilitiesJson: JSON.stringify(capabilities),
                upstreamVersion: capabilities.version || null,
                adapterProfile: adapterProfileFor(capabilities),
                healthStatus,
                lastCheckedAt: new Date(now),
                lastError: null,
                updatedByUserId: actor.userId,
                updatedAt: new Date(now)
            })
            .where(eq(newApiIntegrations.id, record.id))
            .returning();
        await writeAudit(actor, 'new_api_integration_probe', record.id, {
            status: healthStatus,
            upstreamVersion: capabilities.version || null,
            authMethods: deriveNewApiAuthMethods(capabilities, updated).map(({ method, state, providerSlug }) => ({
                method,
                state,
                ...(providerSlug ? { providerSlug } : {})
            }))
        });
        const counts = await activeSessionCounts();
        return recordToDto(updated, counts.get(updated.id) || 0);
    } catch (error) {
        const healthStatus: NewApiIntegrationHealthStatus =
            error instanceof NewApiAdapterError && error.code === 'upstream_invalid_json'
                ? 'incompatible'
                : error instanceof NewApiAdapterError
                  ? 'unreachable'
                  : 'degraded';
        const message = sanitizePlainText(error instanceof Error ? error.message : 'New API 探测失败。').slice(
            0,
            ERROR_MAX_LENGTH
        );
        const db = await getServerDatabaseReady();
        const [updated] = await db
            .update(newApiIntegrations)
            .set({
                healthStatus,
                lastCheckedAt: new Date(now),
                lastError: message,
                updatedByUserId: actor.userId,
                updatedAt: new Date(now)
            })
            .where(eq(newApiIntegrations.id, record.id))
            .returning();
        await writeAudit(actor, 'new_api_integration_probe', record.id, {
            status: healthStatus,
            errorCode: error instanceof NewApiAdapterError ? error.code : 'probe_failed'
        });
        return recordToDto(updated, 0);
    }
}

function assertLifecycleConfirmation(record: AccountIntegrationRecord, input: AccountIntegrationLifecycleInput): void {
    if (sanitizePlainText(input.confirmName) !== record.name) throw new Error('确认名称与集成名称不一致。');
    if (sanitizePlainText(input.reason).length < 3) throw new Error('请填写操作原因。');
}

export async function activateAccountIntegrationAdmin(
    id: string,
    input: AccountIntegrationLifecycleInput,
    actor: AccountIntegrationAdminActor
): Promise<AccountIntegrationAdminDto | null> {
    assertOwner(actor, '激活或切换 New API 身份域');
    const before = await getIntegrationRecord(id);
    if (!before) return null;
    assertLifecycleConfirmation(before, input);

    const capabilities = safeCapabilities(await probeNewApi(recordToConnection(before)));
    const now = Date.now();
    const client = getSqliteClient();
    const impact = client
        .prepare(`SELECT COUNT(*) AS "count" FROM "account_sessions" WHERE "status" = 'active';`)
        .get() as { count: number };
    const epochRow = client
        .prepare(`SELECT COALESCE(MAX("integrationEpoch"), 0) AS "epoch" FROM "new_api_integrations";`)
        .get() as { epoch: number };
    const nextEpoch = Math.max(Number(epochRow.epoch || 0) + 1, before.integrationEpoch + 1, 1);

    client
        .transaction(() => {
            client.prepare(`UPDATE "new_api_integrations" SET "active" = 0 WHERE "active" = 1;`).run();
            client
                .prepare(
                    `UPDATE "new_api_integrations"
                     SET "active" = 1, "enabled" = 1, "integrationEpoch" = ?, "adapterProfile" = ?,
                         "capabilitiesJson" = ?, "upstreamVersion" = ?, "healthStatus" = ?, "lastCheckedAt" = ?,
                         "lastError" = NULL, "updatedByUserId" = ?, "updatedAt" = ?
                     WHERE "id" = ?;`
                )
                .run(
                    nextEpoch,
                    adapterProfileFor(capabilities),
                    JSON.stringify(capabilities),
                    capabilities.version || null,
                    capabilities.version ? 'healthy' : 'degraded',
                    now,
                    actor.userId,
                    now,
                    before.id
                );
            client
                .prepare(
                    `UPDATE "account_sessions" SET "status" = 'revoked', "revokedAt" = ?, "updatedAt" = ?
                     WHERE "status" = 'active';`
                )
                .run(now, now);
        })
        .immediate();

    const updated = await getIntegrationRecord(before.id);
    if (!updated) return null;
    await writeAudit(actor, 'new_api_integration_activate', before.id, {
        before: summarizeRecord(before),
        after: summarizeRecord(updated),
        revokedSessionCount: Number(impact.count || 0),
        unfinishedTaskCount: null,
        reason: sanitizePlainText(input.reason)
    });
    return recordToDto(updated, 0);
}

export async function retireAccountIntegrationAdmin(
    id: string,
    input: AccountIntegrationLifecycleInput,
    actor: AccountIntegrationAdminActor
): Promise<AccountIntegrationAdminDto | null> {
    assertOwner(actor, '退役 New API 身份域');
    const before = await getIntegrationRecord(id);
    if (!before) return null;
    assertLifecycleConfirmation(before, input);
    const now = Date.now();
    const client = getSqliteClient();
    const impact = client
        .prepare(
            `SELECT COUNT(*) AS "count" FROM "account_sessions"
             WHERE "integrationId" = ? AND "status" = 'active';`
        )
        .get(before.id) as { count: number };
    client
        .transaction(() => {
            client
                .prepare(
                    `UPDATE "new_api_integrations"
                     SET "active" = 0, "enabled" = 0, "integrationEpoch" = "integrationEpoch" + 1,
                         "healthStatus" = 'retired', "updatedByUserId" = ?, "updatedAt" = ?
                     WHERE "id" = ?;`
                )
                .run(actor.userId, now, before.id);
            client
                .prepare(
                    `UPDATE "account_sessions" SET "status" = 'revoked', "revokedAt" = ?, "updatedAt" = ?
                     WHERE "integrationId" = ? AND "status" = 'active';`
                )
                .run(now, now, before.id);
        })
        .immediate();
    const updated = await getIntegrationRecord(before.id);
    if (!updated) return null;
    await writeAudit(actor, 'new_api_integration_retire', before.id, {
        before: summarizeRecord(before),
        after: summarizeRecord(updated),
        revokedSessionCount: Number(impact.count || 0),
        unfinishedTaskCount: null,
        reason: sanitizePlainText(input.reason)
    });
    return recordToDto(updated, 0);
}

export async function deleteAccountIntegrationAdmin(
    id: string,
    input: AccountIntegrationLifecycleInput,
    actor: AccountIntegrationAdminActor
): Promise<boolean> {
    assertOwner(actor, '删除 New API 集成');
    const record = await getIntegrationRecord(id);
    if (!record) return false;
    assertLifecycleConfirmation(record, input);
    if (record.active) throw new Error('活动身份域不能删除，请先退役。');

    const client = getSqliteClient();
    const references = client
        .prepare(
            `SELECT
                (SELECT COUNT(*) FROM "account_shadow_users" WHERE "integrationId" = ?) AS "shadowUsers",
                (SELECT COUNT(*) FROM "account_sessions" WHERE "integrationId" = ?) AS "sessions",
                (SELECT COUNT(*) FROM "account_token_bindings" WHERE "integrationId" = ?) AS "tokenBindings",
                (SELECT COUNT(*) FROM "account_auth_flows" WHERE "integrationId" = ?) AS "authFlows";`
        )
        .get(record.id, record.id, record.id, record.id) as {
        shadowUsers: number;
        sessions: number;
        tokenBindings: number;
        authFlows: number;
    };
    if (Object.values(references).some((value) => Number(value) > 0)) {
        throw new Error('该集成已有账户、会话或认证历史，必须保留并使用退役状态。');
    }
    const deleted = client.prepare(`DELETE FROM "new_api_integrations" WHERE "id" = ?;`).run(record.id);
    if (!deleted.changes) return false;
    await writeAudit(actor, 'new_api_integration_delete', record.id, {
        before: summarizeRecord(record),
        reason: sanitizePlainText(input.reason)
    });
    return true;
}

export async function getActiveAccountIntegration(): Promise<ActiveAccountIntegration | null> {
    const db = await getServerDatabaseReady();
    const [record] = await db.select().from(newApiIntegrations).where(eq(newApiIntegrations.active, true)).limit(1);
    if (!record || !record.enabled || record.healthStatus === 'retired') return null;
    return { record, connection: recordToConnection(record) };
}

export async function getActiveAccountIntegrationPublicSummary(): Promise<NewApiIntegrationPublicSummary> {
    const active = await getActiveAccountIntegration();
    if (!active) {
        return {
            configured: false,
            integrationId: null,
            integrationEpoch: null,
            systemName: '',
            version: '',
            healthStatus: 'unavailable',
            registerEnabled: false,
            passwordRegisterEnabled: false,
            emailVerificationEnabled: false,
            turnstileEnabled: false,
            turnstileSiteKey: '',
            userAgreementEnabled: false,
            privacyPolicyEnabled: false,
            telegramBotName: '',
            wechatQrCodeUrl: '',
            authMethods: []
        };
    }
    const capabilities = parseCapabilities(active.record.capabilitiesJson);
    return {
        configured: true,
        integrationId: active.record.id,
        integrationEpoch: active.record.integrationEpoch,
        systemName: capabilities?.systemName || active.record.name,
        version: capabilities?.version || active.record.upstreamVersion || '',
        healthStatus: active.record.healthStatus,
        registerEnabled: capabilities?.registerEnabled || false,
        passwordRegisterEnabled: capabilities?.passwordRegisterEnabled || false,
        emailVerificationEnabled: capabilities?.emailVerificationEnabled || false,
        turnstileEnabled: capabilities?.turnstileEnabled || false,
        turnstileSiteKey: capabilities?.turnstileSiteKey || '',
        userAgreementEnabled: capabilities?.userAgreementEnabled || false,
        privacyPolicyEnabled: capabilities?.privacyPolicyEnabled || false,
        telegramBotName: capabilities?.oauth.telegram.botName || '',
        wechatQrCodeUrl: capabilities?.oauth.wechat.qrCodeUrl || '',
        authMethods: deriveNewApiAuthMethods(capabilities, active.record)
    };
}

export async function getActiveAccountIntegrationCapabilities(): Promise<NewApiCapabilities | null> {
    const active = await getActiveAccountIntegration();
    return active ? parseCapabilities(active.record.capabilitiesJson) : null;
}

export async function getAccountIntegrationAdminToken(id: string): Promise<string | null> {
    const record = await getIntegrationRecord(id);
    if (!record?.adminTokenCiphertext) return null;
    return decryptAccountSecret(record.adminTokenCiphertext, `integration-admin-token:${record.id}`);
}

export async function countAccountIntegrationReferences(id: string): Promise<{
    shadowUsers: number;
    sessions: number;
    tokenBindings: number;
    authFlows: number;
}> {
    const db = await getServerDatabaseReady();
    const [shadowUsers, sessions, tokenBindings, authFlows] = await Promise.all([
        db.select({ count: count() }).from(accountShadowUsers).where(eq(accountShadowUsers.integrationId, id)),
        db.select({ count: count() }).from(accountSessions).where(eq(accountSessions.integrationId, id)),
        db.select({ count: count() }).from(accountTokenBindings).where(eq(accountTokenBindings.integrationId, id)),
        db.select({ count: count() }).from(accountAuthFlows).where(eq(accountAuthFlows.integrationId, id))
    ]);
    return {
        shadowUsers: Number(shadowUsers[0]?.count || 0),
        sessions: Number(sessions[0]?.count || 0),
        tokenBindings: Number(tokenBindings[0]?.count || 0),
        authFlows: Number(authFlows[0]?.count || 0)
    };
}

export async function getMaxAccountIntegrationEpoch(): Promise<number> {
    const db = await getServerDatabaseReady();
    const rows = await db.select({ value: max(newApiIntegrations.integrationEpoch) }).from(newApiIntegrations);
    return Number(rows[0]?.value || 0);
}
