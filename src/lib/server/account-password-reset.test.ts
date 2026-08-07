import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const originalEnv = {
    ADMIN_DATABASE_PATH: process.env.ADMIN_DATABASE_PATH,
    ACCOUNT_GATEWAY_SECRET: process.env.ACCOUNT_GATEWAY_SECRET
};

let cleanup: (() => void) | null = null;

function restoreEnv(): void {
    for (const [key, value] of Object.entries(originalEnv)) {
        if (typeof value === 'string') process.env[key] = value;
        else delete process.env[key];
    }
}

afterEach(() => {
    cleanup?.();
    cleanup = null;
    vi.resetModules();
    restoreEnv();
});

describe('account password reset envelope', () => {
    it('encrypts callback material, limits it to the confirm path, and rejects expiry or tampering', async () => {
        vi.resetModules();
        process.env.ACCOUNT_GATEWAY_SECRET = 'password-reset-envelope-secret';
        const reset = await import('@/lib/server/account-password-reset');
        const now = 1_800_000_000_000;
        const envelope = reset.createAccountPasswordResetEnvelope({
            email: 'Alice@Example.test',
            token: 'one-time-token',
            integrationId: 'integration-1',
            integrationEpoch: 7,
            now
        });

        expect(envelope.value).not.toContain('Alice@Example.test');
        expect(envelope.value).not.toContain('one-time-token');
        const request = new Request('https://app.example.test/api/account/auth/password-reset/confirm', {
            headers: { cookie: `${reset.ACCOUNT_PASSWORD_RESET_COOKIE}=${encodeURIComponent(envelope.value)}` }
        });
        expect(reset.readAccountPasswordResetEnvelope(request, now + 1)).toEqual({
            email: 'alice@example.test',
            token: 'one-time-token',
            integrationId: 'integration-1',
            integrationEpoch: 7,
            expiresAt: envelope.expiresAt
        });
        expect(reset.readAccountPasswordResetEnvelope(request, envelope.expiresAt)).toBeNull();

        const tampered = new Request('https://app.example.test/api/account/auth/password-reset/confirm', {
            headers: { cookie: `${reset.ACCOUNT_PASSWORD_RESET_COOKIE}=${encodeURIComponent(`${envelope.value}x`)}` }
        });
        expect(reset.readAccountPasswordResetEnvelope(tampered, now + 1)).toBeNull();

        const response = new Response();
        reset.appendAccountPasswordResetCookie(response, envelope.value, envelope.expiresAt, request);
        const setCookie = response.headers.get('set-cookie') || '';
        expect(setCookie).toContain('Path=/api/account/auth/password-reset');
        expect(setCookie).toContain('HttpOnly');
        expect(setCookie).toContain('SameSite=Lax');
        expect(setCookie).toContain('Secure');
        expect(setCookie).not.toContain('one-time-token');
    });

    it('revokes matching current-epoch sessions and audits only a hashed identity', async () => {
        vi.resetModules();
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-password-reset-'));
        process.env.ADMIN_DATABASE_PATH = path.join(tempDir, 'admin.sqlite');
        process.env.ACCOUNT_GATEWAY_SECRET = 'password-reset-session-secret';
        const db = await import('@/lib/server/db');
        await db.getServerDatabaseReady();
        cleanup = () => {
            db.getSqliteClient().close();
            fs.rmSync(tempDir, { recursive: true, force: true });
        };
        const client = db.getSqliteClient();
        client
            .prepare(
                `INSERT INTO "new_api_integrations"
                    ("id", "name", "publicBaseUrl", "enabled", "active", "integrationEpoch")
                 VALUES ('integration-1', 'Primary', 'https://new-api.example.test', 1, 1, 3);`
            )
            .run();
        client
            .prepare(
                `INSERT INTO "account_shadow_users"
                    ("id", "integrationId", "integrationEpoch", "upstreamUserId", "username", "displayName", "email")
                 VALUES ('shadow-current', 'integration-1', 3, '42', 'alice', 'Alice', 'alice@example.test'),
                        ('shadow-old', 'integration-1', 2, '42', 'alice', 'Alice', 'alice@example.test');`
            )
            .run();
        client
            .prepare(
                `INSERT INTO "account_sessions"
                    ("id", "sessionTokenHash", "shadowUserId", "integrationId", "integrationEpoch", "status", "expiresAt")
                 VALUES ('session-current', 'hash-current', 'shadow-current', 'integration-1', 3, 'active', 1900000000000),
                        ('session-old', 'hash-old', 'shadow-old', 'integration-1', 2, 'active', 1900000000000);`
            )
            .run();

        const [reset, audit] = await Promise.all([
            import('@/lib/server/account-password-reset'),
            import('@/lib/server/audit')
        ]);
        const revoked = await reset.revokeSessionsAfterPasswordReset({
            email: 'alice@example.test',
            token: 'must-not-be-audited',
            integrationId: 'integration-1',
            integrationEpoch: 3,
            expiresAt: Date.now() + 60_000
        });

        expect(revoked).toBe(1);
        const sessions = client.prepare(`SELECT "id", "status" FROM "account_sessions" ORDER BY "id";`).all() as Array<{
            id: string;
            status: string;
        }>;
        expect(sessions).toEqual([
            { id: 'session-current', status: 'revoked' },
            { id: 'session-old', status: 'active' }
        ]);
        const logs = await audit.listAuditLogs(20);
        const serialized = JSON.stringify(logs);
        expect(serialized).toContain('account_password_reset');
        expect(serialized).not.toContain('alice@example.test');
        expect(serialized).not.toContain('must-not-be-audited');
    });
});
