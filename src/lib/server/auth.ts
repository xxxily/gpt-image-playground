import { recordAuditLog } from '@/lib/server/audit';
import { ensureServerSchema, getServerDatabase, getSqliteClient } from '@/lib/server/db';
import {
    getConfiguredSiteOrigins,
    getRequestPublicOrigin,
    isLoopbackOrigin,
    normalizeOrigin
} from '@/lib/server/request-origin';
import { authAccounts, authSessions, authUsers, serverSchema } from '@/lib/server/schema';
import {
    constantTimeEqual,
    getRateLimitClientIp,
    hashSha256Hex,
    isValidAdminPassword,
    randomToken,
    sanitizePlainText
} from '@/lib/server/security';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth } from 'better-auth';
import { hashPassword } from 'better-auth/crypto';
import { nextCookies } from 'better-auth/next-js';
import { and, count, eq, sql } from 'drizzle-orm';

const MIN_PRODUCTION_AUTH_SECRET_BYTES = 32;

type AdminUserRecord = {
    id: string;
    email: string;
    name: string;
    status?: string;
    role?: string;
    lastLoginAt?: Date | null;
};

type AdminAuth = {
    handler: (request: Request) => Promise<Response>;
    api: {
        getSession: (input: { headers: Headers }) => Promise<{ user?: AdminUserRecord | null } | null>;
    };
};

type AdminAuthBootstrapState = {
    hasOwner: boolean;
    ownerCount: number;
};

type AdminIdentity = {
    id: string;
    email: string;
    role: string;
    status: string;
    name: string;
};

const adminAuthSingleton = globalThis as typeof globalThis & {
    __adminAuthSingleton?: { cacheKey: string; auth: AdminAuth };
};

function getBetterAuthSecret(): string | undefined {
    const secret = process.env.BETTER_AUTH_SECRET?.trim();
    if (process.env.NODE_ENV === 'production') {
        if (!secret || Buffer.byteLength(secret, 'utf8') < MIN_PRODUCTION_AUTH_SECRET_BYTES) {
            throw new Error(
                `生产环境必须配置至少 ${MIN_PRODUCTION_AUTH_SECRET_BYTES} 字节的 BETTER_AUTH_SECRET。`
            );
        }
    }
    return secret || undefined;
}

function getConfiguredAuthFallbackOrigin(): string {
    return (
        normalizeOrigin(process.env.AUTH_BASE_URL) ||
        normalizeOrigin(process.env.NEXT_PUBLIC_SITE_URL) ||
        normalizeOrigin(process.env.NEXT_PUBLIC_APP_URL) ||
        getConfiguredSiteOrigins()[0] ||
        'http://localhost:3000'
    );
}

function getStaticTrustedAdminOrigins(baseOrigin: string): string[] {
    const configured = getConfiguredSiteOrigins();
    const origins = new Set<string>([baseOrigin, ...configured]);
    if (process.env.NODE_ENV !== 'production') {
        origins.add('http://localhost:3000');
        origins.add('http://127.0.0.1:3000');
    }
    return Array.from(origins);
}

function getBootstrapSecret(): string {
    return process.env.ADMIN_BOOTSTRAP_SECRET || '';
}

async function getAuthUserByEmail(email: string): Promise<AdminIdentity | null> {
    await ensureServerSchema();
    const db = getServerDatabase();
    const normalizedEmail = email.trim();
    const [user] = await db
        .select()
        .from(authUsers)
        .where(sql`LOWER(${authUsers.email}) = LOWER(${normalizedEmail})`)
        .limit(1);
    if (!user) return null;
    return {
        id: user.id,
        email: user.email,
        role: String(user.role || 'viewer'),
        status: String(user.status || 'active'),
        name: user.name
    };
}

async function getOwnerCount(): Promise<number> {
    await ensureServerSchema();
    const db = getServerDatabase();
    const rows = await db.select({ count: count() }).from(authUsers).where(eq(authUsers.role, 'owner'));
    return Number(rows[0]?.count || 0);
}

