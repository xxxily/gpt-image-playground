import type { ManagedTaskImportRequest } from '@/lib/managed-task-types';
import { accountJson, accountJsonError } from '@/lib/server/account-api';
import { readAccountSessionToken, resolveAccountSession } from '@/lib/server/account-session';
import { isManagedTasksEnabled } from '@/lib/server/managed-task-auth';
import {
    importAccountManagedTaskUserResult,
    importManagedTaskUserResult
} from '@/lib/server/managed-task-execution';
import { NextRequest, NextResponse } from 'next/server';

function jsonError(error: unknown, status = 400): NextResponse {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });
}

export async function POST(request: NextRequest) {
    const hasAccountToken = Boolean(readAccountSessionToken(request).token);
    try {
        if (!isManagedTasksEnabled()) {
            return NextResponse.json(
                { error: '托管任务功能未启用（MANAGED_TASKS_ENABLED=false）。', code: 'managed_tasks_disabled' },
                { status: 403 }
            );
        }
        const body = (await request.json()) as ManagedTaskImportRequest;
        if (hasAccountToken) {
            const context = await resolveAccountSession(request, { syncUser: false });
            return accountJson(request, await importAccountManagedTaskUserResult(context, body));
        }
        return NextResponse.json(await importManagedTaskUserResult(body));
    } catch (error) {
        if (hasAccountToken) return accountJsonError(request, error);
        const message = error instanceof Error ? error.message : '';
        return jsonError(error, message.startsWith('Unauthorized:') ? 401 : 400);
    }
}
