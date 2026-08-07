import {
    accountJsonError,
    accountLoginJson,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { accountTelegramLoginSchema } from '@/lib/server/account-schemas';
import { loginAccountWithTelegram, normalizeAccountRuntime } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountTelegramLoginSchema);
        enforceAccountRateLimit(request, 'telegram-login', 10, 10 * 60 * 1000, String(input.authorization.id));
        return accountLoginJson(
            request,
            await loginAccountWithTelegram(input.authorization, input, request, normalizeAccountRuntime(input.runtime))
        );
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
