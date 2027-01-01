import type { ManagedTaskResolveRequest } from '@/lib/managed-task-types';
import { isManagedTasksEnabled } from '@/lib/server/managed-task-auth';
import { resolveManagedTaskUserRequest } from '@/lib/server/managed-task-execution';
import { NextRequest, NextResponse } from 'next/server';

function jsonError(error: unknown, status = 400): NextResponse {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });
}

export async function POST(request: NextRequest) {
    try {
        const body = (await request.json().catch(() => null)) as ManagedTaskResolveRequest | null;
        if (!isManagedTasksEnabled()) {
            const fallbackMode = body?.defaultMode === 'direct' ? 'direct' : 'proxy';
            return NextResponse.json({
                mode: fallbackMode,
                reason: 'managed_tasks_disabled'
            });
        }
        if (!body) {
            return jsonError(new Error('Invalid managed task resolve payload.'), 400);
        }
        return NextResponse.json(await resolveManagedTaskUserRequest(body));
    } catch (error) {
        const message = error instanceof Error ? error.message : '';
        return jsonError(error, message.startsWith('Unauthorized:') ? 401 : 400);
    }
}
