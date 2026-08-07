import { listAccountAdminUsers } from '@/lib/server/account-admin-users';
import { adminJsonError, requireAdminApi } from '@/lib/server/admin-api';
import { NextRequest, NextResponse } from 'next/server';

function boundedInteger(value: string | null, fallback: number, min: number, max: number): number {
    const parsed = Number.parseInt(value || '', 10);
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
}

export async function GET(request: NextRequest) {
    try {
        const session = await requireAdminApi(request, { roles: ['owner', 'admin', 'viewer'] });
        const query = request.nextUrl.searchParams;
        const result = await listAccountAdminUsers({
            integrationId: query.get('integrationId') || undefined,
            page: boundedInteger(query.get('page'), 1, 1, 100_000),
            pageSize: boundedInteger(query.get('pageSize'), 20, 1, 100),
            keyword: query.get('keyword') || undefined,
            group: query.get('group') || undefined,
            role: query.get('role') || undefined,
            status: query.get('status') || undefined
        });
        return NextResponse.json({ ...result, actorRole: session.role });
    } catch (error) {
        return adminJsonError(error);
    }
}
