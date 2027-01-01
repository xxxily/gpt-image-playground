import type { NewApiAuthMaterial } from '@/lib/new-api-account';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import { getActiveAccountIntegration, type ActiveAccountIntegration } from '@/lib/server/account-integrations';
import { encryptAccountSecret } from '@/lib/server/account-secret';
import { getServerDatabaseReady } from '@/lib/server/db';
import { getNewApiSelf, logoutNewApi, refreshNewApiSession } from '@/lib/server/new-api-adapter';
import { accountSessions, accountShadowUsers, type AccountSessionRuntime } from '@/lib/server/schema';
import { hashSha256Hex, randomToken, sanitizePlainText } from '@/lib/server/security';
import { and, desc, eq, ne } from 'drizzle-orm';
import {
    appExpiry,
    buildSessionHandle,
    normalizeTimestampMs,
    readAccountSessionToken,
    requestIp,
    requestUserAgent,
    timestampMs,
    upstreamAuthFromSession,
    userFromShadow
} from './cookies-and-helpers';
import {
    findShadowUser,
    provisionDefaultTokenForSession,
    updateShadowFromUser,
    upsertShadowUser
} from './shadow-and-tokens';
import {
    REFRESH_LEEWAY_MS,
    USER_SYNC_INTERVAL_MS,
    type AccountLoginAuthenticated,
    type AccountSessionContext,
    type AccountSessionRecord,
    type AccountSessionRefreshResult,
    type AccountSessionSummary
} from './types';

const refreshPromises = new Map<string, Promise<AccountSessionRefreshResult>>();

function refreshNeeded(session: AccountSessionRecord, now = Date.now()): boolean {
    const accessExpiry = timestampMs(session.accessTokenExpiresAt);
    const upstreamExpiry = timestampMs(session.upstreamSessionExpiresAt);
    return Boolean(
        (accessExpiry && accessExpiry <= now + REFRESH_LEEWAY_MS) ||
            (!accessExpiry && upstreamExpiry && upstreamExpiry <= now + REFRESH_LEEWAY_MS)
    );
}

async function refreshAccountSessionInternal(
    context: AccountSessionContext,
    rotateToken: boolean
): Promise<AccountSessionRefreshResult> {
    const existing = refreshPromises.get(context.session.id);
    if (existing) return existing;
    const promise = (async () => {
        try {
            const material = await refreshNewApiSession(context.integration.connection, context.upstreamAuth);
            if (material.user.id !== context.shadowUser.upstreamUserId) {
                throw new AccountGatewayError('刷新后的用户身份不匹配。', 401, 'authentication_required', false);
            }
            const db = await getServerDatabaseReady();
            const now = Date.now();
            const nextToken = rotateToken ? randomToken(32) : context.rawSessionToken;
            const upstreamSessionExpiry = normalizeTimestampMs(material.session?.expiresAt);
            const currentExpiry = timestampMs(context.session.expiresAt) || now;
            const expiresAt = Math.max(currentExpiry, appExpiry(upstreamSessionExpiry, now));
            await db
                .update(accountSessions)
                .set({
                    sessionTokenHash: hashSha256Hex(nextToken),
                    upstreamSessionId: material.session?.sid || context.session.upstreamSessionId,
                    accessTokenCiphertext: material.accessToken
                        ? encryptAccountSecret(material.accessToken, `session-access:${context.session.id}`)
                        : null,
                    accessTokenExpiresAt: material.accessExpiresAt
                        ? new Date(normalizeTimestampMs(material.accessExpiresAt) || now)
                        : null,
                    upstreamCookieCiphertext: material.upstreamCookie
                        ? encryptAccountSecret(material.upstreamCookie, `session-cookie:${context.session.id}`)
                        : context.session.upstreamCookieCiphertext,
                    upstreamSessionExpiresAt: upstreamSessionExpiry ? new Date(upstreamSessionExpiry) : null,
                    lastUsedAt: new Date(now),
                    updatedAt: new Date(now),
                    expiresAt: new Date(expiresAt)
                })
                .where(eq(accountSessions.id, context.session.id));
            const shadow = await updateShadowFromUser(context.shadowUser, material.user);
            const refreshedContext: AccountSessionContext = {
                ...context,
                session: {
                    ...context.session,
                    sessionTokenHash: hashSha256Hex(nextToken),
                    upstreamSessionId: material.session?.sid || context.session.upstreamSessionId,
                    accessTokenExpiresAt: material.accessExpiresAt
                        ? new Date(normalizeTimestampMs(material.accessExpiresAt) || now)
                        : null,
                    upstreamSessionExpiresAt: upstreamSessionExpiry ? new Date(upstreamSessionExpiry) : null,
                    lastUsedAt: new Date(now),
                    updatedAt: new Date(now),
                    expiresAt: new Date(expiresAt)
                },
                shadowUser: shadow,
                user: userFromShadow(shadow),
                upstreamAuth: {
                    accessToken: material.accessToken,
                    upstreamCookie: material.upstreamCookie || context.upstreamAuth.upstreamCookie,
                    upstreamSessionId: material.session?.sid || context.upstreamAuth.upstreamSessionId
                },
                rawSessionToken: nextToken
            };
            return { token: nextToken, context: refreshedContext };
        } catch (error) {
            const mapped = toAccountGatewayError(error);
            if (mapped.code === 'authentication_required') {
                const db = await getServerDatabaseReady();
                await db
                    .update(accountSessions)
                    .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
                    .where(eq(accountSessions.id, context.session.id));
            }
            throw mapped;
        } finally {
            refreshPromises.delete(context.session.id);
        }
    })();
    refreshPromises.set(context.session.id, promise);
    return promise;
}

