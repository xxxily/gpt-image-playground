import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const originalEnv = {
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    AUTH_BASE_URL: process.env.AUTH_BASE_URL,
    NODE_ENV: process.env.NODE_ENV
};

let cleanup: (() => void) | null = null;

function restoreEnv(): void {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (typeof value === 'string') process.env[key] = value;
        else delete process.env[key];
    }
}

async function setupFreshAuthDb() {
    vi.resetModules();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-auth-c1-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.BETTER_AUTH_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.AUTH_BASE_URL = 'https://admin.example.test';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    const auth = await import('@/lib/server/auth');
    auth.resetAdminAuthSingletonForTests();
    const audit = await import('@/lib/server/audit');

    cleanup = () => {
        auth.resetAdminAuthSingletonForTests();
        db.getSqliteClient().close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    };

    return { db, auth, audit };
}

function extractCookieHeader(response: Response): string {
    const rawSetCookies =
        typeof response.headers.getSetCookie === 'function'
            ? response.headers.getSetCookie()
            : [response.headers.get('set-cookie') || ''];
    return rawSetCookies
        .map((cookie) => cookie.split(';')[0]?.trim())
        .filter(Boolean)
        .join('; ');
}

afterEach(() => {
    vi.restoreAllMocks();
    cleanup?.();
    cleanup = null;
    vi.resetModules();
    restoreEnv();
});

describe('C1 Better Auth core security hardening', () => {
    it('bootstraps sole owner with disableSignUp enabled, prevents duplicate owners, and never logs raw session tokens', async () => {
        const { auth, audit } = await setupFreshAuthDb();

        // Direct Better Auth handler sign-up is disabled at library level.
        const authInstance = await auth.getAdminAuth();
        const directSignUp = await authInstance.handler(
            new Request('https://admin.example.test/api/auth/sign-up/email', {
                method: 'POST',
                headers: { 'content-type': 'application/json', origin: 'https://admin.example.test' },
                body: JSON.stringify({
                    email: 'public@example.test',
                    name: 'Public',
                    password: 'VeryLongPassword123!'
                })
            })
        );
        expect(directSignUp.ok).toBe(false);

        const bootstrapRes = await auth.bootstrapAdminOwner({
            email: 'owner@example.test',
            name: 'Primary Owner',
            password: 'SuperSecureOwnerPassword123!',
            request: new Request('https://admin.example.test/api/admin/bootstrap', { method: 'POST' })
        });
        expect(bootstrapRes.status).toBe(200);
        const bootstrapCookie = extractCookieHeader(bootstrapRes);
        expect(bootstrapCookie).toBeTruthy();

        // Second bootstrap attempt is atomically rejected with 409.
        const duplicateRes = await auth.bootstrapAdminOwner({
            email: 'second@example.test',
            name: 'Second Owner',
            password: 'AnotherSecurePassword123!',
            request: new Request('https://admin.example.test/api/admin/bootstrap', { method: 'POST' })
        });
        expect(duplicateRes.status).toBe(409);

        // Login works with bootstrapped owner and audit log NEVER stores session token.
        const loginRes = await auth.loginAdmin({
            email: 'owner@example.test',
            password: 'SuperSecureOwnerPassword123!',
            request: new Request('https://admin.example.test/api/admin/login', { method: 'POST' })
        });
        expect(loginRes.status).toBe(200);
        const loginPayload = (await loginRes.json()) as { token?: string; user?: { id?: string } };
        expect(loginPayload.user?.id).toBeTruthy();

        const logs = await audit.listAuditLogs(20);
        const loginLog = logs.find((entry) => entry.action === 'admin_login');
        expect(loginLog).toBeTruthy();
        expect(loginLog?.targetId).toBe(loginPayload.user?.id);
        if (loginPayload.token) {
            expect(loginLog?.targetId).not.toBe(loginPayload.token);
            expect(JSON.stringify(logs)).not.toContain(loginPayload.token);
        }

        // Session lookup succeeds with returned cookie.
        const session = await auth.getAdminSession(new Headers({ cookie: extractCookieHeader(loginRes) }));
        expect(session).toMatchObject({ email: 'owner@example.test', role: 'owner', status: 'active' });
    });

    it('fails closed in production when BETTER_AUTH_SECRET is missing or shorter than 32 bytes', async () => {
        const { auth } = await setupFreshAuthDb();
        (process.env as Record<string, string>).NODE_ENV = 'production';
        delete process.env.BETTER_AUTH_SECRET;
        auth.resetAdminAuthSingletonForTests();

        await expect(auth.getAdminAuth()).rejects.toThrow(/BETTER_AUTH_SECRET/u);

        process.env.BETTER_AUTH_SECRET = 'too-short-secret';
        auth.resetAdminAuthSingletonForTests();
        await expect(auth.getAdminAuth()).rejects.toThrow(/32/u);
    });
});
