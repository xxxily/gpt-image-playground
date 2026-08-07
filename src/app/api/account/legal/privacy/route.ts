import { accountJson, accountJsonError, accountOptions } from '@/lib/server/account-api';
import { getAccountPrivacyPolicy } from '@/lib/server/account-data';
import { NextRequest } from 'next/server';

export async function GET(request: NextRequest) {
    try {
        return accountJson(request, { privacyPolicy: await getAccountPrivacyPolicy() });
    } catch (error) {
        return accountJsonError(request, error);
    }
}

export const OPTIONS = accountOptions;
