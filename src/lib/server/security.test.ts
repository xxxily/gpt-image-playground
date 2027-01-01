import {
    checkInMemoryRateLimit,
    clearRateLimitStoreForTests,
    getRateLimitClientIp,
    getRateLimitStoreSize,
    peekInMemoryRateLimit
} from '@/lib/server/security';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(() => {
    clearRateLimitStoreForTests();
});

describe('H3 rate-limit store bounds and client IP extraction', () => {
    it('caps rateLimitStore size under high-cardinality key floods', () => {
        const maxBuckets = 50;
        for (let i = 0; i < 200; i += 1) {
            expect(checkInMemoryRateLimit(`flood-key-${i}`, 5, 60_000, maxBuckets).ok).toBe(true);
            expect(getRateLimitStoreSize()).toBeLessThanOrEqual(maxBuckets);
        }
        expect(getRateLimitStoreSize()).toBe(maxBuckets);
    });

    it('peekInMemoryRateLimit reports lockout without incrementing counters', () => {
        for (let i = 0; i < 3; i += 1) {
            expect(checkInMemoryRateLimit('bucket-a', 3, 60_000).ok).toBe(true);
        }
        expect(peekInMemoryRateLimit('bucket-a', 3).ok).toBe(false);
        expect(peekInMemoryRateLimit('bucket-b', 3).ok).toBe(true);
    });

    it('ignores spoofed X-Forwarded-For headers unless TRUST_PROXY_HEADERS=true', () => {
        const spoofedRequest = new Request('https://app.example.test/api/admin/login', {
            headers: {
                'x-forwarded-for': '198.51.100.42, 203.0.113.9',
                'x-real-ip': '198.51.100.42'
            }
        });

        expect(getRateLimitClientIp(spoofedRequest, { NODE_ENV: 'production' })).toBe('direct');
        expect(
            getRateLimitClientIp(spoofedRequest, { NODE_ENV: 'production', TRUST_PROXY_HEADERS: 'true' })
        ).toBe('198.51.100.42');
        expect(
            getRateLimitClientIp(spoofedRequest, {
                NODE_ENV: 'production',
                TRUST_PROXY_HEADERS: 'true',
                TRUST_PROXY_HOPS: '1'
            })
        ).toBe('203.0.113.9');
    });
});
