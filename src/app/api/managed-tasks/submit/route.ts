import type { ManagedTaskSubmitRequest } from '@/lib/managed-task-types';
import { accountJson, accountJsonError, accountOptions, assertAccountMutationOrigin } from '@/lib/server/account-api';
import { resolveAccountSession } from '@/lib/server/account-session';
import { isManagedTasksEnabled } from '@/lib/server/managed-task-auth';
import { submitManagedTaskUserRequest } from '@/lib/server/managed-task-execution';
import { NextRequest, NextResponse } from 'next/server';

function jsonError(error: unknown, status = 400): NextResponse {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });
}

export async function POST(request: NextRequest) {
    let accountMode = false;
    try {
        if (!isManagedTasksEnabled()) {
            return NextResponse.json(
                { error: '托管任务功能未启用（MANAGED_TASKS_ENABLED=false）。', code: 'managed_tasks_disabled' },
                { status: 403 }
            );
        }
        const body = (await request.json()) as ManagedTaskSubmitRequest;
        accountMode = body.credential?.mode === 'account-managed';
        if (accountMode) {
            assertAccountMutationOrigin(request);
            const context = await resolveAccountSession(request, { syncUser: false });
            return accountJson(request, await submitManagedTaskUserRequest(body, { accountContext: context }));
        }
        return NextResponse.json(await submitManagedTaskUserRequest(body));
    } catch (error) {
        if (accountMode) return accountJsonError(request, error);
        const message = error instanceof Error ? error.message : '';
        return jsonError(error, message.startsWith('Unauthorized:') ? 401 : 400);
    }
}

export const OPTIONS = accountOptions;
