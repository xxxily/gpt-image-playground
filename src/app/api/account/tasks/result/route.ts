import type { ManagedTaskImportRequest } from '@/lib/managed-task-types';
import { accountJson, accountJsonError, accountOptions, assertAccountMutationOrigin } from '@/lib/server/account-api';
import { resolveAccountSession } from '@/lib/server/account-session';
import { importAccountManagedTaskUserResult } from '@/lib/server/managed-task-execution';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const context = await resolveAccountSession(request, { syncUser: false });
        const body = (await request.json()) as ManagedTaskImportRequest;
        return accountJson(request, await importAccountManagedTaskUserResult(context, body));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
