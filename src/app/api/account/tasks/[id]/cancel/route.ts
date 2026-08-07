import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit
} from '@/lib/server/account-api';
import { resolveAccountSession } from '@/lib/server/account-session';
import { controlAccountManagedTask } from '@/lib/server/managed-task-execution';
import { NextRequest } from 'next/server';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
    try {
        assertAccountMutationOrigin(request);
        const { id } = await params;
        enforceAccountRateLimit(request, 'account-task-cancel', 20, 10 * 60 * 1000, id);
        const context = await resolveAccountSession(request, { syncUser: false });
        return accountJson(request, { task: await controlAccountManagedTask(context, id, 'cancel') });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