async function resolveSessionByToken(
    token: string,
    options: { refresh: boolean; syncUser: boolean }
): Promise<AccountSessionContext> {
    const tokenHash = hashSha256Hex(token);
    const db = await getServerDatabaseReady();
    const [session] = await db
        .select()
        .from(accountSessions)
        .where(eq(accountSessions.sessionTokenHash, tokenHash))
        .limit(1);
    if (!session) throw new AccountGatewayError('需要登录账户。', 401, 'authentication_required', false);
    const now = Date.now();
    if (session.status !== 'active' || timestampMs(session.expiresAt)! <= now) {
        if (session.status === 'active') {
            await db
                .update(accountSessions)
                .set({ status: 'expired', updatedAt: new Date(), revokedAt: new Date() })
                .where(eq(accountSessions.id, session.id));
        }
        throw new AccountGatewayError('账户会话已过期，请重新登录。', 401, 'authentication_required', false);
    }

    const active = await getActiveAccountIntegration();
    if (
        !active ||
        active.record.id !== session.integrationId ||
        active.record.integrationEpoch !== session.integrationEpoch
    ) {
        await db
            .update(accountSessions)
            .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
            .where(eq(accountSessions.id, session.id));
        throw new AccountGatewayError('账户服务已切换，请重新登录。', 401, 'authentication_required', false);
    }

    const [shadow] = await db
        .select()
        .from(accountShadowUsers)
        .where(eq(accountShadowUsers.id, session.shadowUserId))
        .limit(1);
    if (
        !shadow ||
        shadow.integrationId !== active.record.id ||
        shadow.integrationEpoch !== active.record.integrationEpoch
    ) {
        throw new AccountGatewayError('账户映射已失效，请重新登录。', 401, 'authentication_required', false);
    }

    const upstreamAuth = upstreamAuthFromSession(session);
    if (options.refresh && refreshNeeded(session)) {
        const refreshed = await refreshAccountSessionInternal(
            {
                session,
                shadowUser: shadow,
                user: userFromShadow(shadow),
                integration: active,
                upstreamAuth,
                rawSessionToken: token
            },
            false
        );
        return refreshed.context;
    }

    let currentShadow = shadow;
    if (
        options.syncUser &&
        (!shadow.lastSyncedAt || timestampMs(shadow.lastSyncedAt)! <= now - USER_SYNC_INTERVAL_MS)
    ) {
        try {
            const upstreamUser = await getNewApiSelf(active.connection, upstreamAuth);
            if (upstreamUser.id !== shadow.upstreamUserId) {
                throw new AccountGatewayError('上游用户身份不匹配。', 401, 'authentication_required', false);
            }
            currentShadow = await updateShadowFromUser(shadow, upstreamUser);
        } catch (error) {
            const mapped = toAccountGatewayError(error);
            if (mapped.code === 'authentication_required') throw mapped;
            // A stale read must not make the account page unusable during a transient upstream outage.
        }
    }

    if (!session.lastUsedAt || timestampMs(session.lastUsedAt)! <= now - 60_000) {
        await db
            .update(accountSessions)
            .set({ lastUsedAt: new Date(now), updatedAt: new Date(now) })
            .where(eq(accountSessions.id, session.id));
    }
    return {
        session,
        shadowUser: currentShadow,
        user: userFromShadow(currentShadow),
        integration: active,
        upstreamAuth,
        rawSessionToken: token
    };
}

