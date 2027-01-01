import { isUmamiBlockedPathname, normalizeHttpsAnalyticsUrl, resolveUmamiConfig } from '@/lib/umami-config';
import { describe, expect, it } from 'vitest';

describe('umami-config security helpers', () => {
    it('accepts valid https analytics URLs and extracts origin', () => {
        expect(normalizeHttpsAnalyticsUrl('https://analytics.example.com/script.js')).toEqual({
            url: 'https://analytics.example.com/script.js',
            origin: 'https://analytics.example.com'
        });
    });

    it('rejects non-https, malformed, or credential-bearing analytics URLs', () => {
        expect(normalizeHttpsAnalyticsUrl('http://analytics.example.com/script.js')).toBeNull();
        expect(normalizeHttpsAnalyticsUrl('javascript:alert(1)')).toBeNull();
        expect(normalizeHttpsAnalyticsUrl('https://user:pass@analytics.example.com/script.js')).toBeNull();
        expect(normalizeHttpsAnalyticsUrl('not-a-url')).toBeNull();
        expect(normalizeHttpsAnalyticsUrl('')).toBeNull();
    });

    it('requires both valid https scriptUrl and non-empty websiteId', () => {
        expect(resolveUmamiConfig('https://analytics.example.com/script.js', 'site-123')).toEqual({
            scriptUrl: 'https://analytics.example.com/script.js',
            scriptOrigin: 'https://analytics.example.com',
            websiteId: 'site-123'
        });
        expect(resolveUmamiConfig('http://analytics.example.com/script.js', 'site-123')).toBeNull();
        expect(resolveUmamiConfig('https://analytics.example.com/script.js', '   ')).toBeNull();
    });

    it('blocks analytics on /admin and /account routes while allowing public workbench routes', () => {
        expect(isUmamiBlockedPathname('/admin')).toBe(true);
        expect(isUmamiBlockedPathname('/admin/login')).toBe(true);
        expect(isUmamiBlockedPathname('/admin/users')).toBe(true);
        expect(isUmamiBlockedPathname('/account')).toBe(true);
        expect(isUmamiBlockedPathname('/account/login')).toBe(true);
        expect(isUmamiBlockedPathname('/ACCOUNT/security')).toBe(true);

        expect(isUmamiBlockedPathname('/')).toBe(false);
        expect(isUmamiBlockedPathname('/topics')).toBe(false);
        expect(isUmamiBlockedPathname('/administration')).toBe(false);
        expect(isUmamiBlockedPathname('/accounts-demo')).toBe(false);
    });
});
