import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit
} from '@/lib/server/account-api';
import { reprovisionAccountDefaultToken } from '@/lib/server/account-data';
import { resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        enforceAccountRateLimit(request, 'token-provision', 5, 60 * 60 * 1000);
        const context = await resolveAccountSession(request, { syncUser: false });
        return accountJson(request, await reprovisionAccountDefaultToken(context));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