export async function resolveAccountSession(
    request: Request,
    options: { refresh?: boolean; syncUser?: boolean } = {}
): Promise<AccountSessionContext> {
    const { token } = readAccountSessionToken(request);
    if (!token) throw new AccountGatewayError('需要登录账户。', 401, 'authentication_required', false);
    return resolveSessionByToken(token, { refresh: options.refresh !== false, syncUser: options.syncUser !== false });
}

export async function createSessionFromAuth(
    active: ActiveAccountIntegration,
    auth: NewApiAuthMaterial,
    request: Request,
    runtime: AccountSessionRuntime,
    loginMethod: string
): Promise<AccountLoginAuthenticated> {
    const shadow = await upsertShadowUser(active.record.id, active.record.integrationEpoch, auth.user);
    const id = randomToken(18);
    const rawToken = randomToken(32);
    const now = Date.now();
    const upstreamSessionExpiry = normalizeTimestampMs(auth.session?.expiresAt);
    const expiresAt = appExpiry(upstreamSessionExpiry, now);
    const db = await getServerDatabaseReady();
    const [session] = await db
        .insert(accountSessions)
        .values({
            id,
            sessionTokenHash: hashSha256Hex(rawToken),
            shadowUserId: shadow.id,
            integrationId: active.record.id,
            integrationEpoch: active.record.integrationEpoch,
            upstreamSessionId: auth.session?.sid || null,
            accessTokenCiphertext: auth.accessToken
                ? encryptAccountSecret(auth.accessToken, `session-access:${id}`)
                : null,
            accessTokenExpiresAt: auth.accessExpiresAt
                ? new Date(normalizeTimestampMs(auth.accessExpiresAt) || now)
                : null,
            upstreamCookieCiphertext: auth.upstreamCookie
                ? encryptAccountSecret(auth.upstreamCookie, `session-cookie:${id}`)
                : null,
            upstreamSessionExpiresAt: upstreamSessionExpiry ? new Date(upstreamSessionExpiry) : null,
            loginMethod: sanitizePlainText(loginMethod) || 'unknown',
            runtime,
            status: 'active',
            ip: requestIp(request),
            userAgent: requestUserAgent(request),
            createdAt: new Date(now),
            updatedAt: new Date(now),
            lastUsedAt: new Date(now),
            expiresAt: new Date(expiresAt)
        })
        .returning();

    let finalShadow = shadow;
    try {
        finalShadow = await provisionDefaultTokenForSession(
            {
                session,
                shadowUser: shadow,
                user: userFromShadow(shadow),
                integration: active,
                upstreamAuth: {
                    accessToken: auth.accessToken,
                    upstreamCookie: auth.upstreamCookie,
                    upstreamSessionId: auth.session?.sid
                },
                rawSessionToken: rawToken
            },
            false
        );
    } catch {
        // Provision state is persisted by the helper; authentication itself remains valid.
    }
    finalShadow = (await findShadowUser(active.record.id, active.record.integrationEpoch, auth.user.id)) || finalShadow;

    return {
        kind: 'authenticated',
        session: await buildSessionHandle(session, finalShadow, runtime === 'web' ? undefined : rawToken),
        sessionToken: rawToken
    };
}

