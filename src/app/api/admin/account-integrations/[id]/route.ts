import {
    accountIntegrationLifecycleSchema,
    accountIntegrationUpdateSchema
} from '@/lib/server/account-integration-schemas';
import {
    deleteAccountIntegrationAdmin,
    getAccountIntegrationAdmin,
    updateAccountIntegrationAdmin,
    type AccountIntegrationAdminActor
} from '@/lib/server/account-integrations';
import { adminJsonError, parseAdminJson, requireAdminApi } from '@/lib/server/admin-api';
import { NextRequest, NextResponse } from 'next/server';

type Params = { params: Promise<{ id: string }> };

function toActor(
    session: Awaited<ReturnType<typeof requireAdminApi>>,
    request: NextRequest
): AccountIntegrationAdminActor {
    return { userId: session.id, email: session.email, role: session.role, request };
}

export async function GET(request: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        await requireAdminApi(request, { roles: ['owner', 'admin', 'viewer'] });
        const integration = await getAccountIntegrationAdmin(id);
        if (!integration) return NextResponse.json({ error: 'New API 集成不存在。' }, { status: 404 });
        return NextResponse.json({ integration });
    } catch (error) {
        return adminJsonError(error);
    }
}

export async function PUT(request: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        const session = await requireAdminApi(request, { mutation: true, roles: ['owner', 'admin'] });
        const input = await parseAdminJson(request, accountIntegrationUpdateSchema);
        const integration = await updateAccountIntegrationAdmin(id, input, toActor(session, request));
        if (!integration) return NextResponse.json({ error: 'New API 集成不存在。' }, { status: 404 });
        return NextResponse.json({ integration });
    } catch (error) {
        return adminJsonError(error);
    }
}

export async function DELETE(request: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        const session = await requireAdminApi(request, { mutation: true, roles: ['owner'] });
        const input = await parseAdminJson(request, accountIntegrationLifecycleSchema);
        const ok = await deleteAccountIntegrationAdmin(id, input, toActor(session, request));
        if (!ok) return NextResponse.json({ error: 'New API 集成不存在。' }, { status: 404 });
        return NextResponse.json({ ok: true });
    } catch (error) {
        return adminJsonError(error);
    }
}
