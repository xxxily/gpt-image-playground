import { accountIntegrationCreateSchema } from '@/lib/server/account-integration-schemas';
import {
    createAccountIntegrationAdmin,
    listAccountIntegrationsAdmin,
    type AccountIntegrationAdminActor
} from '@/lib/server/account-integrations';
import { adminJsonError, parseAdminJson, requireAdminApi } from '@/lib/server/admin-api';
import { NextRequest, NextResponse } from 'next/server';

function toActor(
    session: Awaited<ReturnType<typeof requireAdminApi>>,
    request: NextRequest
): AccountIntegrationAdminActor {
    return { userId: session.id, email: session.email, role: session.role, request };
}

export async function GET(request: NextRequest) {
    try {
        const session = await requireAdminApi(request, { roles: ['owner', 'admin', 'viewer'] });
        return NextResponse.json({ integrations: await listAccountIntegrationsAdmin(), actorRole: session.role });
    } catch (error) {
        return adminJsonError(error);
    }
}

export async function POST(request: NextRequest) {
    try {
        const session = await requireAdminApi(request, { mutation: true, roles: ['owner', 'admin'] });
        const input = await parseAdminJson(request, accountIntegrationCreateSchema);
        const integration = await createAccountIntegrationAdmin(input, toActor(session, request));
        return NextResponse.json({ integration });
    } catch (error) {
        return adminJsonError(error);
    }
}
