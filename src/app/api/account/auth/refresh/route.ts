import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit
} from '@/lib/server/account-api';
import { appendAccountSessionCookie, refreshAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

function time(value: Date | number): number {
    return value instanceof Date ? value.getTime() : value;
}

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        enforceAccountRateLimit(request, 'refresh', 30, 10 * 60 * 1000);
        const refreshed = await refreshAccountSession(request);
        const runtime = refreshed.context.session.runtime;
        const expiresAt = time(refreshed.context.session.expiresAt);
        const response = accountJson(request, {
            session: {
                sessionId: refreshed.context.session.id,
                expiresAt,
                user: refreshed.context.user,
                ...(runtime === 'web' ? {} : { deviceToken: refreshed.token })
            }
        });
        if (runtime === 'web') appendAccountSessionCookie(response, refreshed.token, expiresAt, request);
        return response;
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
