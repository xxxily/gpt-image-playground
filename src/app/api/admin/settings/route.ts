import { adminJsonError, requireAdminApi } from '@/lib/server/admin-api';
import { loadServerRuntimeSummary } from '@/lib/server/server-runtime-summary';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        await requireAdminApi(request, { roles: ['owner', 'admin'] });
        const summary = await loadServerRuntimeSummary();
        return NextResponse.json({ settings: summary });
    } catch (error) {
        return adminJsonError(error);
    }
}
