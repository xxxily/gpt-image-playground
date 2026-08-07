import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type LoadedModules = {
    integrations: typeof import('@/lib/server/account-integrations');
    audit: typeof import('@/lib/server/audit');
    db: typeof import('@/lib/server/db');
    cleanup: () => void;
};

const originalEnv = {
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    ACCOUNT_GATEWAY_SECRET: process.env.ACCOUNT_GATEWAY_SECRET,
    ACCOUNT_GATEWAY_ALLOW_INTERNAL_BASE_URLS: process.env.ACCOUNT_GATEWAY_ALLOW_INTERNAL_BASE_URLS,
    ACCOUNT_GATEWAY_INTERNAL_BASE_URL_ALLOWLIST: process.env.ACCOUNT_GATEWAY_INTERNAL_BASE_URL_ALLOWLIST,
    NODE_ENV: process.env.NODE_ENV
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
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-integrations-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.ACCOUNT_GATEWAY_SECRET = 'account-integrations-test-secret';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    db.getSqliteClient()
        .prepare(
            `INSERT INTO "user" ("id", "name", "email", "role", "status")
             VALUES ('owner-1', 'Owner', 'owner@example.test', 'owner', 'active'),
                    ('admin-1', 'Admin', 'admin@example.test', 'admin', 'active');`
        )
        .run();
    const [integrations, audit] = await Promise.all([
        import('@/lib/server/account-integrations'),
        import('@/lib/server/audit')
    ]);
    loadedModules = {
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
        request: new Request('https://admin.example.test/api/admin/account-integrations', {
            headers: { 'user-agent': 'vitest', 'x-real-ip': '203.0.113.20' }
        })
    };
}

