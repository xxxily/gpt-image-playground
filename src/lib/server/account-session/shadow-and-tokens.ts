import type { AccountSessionUser, NewApiToken, NewApiUser } from '@/lib/new-api-account';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import { accountSecretFingerprint, decryptAccountSecret, encryptAccountSecret } from '@/lib/server/account-secret';
import { getServerDatabaseReady, getSqliteClient } from '@/lib/server/db';
import {
    createNewApiToken,
    deleteNewApiToken,
    listNewApiTokens,
    revealNewApiToken
} from '@/lib/server/new-api-adapter';
import { accountShadowUsers, accountTokenBindings } from '@/lib/server/schema';
import { randomToken, sanitizePlainText } from '@/lib/server/security';
import { and, desc, eq } from 'drizzle-orm';
import { snapshotForUser, userFromShadow } from './cookies-and-helpers';
import {
    getDefaultAccountTokenName,
    type AccountSessionContext,
    type AccountTokenCredential,
    type ShadowUserRecord
} from './types';

export async function findShadowUser(
    integrationId: string,
    integrationEpoch: number,
    upstreamUserId: string
): Promise<ShadowUserRecord | null> {
    const db = await getServerDatabaseReady();
    const [shadow] = await db
        .select()
        .from(accountShadowUsers)
        .where(
            and(
                eq(accountShadowUsers.integrationId, integrationId),
                eq(accountShadowUsers.integrationEpoch, integrationEpoch),
                eq(accountShadowUsers.upstreamUserId, upstreamUserId)
            )
        )
        .limit(1);
    return shadow || null;
}

export async function upsertShadowUser(
    integrationId: string,
    integrationEpoch: number,
    user: NewApiUser
): Promise<ShadowUserRecord> {
    const now = Date.now();
    const client = getSqliteClient();
    client
        .prepare(
            `INSERT INTO "account_shadow_users"
                ("id", "integrationId", "integrationEpoch", "upstreamUserId", "username", "displayName", "email",
                 "upstreamRole", "upstreamStatus", "userGroup", "snapshotJson", "lastSyncedAt", "updatedAt")
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT ("integrationId", "integrationEpoch", "upstreamUserId") DO UPDATE SET
                "username" = excluded."username",
                "displayName" = excluded."displayName",
                "email" = excluded."email",
                "upstreamRole" = excluded."upstreamRole",
                "upstreamStatus" = excluded."upstreamStatus",
                "userGroup" = excluded."userGroup",
                "snapshotJson" = excluded."snapshotJson",
                "lastSyncedAt" = excluded."lastSyncedAt",
                "updatedAt" = excluded."updatedAt";`
        )
        .run(
            randomToken(16),
            integrationId,
            integrationEpoch,
            user.id,
            user.username || user.email || user.id,
            user.displayName || user.username || user.id,
            user.email || null,
            user.role,
            user.status,
            user.group || null,
            snapshotForUser(user),
            now,
            now
        );

    const shadow = await findShadowUser(integrationId, integrationEpoch, user.id);
    if (!shadow) throw new Error('无法建立账户影子身份。');
    return shadow;
}

export async function updateShadowFromUser(shadow: ShadowUserRecord, user: NewApiUser): Promise<ShadowUserRecord> {
    const db = await getServerDatabaseReady();
    const [updated] = await db
        .update(accountShadowUsers)
        .set({
            username: user.username || user.email || shadow.username,
            displayName: user.displayName || user.username || shadow.displayName,
            email: user.email || null,
            upstreamRole: user.role,
            upstreamStatus: user.status,
            userGroup: user.group || null,
            snapshotJson: snapshotForUser(user),
            lastSyncedAt: new Date(),
            updatedAt: new Date()
        })
        .where(eq(accountShadowUsers.id, shadow.id))
        .returning();
    return updated || shadow;
}

function tokenUsable(token: NewApiToken): boolean {
    return Boolean(token.id) && token.status !== 0 && token.status !== -1;
}

function likelyInitialToken(token: NewApiToken): boolean {
    return /^(初始|默认|default|initial|system|注册)/iu.test(token.name.trim());
}

