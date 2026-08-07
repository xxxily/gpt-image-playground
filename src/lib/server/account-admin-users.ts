import type { NewApiPage, NewApiUser } from '@/lib/new-api-account';
import {
    getAccountIntegrationAdminToken,
    getActiveAccountIntegration,
    type AccountIntegrationAdminActor,
    type ActiveAccountIntegration
} from '@/lib/server/account-integrations';
import { AdminApiError } from '@/lib/server/admin-api';
import { recordAuditLog } from '@/lib/server/audit';
import { getServerDatabaseReady } from '@/lib/server/db';
import {
    getNewApiAdminUser,
    listNewApiAdminUsers,
    manageNewApiAdminUser,
    resetNewApiAdminUserPasskey,
    resetNewApiAdminUserTwoFactor,
    type NewApiRequestAuth
} from '@/lib/server/new-api-adapter';
import { accountManagedTasks, accountShadowUsers, accountTokenBindings } from '@/lib/server/schema';
import { sanitizePlainText } from '@/lib/server/security';
import { and, count, eq, inArray } from 'drizzle-orm';

export type AccountAdminUserLocalState = {
    shadowUserId: string;
    provisionState: string;
    defaultUpstreamTokenId: string | null;
    tokenBindingState: string | null;
    taskCount: number;
    lastSyncedAt: number | null;
} | null;

