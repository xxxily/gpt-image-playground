import type { NewApiAuthMethod } from '@/lib/new-api-account';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import {
    getActiveAccountIntegrationCapabilities,
    getActiveAccountIntegrationPublicSummary,
    type ActiveAccountIntegration
} from '@/lib/server/account-integrations';
import { decryptAccountSecret, encryptAccountSecret } from '@/lib/server/account-secret';
import { getServerDatabaseReady, getSqliteClient } from '@/lib/server/db';
import { loginNewApi, NewApiAdapterError, registerNewApi, verifyNewApi2FA } from '@/lib/server/new-api-adapter';
import { accountAuthFlows, type AccountSessionRuntime } from '@/lib/server/schema';
import { hashSha256Hex, randomToken, sanitizePlainText } from '@/lib/server/security';
import { eq } from 'drizzle-orm';
import {
    externalFlowMetadata,
    normalizeFlowExpiry,
    normalizeNextPath,
    requestIp,
    requestUserAgent,
    requireActiveIntegration,
    timestampMs
} from './cookies-and-helpers';
import { createSessionFromAuth } from './session-store';
import type {
    AccountLegalConsent,
    AccountLoginAuthenticated,
    AccountLoginPending,
    AccountLoginResult,
    AccountRegisterResult,
    AuthFlowRecord,
    ExternalAuthFlowMetadata
} from './types';

export async function createAuthFlow(
    active: ActiveAccountIntegration,
    upstreamFlowToken: string,
    provider: string,
    request: Request,
    runtime: AccountSessionRuntime,
    expiresAt: number
): Promise<AccountLoginPending> {
    const id = randomToken(18);
    const db = await getServerDatabaseReady();
    await db.insert(accountAuthFlows).values({
        id,
        integrationId: active.record.id,
        integrationEpoch: active.record.integrationEpoch,
        purpose: 'login-2fa',
        provider,
        upstreamFlowCiphertext: encryptAccountSecret(upstreamFlowToken, `auth-flow:${id}`),
        metadataJson: JSON.stringify({
            runtime,
            ip: requestIp(request),
            userAgent: requestUserAgent(request)
        }),
        expiresAt: new Date(expiresAt),
        createdAt: new Date()
    });
    return { kind: 'pending', flowId: id, method: '2fa', expiresAt };
}

export async function getAuthFlow(id: string): Promise<AuthFlowRecord | null> {
    const db = await getServerDatabaseReady();
    const [flow] = await db.select().from(accountAuthFlows).where(eq(accountAuthFlows.id, id)).limit(1);
    return flow || null;
}

export async function consumeAuthFlow(flow: AuthFlowRecord): Promise<string> {
    const now = Date.now();
    if (flow.consumedAt || timestampMs(flow.expiresAt)! <= now) {
        throw new AccountGatewayError('验证流程已过期，请重新登录。', 410, 'authentication_required', false);
    }
    const client = getSqliteClient();
    const claimed = client
        .prepare(
            `UPDATE "account_auth_flows" SET "consumedAt" = ?
             WHERE "id" = ? AND "consumedAt" IS NULL AND "expiresAt" > ?;`
        )
        .run(-1, flow.id, now);
    if (!claimed.changes) {
        throw new AccountGatewayError('验证流程已被使用或已过期。', 409, 'conflict', false);
    }
    try {
        const secret = decryptAccountSecret(flow.upstreamFlowCiphertext, `auth-flow:${flow.id}`);
        if (!secret) throw new Error('missing flow secret');
        return secret;
    } catch {
        client
            .prepare(`UPDATE "account_auth_flows" SET "consumedAt" = NULL WHERE "id" = ? AND "consumedAt" = -1;`)
            .run(flow.id);
        throw new AccountGatewayError('验证流程已失效，请重新登录。', 410, 'authentication_required', false);
    }
}

export async function finishClaimedAuthFlow(flowId: string): Promise<void> {
    const db = await getServerDatabaseReady();
    await db.update(accountAuthFlows).set({ consumedAt: new Date() }).where(eq(accountAuthFlows.id, flowId));
}

export function oauthFlowId(state: string): string {
    return hashSha256Hex(`account-oauth:${state}`);
}

export async function createExternalAuthFlow(
    active: ActiveAccountIntegration,
    input: {
        purpose: 'external-oauth' | 'passkey-login';
        provider: string;
        upstreamFlowToken: string;
        request: Request;
        runtime: AccountSessionRuntime;
        nextPath?: string;
        expiresAt: number;
        id?: string;
    }
): Promise<AuthFlowRecord> {
    const id = input.id || randomToken(18);
    const db = await getServerDatabaseReady();
    const [flow] = await db
        .insert(accountAuthFlows)
        .values({
            id,
            integrationId: active.record.id,
            integrationEpoch: active.record.integrationEpoch,
            purpose: input.purpose,
            provider: input.provider,
            upstreamFlowCiphertext: encryptAccountSecret(input.upstreamFlowToken, `auth-flow:${id}`),
            metadataJson: JSON.stringify({
                runtime: input.runtime,
                nextPath: normalizeNextPath(input.nextPath),
                ip: requestIp(input.request),
                userAgent: requestUserAgent(input.request)
            }),
            expiresAt: new Date(input.expiresAt),
            createdAt: new Date()
        })
        .returning();
    if (!flow) throw new Error('无法创建账户认证流程。');
    return flow;
}

