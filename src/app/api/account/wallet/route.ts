import { accountJson, accountJsonError, accountOptions } from '@/lib/server/account-api';
import { getAccountWallet } from '@/lib/server/account-data';
import { resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        const context = await resolveAccountSession(request);
        return accountJson(request, { wallet: await getAccountWallet(context, request.nextUrl.searchParams) });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