async function touchLoginAt(userId: string): Promise<void> {
    await ensureServerSchema();
    const db = getServerDatabase();
    await db.update(authUsers).set({ lastLoginAt: new Date() }).where(eq(authUsers.id, userId));
}

async function revokeUserSessions(userId: string): Promise<void> {
    await ensureServerSchema();
    const db = getServerDatabase();
    await db.delete(authSessions).where(eq(authSessions.userId, userId));
}

async function setAdminPassword(userId: string, password: string): Promise<void> {
    await ensureServerSchema();
    const db = getServerDatabase();
    const passwordHash = await hashPassword(password);
    await db
        .update(authAccounts)
        .set({ password: passwordHash, updatedAt: new Date() })
        .where(and(eq(authAccounts.userId, userId), eq(authAccounts.providerId, 'credential')));
}

function createAdminAuth(baseOrigin: string, trustedOrigins: string[], secret?: string): AdminAuth {
    return betterAuth({
        ...(secret ? { secret } : {}),
        baseURL: baseOrigin,
        trustedOrigins,
        advanced: {
            trustedProxyHeaders: false
        },
        database: drizzleAdapter(getServerDatabase(), { provider: 'sqlite', schema: serverSchema, usePlural: false }),
        plugins: [nextCookies()],
        emailAndPassword: {
            enabled: true,
            disableSignUp: true,
            minPasswordLength: 12
        },
        user: {
            additionalFields: {
                role: {
                    type: 'string',
                    defaultValue: 'viewer',
                    input: false
                },
                status: {
                    type: 'string',
                    defaultValue: 'active',
                    input: false
                },
                lastLoginAt: {
                    type: 'date',
                    input: false,
                    required: false
                }
            }
        },
        databaseHooks: {
            session: {
                create: {
                    after: async (session) => {
                        await touchLoginAt(session.userId);
                    }
                }
            }
        }
    });
}

function resolveAuthBaseOrigin(source?: Request | Headers): string {
    const configuredFallback = getConfiguredAuthFallbackOrigin();
    const configured = getConfiguredSiteOrigins();
    if (configured.length > 0) {
        if (source instanceof Request) {
            const candidate = getRequestPublicOrigin(source);
            if (configured.includes(candidate)) return candidate;
        }
        return configuredFallback;
    }

    if (source instanceof Request) {
        const requestOrigin = normalizeOrigin(source.url);
        if (requestOrigin && (process.env.NODE_ENV !== 'production' || isLoopbackOrigin(requestOrigin))) {
            return requestOrigin;
        }
    }
    return configuredFallback;
}

export async function getAdminAuth(source?: Request | Headers): Promise<AdminAuth> {
    await ensureServerSchema();
    const secret = getBetterAuthSecret();
    const baseOrigin = resolveAuthBaseOrigin(source);
    const trustedOrigins = getStaticTrustedAdminOrigins(baseOrigin);
    const cacheKey = `${baseOrigin}|${trustedOrigins.join(',')}|${secret ? hashSha256Hex(secret).slice(0, 16) : 'dev'}`;

    const cached = adminAuthSingleton.__adminAuthSingleton;
    if (cached && cached.cacheKey === cacheKey) {
        return cached.auth;
    }

    const auth = createAdminAuth(baseOrigin, trustedOrigins, secret);
    adminAuthSingleton.__adminAuthSingleton = { cacheKey, auth };
    return auth;
}

export function resetAdminAuthSingletonForTests(): void {
    delete adminAuthSingleton.__adminAuthSingleton;
}

