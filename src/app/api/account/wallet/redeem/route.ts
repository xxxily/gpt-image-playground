import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { redeemAccountWallet } from '@/lib/server/account-data';
import { accountWalletRedeemSchema } from '@/lib/server/account-schemas';
import { resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        enforceAccountRateLimit(request, 'wallet-redeem', 10, 10 * 60 * 1000);
        const input = await parseAccountJson(request, accountWalletRedeemSchema);
        const context = await resolveAccountSession(request);
        return accountJson(request, { addedQuota: await redeemAccountWallet(context, input.code) });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
