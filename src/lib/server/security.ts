import { firstHeaderValue, isTrustProxyHeadersEnabled } from '@/lib/server/request-origin';
import crypto from 'node:crypto';

type RateLimitEntry = {
    count: number;
    resetAt: number;
};

export const MAX_RATE_LIMIT_BUCKETS = 10_000;

const rateLimitStore = new Map<string, RateLimitEntry>();

function pruneRateLimitStore(now: number, maxBuckets: number): void {
    if (rateLimitStore.size < maxBuckets) return;

    for (const [key, entry] of rateLimitStore.entries()) {
        if (entry.resetAt <= now) {
            rateLimitStore.delete(key);
        }
    }

    while (rateLimitStore.size >= maxBuckets) {
        const oldestKey = rateLimitStore.keys().next().value;
        if (oldestKey === undefined) break;
        rateLimitStore.delete(oldestKey);
    }
}

export function hashSha256Hex(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
}

export function constantTimeEqual(a: string, b: string): boolean {
    const aBuffer = Buffer.from(a);
    const bBuffer = Buffer.from(b);
    if (aBuffer.length !== bBuffer.length) return false;
    return crypto.timingSafeEqual(aBuffer, bBuffer);
}

export function randomToken(bytes = 24): string {
    return crypto.randomBytes(bytes).toString('base64url');
}

export function sanitizePlainText(value: string): string {
    return value.trim().replace(/\s+/g, ' ');
}

export function isValidAdminPassword(password: string): boolean {
    return password.trim().length >= 12;
}

export function getRateLimitClientIp(request: Request, env: NodeJS.ProcessEnv = process.env): string {
    if (!isTrustProxyHeadersEnabled(env)) {
        return 'direct';
    }

    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) {
        const hops = forwarded
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
        const configuredTrustHops = Number.parseInt(env.TRUST_PROXY_HOPS || '', 10);
        if (Number.isInteger(configuredTrustHops) && configuredTrustHops > 0 && hops.length >= configuredTrustHops) {
            return hops[hops.length - configuredTrustHops] || 'direct';
        }
        if (hops[0]) return hops[0];
    }

    return (
        firstHeaderValue(request.headers.get('x-real-ip')) ||
        firstHeaderValue(request.headers.get('cf-connecting-ip')) ||
        'direct'
    );
}

export function peekInMemoryRateLimit(key: string, limit: number): { ok: boolean; retryAfterMs?: number } {
    const now = Date.now();
    const current = rateLimitStore.get(key);
    if (!current || current.resetAt <= now) {
        if (current) rateLimitStore.delete(key);
        return { ok: true };
    }

    if (current.count >= limit) {
        return { ok: false, retryAfterMs: Math.max(1, current.resetAt - now) };
    }

    return { ok: true };
}

export function checkInMemoryRateLimit(
    key: string,
    limit: number,
    windowMs: number,
    maxBuckets = MAX_RATE_LIMIT_BUCKETS
): {
    ok: boolean;
    retryAfterMs?: number;
} {
    const now = Date.now();
    const current = rateLimitStore.get(key);
    if (!current || current.resetAt <= now) {
        if (current) rateLimitStore.delete(key);
        pruneRateLimitStore(now, maxBuckets);
        rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
        return { ok: true };
    }

    if (current.count >= limit) {
        return { ok: false, retryAfterMs: Math.max(1, current.resetAt - now) };
    }

    current.count += 1;
    return { ok: true };
}

export function deleteRateLimitBucket(key: string): void {
    rateLimitStore.delete(key);
}

export function getRateLimitStoreSize(): number {
    return rateLimitStore.size;
}

export function clearRateLimitStoreForTests(): void {
    rateLimitStore.clear();
}
