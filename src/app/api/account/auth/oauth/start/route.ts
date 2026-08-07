import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { AccountGatewayError } from '@/lib/server/account-errors';
import { accountOAuthStartSchema } from '@/lib/server/account-schemas';
import { normalizeAccountRuntime, startAccountOAuthLogin } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountOAuthStartSchema);
        const runtime = normalizeAccountRuntime(input.runtime);
        if (runtime !== 'web') {
            throw new AccountGatewayError('扩展登录暂不支持从桌面或移动客户端发起。', 409, 'callback_not_configured', false);
        }
        enforceAccountRateLimit(request, 'oauth-start', 20, 10 * 60 * 1000, input.providerSlug || input.method);
        return accountJson(request, await startAccountOAuthLogin(input, request, runtime));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
