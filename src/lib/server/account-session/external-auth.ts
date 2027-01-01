import type { NewApiCapabilities, NewApiTelegramAuthorization } from '@/lib/new-api-account';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import {
    beginNewApiPasskeyLogin,
    completeNewApiOAuth,
    createNewApiOAuthFlow,
    finishNewApiPasskeyLogin,
    loginNewApiWithTelegram,
    loginNewApiWithWechat
} from '@/lib/server/new-api-adapter';
import { isLoopbackOrigin, normalizeOrigin } from '@/lib/server/request-origin';
import type { AccountSessionRuntime } from '@/lib/server/schema';
import { sanitizePlainText } from '@/lib/server/security';
import {
    consumeAuthFlow,
    createExternalAuthFlow,
    finishClaimedAuthFlow,
    oauthFlowId,
    requireExternalAuthFlow,
    requireExternalLegalConsent,
    requireGatewayOrigin,
    requireReadyAuthMethod
} from './auth-flows';
import { normalizeFlowExpiry, normalizeNextPath, normalizeProviderSlug } from './cookies-and-helpers';
import { createSessionFromAuth } from './session-store';
import type {
    AccountLegalConsent,
    AccountLoginAuthenticated,
    AccountOAuthMethod,
    AccountOAuthStartResult,
    AccountPasskeyBeginResult
} from './types';

function authorizationUrl(
    method: AccountOAuthMethod,
    provider: string,
    capabilities: NewApiCapabilities,
    gatewayOrigin: string,
    state: string
): string {
    const callbackUrl = new URL(`/oauth/${provider}`, gatewayOrigin).toString();
    let url: URL;
    if (method === 'github') {
        url = new URL('https://github.com/login/oauth/authorize');
        url.searchParams.set('client_id', capabilities.oauth.github.clientId);
        url.searchParams.set('scope', 'user:email');
    } else if (method === 'discord') {
        url = new URL('https://discord.com/oauth2/authorize');
        url.searchParams.set('client_id', capabilities.oauth.discord.clientId);
        url.searchParams.set('redirect_uri', callbackUrl);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('scope', 'identify openid');
    } else if (method === 'linuxdo') {
        url = new URL('https://connect.linux.do/oauth2/authorize');
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('client_id', capabilities.oauth.linuxdo.clientId);
    } else if (method === 'oidc') {
        url = new URL(capabilities.oauth.oidc.authorizationEndpoint);
        url.searchParams.set('client_id', capabilities.oauth.oidc.clientId);
        url.searchParams.set('redirect_uri', callbackUrl);
        url.searchParams.set('response_type', 'code');
        url.searchParams.set('scope', 'openid profile email');
    } else {
        const custom = capabilities.oauth.custom.find((candidate) => candidate.slug === provider);
        if (!custom?.authorizationEndpoint || !custom.clientId) {
            throw new AccountGatewayError('OAuth 服务配置不完整。', 409, 'callback_not_configured', false);
        }
        url = new URL(custom.authorizationEndpoint);
        url.searchParams.set('client_id', custom.clientId);
        url.searchParams.set('redirect_uri', callbackUrl);
        url.searchParams.set('response_type', 'code');
        if (custom.scopes) url.searchParams.set('scope', custom.scopes);
    }
    const allowDevHttpLocalhost =
        process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && isLoopbackOrigin(url.origin);
    if ((url.protocol !== 'https:' && !allowDevHttpLocalhost) || url.username || url.password) {
        throw new AccountGatewayError('OAuth 授权地址不安全。', 409, 'callback_not_configured', false);
    }
    url.searchParams.set('state', state);
    return url.toString();
}

