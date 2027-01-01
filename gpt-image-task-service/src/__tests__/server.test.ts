import { signTaskServiceToken } from '../auth.js';
import { createTaskServiceServer } from '../server.js';
import { sampleTaskRequest } from '../test-fixtures.js';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const RUNTIME_TOKEN = 'test-runtime-token-0123456789abcdef';
const ADMIN_TOKEN = 'test-admin-token-0123456789abcdef';
const OWNER_TOKEN = 'test-owner-token-0123456789abcdef';
const HMAC_SECRET = 'test-hmac-secret-0123456789abcdef0123456789abcdef';

const runtimeHeaders = { authorization: `Bearer ${RUNTIME_TOKEN}` };
const adminHeaders = { authorization: `Bearer ${ADMIN_TOKEN}` };
const ownerHeaders = { authorization: `Bearer ${OWNER_TOKEN}` };

let baseUrl = '';
let assetRootDir = '';
let server: ReturnType<typeof createTaskServiceServer>;

before(async () => {
    assetRootDir = await mkdtemp(join(tmpdir(), 'gpt-image-task-http-assets-'));
    server = createTaskServiceServer({
        assetRootDir,
        auth: {
            runtimeToken: RUNTIME_TOKEN,
            adminToken: ADMIN_TOKEN,
            ownerToken: OWNER_TOKEN,
            hmacSecret: HMAC_SECRET
        }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    await rm(assetRootDir, { recursive: true, force: true });
});

test('public liveness endpoints /healthz and /health stay accessible without auth', async () => {
    const healthz = await getJson(`${baseUrl}/healthz`);
    assert.equal(healthz.status, 'ok');
    assert.equal(healthz.dependencies, undefined);

    const health = await getJson(`${baseUrl}/health`);
    assert.equal(health.status, 'ok');
    assert.equal(health.dependencies, undefined);
});

test('all /v1/tasks, /v1/admin, and /v1/assets endpoints reject missing or invalid tokens with 401', async () => {
    const endpoints: Array<{ method: 'GET' | 'POST'; path: string; body?: unknown }> = [
        { method: 'GET', path: '/v1/admin/health' },
        { method: 'GET', path: '/v1/admin/capabilities' },
        { method: 'GET', path: '/v1/admin/queues' },
        { method: 'GET', path: '/v1/admin/tasks' },
        { method: 'GET', path: '/v1/admin/audit-events' },
        { method: 'GET', path: '/v1/admin/retry-policy' },
        { method: 'POST', path: '/v1/admin/retry-policy', body: { enabled: true } },
        { method: 'POST', path: '/v1/admin/test/simulate-worker-crash', body: {} },
        { method: 'POST', path: '/v1/tasks', body: sampleTaskRequest({ idempotencyKey: 'unauth-1' }) },
        { method: 'POST', path: '/v1/tasks/query', body: { taskIds: ['missing'] } },
        { method: 'GET', path: '/v1/tasks/mgt_missing' },
        { method: 'GET', path: '/v1/assets/asset_missing/download?token=abc' }
    ];

    for (const endpoint of endpoints) {
        const missing = await fetch(`${baseUrl}${endpoint.path}`, {
            method: endpoint.method,
            headers: endpoint.body ? { 'content-type': 'application/json' } : undefined,
            body: endpoint.body ? JSON.stringify(endpoint.body) : undefined
        });
        assert.equal(missing.status, 401, `${endpoint.method} ${endpoint.path} should require auth`);
        assert.match(missing.headers.get('www-authenticate') ?? '', /^Bearer /i);

        const wrong = await fetch(`${baseUrl}${endpoint.path}`, {
            method: endpoint.method,
            headers: {
                ...(endpoint.body ? { 'content-type': 'application/json' } : {}),
                authorization: 'Bearer wrong-token-value'
            },
            body: endpoint.body ? JSON.stringify(endpoint.body) : undefined
        });
        assert.equal(wrong.status, 401, `${endpoint.method} ${endpoint.path} should reject wrong token`);
    }
});

test('runtime and admin planes are strictly separated with 403', async () => {
    for (const path of ['/v1/admin/health', '/v1/admin/capabilities', '/v1/admin/tasks', '/v1/admin/retry-policy']) {
        const response = await fetch(`${baseUrl}${path}`, { headers: runtimeHeaders });
        assert.equal(response.status, 403, `runtime token must be forbidden on ${path}`);
    }

    const adminPolicyPost = await fetch(`${baseUrl}/v1/admin/retry-policy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...runtimeHeaders },
        body: JSON.stringify({ enabled: true })
    });
    assert.equal(adminPolicyPost.status, 403);

    const adminOnTasks = await fetch(`${baseUrl}/v1/tasks`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...adminHeaders },
        body: JSON.stringify(sampleTaskRequest({ idempotencyKey: 'admin-on-tasks' }))
    });
    assert.equal(adminOnTasks.status, 403);

    const ownerOnAssets = await fetch(`${baseUrl}/v1/assets/asset_missing/download?token=abc`, {
        headers: ownerHeaders
    });
    assert.equal(ownerOnAssets.status, 403);
});

test('removed /v1/admin/test/simulate-worker-crash returns 404 for authenticated admin and owner tokens', async () => {
    const adminRes = await fetch(`${baseUrl}/v1/admin/test/simulate-worker-crash`, {
        method: 'POST',
        headers: adminHeaders
    });
    assert.equal(adminRes.status, 404);

    const ownerRes = await fetch(`${baseUrl}/v1/admin/test/simulate-worker-crash`, {
        method: 'POST',
        headers: ownerHeaders
    });
    assert.equal(ownerRes.status, 404);
});

test('health and capabilities expose phase one summaries with admin token', async () => {
    const health = await getJson(`${baseUrl}/v1/admin/health`, adminHeaders);
    assert.equal(health.status, 'ok');
    const capabilities = await getJson(`${baseUrl}/v1/admin/capabilities`, adminHeaders);
    assert.deepEqual(capabilities.taskTypes, ['image.generate', 'image.edit']);
    assert.equal(capabilities.storage?.primary, 'local-filesystem');
    assert.equal(capabilities.storage?.local?.provider, 'local-filesystem');
    assert.equal(capabilities.retryPolicy?.enabled, false);
});

test('HTTP task lifecycle enforces runtime auth, asset token auth, and owner-only full diagnostics', async () => {
    const accepted = await postJson(`${baseUrl}/v1/tasks`, sampleTaskRequest({ idempotencyKey: 'http-1' }), runtimeHeaders);
    assert.equal(typeof accepted.taskId, 'string');
    await waitForStatus(accepted.taskId as string, 'succeeded');

    const query = await postJson(`${baseUrl}/v1/tasks/query`, { taskIds: [accepted.taskId] }, runtimeHeaders);
    assert.equal(Array.isArray(query.tasks), true);
    assert.equal((query.tasks as Array<{ status: string }>)[0]?.status, 'succeeded');

    const result = await getJson(`${baseUrl}/v1/tasks/${accepted.taskId}/result`, runtimeHeaders);
    assert.equal(result.status, 'succeeded');
    assert.equal(result.outputs?.[0]?.kind, 'image');
    assert.match(result.outputs?.[0]?.downloadUrl, /^\/v1\/assets\/asset_|^http/);

    const downloadUrl = toAbsoluteUrl(result.outputs?.[0]?.downloadUrl as string);

    // Asset download without Bearer token is rejected with 401 even when query token is valid.
    const unauthAssetResponse = await fetch(downloadUrl);
    assert.equal(unauthAssetResponse.status, 401);

    // Asset download with runtime Bearer token but wrong query token is rejected with 404.
    const badQueryTokenUrl = new URL(downloadUrl);
    badQueryTokenUrl.searchParams.set('token', 'invalid-download-token');
    const badQueryAssetResponse = await fetch(badQueryTokenUrl, { headers: runtimeHeaders });
    assert.equal(badQueryAssetResponse.status, 404);

    // Asset download with both valid runtime Bearer token and valid query token succeeds with hardened headers.
    const assetResponse = await fetch(downloadUrl, { headers: runtimeHeaders });
    assert.equal(assetResponse.ok, true);
    assert.match(assetResponse.headers.get('content-type') ?? '', /^text\/plain/);
    assert.equal(assetResponse.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(assetResponse.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.match(await assetResponse.text(), new RegExp(accepted.taskId as string));

    const adminTasks = await getJson(`${baseUrl}/v1/admin/tasks?limit=1`, adminHeaders);
    assert.equal(adminTasks.tasks?.[0]?.taskId, accepted.taskId);
    assert.equal(adminTasks.tasks?.[0]?.outputCount, 1);
    assert.equal(adminTasks.tasks?.[0]?.visibility, 'summary');
    const adminSerialized = JSON.stringify(adminTasks);
    assert.equal(adminSerialized.includes('sealed-test-key'), false);
    assert.equal(adminSerialized.includes('https://gateway.example.com'), false);
    assert.equal(adminSerialized.includes('Draw a compact phase one mock image.'), false);

    // Regular admin token cannot view visibility=full.
    const fullDeniedAdmin = await fetch(`${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`, {
        headers: adminHeaders
    });
    assert.equal(fullDeniedAdmin.status, 403);

    // Forged plaintext x-managed-task-admin-role: owner header MUST be ignored even with a valid admin token.
    const forgedRoleAdmin = await fetch(`${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`, {
        headers: {
            ...adminHeaders,
            'x-managed-task-admin-role': 'owner'
        }
    });
    assert.equal(forgedRoleAdmin.status, 403);

    // Forged plaintext header with runtime token is also rejected with 403.
    const forgedRoleRuntime = await fetch(`${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`, {
        headers: {
            ...runtimeHeaders,
            'x-managed-task-admin-role': 'owner'
        }
    });
    assert.equal(forgedRoleRuntime.status, 403);

    // Verified owner token grants visibility=full.
    const fullDiagnostic = await getJson(
        `${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`,
        ownerHeaders
    );
    assert.equal(fullDiagnostic.task?.visibility, 'full');
    assert.equal(fullDiagnostic.task?.prompt, 'Draw a compact phase one mock image.');
    const fullSerialized = JSON.stringify(fullDiagnostic);
    assert.equal(fullSerialized.includes('sealed-test-key'), false);
    assert.equal(fullSerialized.includes('"keyEnvelope"'), false);

    const auditEvents = await getJson(`${baseUrl}/v1/admin/audit-events`, adminHeaders);
    assert.equal(
        auditEvents.events?.some((event: { action?: string }) => event.action === 'admin_task_diagnostic_view'),
        true
    );
});

test('HMAC signed role tokens enforce role scope and expiry', async () => {
    const signedRuntime = signTaskServiceToken(HMAC_SECRET, { role: 'runtime', expiresInSeconds: 120 });
    const signedAdmin = signTaskServiceToken(HMAC_SECRET, { role: 'admin', expiresInSeconds: 120 });
    const signedOwner = signTaskServiceToken(HMAC_SECRET, { role: 'owner', expiresInSeconds: 120 });
    const expiredOwner = signTaskServiceToken(HMAC_SECRET, {
        role: 'owner',
        issuedAtSeconds: Math.floor(Date.now() / 1000) - 600,
        expiresInSeconds: 60
    });

    const accepted = await postJson(
        `${baseUrl}/v1/tasks`,
        sampleTaskRequest({ idempotencyKey: 'hmac-lifecycle-1' }),
        { authorization: `Bearer ${signedRuntime}` }
    );
    await waitForStatus(accepted.taskId as string, 'succeeded');

    const runtimeOnAdmin = await fetch(`${baseUrl}/v1/admin/health`, {
        headers: { authorization: `Bearer ${signedRuntime}` }
    });
    assert.equal(runtimeOnAdmin.status, 403);

    const adminHealth = await getJson(`${baseUrl}/v1/admin/health`, {
        authorization: `Bearer ${signedAdmin}`
    });
    assert.equal(adminHealth.status, 'ok');

    const adminFullDenied = await fetch(`${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`, {
        headers: {
            authorization: `Bearer ${signedAdmin}`,
            'x-managed-task-admin-role': 'owner'
        }
    });
    assert.equal(adminFullDenied.status, 403);

    const ownerFull = await getJson(`${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`, {
        authorization: `Bearer ${signedOwner}`
    });
    assert.equal(ownerFull.task?.visibility, 'full');

    const expiredRes = await fetch(`${baseUrl}/v1/admin/tasks/${accepted.taskId}?visibility=full`, {
        headers: { authorization: `Bearer ${expiredOwner}` }
    });
    assert.equal(expiredRes.status, 401);

    const tamperedToken = `${signedOwner.slice(0, -2)}aa`;
    const tamperedRes = await fetch(`${baseUrl}/v1/admin/health`, {
        headers: { authorization: `Bearer ${tamperedToken}` }
    });
    assert.equal(tamperedRes.status, 401);
});

test('non-test environments fail closed on startup when auth secrets are missing, weak, or duplicated', () => {
    assert.throws(
        () => createTaskServiceServer({ env: { NODE_ENV: 'production' } }),
        /authentication is not configured/i
    );

    assert.throws(
        () =>
            createTaskServiceServer({
                env: {
                    NODE_ENV: 'production',
                    TASK_SERVICE_AUTH_TOKEN: 'only-runtime-token-1234567890'
                }
            }),
        /authentication is not configured/i
    );

    assert.throws(
        () =>
            createTaskServiceServer({
                env: {
                    NODE_ENV: 'production',
                    TASK_SERVICE_AUTH_TOKEN: 'shared-secret-value-123456',
                    TASK_SERVICE_ADMIN_TOKEN: 'shared-secret-value-123456'
                }
            }),
        /must not share the same secret/i
    );

    assert.throws(
        () =>
            createTaskServiceServer({
                env: {
                    NODE_ENV: 'production',
                    TASK_SERVICE_AUTH_SECRET: 'short-secret'
                }
            }),
        /at least 32 bytes/i
    );
});

test('unconfigured fail-closed server mode returns 503 for all protected endpoints', async () => {
    const failClosedServer = createTaskServiceServer({
        env: { NODE_ENV: 'test' },
        auth: { allowUnconfiguredFailClosed: true }
    });
    await new Promise<void>((resolve) => failClosedServer.listen(0, '127.0.0.1', resolve));
    const address = failClosedServer.address() as AddressInfo;
    const url = `http://127.0.0.1:${address.port}`;
    try {
        const healthz = await fetch(`${url}/healthz`);
        assert.equal(healthz.status, 200);

        const adminRes = await fetch(`${url}/v1/admin/health`, { headers: adminHeaders });
        assert.equal(adminRes.status, 503);

        const taskRes = await fetch(`${url}/v1/tasks`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...runtimeHeaders },
            body: JSON.stringify(sampleTaskRequest({ idempotencyKey: 'fail-closed-1' }))
        });
        assert.equal(taskRes.status, 503);
    } finally {
        await new Promise<void>((resolve, reject) =>
            failClosedServer.close((error) => (error ? reject(error) : resolve()))
        );
    }
});

test('HTTP cancel endpoint cancels queued task', async () => {
    const accepted = await postJson(
        `${baseUrl}/v1/tasks`,
        sampleTaskRequest({
            idempotencyKey: 'http-cancel',
            parameters: { mock: { delayMs: 50, providerDelayMs: 50, downloadDelayMs: 1 } }
        }),
        runtimeHeaders
    );
    const cancelled = await postJson(
        `${baseUrl}/v1/tasks/${accepted.taskId}/cancel`,
        { reason: 'http test cancel' },
        runtimeHeaders
    );
    assert.equal(['cancelled', 'cancelling'].includes(cancelled.status as string), true);
});

test('HTTP retry endpoint creates a new attempt for retryable failures', async () => {
    const accepted = await postJson(
        `${baseUrl}/v1/tasks`,
        sampleTaskRequest({
            idempotencyKey: 'http-retry',
            parameters: {
                mock: {
                    failUntilAttempt: 1,
                    delayMs: 1,
                    providerDelayMs: 1,
                    downloadDelayMs: 1
                }
            }
        }),
        runtimeHeaders
    );
    await waitForStatus(accepted.taskId as string, 'failed');
    const retry = await postJson(`${baseUrl}/v1/tasks/${accepted.taskId}/retry`, {}, runtimeHeaders);
    assert.equal(retry.taskId, accepted.taskId);
    await waitForStatus(accepted.taskId as string, 'succeeded');
    const status = await getJson(`${baseUrl}/v1/tasks/${accepted.taskId}`, runtimeHeaders);
    assert.equal(status.attempt, 2);
});

test('HTTP batch query caps requests at 100 task ids', async () => {
    const taskIds = Array.from({ length: 101 }, (_, index) => `missing-${index}`);
    const query = await postJson(`${baseUrl}/v1/tasks/query`, { taskIds }, runtimeHeaders);
    assert.equal(query.tasks?.length, 0);
    assert.equal(query.missingTaskIds?.length, 100);
});

test('HTTP retry policy endpoint normalizes fee-risk settings', async () => {
    const updated = await postJson(
        `${baseUrl}/v1/admin/retry-policy`,
        {
            enabled: true,
            maxAttempts: 99,
            backoffMs: 10
        },
        adminHeaders
    );
    assert.equal(updated.enabled, true);
    assert.equal(updated.maxAttempts, 5);
    assert.equal(updated.backoffMs, 1_000);
    assert.match(updated.feeWarning as string, /provider/i);

    const fetched = await getJson(`${baseUrl}/v1/admin/retry-policy`, adminHeaders);
    assert.equal(fetched.enabled, true);
});

async function getJson(url: string, headers?: Record<string, string>): Promise<Record<string, any>> {
    const response = await fetch(url, headers ? { headers } : undefined);
    if (!response.ok) {
        assert.fail(`${url} failed: ${response.status} ${await response.text()}`);
    }
    return (await response.json()) as Record<string, any>;
}

async function postJson(
    url: string,
    body: unknown,
    headers?: Record<string, string>
): Promise<Record<string, any>> {
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            ...headers
        },
        body: JSON.stringify(body)
    });
    if (!response.ok) {
        assert.fail(`${url} failed: ${response.status} ${await response.text()}`);
    }
    return (await response.json()) as Record<string, any>;
}

async function waitForStatus(taskId: string, expectedStatus: string): Promise<void> {
    for (let index = 0; index < 100; index += 1) {
        const task = await getJson(`${baseUrl}/v1/tasks/${taskId}`, runtimeHeaders);
        if (task.status === expectedStatus) return;
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`HTTP task ${taskId} did not reach ${expectedStatus}.`);
}

function toAbsoluteUrl(url: string): string {
    return url.startsWith('http') ? url : `${baseUrl}${url}`;
}
