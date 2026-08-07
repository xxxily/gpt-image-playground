import { getActiveAccountIntegration } from '@/lib/server/account-integrations';
import {
    appendAccountPasswordResetCookie,
    createAccountPasswordResetEnvelope
} from '@/lib/server/account-password-reset';
import { accountPasswordResetRequestSchema } from '@/lib/server/account-schemas';
import { getRequestPublicOrigin } from '@/lib/server/request-origin';
import { NextRequest, NextResponse } from 'next/server';

function redirectResponse(request: NextRequest, state?: 'invalid' | 'unavailable'): NextResponse {
    const target = new URL('/account/reset-password', getRequestPublicOrigin(request));
    if (state) target.searchParams.set('state', state);
    const response = NextResponse.redirect(target, 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    return response;
}

export async function GET(request: NextRequest) {
    const email = request.nextUrl.searchParams.get('email')?.trim() || '';
    const token = request.nextUrl.searchParams.get('token')?.trim() || '';
    const parsedEmail = accountPasswordResetRequestSchema.shape.email.safeParse(email);
    if (!parsedEmail.success || !token || token.length > 4096) return redirectResponse(request, 'invalid');
    const active = await getActiveAccountIntegration();
    if (!active) return redirectResponse(request, 'unavailable');
    try {
        const envelope = createAccountPasswordResetEnvelope({
            email: parsedEmail.data,
            token,
            integrationId: active.record.id,
            integrationEpoch: active.record.integrationEpoch
        });
        const response = redirectResponse(request);
        appendAccountPasswordResetCookie(response, envelope.value, envelope.expiresAt, request);
        return response;
    } catch {
        return redirectResponse(request, 'unavailable');
    }
}