export async function startAccountOAuthLogin(
    input: {
        method: AccountOAuthMethod;
        providerSlug?: string;
        affiliateCode?: string;
        nextPath?: string;
    } & AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountOAuthStartResult> {
    await requireExternalLegalConsent(input);
    const provider = normalizeProviderSlug(input.method === 'custom-oauth' ? input.providerSlug : input.method);
    const { active, capabilities } = await requireReadyAuthMethod(
        input.method,
        input.method === 'custom-oauth' ? provider : undefined
    );
    const gatewayOrigin = requireGatewayOrigin(active);
    try {
        const upstream = await createNewApiOAuthFlow(active.connection, {
            provider,
            affiliateCode: input.affiliateCode?.trim() || undefined
        });
        const expiresAt = normalizeFlowExpiry(upstream.expiresAt);
        await createExternalAuthFlow(active, {
            id: oauthFlowId(upstream.state),
            purpose: 'external-oauth',
            provider,
            upstreamFlowToken: upstream.state,
            request,
            runtime,
            nextPath: input.nextPath,
            expiresAt
        });
        return {
            authorizeUrl: authorizationUrl(input.method, provider, capabilities, gatewayOrigin, upstream.state),
            expiresAt
        };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function completeAccountOAuthLogin(
    input: {
        provider: string;
        state: string;
        code?: string;
        error?: string;
        errorDescription?: string;
    },
    request: Request
): Promise<{ authentication: AccountLoginAuthenticated; nextPath: string; redirectOrigin?: string }> {
    const provider = normalizeProviderSlug(input.provider);
    const state = input.state.trim();
    if (!state || state.length > 4096) {
        throw new AccountGatewayError('OAuth state 无效。', 400, 'invalid_request', false);
    }
    const { flow, active, metadata } = await requireExternalAuthFlow(oauthFlowId(state), 'external-oauth', provider);
    const upstreamState = await consumeAuthFlow(flow);
    if (upstreamState !== state) {
        await finishClaimedAuthFlow(flow.id);
        throw new AccountGatewayError('OAuth state 不匹配。', 409, 'conflict', false);
    }
    try {
        const auth = await completeNewApiOAuth(active.connection, {
            provider,
            state,
            code: input.code?.trim() || undefined,
            error: input.error?.trim() || undefined,
            errorDescription: input.errorDescription?.trim() || undefined
        });
        const authentication = await createSessionFromAuth(
            active,
            auth,
            request,
            metadata.runtime,
            auth.session?.loginMethod || provider
        );
        return {
            authentication,
            nextPath: normalizeNextPath(metadata.nextPath),
            redirectOrigin: normalizeOrigin(active.record.gatewayOrigin) || undefined
        };
    } catch (error) {
        throw toAccountGatewayError(error);
    } finally {
        await finishClaimedAuthFlow(flow.id);
    }
}

export async function beginAccountPasskeyLogin(
    input: { nextPath?: string } & AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountPasskeyBeginResult> {
    await requireExternalLegalConsent(input);
    const { active } = await requireReadyAuthMethod('passkey');
    try {
        const upstream = await beginNewApiPasskeyLogin(active.connection);
        const expiresAt = normalizeFlowExpiry(upstream.expiresAt);
        const flow = await createExternalAuthFlow(active, {
            purpose: 'passkey-login',
            provider: 'passkey',
            upstreamFlowToken: upstream.flowToken,
            request,
            runtime,
            nextPath: input.nextPath,
            expiresAt
        });
        return { flowId: flow.id, expiresAt, options: upstream.options };
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function finishAccountPasskeyLogin(
    input: { flowId: string; credential: Record<string, unknown> },
    request: Request
): Promise<AccountLoginAuthenticated> {
    const { flow, active, metadata } = await requireExternalAuthFlow(
        sanitizePlainText(input.flowId),
        'passkey-login',
        'passkey'
    );
    const upstreamFlowToken = await consumeAuthFlow(flow);
    try {
        const auth = await finishNewApiPasskeyLogin(active.connection, {
            flowToken: upstreamFlowToken,
            credential: input.credential
        });
        return await createSessionFromAuth(
            active,
            auth,
            request,
            metadata.runtime,
            auth.session?.loginMethod || 'passkey'
        );
    } catch (error) {
        throw toAccountGatewayError(error);
    } finally {
        await finishClaimedAuthFlow(flow.id);
    }
}

export async function loginAccountWithWechat(
    input: { code: string } & AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginAuthenticated> {
    await requireExternalLegalConsent(input);
    const { active } = await requireReadyAuthMethod('wechat');
    try {
        const auth = await loginNewApiWithWechat(active.connection, input.code.trim());
        return await createSessionFromAuth(active, auth, request, runtime, auth.session?.loginMethod || 'wechat');
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}

export async function loginAccountWithTelegram(
    authorization: NewApiTelegramAuthorization,
    consent: AccountLegalConsent,
    request: Request,
    runtime: AccountSessionRuntime = 'web'
): Promise<AccountLoginAuthenticated> {
    await requireExternalLegalConsent(consent);
    const { active } = await requireReadyAuthMethod('telegram');
    try {
        const auth = await loginNewApiWithTelegram(active.connection, authorization);
        return await createSessionFromAuth(active, auth, request, runtime, auth.session?.loginMethod || 'telegram');
    } catch (error) {
        throw toAccountGatewayError(error);
    }
}
