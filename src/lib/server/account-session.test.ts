import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type LoadedModules = {
    integrations: typeof import('@/lib/server/account-integrations');
    sessions: typeof import('@/lib/server/account-session');
    db: typeof import('@/lib/server/db');
    cleanup: () => void;
};

const originalEnv = {
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    ACCOUNT_GATEWAY_SECRET: process.env.ACCOUNT_GATEWAY_SECRET,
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
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-session-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.ACCOUNT_GATEWAY_SECRET = 'account-session-test-secret';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    db.getSqliteClient()
        .prepare(
            `INSERT INTO "user" ("id", "name", "email", "role", "status")
             VALUES ('owner-1', 'Owner', 'owner@example.test', 'owner', 'active');`
        )
        .run();
    const [integrations, sessions] = await Promise.all([
        import('@/lib/server/account-integrations'),
        import('@/lib/server/account-session')
    ]);
    loadedModules = {
        integrations,
        sessions,
        db,
        cleanup: () => {
            db.getSqliteClient().close();
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    };
    return loadedModules;
}

function owner(): import('@/lib/server/account-integrations').AccountIntegrationAdminActor {
    return {
        userId: 'owner-1',
        email: 'owner@example.test',
        role: 'owner',
        request: new Request('https://admin.example.test/api/admin/account-integrations')
    };
}

function statusResponse(): Response {
    return jsonResponse({
        success: true,
        data: {
            version: 'v1.0.0-rc.21',
            system_name: 'Session Test New API',
            register_enabled: true,
            password_login_enabled: true,
            password_register_enabled: true,
            quota_per_unit: 500000
        }
    });
}

function authResponse(accessToken = 'upstream-access-token'): Response {
    return jsonResponse(
        {
            success: true,
            data: {
                access_token: accessToken,
                access_expires_at: Date.now() + 60 * 60 * 1000,
                session: {
                    sid: `sid-${accessToken}`,
                    login_method: 'password',
                    expires_at: Date.now() + 7 * 24 * 60 * 60 * 1000
                },
                user: {
                    id: 42,
                    username: 'alice',
                    display_name: 'Alice',
                    email: 'alice@example.test',
                    role: 1,
                    status: 1,
                    group: 'default',
                    quota: 900000,
                    used_quota: 100000,
                    request_count: 7
                }
            }
        },
        { 'set-cookie': `refresh_token=refresh-${accessToken}; Path=/; HttpOnly` }
    );
}

function tokenListResponse(items: Array<Record<string, unknown>>): Response {
    return jsonResponse({ success: true, data: { items, page: 1, page_size: 100, total: items.length } });
}

function jsonResponse(value: unknown, headers?: Record<string, string>, status = 200): Response {
    return new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json', ...headers }
    });
}

async function createAndActivateIntegration(
    integrations: typeof import('@/lib/server/account-integrations')
): Promise<import('@/lib/server/account-integrations').AccountIntegrationAdminDto> {
    const integration = await integrations.createAccountIntegrationAdmin(
        { name: 'Session Test', publicBaseUrl: 'https://new-api.example.test' },
        owner()
    );
    return (
        (await integrations.activateAccountIntegrationAdmin(
            integration.id,
            { confirmName: integration.name, reason: 'Run account session tests' },
            owner()
        )) || integration
    );
}

