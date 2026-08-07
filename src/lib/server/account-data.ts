import type { AccountModel } from '@/lib/account-client';
import type { NewApiPage, NewApiToken } from '@/lib/new-api-account';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import { getActiveAccountIntegration } from '@/lib/server/account-integrations';
import {
    bindAccountTokenAsDefault,
    deleteAccountTokenForUser,
    getAccountDefaultTokenCredential,
    provisionDefaultTokenForSession,
    type AccountSessionContext
} from '@/lib/server/account-session';
import {
    createNewApiToken,
    getNewApiModels,
    getNewApiPrivacyPolicy,
    getNewApiQuotaData,
    getNewApiUserAgreement,
    getNewApiUserLogs,
    getNewApiUserLogStats,
    listNewApiTokens,
    loginNewApi,
    logoutNewApi,
    redeemNewApiQuota,
    revealNewApiToken,
    updateNewApiToken,
    verifyNewApi2FA
} from '@/lib/server/new-api-adapter';

export type AccountTokenDto = Omit<NewApiToken, 'raw'> & {
    defaultForWorkbench: boolean;
};

export type AccountUsageLogDto = {
    id: string;
    createdAt: number | null;
    type: string;
    model: string;
    tokenName: string;
    group: string;
    inputTokens: number;
    outputTokens: number;
    quota: number;
    durationMs: number | null;
    status: string;
    requestId: string;
    upstreamRequestId: string;
    errorCategory: string;
};

export type AccountUsageStatsDto = {
    quota: number;
    rpm: number;
    tpm: number;
};

const redeemQueues = new Map<string, Promise<number>>();
const SENSITIVE_FIELD =
    /^(?:api_?key|key|token|access_?token|refresh_?token|authorization|cookie|password|secret|credential|prompt|content)$/iu;

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function textValue(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
}

function numberValue(value: unknown, fallback = 0): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableNumber(value: unknown): number | null {
    const parsed = numberValue(value, Number.NaN);
    return Number.isFinite(parsed) ? parsed : null;
}

function timestampValue(value: unknown): number | null {
    const parsed = nullableNumber(value);
    if (parsed === null) return null;
    return Math.abs(parsed) < 100_000_000_000 ? parsed * 1000 : parsed;
}

function safeObject(value: unknown, depth = 0): unknown {
    if (depth > 5) return null;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
    if (typeof value === 'string') return value.slice(0, 4000);
    if (Array.isArray(value)) return value.slice(0, 500).map((item) => safeObject(item, depth + 1));
    const source = asRecord(value);
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(source).slice(0, 500)) {
        if (SENSITIVE_FIELD.test(key)) continue;
        output[key] = safeObject(item, depth + 1);
    }
    return output;
}

function legalDocumentValue(value: unknown): { content: string } {
    if (typeof value === 'string') return { content: value.slice(0, 200_000) };
    const source = asRecord(value);
    const content = textValue(source.content ?? source.text ?? source.value ?? source.data);
    return { content: content.slice(0, 200_000) };
}

function tokenDto(token: NewApiToken, defaultTokenId: string | null): AccountTokenDto {
    const { raw: _raw, ...safe } = token;
    return { ...safe, defaultForWorkbench: token.id === defaultTokenId };
}

function usageLogDto(value: Record<string, unknown>): AccountUsageLogDto {
    const requestId = textValue(value.request_id) || textValue(value.requestId);
    const upstreamRequestId = textValue(value.upstream_request_id) || textValue(value.channel_request_id);
    const errorText = textValue(value.error_type) || textValue(value.error_code);
    return {
        id: textValue(value.id) || requestId,
        createdAt: timestampValue(value.created_at ?? value.createdAt),
        type: textValue(value.type) || textValue(value.request_type),
        model: textValue(value.model_name) || textValue(value.model),
        tokenName: textValue(value.token_name),
        group: textValue(value.group) || textValue(value.group_name),
        inputTokens: numberValue(value.prompt_tokens ?? value.input_tokens),
        outputTokens: numberValue(value.completion_tokens ?? value.output_tokens),
        quota: numberValue(value.quota ?? value.quota_change),
        durationMs:
            value.duration_ms === undefined
                ? nullableNumber(value.use_time) === null
                    ? null
                    : numberValue(value.use_time) * 1000
                : nullableNumber(value.duration_ms),
        status: errorText ? 'failed' : textValue(value.status) || 'succeeded',
        requestId: requestId.slice(0, 64),
        upstreamRequestId: upstreamRequestId.slice(0, 64),
        errorCategory: errorText.slice(0, 120)
    };
}

