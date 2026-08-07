import { toAccountGatewayError } from '@/lib/server/account-errors';
import { appendAccountSessionCookie, completeAccountOAuthLogin } from '@/lib/server/account-session';
import { NextRequest, NextResponse } from 'next/server';

type Params = { params: Promise<{ provider: string }> };

function loginRedirect(request: NextRequest, errorCode: string): NextResponse {
    const target = new URL('/account/login', request.url);
    target.searchParams.set('authError', errorCode);
    return NextResponse.redirect(target);
}

export async function GET(request: NextRequest, { params }: Params) {
    const { provider } = await params;
    const state = request.nextUrl.searchParams.get('state') || '';
    try {
        const { authentication, nextPath } = await completeAccountOAuthLogin(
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
            return loginRedirect(request, 'callback_not_configured');
        }
        const response = NextResponse.redirect(new URL(nextPath, request.url));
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
