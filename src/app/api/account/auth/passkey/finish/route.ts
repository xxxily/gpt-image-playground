import {
    accountJsonError,
    accountLoginJson,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { accountPasskeyFinishSchema } from '@/lib/server/account-schemas';
import { finishAccountPasskeyLogin } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountPasskeyFinishSchema);
        enforceAccountRateLimit(request, 'passkey-finish', 20, 10 * 60 * 1000, input.flowId);
        return accountLoginJson(request, await finishAccountPasskeyLogin(input, request));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
