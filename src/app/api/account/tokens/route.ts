import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit,
    parseAccountJson
} from '@/lib/server/account-api';
import { createAccountToken, listAccountTokens, updateAccountToken } from '@/lib/server/account-data';
import {
    accountTokenCreateSchema,
    accountTokenDeleteSchema,
    accountTokenUpdateSchema
} from '@/lib/server/account-schemas';
import { deleteAccountTokenForUser, resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        const context = await resolveAccountSession(request, { syncUser: false });
        const page = Math.max(1, Number(request.nextUrl.searchParams.get('page') || 1));
        const pageSize = Math.max(1, Math.min(100, Number(request.nextUrl.searchParams.get('pageSize') || 50)));
        return accountJson(request, await listAccountTokens(context, page, pageSize));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        enforceAccountRateLimit(request, 'token-create', 20, 60 * 60 * 1000);
        const input = await parseAccountJson(request, accountTokenCreateSchema);
        const context = await resolveAccountSession(request, { syncUser: false });
        return accountJson(request, { token: await createAccountToken(context, input) }, { status: 201 });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export async function PATCH(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountTokenUpdateSchema);
        const context = await resolveAccountSession(request, { syncUser: false });
        return accountJson(request, { token: await updateAccountToken(context, input) });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export async function DELETE(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountTokenDeleteSchema);
        const context = await resolveAccountSession(request, { syncUser: false });
        await deleteAccountTokenForUser(context, input.tokenId);
        return accountJson(request, { ok: true });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
