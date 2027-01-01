import { deriveDomainKey } from '@/lib/server/crypto-keys';
import { randomToken } from '@/lib/server/security';
import crypto from 'node:crypto';

export type TaskServiceAuthRole = 'runtime' | 'admin' | 'owner';

const TASK_SERVICE_TOKEN_PREFIX = 'tsv1';
const MANAGED_TASK_ACCESS_TOKEN_PREFIX = 'mta1';
const DEFAULT_SERVICE_TOKEN_TTL_SECONDS = 120;
const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 24 * 60 * 60;

export function isManagedTasksEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
    const normalized = env.MANAGED_TASKS_ENABLED?.trim().toLowerCase();
    return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

export function signTaskServiceBearerToken(
    role: TaskServiceAuthRole,
    secret: string,
    options: { ttlSeconds?: number; issuedAtSeconds?: number } = {}
): string {
    const trimmedSecret = secret.trim();
    if (!trimmedSecret) {
        throw new Error('Cannot sign task service bearer token with an empty secret.');
    }
    const iat = Math.floor(options.issuedAtSeconds ?? Date.now() / 1000);
    const ttl = Math.max(1, Math.min(3600, Math.floor(options.ttlSeconds ?? DEFAULT_SERVICE_TOKEN_TTL_SECONDS)));
    const payload = {
        role,
        iat,
        exp: iat + ttl,
        jti: randomToken(12)
    };
    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signingInput = `${TASK_SERVICE_TOKEN_PREFIX}.${encodedPayload}`;
    const signature = crypto.createHmac('sha256', trimmedSecret).update(signingInput, 'utf8').digest('base64url');
    return `${signingInput}.${signature}`;
}

export function resolveTaskServiceAuthorizationHeader(
    role: TaskServiceAuthRole,
    storedServiceToken: string | null,
    env: NodeJS.ProcessEnv = process.env
): string | null {
    const hmacSecret = env.TASK_SERVICE_AUTH_SECRET?.trim();
    if (hmacSecret) {
        return `Bearer ${signTaskServiceBearerToken(role, hmacSecret)}`;
    }

    const envTokenByRole: Record<TaskServiceAuthRole, string | undefined> = {
        runtime: env.TASK_SERVICE_AUTH_TOKEN?.trim(),
        admin: env.TASK_SERVICE_ADMIN_TOKEN?.trim(),
        owner: env.TASK_SERVICE_OWNER_TOKEN?.trim() || env.TASK_SERVICE_ADMIN_TOKEN?.trim()
    };
    const roleEnvToken = envTokenByRole[role];
    if (roleEnvToken) {
        return `Bearer ${roleEnvToken}`;
    }

    const fallbackToken = storedServiceToken?.trim();
    if (fallbackToken) {
        return `Bearer ${fallbackToken}`;
    }

    return null;
}

type ManagedTaskAccessClaims = {
    sid: string;
    tid: string;
    aid?: string;
    iat: number;
    exp: number;
};

export function signManagedTaskAccessToken(
    input: {
        taskServiceId: string;
        managedTaskId: string;
        appInstanceId?: string;
        ttlSeconds?: number;
    },
    env: NodeJS.ProcessEnv = process.env
): string {
    const key = deriveDomainKey('managed-task-execution', 'task-access-token', env);
    const iat = Math.floor(Date.now() / 1000);
    const ttl = Math.max(60, Math.min(7 * 24 * 3600, Math.floor(input.ttlSeconds ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS)));
    const claims: ManagedTaskAccessClaims = {
        sid: input.taskServiceId,
        tid: input.managedTaskId,
        ...(input.appInstanceId ? { aid: input.appInstanceId } : {}),
        iat,
        exp: iat + ttl
    };
    const encodedPayload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signingInput = `${MANAGED_TASK_ACCESS_TOKEN_PREFIX}.${encodedPayload}`;
    const signature = crypto.createHmac('sha256', key).update(signingInput, 'utf8').digest('base64url');
    return `${signingInput}.${signature}`;
}

export function verifyManagedTaskAccessToken(
    token: string | null | undefined,
    expected: { taskServiceId: string; managedTaskId: string },
    env: NodeJS.ProcessEnv = process.env
): boolean {
    if (!token || typeof token !== 'string') return false;
    const parts = token.trim().split('.');
    if (parts.length !== 3) return false;
    const [prefix, encodedPayload, encodedSignature] = parts;
    if (prefix !== MANAGED_TASK_ACCESS_TOKEN_PREFIX || !encodedPayload || !encodedSignature) return false;

    let key: Buffer;
    try {
        key = deriveDomainKey('managed-task-execution', 'task-access-token', env);
    } catch {
        return false;
    }

    let providedSig: Buffer;
    try {
        providedSig = Buffer.from(encodedSignature, 'base64url');
    } catch {
        return false;
    }
    const expectedSig = crypto.createHmac('sha256', key).update(`${prefix}.${encodedPayload}`, 'utf8').digest();
    if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
        return false;
    }
    if (providedSig.toString('base64url') !== encodedSignature) {
        return false;
    }

    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    } catch {
        return false;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const claims = parsed as Partial<ManagedTaskAccessClaims>;
    if (claims.sid !== expected.taskServiceId || claims.tid !== expected.managedTaskId) return false;
    if (typeof claims.iat !== 'number' || typeof claims.exp !== 'number') return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.exp <= nowSec || claims.iat > nowSec + 60) return false;
    return true;
}
