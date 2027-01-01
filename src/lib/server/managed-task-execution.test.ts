import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const originalEnv = {
    ACCOUNT_GATEWAY_SECRET: process.env.ACCOUNT_GATEWAY_SECRET,
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    MANAGED_TASK_CONFIG_SECRET: process.env.MANAGED_TASK_CONFIG_SECRET,
    MANAGED_TASK_EXECUTION_CREDENTIAL_SECRET: process.env.MANAGED_TASK_EXECUTION_CREDENTIAL_SECRET,
    NODE_ENV: process.env.NODE_ENV
};

let cleanup: (() => void) | null = null;

function restoreEnv() {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (typeof value === 'string') {
            process.env[key] = value;
        } else {
            delete process.env[key];
        }
    }
}

async function loadModules() {
    vi.resetModules();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'managed-task-execution-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.ACCOUNT_GATEWAY_SECRET = 'account-gateway-test-secret';
    process.env.MANAGED_TASK_CONFIG_SECRET = 'managed-task-config-secret';
    process.env.MANAGED_TASK_EXECUTION_CREDENTIAL_SECRET = 'managed-task-execution-secret';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    db.getSqliteClient()
        .prepare(
            `INSERT INTO "user" ("id", "name", "email", "role", "status")
             VALUES ('actor-1', 'Actor', 'actor@example.test', 'owner', 'active');`
        )
        .run();

    cleanup = () => {
        db.getSqliteClient().close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    };

    const [admin, execution, audit, accountSecret] = await Promise.all([
        import('@/lib/server/managed-task-admin'),
        import('@/lib/server/managed-task-execution'),
        import('@/lib/server/audit'),
        import('@/lib/server/account-secret')
    ]);
    return { admin, execution, audit, accountSecret, db };
}

type DbModule = typeof import('@/lib/server/db');
type AccountSecretModule = typeof import('@/lib/server/account-secret');

function seedAccountIdentity(
    db: DbModule,
    accountSecret: AccountSecretModule,
    input: {
        integrationId?: string;
        integrationEpoch?: number;
        shadowUserId: string;
        upstreamUserId: string;
        apiKey?: string;
    }
) {
    const integrationId = input.integrationId || 'integration-1';
    const integrationEpoch = input.integrationEpoch || 1;
    const client = db.getSqliteClient();
    client
        .prepare(
            `INSERT OR IGNORE INTO "new_api_integrations"
                ("id", "name", "publicBaseUrl", "enabled", "active", "integrationEpoch", "healthStatus")
             VALUES (?, 'Account New API', 'https://new-api.example.test', 1, 1, ?, 'healthy');`
        )
        .run(integrationId, integrationEpoch);
    client
        .prepare(
            `INSERT INTO "account_shadow_users"
                ("id", "integrationId", "integrationEpoch", "upstreamUserId", "username", "displayName", "provisionState")
             VALUES (?, ?, ?, ?, ?, ?, 'ready');`
        )
        .run(
            input.shadowUserId,
            integrationId,
            integrationEpoch,
            input.upstreamUserId,
            `user-${input.upstreamUserId}`,
            `User ${input.upstreamUserId}`
        );
    if (input.apiKey) {
        const bindingId = `binding-${input.shadowUserId}`;
        client
            .prepare(
                `INSERT INTO "account_token_bindings"
                    ("id", "shadowUserId", "integrationId", "integrationEpoch", "upstreamTokenId", "purpose",
                     "tokenCiphertext", "tokenPrefix", "tokenFingerprint", "state")
                 VALUES (?, ?, ?, ?, ?, 'workbench-default', ?, 'account', ?, 'active');`
            )
            .run(
                bindingId,
                input.shadowUserId,
                integrationId,
                integrationEpoch,
                `token-${input.upstreamUserId}`,
                accountSecret.encryptAccountSecret(input.apiKey, `account-token-binding:${bindingId}`),
                accountSecret.accountSecretFingerprint(input.apiKey)
            );
        client
            .prepare(
                `UPDATE "account_shadow_users" SET "defaultUpstreamTokenId" = ? WHERE "id" = ?;`
            )
            .run(`token-${input.upstreamUserId}`, input.shadowUserId);
    }
    return {
        session: { id: `session-${input.shadowUserId}` },
        shadowUser: {
            id: input.shadowUserId,
            integrationId,
            integrationEpoch,
            upstreamUserId: input.upstreamUserId,
            provisionState: 'ready'
        },
        user: {
            id: input.upstreamUserId,
            username: `user-${input.upstreamUserId}`,
            shadowUserId: input.shadowUserId,
            integrationId,
            integrationEpoch
        },
        integration: {
            record: {
                id: integrationId,
                name: 'Account New API',
                publicBaseUrl: 'https://new-api.example.test',
                integrationEpoch
            },
            connection: { publicBaseUrl: 'https://new-api.example.test' }
        },
        upstreamAuth: {},
        rawSessionToken: `session-token-${input.shadowUserId}`
    } as unknown as import('@/lib/server/account-session').AccountSessionContext;
}