function statusResponse(systemName: string, version = 'v1.0.0-rc.21'): Response {
    return new Response(
        JSON.stringify({
            success: true,
            data: {
                version,
                system_name: systemName,
                register_enabled: true,
                password_login_enabled: true,
                password_register_enabled: true,
                github_oauth: true,
                quota_per_unit: 500000
            }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
    );
}

afterEach(() => {
    vi.restoreAllMocks();
    loadedModules?.cleanup();
    loadedModules = null;
    vi.resetModules();
    restoreEnv();
});

describe('New API integration administration', () => {
    it('keeps public URL safety and requires an explicit internal-origin allowlist', async () => {
        const { integrations } = await loadModules();
        await expect(
            integrations.createAccountIntegrationAdmin(
                { name: 'Private public URL', publicBaseUrl: 'http://192.168.0.161:3001' },
                actor()
            )
        ).rejects.toThrow(/不允许指向私网/u);

        await expect(
            integrations.createAccountIntegrationAdmin(
                {
                    name: 'Internal without switch',
                    publicBaseUrl: 'https://new-api.example.test',
                    internalBaseUrl: 'http://new-api.internal:3000'
                },
                actor()
            )
        ).rejects.toThrow(/ACCOUNT_GATEWAY_ALLOW_INTERNAL_BASE_URLS/u);

        process.env.ACCOUNT_GATEWAY_ALLOW_INTERNAL_BASE_URLS = 'true';
        process.env.ACCOUNT_GATEWAY_INTERNAL_BASE_URL_ALLOWLIST = 'http://new-api.internal:3000';
        const integration = await integrations.createAccountIntegrationAdmin(
            {
                name: 'Allowlisted internal URL',
                publicBaseUrl: 'https://new-api.example.test/',
                internalBaseUrl: 'http://new-api.internal:3000/'
            },
            actor()
        );
        expect(integration).toMatchObject({
            publicBaseUrl: 'https://new-api.example.test',
            internalBaseUrl: 'http://new-api.internal:3000'
        });
    });

    it('encrypts management credentials and keeps responses and audit metadata redacted', async () => {
        const { integrations, audit, db } = await loadModules();
        const adminToken = 'new-api-management-pat-secret-value';
        const integration = await integrations.createAccountIntegrationAdmin(
            {
                name: 'Credential integration',
                publicBaseUrl: 'https://new-api.example.test',
                adminToken
            },
            actor()
        );

        expect(integration.adminTokenConfigured).toBe(true);
        expect(integration.adminTokenPrefix).toBe('new-api-');
        expect(JSON.stringify(integration)).not.toContain(adminToken);
        expect(await integrations.getAccountIntegrationAdminToken(integration.id)).toBe(adminToken);

        const stored = db
            .getSqliteClient()
            .prepare(`SELECT "adminTokenCiphertext", "adminTokenPrefix" FROM "new_api_integrations" WHERE "id" = ?;`)
            .get(integration.id) as { adminTokenCiphertext: string; adminTokenPrefix: string };
        expect(stored.adminTokenCiphertext).toMatch(/^v1:/u);
        expect(stored.adminTokenCiphertext).not.toContain(adminToken);
        expect(stored.adminTokenPrefix).toBe('new-api-');

        const logs = await audit.listAuditLogs(20);
        expect(JSON.stringify(logs.map((log) => log.metadataJson))).not.toContain(adminToken);
        await expect(
            integrations.createAccountIntegrationAdmin(
                {
                    name: 'Admin cannot set PAT',
                    publicBaseUrl: 'https://second-new-api.example.test',
                    adminToken
                },
                actor('admin')
            )
        ).rejects.toThrow(/只有 Owner/u);

        const cleared = await integrations.updateAccountIntegrationAdmin(
            integration.id,
            { clearAdminToken: true },
            actor()
        );
        expect(cleared?.adminTokenConfigured).toBe(false);
        expect(await integrations.getAccountIntegrationAdminToken(integration.id)).toBeNull();
    });

    it('probes capabilities, increments the global epoch, and revokes sessions when switching identity domains', async () => {
        const { integrations, db } = await loadModules();
        const first = await integrations.createAccountIntegrationAdmin(
            { name: 'First New API', publicBaseUrl: 'https://first-new-api.example.test' },
            actor()
        );
        const second = await integrations.createAccountIntegrationAdmin(
            { name: 'Second New API', publicBaseUrl: 'https://second-new-api.example.test' },
            actor()
        );
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(statusResponse('First upstream'))
            .mockResolvedValueOnce(statusResponse('Second upstream'));

        const firstActive = await integrations.activateAccountIntegrationAdmin(
            first.id,
            { confirmName: first.name, reason: 'Initial account launch' },
            actor()
        );
        expect(firstActive).toMatchObject({ active: true, enabled: true, integrationEpoch: 1 });
        expect(firstActive?.authMethods).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ method: 'password', state: 'ready' }),
                expect.objectContaining({ method: 'github', state: 'requires_configuration' })
            ])
        );

        const now = Date.now();
        db.getSqliteClient()
            .prepare(
                `INSERT INTO "account_shadow_users"
                    ("id", "integrationId", "integrationEpoch", "upstreamUserId", "username", "displayName")
                 VALUES ('shadow-1', ?, 1, 'upstream-1', 'user-1', 'User One');`
            )
            .run(first.id);
        db.getSqliteClient()
            .prepare(
                `INSERT INTO "account_sessions"
                    ("id", "sessionTokenHash", "shadowUserId", "integrationId", "integrationEpoch", "status", "expiresAt")
                 VALUES ('session-1', 'hash-1', 'shadow-1', ?, 1, 'active', ?);`
            )
            .run(first.id, now + 60_000);

        const secondActive = await integrations.activateAccountIntegrationAdmin(
            second.id,
            { confirmName: second.name, reason: 'Switch account provider' },
            actor()
        );
        expect(secondActive).toMatchObject({ active: true, enabled: true, integrationEpoch: 2 });
        const all = await integrations.listAccountIntegrationsAdmin();
        expect(all.filter((integration) => integration.active)).toHaveLength(1);
        expect(all.find((integration) => integration.id === first.id)?.active).toBe(false);

        const session = db
            .getSqliteClient()
            .prepare(`SELECT "status", "revokedAt" FROM "account_sessions" WHERE "id" = 'session-1';`)
            .get() as { status: string; revokedAt: number | null };
        expect(session.status).toBe('revoked');
        expect(session.revokedAt).toBeTypeOf('number');

        const publicSummary = await integrations.getActiveAccountIntegrationPublicSummary();
        expect(publicSummary).toMatchObject({
            configured: true,
            integrationId: second.id,
            integrationEpoch: 2,
            systemName: 'Second upstream'
        });
        expect(fetchMock).toHaveBeenNthCalledWith(
            2,
            'https://second-new-api.example.test/api/status',
            expect.objectContaining({ redirect: 'error' })
        );
    });

    it('persists a safe health failure without exposing the upstream payload', async () => {
        const { integrations } = await loadModules();
        const integration = await integrations.createAccountIntegrationAdmin(
            { name: 'Broken New API', publicBaseUrl: 'https://broken-new-api.example.test' },
            actor()
        );
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response('<html>bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } })
        );

        const probed = await integrations.probeAccountIntegrationAdmin(integration.id, actor());
        expect(probed).toMatchObject({ healthStatus: 'incompatible' });
        expect(probed?.lastError).toContain('无法解析');
        expect(JSON.stringify(probed)).not.toContain('<html>');
    });
});