function buildInternalAuthHeaders(sourceHeaders: Headers, baseOrigin: string, includeJsonContentType = false): Headers {
    const nextHeaders = new Headers();
    const cookie = sourceHeaders.get('cookie');
    if (cookie) nextHeaders.set('cookie', cookie);
    const userAgent = sourceHeaders.get('user-agent');
    if (userAgent) nextHeaders.set('user-agent', userAgent);
    if (includeJsonContentType) {
        nextHeaders.set('content-type', 'application/json');
    }
    nextHeaders.set('origin', baseOrigin);
    try {
        nextHeaders.set('host', new URL(baseOrigin).host);
    } catch {
        // Ignore invalid fallback origin.
    }
    return nextHeaders;
}

export async function getAdminSession(headers: Headers): Promise<AdminIdentity | null> {
    const auth = await getAdminAuth(headers);
    const baseOrigin = resolveAuthBaseOrigin(headers);
    const authHeaders = buildInternalAuthHeaders(headers, baseOrigin);
    const result = await auth.api.getSession({ headers: authHeaders });
    const user = result?.user;
    if (!user) return null;
    if (String(user.status || 'active') !== 'active') return null;
    return {
        id: user.id,
        email: user.email,
        role: String(user.role || 'viewer'),
        status: String(user.status || 'active'),
        name: user.name
    };
}

export async function requireAdminSession(headers: Headers): Promise<AdminIdentity> {
    const session = await getAdminSession(headers);
    if (!session) {
        throw new Error('ADMIN_SESSION_REQUIRED');
    }
    return session;
}

export async function getAdminBootstrapState(): Promise<AdminAuthBootstrapState> {
    const ownerCount = await getOwnerCount();
    return { hasOwner: ownerCount > 0, ownerCount };
}

export async function validateAdminBootstrapSecret(secret: string): Promise<boolean> {
    const configuredSecret = getBootstrapSecret();
    if (!configuredSecret) return false;
    return constantTimeEqual(hashSha256Hex(secret), hashSha256Hex(configuredSecret));
}

export async function bootstrapAdminOwner(input: {
    email: string;
    name: string;
    password: string;
    request: Request;
}): Promise<Response> {
    if (!isValidAdminPassword(input.password)) {
        return Response.json({ error: '管理员密码至少需要 12 位。' }, { status: 400 });
    }
    const email = input.email.trim().toLowerCase();
    const name = sanitizePlainText(input.name);
    if (!email || !name) {
        return Response.json({ error: '邮箱与名称不能为空。' }, { status: 400 });
    }

    await ensureServerSchema();
    const passwordHash = await hashPassword(input.password);
    const client = getSqliteClient();
    const userId = randomToken(16);
    const accountId = randomToken(16);
    const now = Date.now();

    const createOwnerTx = client.transaction((): { ok: true } | { ok: false; status: number; error: string } => {
        const ownerRow = client
            .prepare(`SELECT COUNT(*) AS count FROM "user" WHERE "role" = 'owner';`)
            .get() as { count: number };
        if (Number(ownerRow?.count || 0) > 0) {
            return { ok: false, status: 409, error: '超级管理员已初始化，不能重复创建。' };
        }

        const existingEmail = client
            .prepare(`SELECT "id" FROM "user" WHERE LOWER("email") = LOWER(?) LIMIT 1;`)
            .get(email) as { id: string } | undefined;
        if (existingEmail) {
            return { ok: false, status: 409, error: '该邮箱账号已存在。' };
        }

        client
            .prepare(
                `INSERT INTO "user"
                 ("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "role", "status", "lastLoginAt")
                 VALUES (?, ?, ?, 1, ?, ?, 'owner', 'active', ?);`
            )
            .run(userId, name, email, now, now, now);
        client
            .prepare(
                `INSERT INTO "account"
                 ("id", "accountId", "providerId", "userId", "password", "createdAt", "updatedAt")
                 VALUES (?, ?, 'credential', ?, ?, ?, ?);`
            )
            .run(accountId, userId, userId, passwordHash, now, now);
        return { ok: true };
    });

    const outcome = createOwnerTx.immediate();
    if (!outcome.ok) {
        return Response.json({ error: outcome.error }, { status: outcome.status });
    }

    await recordAuditLog({
        actorUserId: userId,
        actorType: 'user',
        action: 'bootstrap_owner_create',
        targetType: 'user',
        targetId: userId,
        ip: getRateLimitClientIp(input.request),
        userAgent: input.request.headers.get('user-agent'),
        metadata: { email: sanitizePlainText(email) }
    });

    const auth = await getAdminAuth(input.request);
    const baseOrigin = resolveAuthBaseOrigin(input.request);
    const signInRequest = new Request(new URL('/api/auth/sign-in/email', baseOrigin), {
        method: 'POST',
        headers: buildInternalAuthHeaders(input.request.headers, baseOrigin, true),
        body: JSON.stringify({
            email,
            password: input.password,
            rememberMe: true
        })
    });
    return auth.handler(signInRequest);
}