async function allTokens(context: AccountSessionContext): Promise<NewApiToken[]> {
    const page = await listNewApiTokens(context.integration.connection, context.upstreamAuth, 1, 100);
    return page.items;
}

function findToken(tokens: NewApiToken[], tokenId: string): NewApiToken {
    const token = tokens.find((candidate) => candidate.id === tokenId);
    if (!token) throw new AccountGatewayError('API Key 不存在。', 404, 'token_unavailable', false);
    return token;
}

export async function listAccountTokens(
    context: AccountSessionContext,
    page = 1,
    pageSize = 50
): Promise<NewApiPage<AccountTokenDto>> {
    try {
        const result = await listNewApiTokens(context.integration.connection, context.upstreamAuth, page, pageSize);
        return {
            ...result,
            items: result.items.map((token) => tokenDto(token, context.shadowUser.defaultUpstreamTokenId))
        };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function createAccountToken(
    context: AccountSessionContext,
    input: {
        name: string;
        expiredTime?: number;
        remainQuota?: number;
        unlimitedQuota?: boolean;
        group?: string;
        modelLimitsEnabled?: boolean;
        modelLimits?: string[];
        allowIps?: string[];
        makeDefault?: boolean;
    }
): Promise<AccountTokenDto> {
    try {
        const before = await allTokens(context);
        await createNewApiToken(context.integration.connection, context.upstreamAuth, input);
        const after = await allTokens(context);
        const beforeIds = new Set(before.map((token) => token.id));
        const created =
            after
                .filter((token) => !beforeIds.has(token.id) && token.name === input.name)
                .sort((a, b) => (b.createdTime || 0) - (a.createdTime || 0))[0] ||
            after
                .filter((token) => token.name === input.name)
                .sort((a, b) => (b.createdTime || 0) - (a.createdTime || 0))[0];
        if (!created) throw new AccountGatewayError('API Key 已创建，但暂时无法读取。', 409, 'token_unavailable', true);
        if (input.makeDefault) {
            const apiKey = await revealNewApiToken(context.integration.connection, context.upstreamAuth, created.id);
            await bindAccountTokenAsDefault(context, created, apiKey, 'created_app_default');
        }
        return tokenDto(created, input.makeDefault ? created.id : context.shadowUser.defaultUpstreamTokenId);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function updateAccountToken(
    context: AccountSessionContext,
    input: {
        tokenId: string;
        name?: string;
        status?: number;
        expiredTime?: number;
        remainQuota?: number;
        unlimitedQuota?: boolean;
        group?: string;
        modelLimitsEnabled?: boolean;
        modelLimits?: string[];
        allowIps?: string[];
    }
): Promise<AccountTokenDto> {
    try {
        const current = findToken(await allTokens(context), input.tokenId);
        await updateNewApiToken(context.integration.connection, context.upstreamAuth, {
            id: current.id,
            name: input.name ?? current.name,
            status: input.status ?? current.status,
            expiredTime: input.expiredTime ?? current.expiredTime,
            remainQuota: input.remainQuota ?? current.remainQuota,
            unlimitedQuota: input.unlimitedQuota ?? current.unlimitedQuota,
            group: input.group ?? current.group,
            modelLimitsEnabled: input.modelLimitsEnabled ?? current.modelLimitsEnabled,
            modelLimits: input.modelLimits ?? current.modelLimits,
            allowIps: input.allowIps ?? current.allowIps
        });
        const updated = findToken(await allTokens(context), current.id);
        return tokenDto(updated, context.shadowUser.defaultUpstreamTokenId);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

async function verifyPasswordStepUp(
    context: AccountSessionContext,
    input: { password: string; twoFactorCode?: string; turnstileToken?: string }
): Promise<void> {
    try {
        const login = await loginNewApi(context.integration.connection, {
            username: context.user.username,
            password: input.password,
            turnstileToken: input.turnstileToken
        });
        let auth;
        if (login.kind === 'pending') {
            if (!input.twoFactorCode) {
                throw new AccountGatewayError('需要二次验证码。', 401, 'security_step_up_required', false, undefined, {
                    method: '2fa'
                });
            }
            auth = await verifyNewApi2FA(context.integration.connection, {
                flowToken: login.pending.flowToken,
                code: input.twoFactorCode
            });
        } else {
            auth = login.auth;
        }
        if (auth.user.id !== context.shadowUser.upstreamUserId) {
            throw new AccountGatewayError('二次验证身份不匹配。', 403, 'upstream_forbidden', false);
        }
        try {
            await logoutNewApi(context.integration.connection, {
                accessToken: auth.accessToken,
                upstreamCookie: auth.upstreamCookie,
                upstreamSessionId: auth.session?.sid
            });
        } catch {
            // The short-lived step-up session is not reused even if upstream logout is unavailable.
        }
    } catch (error) {
        if (error instanceof AccountGatewayError) throw error;
        throw new AccountGatewayError('二次验证失败。', 401, 'security_step_up_required', false);
    }
}

export async function revealAccountToken(
    context: AccountSessionContext,
    tokenId: string,
    stepUp: { password: string; twoFactorCode?: string; turnstileToken?: string }
): Promise<{ tokenId: string; apiKey: string }> {
    await verifyPasswordStepUp(context, stepUp);
    try {
        findToken(await allTokens(context), tokenId);
        const apiKey = await revealNewApiToken(context.integration.connection, context.upstreamAuth, tokenId);
        return { tokenId, apiKey };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function setAccountDefaultToken(
    context: AccountSessionContext,
    tokenId: string,
    stepUp: { password: string; twoFactorCode?: string; turnstileToken?: string }
): Promise<AccountTokenDto> {
    await verifyPasswordStepUp(context, stepUp);
    try {
        const token = findToken(await allTokens(context), tokenId);
        const apiKey = await revealNewApiToken(context.integration.connection, context.upstreamAuth, tokenId);
        await bindAccountTokenAsDefault(context, token, apiKey);
        return tokenDto(token, token.id);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function reprovisionAccountDefaultToken(context: AccountSessionContext): Promise<{
    configured: boolean;
    tokenId: string | null;
    keyPrefix: string | null;
}> {
    await provisionDefaultTokenForSession(context, true);
    const credential = await getAccountDefaultTokenCredential(context);
    return {
        configured: Boolean(credential),
        tokenId: credential?.tokenId || null,
        keyPrefix: credential?.keyPrefix || null
    };
}

function accountModel(value: unknown): AccountModel | null {
    if (typeof value === 'string') {
        const id = value.trim();
        return id ? { id, label: id } : null;
    }
    const source = asRecord(value);
    const id = textValue(source.id ?? source.model ?? source.model_name ?? source.name);
    if (!id) return null;
    const label = textValue(source.display_name ?? source.displayName ?? source.label ?? source.name) || id;
    return { id, label };
}

export async function getAccountModels(context: AccountSessionContext): Promise<AccountModel[]> {
    try {
        const models = (await getNewApiModels(context.integration.connection, context.upstreamAuth))
            .map(accountModel)
            .filter((model): model is AccountModel => Boolean(model));
        return Array.from(new Map(models.map((model) => [model.id, model])).values());
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

function normalizedUsageQuery(query: URLSearchParams): URLSearchParams {
    const output = new URLSearchParams();
    const allowed = new Set([
        'p',
        'page',
        'page_size',
        'start_timestamp',
        'end_timestamp',
        'model_name',
        'token_name',
        'type',
        'group',
        'request_id'
    ]);
    for (const [key, value] of query) {
        if (!allowed.has(key)) continue;
        output.set(key, value.slice(0, 256));
    }
    const page = Math.max(1, Math.floor(numberValue(output.get('p') || output.get('page'), 1)));
    const pageSize = Math.max(1, Math.min(100, Math.floor(numberValue(output.get('page_size'), 25))));
    output.set('p', String(page));
    output.set('page_size', String(pageSize));
    return output;
}

export async function getAccountUsageLogs(
    context: AccountSessionContext,
    query: URLSearchParams
): Promise<NewApiPage<AccountUsageLogDto>> {
    try {
        const result = await getNewApiUserLogs(
            context.integration.connection,
            context.upstreamAuth,
            normalizedUsageQuery(query)
        );
        return { ...result, items: result.items.map(usageLogDto) };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function getAccountUsageStats(
    context: AccountSessionContext,
    query: URLSearchParams
): Promise<AccountUsageStatsDto> {
    try {
        const stats = asRecord(
            await getNewApiUserLogStats(
                context.integration.connection,
                context.upstreamAuth,
                normalizedUsageQuery(query)
            )
        );
        return {
            quota: numberValue(stats.quota),
            rpm: numberValue(stats.rpm),
            tpm: numberValue(stats.tpm)
        };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

function integrationCapabilities(context: AccountSessionContext): Record<string, unknown> {
    try {
        return asRecord(JSON.parse(context.integration.record.capabilitiesJson) as unknown);
    } catch {
        return {};
    }
}

export async function getAccountWallet(context: AccountSessionContext, query?: URLSearchParams): Promise<unknown> {
    const capabilities = integrationCapabilities(context);
    try {
        return {
            quota: context.user.quota,
            usedQuota: context.user.usedQuota,
            requestCount: context.user.requestCount,
            quotaPerUnit: numberValue(capabilities.quotaPerUnit, 500000),
            quotaDisplayType: textValue(capabilities.quotaDisplayType) || 'quota',
            customCurrencySymbol: textValue(capabilities.customCurrencySymbol),
            customCurrencyExchangeRate: numberValue(capabilities.customCurrencyExchangeRate, 1),
            affiliateCode: context.user.affiliateCode,
            affiliateCount: context.user.affiliateCount,
            affiliateQuota: context.user.affiliateQuota,
            data: safeObject(await getNewApiQuotaData(context.integration.connection, context.upstreamAuth, query))
        };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function redeemAccountWallet(context: AccountSessionContext, code: string): Promise<number> {
    const queueKey = context.shadowUser.id;
    const previous = redeemQueues.get(queueKey) || Promise.resolve(0);
    const current = previous
        .catch(() => 0)
        .then(() => redeemNewApiQuota(context.integration.connection, context.upstreamAuth, code));
    redeemQueues.set(queueKey, current);
    try {
        return await current;
    } catch (error) {
        throw toAccountGatewayError(error);
    } finally {
        if (redeemQueues.get(queueKey) === current) redeemQueues.delete(queueKey);
    }
}

export async function getAccountUserAgreement(context?: AccountSessionContext): Promise<unknown> {
    const integration = context?.integration || (await getActiveAccountIntegration());
    if (!integration) throw new AccountGatewayError('账户服务尚未配置。', 503, 'integration_unavailable', true);
    try {
        const value = await getNewApiUserAgreement(integration.connection);
        return legalDocumentValue(value);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function getAccountPrivacyPolicy(context?: AccountSessionContext): Promise<unknown> {
    const integration = context?.integration || (await getActiveAccountIntegration());
    if (!integration) throw new AccountGatewayError('账户服务尚未配置。', 503, 'integration_unavailable', true);
    try {
        const value = await getNewApiPrivacyPolicy(integration.connection);
        return legalDocumentValue(value);
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}
