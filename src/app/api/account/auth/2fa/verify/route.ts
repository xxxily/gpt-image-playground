import {
    accountJsonError,
    accountLoginJson,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { accountTwoFactorVerifySchema } from '@/lib/server/account-schemas';
import { completeAccountTwoFactor, normalizeAccountRuntime } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountTwoFactorVerifySchema);
        enforceAccountRateLimit(request, '2fa', 10, 10 * 60 * 1000, input.flowId);
        const result = await completeAccountTwoFactor(
            input.flowId,
            input.code,
            request,
            normalizeAccountRuntime(input.runtime)
        );
        return accountLoginJson(request, result);
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
