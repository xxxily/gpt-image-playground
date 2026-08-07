import type { ManagedTaskQueryRequest } from '@/lib/managed-task-types';
import { accountJson, accountJsonError, accountOptions, assertAccountMutationOrigin } from '@/lib/server/account-api';
import { resolveAccountSession } from '@/lib/server/account-session';
import { queryAccountManagedTaskUserRequest } from '@/lib/server/managed-task-execution';
import { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const context = await resolveAccountSession(request, { syncUser: false });
        const body = (await request.json()) as ManagedTaskQueryRequest;
        return accountJson(request, await queryAccountManagedTaskUserRequest(context, body));
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
