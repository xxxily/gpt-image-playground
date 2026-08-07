import { accountJson, accountJsonError, accountOptions, assertAccountMutationOrigin } from '@/lib/server/account-api';
import {
    appendClearedAccountSessionCookie,
    logoutAccountSession,
    resolveAccountSession
} from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const context = await resolveAccountSession(request, { refresh: false, syncUser: false });
        await logoutAccountSession(context);
        const response = accountJson(request, { ok: true });
        appendClearedAccountSessionCookie(response, request);
        return response;
    } catch (error) {
        const response = accountJsonError(request, error);
        appendClearedAccountSessionCookie(response, request);
        return response;
    }
}

export const OPTIONS = accountOptions;
