import {
    accountJsonError,
    accountLoginJson,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { accountWechatLoginSchema } from '@/lib/server/account-schemas';
import { loginAccountWithWechat, normalizeAccountRuntime } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountWechatLoginSchema);
        enforceAccountRateLimit(request, 'wechat-login', 10, 10 * 60 * 1000, input.code);
        return accountLoginJson(
            request,
            await loginAccountWithWechat(input, request, normalizeAccountRuntime(input.runtime))
        );
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
