import { accountAdminUserActionSchema } from '@/lib/server/account-admin-user-schemas';
import { runAccountAdminUserAction, type AccountAdminUserDto } from '@/lib/server/account-admin-users';
import { AdminApiError, adminJsonError, parseAdminJson, requireAdminApi } from '@/lib/server/admin-api';
import type { AccountIntegrationAdminActor } from '@/lib/server/account-integrations';
import { NextRequest, NextResponse } from 'next/server';

type Params = { params: Promise<{ id: string }> };

function toActor(
    session: Awaited<ReturnType<typeof requireAdminApi>>,
    request: NextRequest
): AccountIntegrationAdminActor {
    return { userId: session.id, email: session.email, role: session.role, request };
}

export async function POST(request: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        const session = await requireAdminApi(request, { mutation: true, roles: ['owner', 'admin'] });
        const input = await parseAdminJson(request, accountAdminUserActionSchema);
        if ((input.action === 'reset-passkey' || input.action === 'reset-2fa') && session.role !== 'owner') {
            throw new AdminApiError('只有 Owner 可以重置用户安全凭证。', 403);
        }
        const result = await runAccountAdminUserAction(
            request.nextUrl.searchParams.get('integrationId') || undefined,
            id,
            input as Parameters<typeof runAccountAdminUserAction>[2],
            toActor(session, request)
        );
        return NextResponse.json(result satisfies { user: AccountAdminUserDto; integration: unknown });
    } catch (error) {
        return adminJsonError(error);
    }
}
