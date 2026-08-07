import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import {
    getActiveAccountIntegration,
    getActiveAccountIntegrationPublicSummary
} from '@/lib/server/account-integrations';
import { accountPasswordResetRequestSchema } from '@/lib/server/account-schemas';
import { sendNewApiPasswordResetEmail } from '@/lib/server/new-api-adapter';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountPasswordResetRequestSchema);
        enforceAccountRateLimit(request, 'password-reset-request', 3, 15 * 60 * 1000, input.email);
        const capabilities = await getActiveAccountIntegrationPublicSummary();
        if (!capabilities.configured) {
            throw new AccountGatewayError('账户服务尚未配置。', 503, 'integration_unavailable', true);
        }
        if (capabilities.turnstileEnabled && !input.turnstileToken) {
            throw new AccountGatewayError('请先完成人机验证。', 400, 'invalid_request', false);
        }
        const active = await getActiveAccountIntegration();
        if (!active) throw new AccountGatewayError('账户服务尚未配置。', 503, 'integration_unavailable', true);
        await sendNewApiPasswordResetEmail(active.connection, input);
        return accountJson(request, { sent: true });
    } catch (error) {
        return accountJsonError(request, toAccountGatewayError(error));
    }
}

export const OPTIONS = accountOptions;
