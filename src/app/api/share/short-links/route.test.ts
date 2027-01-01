import { POST as postPublicShortLink } from '@/app/api/share/short-links/route';
import { getServerDatabaseReady, getSqliteClient } from '@/lib/server/db';
import { shortLinkSettings } from '@/lib/server/schema';
import { clearRateLimitStoreForTests } from '@/lib/server/security';
import { NextRequest } from 'next/server';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const databasePath = path.join(os.tmpdir(), 'gpt-image-playground-short-links-route.test.sqlite');

process.env.ADMIN_DATABASE_PATH = databasePath;
process.env.SHORT_LINK_TARGET_SECRET = 'short-link-route-test-secret';
process.env.BETTER_AUTH_SECRET = 'short-link-route-auth-secret';

async function resetDb(): Promise<void> {
    await getServerDatabaseReady();
    getSqliteClient().exec(`
        DELETE FROM "short_link_visits";
        DELETE FROM "short_links";
        DELETE FROM "short_link_settings";
        DELETE FROM "audit_logs";
    `);
    clearRateLimitStoreForTests();
}

beforeAll(() => {
    try {
        fs.rmSync(databasePath);
    } catch {
        // Fresh DB is fine.
    }
});

afterEach(async () => {
    await resetDb();
});

afterAll(() => {
    try {
        fs.rmSync(databasePath);
    } catch {
        // Best effort cleanup.
    }
});

describe('POST /api/share/short-links rate limit response', () => {
    it('returns HTTP 429 with Retry-After after repeated passphrase failures', async () => {
        const db = await getServerDatabaseReady();
        await db.insert(shortLinkSettings).values({
            id: 'default',
            enabled: true,
            creationMode: 'passphrase',
            passphraseHash: 'scrypt:v1:salt:invalidhash',
            codeLength: 10,
            defaultExpiresInDays: 90,
            maxTargetUrlLength: 8192,
            allowSensitiveTargets: false,
            allowInlineSecurePassword: false,
            allowedOriginsJson: JSON.stringify(['https://app.example']),
            visitRetentionDays: 90
        });

        for (let attempt = 0; attempt < 5; attempt += 1) {
            const response = await postPublicShortLink(
                new NextRequest('https://app.example/api/share/short-links', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'user-agent': `ua-${attempt}`,
                        'x-forwarded-for': `198.51.100.${attempt + 1}`
                    },
                    body: JSON.stringify({
                        targetUrl: 'https://app.example/?prompt=hello',
                        creationPassphrase: `wrong-${attempt}`
                    })
                })
            );
            expect(response.status).toBe(403);
        }

        const throttled = await postPublicShortLink(
            new NextRequest('https://app.example/api/share/short-links', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    'user-agent': 'brand-new-ua'
                },
                body: JSON.stringify({
                    targetUrl: 'https://app.example/?prompt=hello',
                    creationPassphrase: 'wrong-final'
                })
            })
        );
        expect(throttled.status).toBe(429);
        expect(throttled.headers.get('retry-after')).toBeTruthy();
    });
});
