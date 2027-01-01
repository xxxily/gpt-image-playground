import { afterEach, describe, expect, it, vi } from 'vitest';

const ORIGINAL_ENV = {
    DESKTOP_BUILD: process.env.DESKTOP_BUILD,
    NODE_ENV: process.env.NODE_ENV,
    UMAMI_SCRIPT_URL: process.env.UMAMI_SCRIPT_URL,
    UMAMI_WEBSITE_ID: process.env.UMAMI_WEBSITE_ID
};

function restoreEnv() {
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            (process.env as Record<string, string>)[key] = value;
        }
    }
}

describe('next.config.ts security headers', () => {
    afterEach(() => {
        restoreEnv();
        vi.resetModules();
    });

    it('emits common security headers and isolates Umami from /admin and /account CSP', async () => {
        delete process.env.DESKTOP_BUILD;
        (process.env as Record<string, string>).NODE_ENV = 'production';
        process.env.UMAMI_SCRIPT_URL = 'https://analytics.example.com/script.js';
        process.env.UMAMI_WEBSITE_ID = 'site-id-1';

        vi.resetModules();
        const { default: nextConfig } = await import('../../next.config');
        expect(typeof nextConfig.headers).toBe('function');

        const rules = await nextConfig.headers!();
        const commonRule = rules.find((rule) => rule.source === '/:path*');
        const publicCspRule = rules.find((rule) => rule.source.includes('?!admin'));
        const adminCspRule = rules.find((rule) => rule.source === '/admin/:path*');
        const accountCspRule = rules.find((rule) => rule.source === '/account/:path*');

        expect(commonRule?.headers).toEqual(
            expect.arrayContaining([
                { key: 'X-Content-Type-Options', value: 'nosniff' },
                { key: 'X-Frame-Options', value: 'DENY' },
                { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
            ])
        );

        const publicCsp = publicCspRule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
        const adminCsp = adminCspRule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';
        const accountCsp = accountCspRule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';

        expect(publicCsp).toContain('https://analytics.example.com');
        expect(publicCsp).toContain("frame-ancestors 'none'");
        expect(publicCsp).not.toContain("'unsafe-eval'");

        expect(adminCsp).not.toContain('https://analytics.example.com');
        expect(adminCsp).toContain("frame-src 'none'");
        expect(adminCsp).toContain("connect-src 'self'");
        expect(adminCsp).toContain("frame-ancestors 'none'");

        expect(accountCsp).not.toContain('https://analytics.example.com');
        expect(accountCsp).toContain('https://challenges.cloudflare.com');
        expect(accountCsp).toContain("frame-ancestors 'none'");
    });

    it('ignores non-https UMAMI_SCRIPT_URL in CSP', async () => {
        delete process.env.DESKTOP_BUILD;
        process.env.UMAMI_SCRIPT_URL = 'http://insecure.example.com/script.js';
        process.env.UMAMI_WEBSITE_ID = 'site-id-1';

        vi.resetModules();
        const { default: nextConfig } = await import('../../next.config');
        const rules = await nextConfig.headers!();
        const publicCspRule = rules.find((rule) => rule.source.includes('?!admin'));
        const publicCsp = publicCspRule?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? '';

        expect(publicCsp).not.toContain('insecure.example.com');
    });

    it('omits headers() during desktop static export builds', async () => {
        process.env.DESKTOP_BUILD = '1';

        vi.resetModules();
        const { default: nextConfig } = await import('../../next.config');
        expect(nextConfig.output).toBe('export');
        expect(nextConfig.headers).toBeUndefined();
    });
});
