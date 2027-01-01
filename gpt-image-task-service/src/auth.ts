import type { ManagedTaskError, ManagedTaskErrorCode } from './types.js';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { IncomingMessage } from 'node:http';

export type TaskServiceAuthRole = 'runtime' | 'admin' | 'owner';

export type TaskServiceAuthPrincipal = {
    role: TaskServiceAuthRole;
    method: 'static-bearer' | 'hmac-bearer';
    tokenId?: string;
};

export type TaskServiceAuthOptions = {
    runtimeToken?: string;
    adminToken?: string;
    ownerToken?: string;
    hmacSecret?: string;
    /**
     * Allows creating a server without configured credentials ONLY in strict fail-closed mode,
     * where every protected route returns 503 service_unavailable.
     * In non-test environments, omitting credentials throws on startup by default.
     */
    allowUnconfiguredFailClosed?: boolean;
    maxSignedTokenTtlSeconds?: number;
    clockSkewSeconds?: number;
    now?: () => number;
};

export type ResolvedTaskServiceAuthConfig = {
    runtimeToken?: string;
    adminToken?: string;
    ownerToken?: string;
    hmacSecret?: string;
    hasAnyAuth: boolean;
    maxSignedTokenTtlSeconds: number;
    clockSkewSeconds: number;
    now: () => number;
};

type SignedTokenPayload = {
    role: TaskServiceAuthRole;
    iat: number;
    exp: number;
    jti?: string;
};

const TOKEN_PREFIX = 'tsv1';
const MIN_STATIC_TOKEN_BYTES = 16;
const MIN_HMAC_SECRET_BYTES = 32;
const DEFAULT_MAX_SIGNED_TTL_SECONDS = 3600;
const DEFAULT_CLOCK_SKEW_SECONDS = 60;
const VALID_ROLES = new Set<TaskServiceAuthRole>(['runtime', 'admin', 'owner']);

// Ephemeral per-process key used to normalize arbitrary-length token strings into fixed 32-byte
// digests before crypto.timingSafeEqual, preventing length-based early returns.
const TIMING_SAFE_HMAC_KEY = randomBytes(32);

export function timingSafeStringEqual(provided: string, expected: string): boolean {
    if (!provided || !expected) return false;
    const left = createHmac('sha256', TIMING_SAFE_HMAC_KEY).update(provided, 'utf8').digest();
    const right = createHmac('sha256', TIMING_SAFE_HMAC_KEY).update(expected, 'utf8').digest();
    return timingSafeEqual(left, right);
}

export function signTaskServiceToken(
    secret: string,
    claims: {
        role: TaskServiceAuthRole;
        expiresInSeconds?: number;
        issuedAtSeconds?: number;
        tokenId?: string;
    }
): string {
    const trimmedSecret = secret.trim();
    if (!trimmedSecret) {
        throw new Error('Cannot sign task service token with an empty secret.');
    }
    if (!VALID_ROLES.has(claims.role)) {
        throw new Error(`Unsupported task service role: ${String(claims.role)}`);
    }
    const iat = Math.floor(claims.issuedAtSeconds ?? Date.now() / 1000);
    const ttl = Math.max(1, Math.floor(claims.expiresInSeconds ?? 300));
    const payload: SignedTokenPayload = {
        role: claims.role,
        iat,
        exp: iat + ttl,
        ...(claims.tokenId ? { jti: claims.tokenId } : {})
    };
    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signingInput = `${TOKEN_PREFIX}.${encodedPayload}`;
    const signature = createHmac('sha256', trimmedSecret).update(signingInput, 'utf8').digest('base64url');
    return `${signingInput}.${signature}`;
}

export function resolveTaskServiceAuthConfig(
    options: TaskServiceAuthOptions = {},
    env: NodeJS.ProcessEnv = process.env
): ResolvedTaskServiceAuthConfig {
    const runtimeToken = normalizeSecret(
        options.runtimeToken !== undefined ? options.runtimeToken : env.TASK_SERVICE_AUTH_TOKEN
    );
    const adminToken = normalizeSecret(
        options.adminToken !== undefined ? options.adminToken : env.TASK_SERVICE_ADMIN_TOKEN
    );
    const ownerToken = normalizeSecret(
        options.ownerToken !== undefined ? options.ownerToken : env.TASK_SERVICE_OWNER_TOKEN
    );
    const hmacSecret = normalizeSecret(
        options.hmacSecret !== undefined ? options.hmacSecret : env.TASK_SERVICE_AUTH_SECRET
    );

    assertDistinctSecrets([
        ['TASK_SERVICE_AUTH_TOKEN', runtimeToken],
        ['TASK_SERVICE_ADMIN_TOKEN', adminToken],
        ['TASK_SERVICE_OWNER_TOKEN', ownerToken],
        ['TASK_SERVICE_AUTH_SECRET', hmacSecret]
    ]);

    const isTestEnv = (env.NODE_ENV ?? '').trim().toLowerCase() === 'test';
    const allowUnconfigured = Boolean(options.allowUnconfiguredFailClosed);
    const enforceStrictPolicy = !isTestEnv && !allowUnconfigured;

    if (enforceStrictPolicy) {
        if (hmacSecret && Buffer.byteLength(hmacSecret, 'utf8') < MIN_HMAC_SECRET_BYTES) {
            throw new Error(
                `TASK_SERVICE_AUTH_SECRET must be at least ${MIN_HMAC_SECRET_BYTES} bytes in non-test environments.`
            );
        }
        for (const [name, value] of [
            ['TASK_SERVICE_AUTH_TOKEN', runtimeToken],
            ['TASK_SERVICE_ADMIN_TOKEN', adminToken],
            ['TASK_SERVICE_OWNER_TOKEN', ownerToken]
        ] as const) {
            if (value && Buffer.byteLength(value, 'utf8') < MIN_STATIC_TOKEN_BYTES) {
                throw new Error(`${name} must be at least ${MIN_STATIC_TOKEN_BYTES} bytes in non-test environments.`);
            }
        }
        const hasFullAuth = Boolean(hmacSecret || (runtimeToken && adminToken));
        if (!hasFullAuth) {
            throw new Error(
                'Task service authentication is not configured. Provide TASK_SERVICE_AUTH_SECRET (>=32 bytes) or both TASK_SERVICE_AUTH_TOKEN and TASK_SERVICE_ADMIN_TOKEN.'
            );
        }
    }

    const hasAnyAuth = Boolean(runtimeToken || adminToken || ownerToken || hmacSecret);
    return {
        runtimeToken,
        adminToken,
        ownerToken,
        hmacSecret,
        hasAnyAuth,
        maxSignedTokenTtlSeconds: Math.max(
            60,
            Math.trunc(options.maxSignedTokenTtlSeconds ?? DEFAULT_MAX_SIGNED_TTL_SECONDS)
        ),
        clockSkewSeconds: Math.max(0, Math.trunc(options.clockSkewSeconds ?? DEFAULT_CLOCK_SKEW_SECONDS)),
        now: options.now ?? (() => Date.now())
    };
}

