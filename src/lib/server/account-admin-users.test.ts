import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type LoadedModules = {
    users: typeof import('@/lib/server/account-admin-users');
    integrations: typeof import('@/lib/server/account-integrations');
    audit: typeof import('@/lib/server/audit');
    db: typeof import('@/lib/server/db');
    cleanup: () => void;
};

const originalEnv = {
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    ACCOUNT_GATEWAY_SECRET: process.env.ACCOUNT_GATEWAY_SECRET
};

let loadedModules: LoadedModules | null = null;

function restoreEnv(): void {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (typeof value === 'string') process.env[key] = value;
        else delete process.env[key];
    }
}

async function loadModules(): Promise<LoadedModules> {
    vi.resetModules();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-admin-users-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.ACCOUNT_GATEWAY_SECRET = 'account-admin-users-test-secret';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    db.getSqliteClient()
        .prepare(
            `INSERT INTO "user" ("id", "name", "email", "role", "status")
             VALUES ('owner-1', 'Owner', 'owner@example.test', 'owner', 'active'),
                    ('admin-1', 'Admin', 'admin@example.test', 'admin', 'active');`
        )
        .run();
    const [users, integrations, audit] = await Promise.all([
        import('@/lib/server/account-admin-users'),
        import('@/lib/server/account-integrations'),
        import('@/lib/server/audit')
    ]);
    loadedModules = {
        users,
        integrations,
        audit,
        db,
        cleanup: () => {
            db.getSqliteClient().close();
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    };
    return loadedModules;
}

function actor(
    role: 'owner' | 'admin' = 'owner'
): import('@/lib/server/account-integrations').AccountIntegrationAdminActor {
    return {
        userId: role === 'owner' ? 'owner-1' : 'admin-1',
        email: `${role}@example.test`,
        role,
        request: new Request('https://admin.example.test/api/admin/account-users', {
            headers: { 'user-agent': 'vitest', 'x-real-ip': '203.0.113.31' }
        })
    };
}

function statusResponse(): Response {
    return Response.json({
        success: true,
        data: {
            version: 'v1.0.0-rc.21',
            system_name: 'Test New API',
            register_enabled: true,
            password_login_enabled: true,
            password_register_enabled: true,
            quota_per_unit: 500000
        }
    });
}

function remoteUserResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 42,
        username: 'alice',
        display_name: 'Alice',
        email: 'alice@example.test',
        role: 1,
        status: 1,
        group: 'default',
        quota: 1200,
        used_quota: 300,
        request_count: 9,
        created_at: 1_800_000_000,
        updated_at: 1_800_000_100,
        last_login_at: 1_800_000_200,
        remark: 'priority customer',
        ...overrides
    };
}

async function createActiveIntegration(modules: LoadedModules, adminToken: string) {
    const integration = await modules.integrations.createAccountIntegrationAdmin(
        {
            name: 'Primary New API',
            publicBaseUrl: 'https://new-api.example.test',
            adminToken
        },
        actor()
    );
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(statusResponse());
    const active = await modules.integrations.activateAccountIntegrationAdmin(
        integration.id,
        { confirmName: integration.name, reason: 'Initial account launch' },
        actor()
    );
    if (!active) throw new Error('Failed to activate test integration.');
    fetchMock.mockClear();
    return active;
}

function insertLocalAccountState(modules: LoadedModules, integrationId: string, integrationEpoch: number): void {
    const client = modules.db.getSqliteClient();
    client
        .prepare(
            `INSERT INTO "account_shadow_users"
                ("id", "integrationId", "integrationEpoch", "upstreamUserId", "username", "displayName",
                 "email", "provisionState", "defaultUpstreamTokenId", "lastSyncedAt")
             VALUES ('shadow-42', ?, ?, '42', 'alice', 'Alice', 'alice@example.test', 'ready', 'token-7', 1800000300000);`
        )
        .run(integrationId, integrationEpoch);
    client
        .prepare(
            `INSERT INTO "account_token_bindings"
                ("id", "shadowUserId", "integrationId", "integrationEpoch", "upstreamTokenId", "purpose", "state")
             VALUES ('binding-42', 'shadow-42', ?, ?, 'token-7', 'workbench-default', 'active');`
        )
        .run(integrationId, integrationEpoch);
    client
        .prepare(
            `INSERT INTO "account_managed_tasks"
                ("id", "shadowUserId", "integrationId", "integrationEpoch", "upstreamTokenId",
                 "credentialFingerprint", "clientTaskId", "idempotencyKey", "taskType", "providerEndpointId",
                 "rawModelId", "status")
             VALUES ('task-42', 'shadow-42', ?, ?, 'token-7', 'fingerprint', 'client-task-42',
                     'idempotency-42', 'image.generate', 'account-managed', 'gpt-image-1', 'succeeded');`
        )
        .run(integrationId, integrationEpoch);
}