function seedAccountTask(
    db: DbModule,
    input: {
        id: string;
        shadowUserId: string;
        integrationId?: string;
        integrationEpoch?: number;
        taskServiceId: string;
        managedTaskId: string;
    }
): void {
    db.getSqliteClient()
        .prepare(
            `INSERT INTO "account_managed_tasks"
                ("id", "shadowUserId", "integrationId", "integrationEpoch", "upstreamTokenId",
                 "credentialFingerprint", "taskServiceId", "taskServiceName", "managedTaskId", "clientTaskId",
                 "idempotencyKey", "taskType", "providerEndpointId", "rawModelId", "status")
             VALUES (?, ?, ?, ?, 'token-1', 'fingerprint', ?, 'Task service', ?, ?, ?,
                     'image.generate', 'account-managed:integration-1', 'gpt-image-2', 'queued');`
        )
        .run(
            input.id,
            input.shadowUserId,
            input.integrationId || 'integration-1',
            input.integrationEpoch || 1,
            input.taskServiceId,
            input.managedTaskId,
            `client-${input.id}`,
            `idem-${input.id}`
        );
}

function actor(): import('@/lib/server/managed-task-admin').ManagedTaskAdminActor {
    return {
        userId: 'actor-1',
        email: 'actor@example.test',
        role: 'owner',
        request: new Request('https://admin.example.test')
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    cleanup?.();
    cleanup = null;
    vi.resetModules();
    restoreEnv();
});

