import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    parseAccountJson
} from '@/lib/server/account-api';
import { accountSessionDeleteSchema } from '@/lib/server/account-schemas';
import {
    listAccountSessions,
    resolveAccountSession,
    revokeAccountSession,
    revokeOtherAccountSessions
} from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        const context = await resolveAccountSession(request, { syncUser: false });
        return accountJson(request, { sessions: await listAccountSessions(context) });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export async function DELETE(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const input = await parseAccountJson(request, accountSessionDeleteSchema);
        const context = await resolveAccountSession(request, { syncUser: false });
        if (input.revokeOthers) {
            return accountJson(request, { ok: true, revokedCount: await revokeOtherAccountSessions(context) });
        }
        const ok = await revokeAccountSession(context, input.sessionId || '');
        return accountJson(request, { ok }, { status: ok ? 200 : 404 });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
