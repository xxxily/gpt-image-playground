import {
    accountJson,
    accountJsonError,
    accountOptions,
    assertAccountMutationOrigin,
    enforceAccountRateLimit
} from '@/lib/server/account-api';
import { AccountGatewayError, toAccountGatewayError } from '@/lib/server/account-errors';
import { getActiveAccountIntegration } from '@/lib/server/account-integrations';
import {
    appendClearedAccountPasswordResetCookie,
    readAccountPasswordResetEnvelope,
    revokeSessionsAfterPasswordReset
} from '@/lib/server/account-password-reset';
import { confirmNewApiPasswordReset, NewApiAdapterError } from '@/lib/server/new-api-adapter';
import { createServerLogger } from '@/lib/server/server-logger';
import { NextRequest } from 'next/server';

const logger = createServerLogger('api.account.auth.password-reset.confirm');

function resetError(error: unknown): AccountGatewayError {
    if (error instanceof NewApiAdapterError && [400, 401, 404].includes(error.status)) {
        return new AccountGatewayError('密码重置链接无效或已过期。', 400, 'invalid_reset_link', false);
    }
    return toAccountGatewayError(error);
}

export async function POST(request: NextRequest) {
    try {
        assertAccountMutationOrigin(request);
        const envelope = readAccountPasswordResetEnvelope(request);
        if (!envelope) throw new AccountGatewayError('密码重置链接无效或已过期。', 400, 'invalid_reset_link', false);
        enforceAccountRateLimit(request, 'password-reset-confirm', 5, 15 * 60 * 1000, envelope.email);
        const active = await getActiveAccountIntegration();
        if (
            !active ||
            active.record.id !== envelope.integrationId ||
            active.record.integrationEpoch !== envelope.integrationEpoch
        ) {
            throw new AccountGatewayError('账户身份域已发生变化，请重新申请密码重置。', 409, 'conflict', false);
        }
        const password = await confirmNewApiPasswordReset(active.connection, envelope);
        let revokedSessionCount: number | null = null;
        let sessionRevocationIncomplete = false;
        try {
            revokedSessionCount = await revokeSessionsAfterPasswordReset(envelope);
        } catch (revokeError) {
            sessionRevocationIncomplete = true;
            logger.error('session revocation after password reset failed', { error: revokeError });
        }
        const response = accountJson(request, { password, revokedSessionCount, sessionRevocationIncomplete });
        appendClearedAccountPasswordResetCookie(response, request);
        return response;
    } catch (error) {
        const mapped = resetError(error);
        const response = accountJsonError(request, mapped);
        if (mapped.code === 'invalid_reset_link' || mapped.code === 'conflict') {
            appendClearedAccountPasswordResetCookie(response, request);
        }
        return response;
    }
}

export const OPTIONS = accountOptions;
