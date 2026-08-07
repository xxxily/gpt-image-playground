import {
    accountJsonError,
    accountLoginJson,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { accountLoginSchema } from '@/lib/server/account-schemas';
import { loginAccountWithPassword, normalizeAccountRuntime } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountLoginSchema);
        enforceAccountRateLimit(request, 'login', 10, 10 * 60 * 1000, input.username);
        const result = await loginAccountWithPassword(input, request, normalizeAccountRuntime(input.runtime));
        return accountLoginJson(request, result);
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