export function authenticateRequest(
    request: IncomingMessage,
    config: ResolvedTaskServiceAuthConfig
): TaskServiceAuthPrincipal {
    if (!config.hasAnyAuth) {
        throw authError('service_unavailable', 'Task service authentication is not configured.');
    }

    const token = extractBearerToken(request);
    if (!token) {
        throw authError('unauthorized', 'Bearer authentication token is required.');
    }

    if (token.startsWith(`${TOKEN_PREFIX}.`)) {
        const signed = verifySignedToken(token, config);
        if (!signed) {
            throw authError('unauthorized', 'Invalid or expired authentication token.');
        }
        return signed;
    }

    const matchedOwner = config.ownerToken ? timingSafeStringEqual(token, config.ownerToken) : false;
    const matchedAdmin = config.adminToken ? timingSafeStringEqual(token, config.adminToken) : false;
    const matchedRuntime = config.runtimeToken ? timingSafeStringEqual(token, config.runtimeToken) : false;

    if (matchedOwner) return { role: 'owner', method: 'static-bearer' };
    if (matchedAdmin) return { role: 'admin', method: 'static-bearer' };
    if (matchedRuntime) return { role: 'runtime', method: 'static-bearer' };

    throw authError('unauthorized', 'Invalid authentication token.');
}

export function requireRole(
    principal: TaskServiceAuthPrincipal,
    allowedRoles: readonly TaskServiceAuthRole[],
    message: string
): void {
    if (!allowedRoles.includes(principal.role)) {
        throw authError('forbidden', message);
    }
}

function authError(code: ManagedTaskErrorCode, message: string): ManagedTaskError {
    return { code, message, retryable: false };
}

function extractBearerToken(request: IncomingMessage): string | null {
    const rawHeader = request.headers.authorization;
    const value = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    if (typeof value !== 'string') return null;
    const match = value.match(/^Bearer\s+(\S+)$/i);
    return match?.[1] ?? null;
}

function verifySignedToken(token: string, config: ResolvedTaskServiceAuthConfig): TaskServiceAuthPrincipal | null {
    if (!config.hmacSecret) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [prefix, encodedPayload, encodedSignature] = parts;
    if (prefix !== TOKEN_PREFIX || !encodedPayload || !encodedSignature) return null;

    let providedSig: Buffer;
    try {
        providedSig = Buffer.from(encodedSignature, 'base64url');
    } catch {
        return null;
    }
    const expectedSig = createHmac('sha256', config.hmacSecret)
        .update(`${prefix}.${encodedPayload}`, 'utf8')
        .digest();
    if (providedSig.length !== expectedSig.length || !timingSafeEqual(providedSig, expectedSig)) {
        return null;
    }
    // Reject non-canonical base64url encodings of the same bytes.
    if (providedSig.toString('base64url') !== encodedSignature) {
        return null;
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const payload = parsed as Partial<SignedTokenPayload>;

    if (typeof payload.role !== 'string' || !VALID_ROLES.has(payload.role as TaskServiceAuthRole)) {
        return null;
    }
    if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || !Number.isInteger(payload.iat)) {
        return null;
    }
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || !Number.isInteger(payload.exp)) {
        return null;
    }
    if (payload.jti !== undefined && (typeof payload.jti !== 'string' || payload.jti.length > 128)) {
        return null;
    }

    const nowSec = Math.floor(config.now() / 1000);
    if (payload.exp <= nowSec - config.clockSkewSeconds) return null;
    if (payload.iat > nowSec + config.clockSkewSeconds) return null;
    if (payload.exp <= payload.iat) return null;
    if (payload.exp - payload.iat > config.maxSignedTokenTtlSeconds) return null;

    return {
        role: payload.role as TaskServiceAuthRole,
        method: 'hmac-bearer',
        ...(payload.jti ? { tokenId: payload.jti } : {})
    };
}

function normalizeSecret(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}

function assertDistinctSecrets(entries: ReadonlyArray<readonly [string, string | undefined]>): void {
    for (let i = 0; i < entries.length; i += 1) {
        const [nameA, valueA] = entries[i];
        if (!valueA) continue;
        for (let j = i + 1; j < entries.length; j += 1) {
            const [nameB, valueB] = entries[j];
            if (!valueB) continue;
            if (timingSafeStringEqual(valueA, valueB)) {
                throw new Error(`${nameA} and ${nameB} must not share the same secret value.`);
            }
        }
    }
}