export type AccountAdminUserDto = {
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

export type AccountAdminUsersPage = NewApiPage<AccountAdminUserDto> & {
    integration: {
        id: string;
        name: string;
        integrationEpoch: number;
        healthStatus: string;
    };
};

type AccountAdminUserAction =
    | { action: 'enable' | 'disable' | 'reset-passkey' | 'reset-2fa'; reason: string }
    | {
          action: 'adjust-quota';
          reason: string;
          mode: 'add' | 'subtract' | 'override';
          value: number;
      };

function numericValue(value: unknown): number | null {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function stringValue(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function maskEmail(value: string): string {
    const [local = '', domain = ''] = value.trim().split('@');
    if (!local || !domain) return value ? '***' : '';
    const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${visible}${'*'.repeat(Math.max(2, Math.min(6, local.length - visible.length)))}@${domain}`;
}

function requestIp(request: Request): string | null {
    return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip');
}

async function activeIntegrationAdminContext(integrationId?: string): Promise<{
    integration: ActiveAccountIntegration;
    auth: NewApiRequestAuth;
}> {
    const integration = await getActiveAccountIntegration();
    if (!integration || (integrationId && integration.record.id !== integrationId)) {
        throw new AdminApiError('活动 New API 集成不存在或已切换。', 409, 'account_integration_unavailable');
    }
    const token = await getAccountIntegrationAdminToken(integration.record.id);
    if (!token) {
        throw new AdminApiError(
            '当前活动集成尚未配置 New API 管理凭证。',
            409,
            'account_integration_admin_credential_missing'
        );
    }
    return { integration, auth: { accessToken: token } };
}

async function localStateByUpstreamUser(
    integration: ActiveAccountIntegration,
    upstreamUserIds: string[]
): Promise<Map<string, NonNullable<AccountAdminUserLocalState>>> {
    if (upstreamUserIds.length === 0) return new Map();
    const db = await getServerDatabaseReady();
    const shadows = await db
        .select()
        .from(accountShadowUsers)
        .where(
            and(
                eq(accountShadowUsers.integrationId, integration.record.id),
                eq(accountShadowUsers.integrationEpoch, integration.record.integrationEpoch),
                inArray(accountShadowUsers.upstreamUserId, upstreamUserIds)
            )
        );
    if (shadows.length === 0) return new Map();
    const shadowIds = shadows.map((shadow) => shadow.id);
    const [bindings, taskCounts] = await Promise.all([
        db
            .select({ shadowUserId: accountTokenBindings.shadowUserId, state: accountTokenBindings.state })
            .from(accountTokenBindings)
            .where(
                and(
                    inArray(accountTokenBindings.shadowUserId, shadowIds),
                    eq(accountTokenBindings.purpose, 'workbench-default')
                )
            ),
        db
            .select({ shadowUserId: accountManagedTasks.shadowUserId, count: count() })
            .from(accountManagedTasks)
            .where(inArray(accountManagedTasks.shadowUserId, shadowIds))
            .groupBy(accountManagedTasks.shadowUserId)
    ]);
    const bindingStates = new Map(bindings.map((binding) => [binding.shadowUserId, binding.state]));
    const counts = new Map(taskCounts.map((item) => [item.shadowUserId, Number(item.count || 0)]));
    return new Map(
        shadows.map((shadow) => [
            shadow.upstreamUserId,
            {
                shadowUserId: shadow.id,
                provisionState: shadow.provisionState,
                defaultUpstreamTokenId: shadow.defaultUpstreamTokenId,
                tokenBindingState: bindingStates.get(shadow.id) || null,
                taskCount: counts.get(shadow.id) || 0,
                lastSyncedAt: shadow.lastSyncedAt ? Number(shadow.lastSyncedAt) : null
            }
        ])
    );
}

function toDto(user: NewApiUser, local: AccountAdminUserLocalState): AccountAdminUserDto {
    return {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        emailMasked: maskEmail(user.email),
        role: user.role,
        status: user.status,
        group: user.group,
        quota: user.quota,
        usedQuota: user.usedQuota,
        requestCount: user.requestCount,
        createdAt: numericValue(user.raw.created_at),
        updatedAt: numericValue(user.raw.updated_at),
        lastLoginAt: numericValue(user.raw.last_login_at),
        remark: stringValue(user.raw.remark),
        local
    };
}

export async function listAccountAdminUsers(input: {
    integrationId?: string;
    page?: number;
    pageSize?: number;
    keyword?: string;
    group?: string;
    role?: string;
    status?: string;
}): Promise<AccountAdminUsersPage> {
    const { integration, auth } = await activeIntegrationAdminContext(input.integrationId);
    const result = await listNewApiAdminUsers(integration.connection, auth, input);
    const local = await localStateByUpstreamUser(
        integration,
        result.items.map((user) => user.id)
    );
    return {
        ...result,
        items: result.items.map((user) => toDto(user, local.get(user.id) || null)),
        integration: {
            id: integration.record.id,
            name: integration.record.name,
            integrationEpoch: integration.record.integrationEpoch,
            healthStatus: integration.record.healthStatus
        }
    };
}

export async function getAccountAdminUser(
    integrationId: string | undefined,
    userId: string
): Promise<{ user: AccountAdminUserDto; integration: AccountAdminUsersPage['integration'] }> {
    const { integration, auth } = await activeIntegrationAdminContext(integrationId);
    const user = await getNewApiAdminUser(integration.connection, auth, userId);
    const local = await localStateByUpstreamUser(integration, [user.id]);
    return {
        user: toDto(user, local.get(user.id) || null),
        integration: {
            id: integration.record.id,
            name: integration.record.name,
            integrationEpoch: integration.record.integrationEpoch,
            healthStatus: integration.record.healthStatus
        }
    };
}

export async function runAccountAdminUserAction(
    integrationId: string | undefined,
    userId: string,
    input: AccountAdminUserAction,
    actor: AccountIntegrationAdminActor
): Promise<{ user: AccountAdminUserDto; integration: AccountAdminUsersPage['integration'] }> {
    if (actor.role !== 'owner' && actor.role !== 'admin') {
        throw new Error('当前后台账号没有权限管理 New API 用户。');
    }
    if ((input.action === 'reset-passkey' || input.action === 'reset-2fa') && actor.role !== 'owner') {
        throw new Error('只有 Owner 可以重置用户安全凭证。');
    }
    const normalizedReason = sanitizePlainText(input.reason);
    if (normalizedReason.length < 3) throw new Error('请填写操作原因。');
    const { integration, auth } = await activeIntegrationAdminContext(integrationId);
    const normalizedUserId = userId.trim();
    if (!/^[1-9]\d*$/u.test(normalizedUserId)) throw new Error('New API 用户 ID 无效。');
    const numericUserId = Number(normalizedUserId);
    if (!Number.isSafeInteger(numericUserId)) throw new Error('New API 用户 ID 无效。');
    if (input.action === 'adjust-quota') {
        if (!Number.isSafeInteger(input.value) || input.value < 0) throw new Error('额度调整值无效。');
        if (input.mode !== 'override' && input.value === 0) throw new Error('增加或扣减额度必须大于 0。');
    }
    if (input.action === 'enable' || input.action === 'disable') {
        await manageNewApiAdminUser(integration.connection, auth, { userId: numericUserId, action: input.action });
    } else if (input.action === 'adjust-quota') {
        await manageNewApiAdminUser(integration.connection, auth, {
            userId: numericUserId,
            action: 'add_quota',
            mode: input.mode,
            value: input.value
        });
    } else if (input.action === 'reset-passkey') {
        await resetNewApiAdminUserPasskey(integration.connection, auth, userId);
    } else {
        await resetNewApiAdminUserTwoFactor(integration.connection, auth, userId);
    }
    await recordAuditLog({
        actorUserId: actor.userId,
        actorType: 'user',
        action: `new_api_user.${input.action}`,
        targetType: 'new_api_user',
        targetId: `${integration.record.id}:${integration.record.integrationEpoch}:${userId}`,
        ip: requestIp(actor.request),
        userAgent: actor.request.headers.get('user-agent'),
        metadata: {
            integrationId: integration.record.id,
            integrationEpoch: integration.record.integrationEpoch,
            reason: normalizedReason,
            ...(input.action === 'adjust-quota' ? { mode: input.mode, value: input.value } : {})
        }
    });
    return getAccountAdminUser(integration.record.id, userId);
}