export async function refreshAccountSession(request: Request): Promise<AccountSessionRefreshResult> {
    const context = await resolveAccountSession(request, { refresh: false, syncUser: false });
    return refreshAccountSessionInternal(context, true);
}

function sessionToSummary(session: AccountSessionRecord, currentId: string): AccountSessionSummary {
    return {
        id: session.id,
        loginMethod: session.loginMethod,
        runtime: session.runtime,
        status: session.status,
        ip: session.ip,
        userAgent: session.userAgent,
        createdAt: timestampMs(session.createdAt) || 0,
        updatedAt: timestampMs(session.updatedAt) || 0,
        lastUsedAt: timestampMs(session.lastUsedAt) || 0,
        expiresAt: timestampMs(session.expiresAt) || 0,
        current: session.id === currentId
    };
}

export async function listAccountSessions(context: AccountSessionContext): Promise<AccountSessionSummary[]> {
    const db = await getServerDatabaseReady();
    const rows = await db
        .select()
        .from(accountSessions)
        .where(
            and(
                eq(accountSessions.shadowUserId, context.shadowUser.id),
                eq(accountSessions.integrationId, context.integration.record.id),
                eq(accountSessions.integrationEpoch, context.integration.record.integrationEpoch)
            )
        )
        .orderBy(desc(accountSessions.lastUsedAt))
        .limit(100);
    return rows.map((row) => sessionToSummary(row, context.session.id));
}

async function revokeSessionRecord(
    session: AccountSessionRecord,
    integration: ActiveAccountIntegration
): Promise<void> {
    try {
        await logoutNewApi(integration.connection, upstreamAuthFromSession(session));
    } catch {
        // Local revocation remains authoritative when the upstream is unavailable.
    }
    const db = await getServerDatabaseReady();
    await db
        .update(accountSessions)
        .set({ status: 'revoked', revokedAt: new Date(), updatedAt: new Date() })
        .where(eq(accountSessions.id, session.id));
}

export async function revokeAccountSession(context: AccountSessionContext, sessionId: string): Promise<boolean> {
    const db = await getServerDatabaseReady();
    const [session] = await db
        .select()
        .from(accountSessions)
        .where(
            and(
                eq(accountSessions.id, sanitizePlainText(sessionId)),
                eq(accountSessions.shadowUserId, context.shadowUser.id),
                eq(accountSessions.integrationId, context.integration.record.id),
                eq(accountSessions.integrationEpoch, context.integration.record.integrationEpoch)
            )
        )
        .limit(1);
    if (!session) return false;
    await revokeSessionRecord(session, context.integration);
    return true;
}

export async function revokeOtherAccountSessions(context: AccountSessionContext): Promise<number> {
    const db = await getServerDatabaseReady();
    const sessions = await db
        .select()
        .from(accountSessions)
        .where(
            and(
                eq(accountSessions.shadowUserId, context.shadowUser.id),
                ne(accountSessions.id, context.session.id),
                eq(accountSessions.status, 'active')
            )
        )
        .limit(100);
    for (const session of sessions) await revokeSessionRecord(session, context.integration);
    return sessions.length;
}

export async function logoutAccountSession(context: AccountSessionContext): Promise<void> {
    await revokeSessionRecord(context.session, context.integration);
}
