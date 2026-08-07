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
import { accountEmailVerificationSchema } from '@/lib/server/account-schemas';
import { sendNewApiEmailVerification } from '@/lib/server/new-api-adapter';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountEmailVerificationSchema);
        enforceAccountRateLimit(request, 'verification', 5, 10 * 60 * 1000, input.email);
        const capabilities = await getActiveAccountIntegrationPublicSummary();
        if (!capabilities.emailVerificationEnabled) {
            throw new AccountGatewayError('当前实例未启用邮箱验证。', 409, 'conflict', false);
        }
        const active = await getActiveAccountIntegration();
        if (!active) throw new AccountGatewayError('账户服务尚未配置。', 503, 'integration_unavailable', true);
        await sendNewApiEmailVerification(active.connection, input);
        return accountJson(request, { sent: true });
    } catch (error) {
        return accountJsonError(request, toAccountGatewayError(error));
    }
}

export const OPTIONS = accountOptions;
