import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { revealAccountToken } from '@/lib/server/account-data';
import { accountTokenRevealSchema } from '@/lib/server/account-schemas';
import { resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
    try {
        assertAccountMutationOrigin(request);
        const { id } = await params;
        const input = await parseAccountJson(request, accountTokenRevealSchema);
        enforceAccountRateLimit(request, 'token-reveal', 5, 10 * 60 * 1000, id);
        const context = await resolveAccountSession(request, { syncUser: false });
        return accountJson(request, await revealAccountToken(context, id, input));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
