import { accountJson, accountJsonError, accountOptions } from '@/lib/server/account-api';
import { resolveAccountSession } from '@/lib/server/account-session';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        const context = await resolveAccountSession(request);
        return accountJson(request, {
            user: context.user,
            integration: {
                id: context.integration.record.id,
                name: context.integration.record.name,
                publicBaseUrl: context.integration.record.publicBaseUrl,
                integrationEpoch: context.integration.record.integrationEpoch,
                healthStatus: context.integration.record.healthStatus
            }
        });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
