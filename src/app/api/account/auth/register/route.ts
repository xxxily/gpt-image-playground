import {
    accountJsonError,
    accountOptions,
    accountRegisterJson,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { AccountGatewayError } from '@/lib/server/account-errors';
import { getActiveAccountIntegrationPublicSummary } from '@/lib/server/account-integrations';
import { accountRegisterSchema } from '@/lib/server/account-schemas';
import { normalizeAccountRuntime, registerAccountWithPassword } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountRegisterSchema);
        enforceAccountRateLimit(request, 'register', 5, 60 * 60 * 1000, input.username);
        const capabilities = await getActiveAccountIntegrationPublicSummary();
        if (capabilities.userAgreementEnabled && input.userAgreementAccepted !== true) {
            throw new AccountGatewayError('请先同意用户协议。', 400, 'invalid_request', false);
        }
        if (capabilities.privacyPolicyEnabled && input.privacyPolicyAccepted !== true) {
            throw new AccountGatewayError('请先同意隐私政策。', 400, 'invalid_request', false);
        }
        const result = await registerAccountWithPassword(input, request, normalizeAccountRuntime(input.runtime));
        return accountRegisterJson(request, result);
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
