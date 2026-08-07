import { AdminAccountApiError, adminAccountErrorMessage } from './admin-account-client';
import { describe, expect, it } from 'vitest';

const t = (key: string) => `translated:${key}`;

describe('adminAccountErrorMessage', () => {
    it('maps account integration error codes to localized messages', () => {
        const error = new AdminAccountApiError(
            '活动 New API 集成不存在或已切换。',
            409,
            'account_integration_unavailable'
        );

        expect(adminAccountErrorMessage(error, t)).toBe('translated:admin.account.errors.integrationUnavailable');
    });

    it('uses status fallbacks for authorization errors', () => {
        const error = new AdminAccountApiError('需要登录管理后台。', 401, 'unknown_error');

        expect(adminAccountErrorMessage(error, t)).toBe('translated:admin.account.errors.authenticationRequired');
    });

    it('does not expose unknown server messages', () => {
        const error = new AdminAccountApiError('private upstream error detail', 500, 'unknown_error');

        expect(adminAccountErrorMessage(error, t)).toBe('translated:admin.account.common.operationFailed');
    });
});