function loginRequest(cookie?: string): Request {
    return new Request('https://app.example.test/api/account/auth/login', {
        method: 'POST',
        headers: {
            'user-agent': 'vitest-browser',
            'x-real-ip': '203.0.113.30',
            ...(cookie ? { cookie } : {})
        }
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    loadedModules?.cleanup();
    loadedModules = null;
    vi.resetModules();
    restoreEnv();
});

describe('account application sessions', () => {
    it('stores OAuth state server-side, validates the callback, and creates an application session', async () => {
        const { integrations, sessions, db } = await loadModules();
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input);
            if (url.endsWith('/api/status')) {
                return jsonResponse({
                    success: true,
                    data: {
                        version: 'v1.0.0-rc.21',
                        system_name: 'OAuth Test New API',
                        register_enabled: true,
                        password_login_enabled: true,
                        github_oauth: true,
                        github_client_id: 'github-client-id'
                    }
                });
            }
            if (url.endsWith('/api/oauth/state')) {
                return jsonResponse({
                    success: true,
                    data: { flow_token: 'upstream-oauth-state', expires_at: Math.floor(Date.now() / 1000) + 600 }
                });
            }
            if (url.includes('/api/oauth/github?')) return authResponse('oauth-access-token');
            if (url.includes('/api/token/?')) {
                return tokenListResponse([
                    { id: 12, name: 'OAuth default', key_prefix: 'oauthkey', status: 1, created_time: Date.now() }
                ]);
            }
            if (url.endsWith('/api/token/12/key')) {
                return jsonResponse({ success: true, data: { key: 'test-oauth-default-key' } });
            }
            throw new Error(`Unexpected fetch: ${url}`);
        });
        const integration = await integrations.createAccountIntegrationAdmin(
            {
                name: 'OAuth Test',
                publicBaseUrl: 'https://new-api.example.test',
                callbackMode: 'headless-bridge',
                gatewayOrigin: 'https://app.example.test'
            },
            owner()
        );
        await integrations.activateAccountIntegrationAdmin(
            integration.id,
            { confirmName: integration.name, reason: 'Test external authentication' },
            owner()
        );

        const start = await sessions.startAccountOAuthLogin(
            { method: 'github', nextPath: '/account/wallet' },
            loginRequest()
        );
        expect(start.authorizeUrl).toContain('client_id=github-client-id');
        expect(start.authorizeUrl).toContain('state=upstream-oauth-state');
        const storedFlow = db
            .getSqliteClient()
            .prepare(
                `SELECT "upstreamFlowCiphertext", "metadataJson" FROM "account_auth_flows"
                 WHERE "purpose" = 'external-oauth';`
            )
            .get() as { upstreamFlowCiphertext: string; metadataJson: string };
        expect(storedFlow.upstreamFlowCiphertext).not.toContain('upstream-oauth-state');
        expect(JSON.parse(storedFlow.metadataJson)).toMatchObject({ nextPath: '/account/wallet', runtime: 'web' });

        const completed = await sessions.completeAccountOAuthLogin(
            { provider: 'github', state: 'upstream-oauth-state', code: 'provider-code' },
            new Request('https://app.example.test/oauth/github?code=provider-code&state=upstream-oauth-state')
        );
        expect(completed.nextPath).toBe('/account/wallet');
        expect(completed.authentication.session.user).toMatchObject({ username: 'alice' });
        await expect(
            sessions.completeAccountOAuthLogin(
                { provider: 'github', state: 'upstream-oauth-state', code: 'provider-code' },
                loginRequest()
            )
        ).rejects.toMatchObject({ code: 'authentication_required' });
        expect(fetchMock).toHaveBeenCalledWith(
            expect.stringContaining('/api/oauth/github?state=upstream-oauth-state&code=provider-code'),
            expect.any(Object)
        );
    });

    it('creates an opaque session, adopts the upstream initial token, and stores only encrypted credentials', async () => {
        const { integrations, sessions, db } = await loadModules();
        const upstreamApiKey = 'test-upstream-default-key-secret';
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const url = String(input);
            if (url.endsWith('/api/status')) return statusResponse();
            if (url.endsWith('/api/user/login')) return authResponse();
            if (url.includes('/api/token/?')) {
                return tokenListResponse([
                    {
                        id: 9,
                        name: '初始令牌',
                        key_prefix: 'upstream',
                        status: 1,
                        created_time: Date.now()
                    }
                ]);
            }
            if (url.endsWith('/api/token/9/key')) {
                return jsonResponse({ success: true, data: { key: upstreamApiKey } });
            }
            if (url.endsWith('/api/user/auth/logout')) return jsonResponse({ success: true });
            throw new Error(`Unexpected fetch: ${init?.method || 'GET'} ${url}`);
        });
        await createAndActivateIntegration(integrations);

        const login = await sessions.loginAccountWithPassword(
            { username: 'alice', password: 'correct-password' },
            loginRequest()
        );
        expect(login.kind).toBe('authenticated');
        if (login.kind !== 'authenticated') throw new Error('expected authenticated login');
        expect(login.session.deviceToken).toBeUndefined();
        expect(login.session.user).toMatchObject({
            username: 'alice',
            provisionState: 'ready',
            defaultUpstreamTokenId: '9'
        });

        const storedSession = db
            .getSqliteClient()
            .prepare(
                `SELECT "sessionTokenHash", "accessTokenCiphertext", "upstreamCookieCiphertext"
                 FROM "account_sessions" WHERE "id" = ?;`
            )
            .get(login.session.sessionId) as {
            sessionTokenHash: string;
            accessTokenCiphertext: string;
            upstreamCookieCiphertext: string;
        };
        expect(storedSession.sessionTokenHash).not.toBe(login.sessionToken);
        expect(storedSession.accessTokenCiphertext).not.toContain('upstream-access-token');
        expect(storedSession.upstreamCookieCiphertext).not.toContain('refresh-upstream-access-token');

        const binding = db
            .getSqliteClient()
            .prepare(`SELECT "tokenCiphertext" FROM "account_token_bindings" WHERE "shadowUserId" = ?;`)
            .get(login.session.user.shadowUserId) as { tokenCiphertext: string };
        expect(binding.tokenCiphertext).not.toContain(upstreamApiKey);

        const request = loginRequest(`${sessions.ACCOUNT_SESSION_COOKIE}=${login.sessionToken}`);
        const context = await sessions.resolveAccountSession(request);
        const credential = await sessions.getAccountDefaultTokenCredential(context);
        expect(credential).toMatchObject({
            tokenId: '9',
            apiKey: `sk-${upstreamApiKey}`,
            keyPrefix: 'upstream'
        });
        expect(await sessions.listAccountSessions(context)).toEqual([
            expect.objectContaining({ id: login.session.sessionId, current: true, loginMethod: 'password' })
        ]);

        await sessions.logoutAccountSession(context);
        await expect(sessions.resolveAccountSession(request)).rejects.toMatchObject({
            code: 'authentication_required'
        });
        expect(fetchMock).toHaveBeenCalledWith(
            'https://new-api.example.test/api/user/auth/logout',
            expect.objectContaining({ method: 'POST' })
        );
    });

    it('keeps a 2FA flow retryable after a wrong code and consumes it after success', async () => {
        const { integrations, sessions, db } = await loadModules();
        let verifyAttempts = 0;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input);
            if (url.endsWith('/api/status')) return statusResponse();
            if (url.endsWith('/api/user/login')) {
                return jsonResponse({
                    success: true,
                    data: { require_2fa: true, flow_token: 'upstream-2fa-flow', expires_at: Date.now() + 300000 }
                });
            }
            if (url.endsWith('/api/user/login/2fa')) {
                verifyAttempts += 1;
                if (verifyAttempts === 1) {
                    return jsonResponse({ success: false, message: 'invalid code' }, undefined, 400);
                }
                return authResponse('2fa-access-token');
            }
            if (url.includes('/api/token/?')) {
                return tokenListResponse([
                    { id: 10, name: 'Default token', key_prefix: 'twofacto', status: 1, created_time: Date.now() }
                ]);
            }
            if (url.endsWith('/api/token/10/key')) {
                return jsonResponse({ success: true, data: { key: 'test-two-factor-key' } });
            }
            throw new Error(`Unexpected fetch: ${url}`);
        });
        await createAndActivateIntegration(integrations);

        const pending = await sessions.loginAccountWithPassword(
            { username: 'alice', password: 'correct-password' },
            loginRequest()
        );
        expect(pending).toMatchObject({ kind: 'pending', method: '2fa' });
        if (pending.kind !== 'pending') throw new Error('expected pending login');

        await expect(sessions.completeAccountTwoFactor(pending.flowId, '000000', loginRequest())).rejects.toMatchObject(
            { code: 'invalid_credentials' }
        );
        const afterFailure = db
            .getSqliteClient()
            .prepare(`SELECT "consumedAt" FROM "account_auth_flows" WHERE "id" = ?;`)
            .get(pending.flowId) as { consumedAt: number | null };
        expect(afterFailure.consumedAt).toBeNull();

        const authenticated = await sessions.completeAccountTwoFactor(pending.flowId, '123456', loginRequest());
        expect(authenticated.session.user.provisionState).toBe('ready');
        const afterSuccess = db
            .getSqliteClient()
            .prepare(`SELECT "consumedAt" FROM "account_auth_flows" WHERE "id" = ?;`)
            .get(pending.flowId) as { consumedAt: number | null };
        expect(afterSuccess.consumedAt).toBeTypeOf('number');
        await expect(sessions.completeAccountTwoFactor(pending.flowId, '123456', loginRequest())).rejects.toMatchObject(
            { code: 'authentication_required' }
        );
    });

    it('creates a missing default token once and rotates the opaque app token on refresh', async () => {
        const { integrations, sessions, db } = await loadModules();
        let loginCount = 0;
        let tokenListCount = 0;
        let createTokenCount = 0;
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const url = String(input);
            if (url.endsWith('/api/status')) return statusResponse();
            if (url.endsWith('/api/user/login')) {
                loginCount += 1;
                return authResponse(`access-${loginCount}`);
            }
            if (url.endsWith('/api/user/auth/refresh')) return authResponse('refreshed-access');
            if (url.includes('/api/token/?')) {
                tokenListCount += 1;
                return tokenListCount === 1
                    ? tokenListResponse([])
                    : tokenListResponse([
                          {
                              id: 11,
                              name: 'GPT Image Playground 默认 API Key',
                              key_prefix: 'created1',
                              status: 1,
                              created_time: Date.now()
                          }
                      ]);
            }
            if (url.endsWith('/api/token/') && init?.method === 'POST') {
                createTokenCount += 1;
                return jsonResponse({ success: true });
            }
            if (url.endsWith('/api/token/11/key')) {
                return jsonResponse({ success: true, data: { key: 'test-created-default-key' } });
            }
            throw new Error(`Unexpected fetch: ${init?.method || 'GET'} ${url}`);
        });
        await createAndActivateIntegration(integrations);

        const first = await sessions.loginAccountWithPassword(
            { username: 'alice', password: 'correct-password' },
            loginRequest()
        );
        if (first.kind !== 'authenticated') throw new Error('expected authenticated login');
        expect(createTokenCount).toBe(1);

        const second = await sessions.loginAccountWithPassword(
            { username: 'alice', password: 'correct-password' },
            loginRequest()
        );
        if (second.kind !== 'authenticated') throw new Error('expected authenticated login');
        expect(createTokenCount).toBe(1);
        expect(tokenListCount).toBe(2);

        const oldRequest = loginRequest(`${sessions.ACCOUNT_SESSION_COOKIE}=${first.sessionToken}`);
        const refreshed = await sessions.refreshAccountSession(oldRequest);
        expect(refreshed.token).not.toBe(first.sessionToken);
        await expect(sessions.resolveAccountSession(oldRequest)).rejects.toMatchObject({
            code: 'authentication_required'
        });
        const newRequest = loginRequest(`${sessions.ACCOUNT_SESSION_COOKIE}=${refreshed.token}`);
        expect((await sessions.resolveAccountSession(newRequest)).user.username).toBe('alice');

        const stored = db
            .getSqliteClient()
            .prepare(`SELECT "sessionTokenHash" FROM "account_sessions" WHERE "id" = ?;`)
            .get(first.session.sessionId) as { sessionTokenHash: string };
        expect(stored.sessionTokenHash).not.toBe(refreshed.token);
    });

    it('rejects backslash open-redirect nextPath values and non-https OIDC authorization URLs (M4)', async () => {
        const { integrations, sessions } = await loadModules();

        expect(sessions.normalizeNextPath('/\\evil.com')).toBe('/account');
        expect(sessions.normalizeNextPath('//evil.com/path')).toBe('/account');
        expect(sessions.normalizeNextPath('https://evil.com')).toBe('/account');
        expect(sessions.normalizeNextPath('/account\r\nSet-Cookie: x=1')).toBe('/account');
        expect(sessions.normalizeNextPath('/account/wallet?tab=1#top')).toBe('/account/wallet?tab=1#top');

        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const url = String(input);
            if (url.endsWith('/api/status')) {
                return jsonResponse({
                    success: true,
                    data: {
                        version: 'v1.0.0-rc.21',
                        system_name: 'OIDC Security Test',
                        register_enabled: true,
                        password_login_enabled: true,
                        oidc_enabled: true,
                        oidc_client_id: 'oidc-client',
                        oidc_authorization_endpoint: 'http://insecure-oidc.example.com/authorize'
                    }
                });
            }
            if (url.endsWith('/api/oauth/state')) {
                return jsonResponse({
                    success: true,
                    data: { flow_token: 'oidc-state-1', expires_at: Math.floor(Date.now() / 1000) + 600 }
                });
            }
            throw new Error(`Unexpected fetch: ${url}`);
        });

        const integration = await integrations.createAccountIntegrationAdmin(
            {
                name: 'OIDC Security',
                publicBaseUrl: 'https://new-api.example.test',
                callbackMode: 'headless-bridge',
                gatewayOrigin: 'https://app.example.test'
            },
            owner()
        );
        await integrations.activateAccountIntegrationAdmin(
            integration.id,
            { confirmName: integration.name, reason: 'Test OIDC HTTPS enforcement' },
            owner()
        );

        await expect(
            sessions.startAccountOAuthLogin({ method: 'oidc', nextPath: '/\\evil.com' }, loginRequest())
        ).rejects.toMatchObject({ code: 'callback_not_configured' });

        // Verify callback redirect origin prefers configured site origin instead of internal proxy URL.
        const internalReq = new Request('http://127.0.0.1:3000/oauth/github?state=abc');
        vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://public.example.test');
        expect(sessions.resolveAccountOAuthRedirectOrigin(internalReq)).toBe('https://public.example.test');
        expect(sessions.resolveAccountOAuthRedirectOrigin(internalReq, 'https://gateway.example.test')).toBe(
            'https://gateway.example.test'
        );
        vi.unstubAllEnvs();
    });
});
