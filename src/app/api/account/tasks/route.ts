import { accountJson, accountJsonError, accountOptions } from '@/lib/server/account-api';
import { resolveAccountSession } from '@/lib/server/account-session';
import { listAccountManagedTasks } from '@/lib/server/managed-task-execution';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        const context = await resolveAccountSession(request, { syncUser: false });
        const refresh = request.nextUrl.searchParams.get('refresh') !== 'false';
        return accountJson(request, { tasks: await listAccountManagedTasks(context, { refresh }) });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
