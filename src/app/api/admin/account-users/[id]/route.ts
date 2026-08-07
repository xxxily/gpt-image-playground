import { getAccountAdminUser } from '@/lib/server/account-admin-users';
import { adminJsonError, requireAdminApi } from '@/lib/server/admin-api';
import { NextRequest, NextResponse } from 'next/server';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
    try {
        const session = await requireAdminApi(request, { roles: ['owner', 'admin', 'viewer'] });
        const { id } = await params;
        const result = await getAccountAdminUser(request.nextUrl.searchParams.get('integrationId') || undefined, id);
        return NextResponse.json({ ...result, actorRole: session.role });
    } catch (error) {
        return adminJsonError(error);
    }
}
