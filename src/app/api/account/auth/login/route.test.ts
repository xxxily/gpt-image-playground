import { NextRequest } from 'next/server';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

type LoadedModules = {
    route: typeof import('./route');
    cleanup: () => void;
};

const originalEnv = {
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    ACCOUNT_GATEWAY_SECRET: process.env.ACCOUNT_GATEWAY_SECRET,
    ACCOUNT_GATEWAY_CLIENT_ORIGINS: process.env.ACCOUNT_GATEWAY_CLIENT_ORIGINS,
    NODE_ENV: process.env.NODE_ENV
};

let loadedModules: LoadedModules | null = null;

function restoreEnv(): void {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (typeof value === 'string') process.env[key] = value;
        else delete process.env[key];
    }
}

function jsonResponse(value: unknown, headers?: Record<string, string>): Response {
    return new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'content-type': 'application/json', ...headers }
    });
}

function statusResponse(): Response {
    return jsonResponse({
        success: true,
        data: {
            version: 'v1.0.0-rc.21',
            system_name: 'Route Test New API',
            register_enabled: true,
            password_login_enabled: true,
            password_register_enabled: true
        }
    });
}

function authResponse(): Response {
    return jsonResponse(
        {
            success: true,
            data: {
                access_token: 'route-upstream-access-token',
                access_expires_at: Date.now() + 3600000,
                session: { sid: 'route-session', login_method: 'password', expires_at: Date.now() + 86400000 },
                user: {
                    id: 77,
                    username: 'route-user',
                    display_name: 'Route User',
                    email: 'route@example.test',
                    role: 1,
                    status: 1,
                    group: 'default',
                    quota: 500000
                }
            }
        },
        { 'set-cookie': 'refresh_token=route-refresh-secret; Path=/; HttpOnly' }
    );
}

async function loadRoute(): Promise<LoadedModules> {
    vi.resetModules();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-login-route-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.ACCOUNT_GATEWAY_SECRET = 'account-login-route-test-secret';
    process.env.ACCOUNT_GATEWAY_CLIENT_ORIGINS = 'http://tauri.localhost';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    db.getSqliteClient()
        .prepare(
            `INSERT INTO "user" ("id", "name", "email", "role", "status")
             VALUES ('owner-1', 'Owner', 'owner@example.test', 'owner', 'active');`
        )
        .run();
    const integrations = await import('@/lib/server/account-integrations');
    const integration = await integrations.createAccountIntegrationAdmin(
        { name: 'Route Test', publicBaseUrl: 'https://new-api.example.test' },
        {
            userId: 'owner-1',
            email: 'owner@example.test',
            role: 'owner',
            request: new Request('https://app.example.test/api/admin/account-integrations')
        }
    );
    await integrations.activateAccountIntegrationAdmin(
        integration.id,
        { confirmName: integration.name, reason: 'Test login route' },
        {
            userId: 'owner-1',
            email: 'owner@example.test',
            role: 'owner',
            request: new Request('https://app.example.test/api/admin/account-integrations')
        }
    );
    const route = await import('./route');
    loadedModules = {
        route,
        cleanup: () => {
            db.getSqliteClient().close();
            fs.rmSync(tempDir, { recursive: true, force: true });
        }
    };
    return loadedModules;
}

function installFetchMock(): ReturnType<typeof vi.spyOn> {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/api/status')) return statusResponse();
        if (url.endsWith('/api/user/login')) return authResponse();
        if (url.includes('/api/token/?')) {
            return jsonResponse({
                success: true,
                data: {
                    items: [{ id: 1, name: 'Initial Token', key_prefix: 'routekey', status: 1 }],
                    page: 1,
                    page_size: 100,
                    total: 1
                }
            });
        }
        if (url.endsWith('/api/token/1/key')) {
            return jsonResponse({ success: true, data: { key: 'sk-route-default-key' } });
        }
        throw new Error(`Unexpected fetch: ${url}`);
    });
}

function request(origin: string, runtime: 'web' | 'tauri-desktop'): NextRequest {
    return new NextRequest('https://app.example.test/api/account/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({ username: 'route-user', password: 'correct-password', runtime })
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    loadedModules?.cleanup();
    loadedModules = null;
    vi.resetModules();
    restoreEnv();
});

describe('POST /api/account/auth/login', () => {
    it('sets an HttpOnly web cookie without exposing the opaque session token in JSON', async () => {
        installFetchMock();
        const { route } = await loadRoute();
        const response = await route.POST(request('https://app.example.test', 'web'));
        const body = (await response.json()) as Record<string, unknown>;
        const serialized = JSON.stringify(body);

        expect(response.status).toBe(200);
        expect(response.headers.get('set-cookie')).toContain('gpt_image_account_session=');
        expect(response.headers.get('set-cookie')).toContain('HttpOnly');
        expect(serialized).not.toContain('sessionToken');
        expect(serialized).not.toContain('route-upstream-access-token');
        expect(serialized).not.toContain('route-refresh-secret');
        expect(serialized).not.toContain('sk-route-default-key');
    });

    it('returns a device token for an allowlisted Tauri origin without setting a cookie', async () => {
        installFetchMock();
        const { route } = await loadRoute();
        const response = await route.POST(request('http://tauri.localhost', 'tauri-desktop'));
        const body = (await response.json()) as { session?: { deviceToken?: string } };

        expect(response.status).toBe(200);
        expect(response.headers.get('access-control-allow-origin')).toBe('http://tauri.localhost');
        expect(response.headers.get('set-cookie')).toBeNull();
        expect(body.session?.deviceToken).toBeTruthy();
    });

    it('rejects an unknown browser origin before calling the upstream login endpoint', async () => {
        const fetchMock = installFetchMock();
        const { route } = await loadRoute();
        const callsAfterActivation = fetchMock.mock.calls.length;
        const response = await route.POST(request('https://evil.example', 'web'));
        const body = (await response.json()) as { error?: { code?: string } };

        expect(response.status).toBe(403);
        expect(body.error?.code).toBe('invalid_request');
        expect(fetchMock.mock.calls).toHaveLength(callsAfterActivation);
    });

    it('never reflects spoofed X-Forwarded-Host into Access-Control-Allow-Origin (H3)', async () => {
        installFetchMock();
        const { route } = await loadRoute();
        const spoofed = new NextRequest('http://127.0.0.1:3000/api/account/auth/login', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                host: '127.0.0.1:3000',
                'x-forwarded-host': 'evil.example',
                'x-forwarded-proto': 'https',
                origin: 'https://evil.example'
            },
            body: JSON.stringify({ username: 'route-user', password: 'correct-password', runtime: 'web' })
        });
        const response = await route.POST(spoofed);
        expect(response.status).toBe(403);
        expect(response.headers.get('access-control-allow-origin')).toBeNull();
    });
});