export async function requireExternalAuthFlow(
    id: string,
    purpose: 'external-oauth' | 'passkey-login',
    provider: string
): Promise<{ flow: AuthFlowRecord; active: ActiveAccountIntegration; metadata: ExternalAuthFlowMetadata }> {
    const flow = await getAuthFlow(id);
    if (!flow || flow.purpose !== purpose || flow.provider !== provider) {
        throw new AccountGatewayError('登录流程不存在或已失效。', 410, 'authentication_required', false);
    }
    const active = await requireActiveIntegration();
    if (flow.integrationId !== active.record.id || flow.integrationEpoch !== active.record.integrationEpoch) {
        throw new AccountGatewayError('登录流程所属的账户服务已切换。', 409, 'conflict', false);
    }
    return { flow, active, metadata: externalFlowMetadata(flow.metadataJson) };
}

export function requireGatewayOrigin(active: ActiveAccountIntegration): string {
    if (active.record.callbackMode === 'disabled' || !active.record.gatewayOrigin) {
        throw new AccountGatewayError('当前登录方式尚未配置回调地址。', 409, 'callback_not_configured', false);
    }
    return active.record.gatewayOrigin;
}

export async function requireReadyAuthMethod(method: NewApiAuthMethod, providerSlug?: string) {
    const [active, capabilities, summary] = await Promise.all([
        requireActiveIntegration(),
        getActiveAccountIntegrationCapabilities(),
        getActiveAccountIntegrationPublicSummary()
    ]);
    const available = summary.authMethods.some(
        (candidate) =>
            candidate.method === method &&
            candidate.state === 'ready' &&
            (method !== 'custom-oauth' || candidate.providerSlug === providerSlug)
    );
    if (!available || !capabilities) {
        throw new AccountGatewayError('当前登录方式尚未配置完成。', 409, 'callback_not_configured', false);
    }
    return { active, capabilities };
}

export async function requireExternalLegalConsent(input: AccountLegalConsent): Promise<void> {
    const summary = await getActiveAccountIntegrationPublicSummary();
    if (summary.userAgreementEnabled && input.userAgreementAccepted !== true) {
        throw new AccountGatewayError('请先同意用户协议。', 400, 'invalid_request', false);
    }
    if (summary.privacyPolicyEnabled && input.privacyPolicyAccepted !== true) {
        throw new AccountGatewayError('请先同意隐私政策。', 400, 'invalid_request', false);
    }
}

export async function loginAccountWithPassword(
    input: { username: string; password: string; turnstileToken?: string },
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginResult> {
    const active = await requireActiveIntegration();
    const summary = await getActiveAccountIntegrationPublicSummary();
    if (!summary.authMethods.some((method) => method.method === 'password' && method.state === 'ready')) {
        throw new AccountGatewayError('当前实例未启用密码登录。', 409, 'callback_not_configured', false);
    }
    try {
        const result = await loginNewApi(active.connection, input);
        if (result.kind === 'pending') {
            const expiresAt = normalizeFlowExpiry(result.pending.expiresAt);
            return createAuthFlow(active, result.pending.flowToken, 'password-2fa', request, runtime, expiresAt);
        }
        return createSessionFromAuth(active, result.auth, request, runtime, 'password');
    } catch (error) {
        if (error instanceof NewApiAdapterError && (error.status === 400 || error.status === 401)) {
            throw new AccountGatewayError('用户名或密码不正确。', 401, 'invalid_credentials', false);
        }
        throw toAccountGatewayError(error);
    }
}

export async function registerAccountWithPassword(
    input: {
        username: string;
        password: string;
        email?: string;
        verificationCode?: string;
        affiliateCode?: string;
        turnstileToken?: string;
    },
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountRegisterResult> {
    const active = await requireActiveIntegration();
    const summary = await getActiveAccountIntegrationPublicSummary();
    if (!summary.registerEnabled || !summary.passwordRegisterEnabled) {
        throw new AccountGatewayError('当前实例未开放注册。', 403, 'upstream_forbidden', false);
    }
    try {
        await registerNewApi(active.connection, input);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
    try {
        return {
            registered: true,
            authentication: await loginAccountWithPassword(
                { username: input.username, password: input.password, turnstileToken: input.turnstileToken },
                request,
                runtime
            )
        };
    } catch (error) {
        const mapped = toAccountGatewayError(error);
        if (mapped.code === 'authentication_pending') throw mapped;
        return { registered: true, authentication: null };
    }
}

export async function completeAccountTwoFactor(
    flowId: string,
    code: string,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginAuthenticated> {
    const flow = await getAuthFlow(sanitizePlainText(flowId));
    if (!flow || flow.purpose !== 'login-2fa') {
        throw new AccountGatewayError('验证流程不存在。', 404, 'authentication_required', false);
    }
    const active = await requireActiveIntegration();
    if (flow.integrationId !== active.record.id || flow.integrationEpoch !== active.record.integrationEpoch) {
        throw new AccountGatewayError('验证流程已失效，请重新登录。', 409, 'conflict', false);
    }
    const upstreamFlowToken = await consumeAuthFlow(flow);
    let verified = false;
    try {
        const auth = await verifyNewApi2FA(active.connection, {
            flowToken: upstreamFlowToken,
            code: code.trim()
        });
        verified = true;
        const db = await getServerDatabaseReady();
        await db.update(accountAuthFlows).set({ consumedAt: new Date() }).where(eq(accountAuthFlows.id, flow.id));
        return await createSessionFromAuth(active, auth, request, runtime, 'password-2fa');
    } catch (error) {
        if (!verified) {
            getSqliteClient()
                .prepare(`UPDATE "account_auth_flows" SET "consumedAt" = NULL WHERE "id" = ? AND "consumedAt" = -1;`)
                .run(flow.id);
        }
        if (error instanceof NewApiAdapterError && (error.status === 400 || error.status === 401)) {
            throw new AccountGatewayError('验证码不正确。', 401, 'invalid_credentials', false);
        }
        throw toAccountGatewayError(error);
    }
}