export async function resetAdminPassword(input: {
    email: string;
    name?: string;
    password: string;
    request: Request;
}): Promise<Response> {
    const user = await getAuthUserByEmail(input.email);
    if (!user || user.role !== 'owner') {
        return Response.json({ error: '未找到可重置的 owner 账号。' }, { status: 404 });
    }
    if (!isValidAdminPassword(input.password)) {
        return Response.json({ error: '管理员密码至少需要 12 位。' }, { status: 400 });
    }

    await setAdminPassword(user.id, input.password);
    await revokeUserSessions(user.id);
    await ensureServerSchema();
    const db = getServerDatabase();
    await db
        .update(authUsers)
        .set({
            name: sanitizePlainText(input.name || user.name),
            status: 'active',
            lastLoginAt: new Date()
        })
        .where(eq(authUsers.id, user.id));
    await recordAuditLog({
        actorUserId: user.id,
        actorType: 'user',
        action: 'bootstrap_owner_reset_password',
        targetType: 'user',
        targetId: user.id,
        ip: getRateLimitClientIp(input.request),
        userAgent: input.request.headers.get('user-agent'),
        metadata: { email: sanitizePlainText(input.email) }
    });
    return Response.json({ ok: true });
}

export async function loginAdmin(input: {
    email: string;
    password: string;
    request: Request;
}): Promise<Response> {
    const user = await getAuthUserByEmail(input.email);
    if (!user) {
        return Response.json({ error: '账号或密码不正确。' }, { status: 401 });
    }
    if (user.status !== 'active') {
        return Response.json({ error: '管理员账号已被禁用。' }, { status: 403 });
    }

    const auth = await getAdminAuth(input.request);
    const baseOrigin = resolveAuthBaseOrigin(input.request);
    const request = new Request(new URL('/api/auth/sign-in/email', baseOrigin), {
        method: 'POST',
        headers: buildInternalAuthHeaders(input.request.headers, baseOrigin, true),
        body: JSON.stringify({
            email: user.email,
            password: input.password,
            rememberMe: true
        })
    });
    const response = await auth.handler(request);
    const payload = await response.clone().json().catch(() => null);
    if (response.ok && payload?.user?.id) {
        await touchLoginAt(payload.user.id);
        await recordAuditLog({
            actorUserId: payload.user.id,
            actorType: 'user',
            action: 'admin_login',
            targetType: 'user',
            targetId: payload.user.id,
            ip: getRateLimitClientIp(input.request),
            userAgent: input.request.headers.get('user-agent'),
            metadata: { email: sanitizePlainText(user.email) }
        });
    }
    return response;
}

export async function logoutAdmin(request: Request): Promise<Response> {
    const auth = await getAdminAuth(request);
    const baseOrigin = resolveAuthBaseOrigin(request);
    const logoutRequest = new Request(new URL('/api/auth/sign-out', baseOrigin), {
        method: 'POST',
        headers: buildInternalAuthHeaders(request.headers, baseOrigin)
    });
    return auth.handler(logoutRequest);
}

export async function getOwnerUserCount(): Promise<number> {
    return getOwnerCount();
}
