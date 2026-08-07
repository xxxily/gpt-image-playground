import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit
} from '@/lib/server/account-api';
import { executeAccountImageRequest, parseAccountImageFormData } from '@/lib/server/account-images';
import { resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const context = await resolveAccountSession(request, { syncUser: false });
        enforceAccountRateLimit(request, 'images', 60, 60_000, context.shadowUser.id);
        return accountJson(
            request,
            await executeAccountImageRequest(context, await parseAccountImageFormData(request))
        );
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
export const runtime = 'nodejs';