describe('managed task execution facade', () => {
    it('submits a sealed execution credential without sending the raw user key to the task service', async () => {
        const { admin, execution, audit } = await loadModules();
        const service = await admin.createManagedTaskServiceAdmin(
            { name: 'Task service', baseUrl: 'https://tasks.example.test', enabled: true },
            actor()
        );
        await admin.createManagedTaskPolicyAdmin(
            {
                name: 'OpenAI takeover',
                enabled: true,
                taskServiceId: service.id,
                match: { providerEndpointIds: ['openai:default'], taskCapabilities: ['image.generate'] }
            },
            actor()
        );

        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(
                JSON.stringify({
                    taskId: 'mgt_accepted',
                    status: 'queued',
                    createdAt: '2026-06-11T00:00:00.000Z',
                    updatedAt: '2026-06-11T00:00:00.000Z',
                    statusUrl: 'https://tasks.example.test/v1/tasks/mgt_accepted'
                }),
                { status: 202, headers: { 'content-type': 'application/json' } }
            )
        );

        const response = await execution.submitManagedTaskUserRequest({
            clientTaskId: 'task_1',
            idempotencyKey: 'idem_1',
            taskType: 'image.generate',
            endpoint: {
                id: 'openai:default',
                provider: 'openai-compatible',
                protocol: 'openai-images',
                apiBaseUrl: 'https://api.openai.com/v1'
            },
            model: {
                catalogEntryId: 'openai:default::gpt-image-2',
                rawModelId: 'gpt-image-2',
                providerEndpointId: 'openai:default',
                provider: 'openai-compatible',
                protocol: 'openai-images',
                capabilities: { tasks: ['image.generate'] }
            },
            defaultMode: 'proxy',
            prompt: 'draw an icon',
            parameters: { n: 1 },
            inputAssets: [],
            credential: { mode: 'user-delegated', apiKey: 'test-user-secret' },
            clientContext: { appInstanceId: 'app_1', source: 'web' },
            historyInput: {
                mode: 'generate',
                model: 'gpt-image-2',
                n: 1,
                imageStorageMode: 'indexeddb'
            }
        });

        expect(response).toMatchObject({ accepted: true, managedTaskId: 'mgt_accepted' });
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
            executionCredential: { keyEnvelope: string; fingerprint: string };
        };
        expect(JSON.stringify(body)).not.toContain('test-user-secret');
        expect(body.executionCredential.keyEnvelope).toMatch(/^sealed-box-v1:/u);
        expect(body.executionCredential.fingerprint).toHaveLength(16);

        const logs = await audit.listAuditLogs(10);
        const serializedLogs = JSON.stringify(logs.map((log) => log.metadataJson));
        expect(logs.some((log) => log.action === 'managed_task_submit')).toBe(true);
        expect(serializedLogs).not.toContain('test-user-secret');
        expect(serializedLogs).not.toContain('draw an icon');
    });

    it('audits result reads without storing manifest download URLs and requires a signed accessToken (H4)', async () => {
        const { admin, execution, audit } = await loadModules();
        const { signManagedTaskAccessToken } = await import('@/lib/server/managed-task-auth');
        const service = await admin.createManagedTaskServiceAdmin(
            { name: 'Task service', baseUrl: 'https://tasks.example.test', enabled: true },
            actor()
        );
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        taskId: 'mgt_done',
                        status: 'succeeded',
                        outputs: [
                            {
                                id: 'asset_1',
                                kind: 'image',
                                filename: 'result.png',
                                mimeType: 'image/png',
                                size: 4,
                                downloadUrl: '/v1/assets/asset_1/download?token=secret-download-token',
                                expiresAt: '2026-06-11T00:15:00.000Z'
                            }
                        ],
                        providerUsage: { mock: true },
                        completedAt: '2026-06-11T00:00:00.000Z'
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                )
            )
            .mockResolvedValueOnce(
                new Response(new Uint8Array([1, 2, 3, 4]), {
                    status: 200,
                    headers: { 'content-type': 'image/png' }
                })
            );

        // Rejects missing or mismatched accessToken to prevent IDOR.
        await expect(
            execution.importManagedTaskUserResult({
                taskServiceId: service.id,
                managedTaskId: 'mgt_done'
            })
        ).rejects.toThrow(/Unauthorized/u);

        const wrongToken = signManagedTaskAccessToken({
            taskServiceId: service.id,
            managedTaskId: 'mgt_other'
        });
        await expect(
            execution.importManagedTaskUserResult({
                taskServiceId: service.id,
                managedTaskId: 'mgt_done',
                accessToken: wrongToken
            })
        ).rejects.toThrow(/Unauthorized/u);

        const validToken = signManagedTaskAccessToken({
            taskServiceId: service.id,
            managedTaskId: 'mgt_done'
        });
        const result = await execution.importManagedTaskUserResult({
            taskServiceId: service.id,
            managedTaskId: 'mgt_done',
            accessToken: validToken
        });
        expect(result.images[0]?.filename).toBe('result.png');

        const logs = await audit.listAuditLogs(10);
        const serializedLogs = JSON.stringify(logs.map((log) => log.metadataJson));
        expect(logs.some((log) => log.action === 'managed_task_result_read')).toBe(true);
        expect(serializedLogs).not.toContain('secret-download-token');
        expect(serializedLogs).not.toContain('/v1/assets/asset_1/download');
    });

    it('requires a valid HMAC access token (not legacy APP_PASSWORD) before querying or importing managed task results', async () => {
        const { execution } = await loadModules();

        await expect(
            execution.queryManagedTaskUserRequest({
                tasks: [{ managedTaskId: 'mgt_1', taskServiceId: 'svc_1' }]
            })
        ).rejects.toThrow('Unauthorized: Invalid or missing managed task access token.');
        await expect(
            execution.importManagedTaskUserResult({ managedTaskId: 'mgt_1', taskServiceId: 'svc_1' })
        ).rejects.toThrow('Unauthorized: Invalid or missing managed task access token.');
    });

    it('submits account-managed tasks without exposing the vault API key', async () => {
        const { admin, execution, accountSecret, db } = await loadModules();
        const context = seedAccountIdentity(db, accountSecret, {
            shadowUserId: 'shadow-owner',
            upstreamUserId: '101',
            apiKey: 'test-account-vault-secret'
        });
        const service = await admin.createManagedTaskServiceAdmin(
            { name: 'Task service', baseUrl: 'https://tasks.example.test', enabled: true },
            actor()
        );
        await admin.createManagedTaskPolicyAdmin(
            {
                name: 'Account takeover',
                enabled: true,
                taskServiceId: service.id,
                match: { taskCapabilities: ['image.generate'] }
            },
            actor()
        );
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(
                JSON.stringify({
                    taskId: 'mgt_account',
                    status: 'queued',
                    createdAt: '2026-08-06T00:00:00.000Z',
                    updatedAt: '2026-08-06T00:00:00.000Z'
                }),
                { status: 202, headers: { 'content-type': 'application/json' } }
            )
        );

        const response = await execution.submitManagedTaskUserRequest(
            {
                clientTaskId: 'account-task-1',
                idempotencyKey: 'account-idem-1',
                taskType: 'image.generate',
                endpoint: {
                    id: 'account-managed:integration-1:1',
                    provider: 'openai-compatible',
                    protocol: 'openai-images'
                },
                model: {
                    rawModelId: 'gpt-image-2',
                    providerEndpointId: 'account-managed:integration-1:1',
                    provider: 'openai-compatible',
                    protocol: 'openai-images',
                    capabilities: { tasks: ['image.generate'] }
                },
                defaultMode: 'proxy',
                prompt: 'account owned request',
                parameters: { n: 1 },
                inputAssets: [],
                credential: { mode: 'account-managed' },
                clientContext: { appInstanceId: 'app-account', source: 'web' },
                historyInput: { mode: 'generate', model: 'gpt-image-2', n: 1, imageStorageMode: 'indexeddb' }
            },
            { accountContext: context }
        );

        expect(response).toMatchObject({ accepted: true, managedTaskId: 'mgt_account' });
        const serializedBody = String(fetchMock.mock.calls[0]?.[1]?.body);
        expect(serializedBody).not.toContain('test-account-vault-secret');
        expect(serializedBody).toContain('sealed-box-v1:');
        expect(serializedBody).toContain('account-managed');
    });

    it('does not expose another account user task or call the task service', async () => {
        const { admin, execution, accountSecret, db } = await loadModules();
        const ownerContext = seedAccountIdentity(db, accountSecret, {
            shadowUserId: 'shadow-a',
            upstreamUserId: '201'
        });
        const otherContext = seedAccountIdentity(db, accountSecret, {
            shadowUserId: 'shadow-b',
            upstreamUserId: '202'
        });
        const service = await admin.createManagedTaskServiceAdmin(
            { name: 'Task service', baseUrl: 'https://tasks.example.test', enabled: true },
            actor()
        );
        seedAccountTask(db, {
            id: 'task-owned-by-a',
            shadowUserId: ownerContext.shadowUser.id,
            taskServiceId: service.id,
            managedTaskId: 'mgt_private'
        });
        const fetchMock = vi.spyOn(globalThis, 'fetch');

        await expect(execution.listAccountManagedTasks(otherContext, { refresh: false })).resolves.toEqual([]);
        await expect(
            execution.queryAccountManagedTaskUserRequest(otherContext, {
                tasks: [{ taskServiceId: service.id, managedTaskId: 'mgt_private' }]
            })
        ).resolves.toMatchObject({ tasks: [], missingTaskIds: ['mgt_private'] });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects stale integration epoch task access', async () => {
        const { admin, execution, accountSecret, db } = await loadModules();
        const staleContext = seedAccountIdentity(db, accountSecret, {
            shadowUserId: 'shadow-stale',
            upstreamUserId: '301',
            integrationEpoch: 1
        });
        db.getSqliteClient()
            .prepare(`UPDATE "new_api_integrations" SET "integrationEpoch" = 2 WHERE "id" = 'integration-1';`)
            .run();
        const currentContext = {
            ...staleContext,
            integration: {
                ...staleContext.integration,
                record: { ...staleContext.integration.record, integrationEpoch: 2 }
            }
        };
        const service = await admin.createManagedTaskServiceAdmin(
            { name: 'Task service', baseUrl: 'https://tasks.example.test', enabled: true },
            actor()
        );
        seedAccountTask(db, {
            id: 'task-old-epoch',
            shadowUserId: staleContext.shadowUser.id,
            integrationEpoch: 1,
            taskServiceId: service.id,
            managedTaskId: 'mgt_old_epoch'
        });
        const fetchMock = vi.spyOn(globalThis, 'fetch');

        await expect(execution.listAccountManagedTasks(currentContext, { refresh: false })).resolves.toEqual([]);
        await expect(
            execution.queryAccountManagedTaskUserRequest(currentContext, {
                tasks: [{ taskServiceId: service.id, managedTaskId: 'mgt_old_epoch' }]
            })
        ).resolves.toMatchObject({ tasks: [], missingTaskIds: ['mgt_old_epoch'] });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('verifies account task ownership before importing a result', async () => {
        const { admin, execution, accountSecret, db } = await loadModules();
        const ownerContext = seedAccountIdentity(db, accountSecret, {
            shadowUserId: 'shadow-result-owner',
            upstreamUserId: '401'
        });
        const otherContext = seedAccountIdentity(db, accountSecret, {
            shadowUserId: 'shadow-result-other',
            upstreamUserId: '402'
        });
        const service = await admin.createManagedTaskServiceAdmin(
            { name: 'Task service', baseUrl: 'https://tasks.example.test', enabled: true },
            actor()
        );
        seedAccountTask(db, {
            id: 'task-result-owner',
            shadowUserId: ownerContext.shadowUser.id,
            taskServiceId: service.id,
            managedTaskId: 'mgt_result_private'
        });
        const fetchMock = vi.spyOn(globalThis, 'fetch');

        await expect(
            execution.importAccountManagedTaskUserResult(otherContext, {
                taskServiceId: service.id,
                managedTaskId: 'mgt_result_private'
            })
        ).rejects.toThrow('任务不存在。');
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
