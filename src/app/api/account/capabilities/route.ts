import { accountJson, accountJsonError, accountOptions } from '@/lib/server/account-api';
import { getActiveAccountIntegrationPublicSummary } from '@/lib/server/account-integrations';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        return accountJson(request, await getActiveAccountIntegrationPublicSummary());
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