async function getBindingForShadow(shadowUserId: string): Promise<typeof accountTokenBindings.$inferSelect | null> {
    const db = await getServerDatabaseReady();
    const [binding] = await db
        .select()
        .from(accountTokenBindings)
        .where(
            and(
                eq(accountTokenBindings.shadowUserId, shadowUserId),
                eq(accountTokenBindings.purpose, 'workbench-default'),
                eq(accountTokenBindings.state, 'active')
            )
        )
        .orderBy(desc(accountTokenBindings.updatedAt))
        .limit(1);
    return binding || null;
}

async function markProvisionFailure(shadow: ShadowUserRecord, error: unknown): Promise<void> {
    const message = sanitizePlainText(error instanceof Error ? error.message : '默认 API Key provision 失败。').slice(
        0,
        500
    );
    const mapped = toAccountGatewayError(error);
    const db = await getServerDatabaseReady();
    await db
        .update(accountShadowUsers)
        .set({
            provisionState: mapped.retryable ? 'retryable_error' : 'blocked',
            provisionError: message,
            updatedAt: new Date()
        })
        .where(eq(accountShadowUsers.id, shadow.id));
}

async function claimProvision(shadow: ShadowUserRecord, force: boolean): Promise<boolean> {
    const allowed = force
        ? ['uninitialized', 'retryable_error', 'blocked', 'user_removed']
        : ['uninitialized', 'retryable_error'];
    const placeholders = allowed.map(() => '?').join(',');
    const staleBefore = Date.now() - 5 * 60 * 1000;
    const result = getSqliteClient()
        .prepare(
            `UPDATE "account_shadow_users"
             SET "provisionState" = 'checking_upstream', "provisionError" = NULL, "updatedAt" = ?
             WHERE "id" = ? AND (
                "provisionState" IN (${placeholders})
                OR ("provisionState" = 'checking_upstream' AND "updatedAt" < ?)
             );`
        )
        .run(Date.now(), shadow.id, ...allowed, staleBefore);
    return result.changes > 0;
}

function chooseToken(tokens: NewApiToken[], shadow: ShadowUserRecord, tokenName: string): NewApiToken | null {
    const usable = tokens.filter(tokenUsable);
    if (shadow.defaultUpstreamTokenId) {
        const preferred = usable.find((token) => token.id === shadow.defaultUpstreamTokenId);
        if (preferred) return preferred;
    }
    const named = usable.find((token) => token.name.trim() === tokenName);
    if (named) return named;
    const initial = usable.find(likelyInitialToken);
    if (initial) return initial;
    return usable.length === 1 ? usable[0] : null;
}

async function saveTokenBinding(
    context: AccountSessionContext,
    token: NewApiToken,
    apiKey: string,
    state: 'adopted_upstream_default' | 'created_app_default'
): Promise<ShadowUserRecord> {
    const existing = await getBindingForShadow(context.shadowUser.id);
    const bindingId = existing?.id || randomToken(16);
    const db = await getServerDatabaseReady();
    await db
        .update(accountShadowUsers)
        .set({ provisionState: state, updatedAt: new Date() })
        .where(eq(accountShadowUsers.id, context.shadowUser.id));
    const secretValues = {
        upstreamTokenId: token.id,
        tokenCiphertext: encryptAccountSecret(apiKey, `account-token-binding:${bindingId}`),
        tokenPrefix: token.keyPrefix || apiKey.replace(/^sk-/u, '').slice(0, 8),
        tokenFingerprint: accountSecretFingerprint(apiKey),
        state: 'active' as const,
        updatedAt: new Date()
    };
    if (existing) {
        await db.update(accountTokenBindings).set(secretValues).where(eq(accountTokenBindings.id, existing.id));
    } else {
        await db.insert(accountTokenBindings).values({
            id: bindingId,
            shadowUserId: context.shadowUser.id,
            integrationId: context.integration.record.id,
            integrationEpoch: context.integration.record.integrationEpoch,
            purpose: 'workbench-default',
            createdAt: new Date(),
            ...secretValues
        });
    }
    const [updated] = await db
        .update(accountShadowUsers)
        .set({
            provisionState: 'ready',
            provisionError: null,
            defaultUpstreamTokenId: token.id,
            updatedAt: new Date()
        })
        .where(eq(accountShadowUsers.id, context.shadowUser.id))
        .returning();
    return updated || context.shadowUser;
}