afterEach(() => {
    vi.restoreAllMocks();
    loadedModules?.cleanup();
    loadedModules = null;
    vi.resetModules();
    restoreEnv();
});

describe('remote New API user administration', () => {
    it('returns only whitelisted and masked user fields while joining current-epoch local state', async () => {
        const modules = await loadModules();
        const adminToken = 'new-api-management-secret';
        const integration = await createActiveIntegration(modules, adminToken);
        insertLocalAccountState(modules, integration.id, integration.integrationEpoch);
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            Response.json({
                success: true,
                data: { items: [remoteUserResponse()], page: 1, page_size: 20, total: 1 }
            })
        );

        const result = await modules.users.listAccountAdminUsers({ page: 1, pageSize: 20, keyword: 'alice' });

        expect(result).toMatchObject({
            total: 1,
            integration: {
                id: integration.id,
                integrationEpoch: integration.integrationEpoch,
                healthStatus: 'healthy'
            },
            items: [
                {
                    id: '42',
                    username: 'alice',
                    displayName: 'Alice',
                    emailMasked: 'al***@example.test',
                    quota: 1200,
                    usedQuota: 300,
                    requestCount: 9,
                    local: {
                        shadowUserId: 'shadow-42',
                        provisionState: 'ready',
                        defaultUpstreamTokenId: 'token-7',
                        tokenBindingState: 'active',
                        taskCount: 1
                    }
                }
            ]
        });
        expect(JSON.stringify(result)).not.toContain('alice@example.test');
        expect(JSON.stringify(result)).not.toContain(adminToken);
        const headers = new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers);
        expect(headers.get('authorization')).toBe(`Bearer ${adminToken}`);
    });

    it('enforces mutation roles, exact numeric IDs, quota bounds, and audited reasons', async () => {
        const modules = await loadModules();
        const integration = await createActiveIntegration(modules, 'new-api-management-secret');

        await expect(
            modules.users.runAccountAdminUserAction(
                integration.id,
                '42',
                { action: 'reset-passkey', reason: 'Support recovery' },
                actor('admin')
            )
        ).rejects.toThrow(/只有 Owner/u);
        await expect(
            modules.users.runAccountAdminUserAction(
                integration.id,
                '42abc',
                { action: 'disable', reason: 'Abuse investigation' },
                actor()
            )
        ).rejects.toThrow(/用户 ID 无效/u);
        await expect(
            modules.users.runAccountAdminUserAction(
                integration.id,
                '42',
                { action: 'adjust-quota', mode: 'add', value: 0, reason: 'Quota correction' },
                actor()
            )
        ).rejects.toThrow(/必须大于 0/u);

        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(Response.json({ success: true }))
            .mockResolvedValueOnce(Response.json({ success: true, data: remoteUserResponse({ quota: 1250 }) }));
        const result = await modules.users.runAccountAdminUserAction(
            integration.id,
            '42',
            { action: 'adjust-quota', mode: 'add', value: 50, reason: '  Billing correction  ' },
            actor()
        );

        expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
            id: 42,
            action: 'add_quota',
            mode: 'add',
            value: 50
        });
        expect(result.user).toMatchObject({ id: '42', quota: 1250, emailMasked: 'al***@example.test' });
        expect(JSON.stringify(result)).not.toContain('alice@example.test');
        const logs = await modules.audit.listAuditLogs(20);
        expect(logs).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    action: 'new_api_user.adjust-quota',
                    targetId: `${integration.id}:${integration.integrationEpoch}:42`
                })
            ])
        );
        const auditJson = JSON.stringify(logs);
        expect(auditJson).toContain('Billing correction');
        expect(auditJson).not.toContain('new-api-management-secret');
        expect(auditJson).not.toContain('alice@example.test');
    });
});
