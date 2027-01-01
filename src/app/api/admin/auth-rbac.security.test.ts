import { GET as getAuthRoute, POST as postAuthRoute } from '@/app/api/auth/[...all]/route';
import { GET as getAdminAuditRoute } from '@/app/api/admin/audit/route';
import { GET as getAdminAuditLogsRoute } from '@/app/api/admin/audit-logs/route';
import { GET as getAdminUsersRoute } from '@/app/api/admin/users/route';
import { GET as getAdminAccountUsersRoute } from '@/app/api/admin/account-users/route';
import { GET as getAdminAccountIntegrationsRoute } from '@/app/api/admin/account-integrations/route';
import { GET as getAdminShortLinksRoute } from '@/app/api/admin/short-links/route';
import { GET as getAdminManagedTasksRoute } from '@/app/api/admin/managed-task-services/route';
import { GET as getAdminShowcasePreviewRoute } from '@/app/api/admin/showcases/[id]/preview/route';
import { NextRequest } from 'next/server';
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
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-auth-rbac-'));
    process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
    process.env.BETTER_AUTH_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.AUTH_BASE_URL = 'https://admin.example.test';

    const db = await import('@/lib/server/db');
    await db.getServerDatabaseReady();
    const auth = await import('@/lib/server/auth');
    auth.resetAdminAuthSingletonForTests();

    cleanup = () => {
        auth.resetAdminAuthSingletonForTests();
        db.getSqliteClient().close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    };

    return { db, auth };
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

describe('C1 Better Auth route blocking and viewer RBAC boundaries', () => {
    it('blocks direct public /api/auth/sign-up/* and /api/auth/sign-in/* endpoints', async () => {
        await setupFreshAuthDb();

        const signUpRes = await postAuthRoute(
            new Request('https://admin.example.test/api/auth/sign-up/email', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    email: 'attacker@example.test',
                    name: 'Attacker',
                    password: 'VeryLongPassword123!'
                })
            })
        );
        expect(signUpRes.status).toBe(403);

        const signInRes = await postAuthRoute(
            new Request('https://admin.example.test/api/auth/sign-in/email', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    email: 'owner@example.test',
                    password: 'VeryLongPassword123!'
                })
            })
        );
        expect(signInRes.status).toBe(403);

        const disallowedGet = await getAuthRoute(new Request('https://admin.example.test/api/auth/list-sessions'));
        expect(disallowedGet.status).toBe(403);
    });

    it('denies viewer role across sensitive admin endpoints and unpublished draft previews', async () => {
        const { auth, db } = await setupFreshAuthDb();
        const { hashPassword } = await import('better-auth/crypto');
        const viewerHash = await hashPassword('ViewerPassword123456!');

        db.getSqliteClient()
            .prepare(
                `INSERT INTO "user" ("id", "name", "email", "emailVerified", "role", "status")
                 VALUES ('viewer-1', 'Viewer', 'viewer@example.test', 1, 'viewer', 'active');`
            )
            .run();
        db.getSqliteClient()
            .prepare(
                `INSERT INTO "account" ("id", "accountId", "providerId", "userId", "password")
                 VALUES ('acct-viewer-1', 'viewer-1', 'credential', 'viewer-1', ?);`
            )
            .run(viewerHash);

        const viewerLogin = await auth.loginAdmin({
            email: 'viewer@example.test',
            password: 'ViewerPassword123456!',
            request: new Request('https://admin.example.test/api/admin/login', { method: 'POST' })
        });
        expect(viewerLogin.status).toBe(200);
        const viewerCookie = extractCookieHeader(viewerLogin);

        const sensitiveRoutes = [
            ['https://admin.example.test/api/admin/audit-logs', getAdminAuditLogsRoute],
            ['https://admin.example.test/api/admin/audit', getAdminAuditRoute],
            ['https://admin.example.test/api/admin/users', getAdminUsersRoute],
            ['https://admin.example.test/api/admin/account-users', getAdminAccountUsersRoute],
            ['https://admin.example.test/api/admin/account-integrations', getAdminAccountIntegrationsRoute],
            ['https://admin.example.test/api/admin/short-links', getAdminShortLinksRoute],
            ['https://admin.example.test/api/admin/managed-task-services', getAdminManagedTasksRoute]
        ] as const;

        for (const [url, handler] of sensitiveRoutes) {
            const res = await handler(new NextRequest(url, { headers: { cookie: viewerCookie } }));
            expect(res.status, `viewer should be forbidden on ${url}`).toBe(403);
        }

        const previewRes = await getAdminShowcasePreviewRoute(
            new NextRequest('https://admin.example.test/api/admin/showcases/topic-1/preview', {
                headers: { cookie: viewerCookie }
            }),
            { params: Promise.resolve({ id: 'topic-1' }) }
        );
        expect(previewRes.status).toBe(403);
    });
});
