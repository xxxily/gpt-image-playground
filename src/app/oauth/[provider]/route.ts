import { toAccountGatewayError } from '@/lib/server/account-errors';
import {
    appendAccountSessionCookie,
    completeAccountOAuthLogin,
    normalizeNextPath,
    resolveAccountOAuthRedirectOrigin
} from '@/lib/server/account-session';
import { NextRequest, NextResponse } from 'next/server';

type Params = { params: Promise<{ provider: string }> };

function loginRedirect(request: NextRequest, errorCode: string, preferredOrigin?: string | null): NextResponse {
    const target = new URL('/account/login', resolveAccountOAuthRedirectOrigin(request, preferredOrigin));
    target.searchParams.set('authError', errorCode);
    return NextResponse.redirect(target);
}

export async function GET(request: NextRequest, { params }: Params) {
    const { provider } = await params;
    const state = request.nextUrl.searchParams.get('state') || '';
    try {
        const { authentication, nextPath, redirectOrigin } = await completeAccountOAuthLogin(
            {
                provider,
                state,
                code: request.nextUrl.searchParams.get('code') || undefined,
                error: request.nextUrl.searchParams.get('error') || undefined,
                errorDescription: request.nextUrl.searchParams.get('error_description') || undefined
            },
            request
        );
        if (authentication.session.deviceToken) {
            return loginRedirect(request, 'callback_not_configured', redirectOrigin);
        }
        const safePath = normalizeNextPath(nextPath);
        const response = NextResponse.redirect(
            new URL(safePath, resolveAccountOAuthRedirectOrigin(request, redirectOrigin))
        );
        appendAccountSessionCookie(
            response,
            authentication.sessionToken,
            authentication.session.expiresAt,
            request
        );
        return response;
    } catch (error) {
        return loginRedirect(request, toAccountGatewayError(error).code);
    }
}