export async function bindAccountTokenAsDefault(
    context: AccountSessionContext,
    token: NewApiToken,
    apiKey: string,
    state: 'adopted_upstream_default' | 'created_app_default' = 'adopted_upstream_default'
): Promise<AccountSessionUser> {
    const shadow = await saveTokenBinding(context, token, apiKey, state);
    return userFromShadow(shadow);
}

export async function provisionDefaultTokenForSession(
    context: AccountSessionContext,
    force = false
): Promise<ShadowUserRecord> {
    if (context.shadowUser.provisionState === 'user_removed' && !force) return context.shadowUser;
    const existingBinding = await getBindingForShadow(context.shadowUser.id);
    if (existingBinding?.tokenCiphertext && context.shadowUser.provisionState === 'ready' && !force) {
        return context.shadowUser;
    }
    if (!(await claimProvision(context.shadowUser, force))) {
        return context.shadowUser;
    }
    const tokenName = getDefaultAccountTokenName();
    try {
        let page = await listNewApiTokens(context.integration.connection, context.upstreamAuth, 1, 100);
        let token = chooseToken(page.items, context.shadowUser, tokenName);
        let state: 'adopted_upstream_default' | 'created_app_default' = 'adopted_upstream_default';
        if (!token) {
            await createNewApiToken(context.integration.connection, context.upstreamAuth, {
                name: tokenName,
                unlimitedQuota: true,
                group: 'default'
            });
            state = 'created_app_default';
            page = await listNewApiTokens(context.integration.connection, context.upstreamAuth, 1, 100);
            token =
                page.items
                    .filter(tokenUsable)
                    .filter((candidate) => candidate.name.trim() === tokenName)
                    .sort((a, b) => (b.createdTime || 0) - (a.createdTime || 0))[0] || null;
        }
        if (!token?.id) throw new AccountGatewayError('上游没有可用 API Key。', 409, 'token_unavailable', true);
        const apiKey = await revealNewApiToken(context.integration.connection, context.upstreamAuth, token.id);
        return await saveTokenBinding(context, token, apiKey, state);
    } catch (error) {
        await markProvisionFailure(context.shadowUser, error);
        throw toAccountGatewayError(error);
    }
}

export async function getAccountDefaultTokenCredential(
    context: AccountSessionContext,
    forceProvision = false
): Promise<AccountTokenCredential | null> {
    let shadow = context.shadowUser;
    let binding = await getBindingForShadow(shadow.id);
    if (!binding?.tokenCiphertext || forceProvision) {
        shadow = await provisionDefaultTokenForSession(context, forceProvision);
        binding = await getBindingForShadow(shadow.id);
    }
    if (!binding?.tokenCiphertext || binding.state !== 'active') return null;
    const apiKey = decryptAccountSecret(binding.tokenCiphertext, `account-token-binding:${binding.id}`);
    if (!apiKey) return null;
    return {
        tokenId: binding.upstreamTokenId,
        apiKey,
        keyPrefix: binding.tokenPrefix || apiKey.replace(/^sk-/u, '').slice(0, 8),
        fingerprint: binding.tokenFingerprint || accountSecretFingerprint(apiKey),
        integrationId: binding.integrationId,
        integrationEpoch: binding.integrationEpoch
    };
}

export async function markDefaultTokenRemoved(context: AccountSessionContext, tokenId: string): Promise<void> {
    const db = await getServerDatabaseReady();
    await db
        .update(accountTokenBindings)
        .set({ state: 'user-removed', tokenCiphertext: null, updatedAt: new Date() })
        .where(
            and(
                eq(accountTokenBindings.shadowUserId, context.shadowUser.id),
                eq(accountTokenBindings.upstreamTokenId, tokenId),
                eq(accountTokenBindings.purpose, 'workbench-default')
            )
        );
    await db
        .update(accountShadowUsers)
        .set({ provisionState: 'user_removed', defaultUpstreamTokenId: null, updatedAt: new Date() })
        .where(eq(accountShadowUsers.id, context.shadowUser.id));
}

export async function deleteAccountTokenForUser(context: AccountSessionContext, tokenId: string): Promise<void> {
    try {
        await deleteNewApiToken(context.integration.connection, context.upstreamAuth, tokenId);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
    if (tokenId === context.shadowUser.defaultUpstreamTokenId) await markDefaultTokenRemoved(context, tokenId);
}
