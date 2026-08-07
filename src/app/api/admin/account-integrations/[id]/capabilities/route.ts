import { getAccountIntegrationAdmin } from '@/lib/server/account-integrations';
import { adminJsonError, requireAdminApi } from '@/lib/server/admin-api';
import { NextRequest, NextResponse } from 'next/server';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
    try {
        const { id } = await params;
        await requireAdminApi(request, { roles: ['owner', 'admin', 'viewer'] });
        const integration = await getAccountIntegrationAdmin(id);
        if (!integration) return NextResponse.json({ error: 'New API 集成不存在。' }, { status: 404 });
        return NextResponse.json({
            integrationId: integration.id,
            integrationEpoch: integration.integrationEpoch,
            adapterProfile: integration.adapterProfile,
            upstreamVersion: integration.upstreamVersion,
            healthStatus: integration.healthStatus,
            lastCheckedAt: integration.lastCheckedAt,
            lastError: integration.lastError,
            capabilities: integration.capabilities,
            authMethods: integration.authMethods
        });
    } catch (error) {
        return adminJsonError(error);
    }
}
