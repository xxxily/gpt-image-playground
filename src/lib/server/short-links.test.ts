import { getServerDatabaseReady, getSqliteClient } from '@/lib/server/db';
import { promoShareProfiles, shortLinks, shortLinkSettings } from '@/lib/server/schema';
import { clearRateLimitStoreForTests } from '@/lib/server/security';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPublicShortLink, resolveShortLinkRedirect, ShortLinkRateLimitError } from './short-links';

const databasePath = path.join(os.tmpdir(), 'gpt-image-playground-short-links.test.sqlite');

process.env.ADMIN_DATABASE_PATH = databasePath;
process.env.SHORT_LINK_TARGET_SECRET = 'short-link-test-secret';
process.env.BETTER_AUTH_SECRET = 'short-link-auth-secret';

function makeRequest(url = 'https://app.example/', headers: Record<string, string> = {}): NextRequest {
    return new NextRequest(url, {
        headers: {
            'user-agent': 'vitest browser',
            'x-forwarded-for': '203.0.113.10',
            ...headers
        }
    });
}

async function resetShortLinkTables(): Promise<void> {
    await getServerDatabaseReady();
    getSqliteClient().exec(`
        DELETE FROM "short_link_visits";
        DELETE FROM "short_links";
        DELETE FROM "short_link_settings";
        DELETE FROM "promo_share_profiles";
        DELETE FROM "audit_logs";
    `);
    clearRateLimitStoreForTests();
}

async function enablePublicShortLinks(options: {
    allowInlineSecurePassword?: boolean;
    creationMode?: 'public' | 'passphrase';
    passphraseHash?: string | null;
} = {}): Promise<void> {
    const db = await getServerDatabaseReady();
    await db.insert(shortLinkSettings).values({
        id: 'default',
        enabled: true,
        creationMode: options.creationMode ?? 'public',
        passphraseHash: options.passphraseHash ?? null,
        codeLength: 10,
        defaultExpiresInDays: 90,
        maxTargetUrlLength: 8192,
        allowSensitiveTargets: false,
        allowInlineSecurePassword: options.allowInlineSecurePassword ?? false,
        allowedOriginsJson: JSON.stringify(['https://app.example']),
        visitRetentionDays: 90
    });
}

beforeAll(() => {
    try {
        fs.rmSync(databasePath);
    } catch {
        // Fresh file is fine.
    }
});

afterEach(async () => {
    vi.unstubAllEnvs();
    await resetShortLinkTables();
});

afterAll(() => {
    try {
        fs.rmSync(databasePath);
    } catch {
        // Best effort cleanup.
    }
});

