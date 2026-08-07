import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { AccountGatewayError } from '@/lib/server/account-errors';
import { accountPasskeyBeginSchema } from '@/lib/server/account-schemas';
import { beginAccountPasskeyLogin, normalizeAccountRuntime } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountPasskeyBeginSchema);
        const runtime = normalizeAccountRuntime(input.runtime);
        if (runtime !== 'web') {
            throw new AccountGatewayError('Passkey 暂不支持当前客户端运行时。', 409, 'callback_not_configured', false);
        }
        enforceAccountRateLimit(request, 'passkey-begin', 20, 10 * 60 * 1000);
        return accountJson(request, await beginAccountPasskeyLogin(input, request, runtime));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