describe('short links', () => {
    it('creates an encrypted public short link only for recognizable share URLs', async () => {
        await enablePublicShortLinks();
        const result = await createPublicShortLink(makeRequest(), {
            targetUrl: 'https://app.example/?prompt=hello&model=gpt-image-1',
            clientRequestId: 'create-1'
        });

        expect(result.shortUrl).toBe(`https://app.example/s/${result.link.code}`);
        expect(result.link.code).toHaveLength(10);
        expect(result.link.targetUrl).toMatch(/^enc:v1:/u);
        expect(result.link.targetUrl).not.toContain('prompt=hello');

        const redirect = await resolveShortLinkRedirect(
            makeRequest(`https://app.example/s/${result.link.code}`),
            result.link.code
        );
        expect(redirect.ok).toBe(true);
        if (redirect.ok) {
            expect(redirect.url).toContain('prompt=hello');
            expect(redirect.url).toContain('model=gpt-image-1');
        }
    });

    it('uses the forwarded alias origin only when TRUST_PROXY_HEADERS=true and explicitly allowlisted', async () => {
        vi.stubEnv('TRUST_PROXY_HEADERS', 'true');
        vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://img-playground.anzz.site');
        vi.stubEnv('AUTH_TRUSTED_ORIGINS', 'https://i.anzz.site');
        await enablePublicShortLinks();

        const request = new NextRequest('http://127.0.0.1:3000/api/share/short-links', {
            headers: {
                host: '127.0.0.1:3000',
                'x-forwarded-host': 'i.anzz.site',
                'x-forwarded-proto': 'https',
                'user-agent': 'vitest browser'
            }
        });
        const result = await createPublicShortLink(request, {
            targetUrl: 'https://i.anzz.site/?prompt=hello&model=gpt-image-1',
            clientRequestId: 'alias-domain'
        });

        expect(result.shortUrl).toBe(`https://i.anzz.site/s/${result.link.code}`);
    });

    it('rejects untrusted X-Forwarded-Host domains not present in static allowlist', async () => {
        vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://img-playground.anzz.site');
        await enablePublicShortLinks();

        const spoofed = new NextRequest('http://127.0.0.1:3000/api/share/short-links', {
            headers: {
                host: '127.0.0.1:3000',
                'x-forwarded-host': 'evil.example',
                'x-forwarded-proto': 'https'
            }
        });

        await expect(
            createPublicShortLink(spoofed, {
                targetUrl: 'https://evil.example/?prompt=hello&model=gpt-image-1',
                clientRequestId: 'spoofed-domain'
            })
        ).rejects.toThrow('只能为当前站点或后台允许域名的分享链接创建短链');
    });

    it('deduplicates creation by clientRequestId', async () => {
        await enablePublicShortLinks();
        const first = await createPublicShortLink(makeRequest(), {
            targetUrl: 'https://app.example/?prompt=hello',
            clientRequestId: 'same-request'
        });
        const second = await createPublicShortLink(makeRequest(), {
            targetUrl: 'https://app.example/?prompt=hello',
            clientRequestId: 'same-request'
        });

        expect(second.link.id).toBe(first.link.id);
        const db = await getServerDatabaseReady();
        const rows = await db.select().from(shortLinks);
        expect(rows).toHaveLength(1);
    });

    it('rejects unsafe, sensitive, and inline-#key= targets when disallowed by policy (M4)', async () => {
        await enablePublicShortLinks({ allowInlineSecurePassword: false });
        await expect(
            createPublicShortLink(makeRequest(), {
                targetUrl: 'javascript:alert(1)',
                clientRequestId: 'bad-protocol'
            })
        ).rejects.toThrow('http 或 https');
        await expect(
            createPublicShortLink(makeRequest(), {
                targetUrl: 'https://app.example/?apiKey=secret&prompt=hello',
                clientRequestId: 'api-key'
            })
        ).rejects.toThrow('密码加密分享');
        await expect(
            createPublicShortLink(makeRequest(), {
                targetUrl: 'https://app.example/s/abcdefghi',
                clientRequestId: 'recursive'
            })
        ).rejects.toThrow('另一个短链');
        await expect(
            createPublicShortLink(makeRequest(), {
                targetUrl: 'https://app.example/?sdata=encrypted-payload&source=gpt-image-playground#key=decrypt-key',
                clientRequestId: 'inline-key-blocked'
            })
        ).rejects.toThrow(/内联解密密码/u);
    });

    it('allows encrypted share short links with #key= only when allowInlineSecurePassword is enabled', async () => {
        await enablePublicShortLinks({ allowInlineSecurePassword: true });
        const result = await createPublicShortLink(makeRequest(), {
            targetUrl: 'https://app.example/?sdata=encrypted-payload&source=gpt-image-playground#key=decrypt-key',
            clientRequestId: 'inline-key-allowed'
        });

        expect(result.warnings).toContain('inline-password-stored');

        const redirect = await resolveShortLinkRedirect(
            makeRequest(`https://app.example/s/${result.link.code}`),
            result.link.code
        );
        expect(redirect.ok).toBe(true);
        if (redirect.ok) {
            expect(redirect.url).toContain('sdata=encrypted-payload');
            expect(redirect.url).toContain('#key=decrypt-key');
        }
    });

    it('rate-limits passphrase brute force with 429 even when User-Agent and X-Forwarded-For rotate (H3)', async () => {
        await enablePublicShortLinks({
            creationMode: 'passphrase',
            passphraseHash: 'scrypt:v1:salt:invalidhash'
        });

        for (let attempt = 0; attempt < 5; attempt += 1) {
            await expect(
                createPublicShortLink(
                    makeRequest('https://app.example/api/share/short-links', {
                        'user-agent': `attacker-ua-${attempt}`,
                        'x-forwarded-for': `198.51.100.${attempt + 1}`
                    }),
                    {
                        targetUrl: 'https://app.example/?prompt=hello',
                        creationPassphrase: `wrong-${attempt}`
                    }
                )
            ).rejects.toThrow();
        }

        await expect(
            createPublicShortLink(
                makeRequest('https://app.example/api/share/short-links', {
                    'user-agent': 'brand-new-ua',
                    'x-forwarded-for': '203.0.113.99'
                }),
                {
                    targetUrl: 'https://app.example/?prompt=hello',
                    creationPassphrase: 'wrong-final'
                }
            )
        ).rejects.toBeInstanceOf(ShortLinkRateLimitError);
    });

    it('rejects legacy plaintext plain: records on redirect instead of silently decoding (M2)', async () => {
        await enablePublicShortLinks();
        const db = await getServerDatabaseReady();
        await db.insert(shortLinks).values({
            id: 'legacy-plain-link',
            code: 'LegacyPlain1',
            targetUrl: `plain:${Buffer.from('https://app.example/?prompt=legacy', 'utf8').toString('base64url')}`,
            targetUrlHash: 'hash',
            targetSummaryJson: '{}',
            status: 'active',
            promoMode: 'inherit',
            createdByType: 'public'
        });

        await expect(
            resolveShortLinkRedirect(makeRequest('https://app.example/s/LegacyPlain1'), 'LegacyPlain1')
        ).rejects.toThrow(/未加密/u);
    });

    it('overrides promoProfileId when the short link is bound to a profile', async () => {
        await enablePublicShortLinks();
        const db = await getServerDatabaseReady();
        await db.insert(promoShareProfiles).values({
            id: 'profile-1',
            publicId: 'promo-public-1',
            name: 'Share profile',
            status: 'active'
        });
        const result = await createPublicShortLink(makeRequest(), {
            targetUrl: 'https://app.example/?prompt=hello&promoProfileId=old-profile',
            clientRequestId: 'promo-override'
        });
        await db
            .update(shortLinks)
            .set({ promoMode: 'override', promoProfileId: 'profile-1' })
            .where(eq(shortLinks.id, result.link.id));

        const redirect = await resolveShortLinkRedirect(
            makeRequest(`https://app.example/s/${result.link.code}`),
            result.link.code
        );
        expect(redirect.ok).toBe(true);
        if (redirect.ok) {
            expect(new URL(redirect.url).searchParams.get('promoProfileId')).toBe('promo-public-1');
        }
    });
});
