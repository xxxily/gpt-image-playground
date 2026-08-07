import { NewApiAdapterError } from '@/lib/server/new-api-adapter';

export type AccountGatewayErrorCode =
    | 'integration_unavailable'
    | 'integration_incompatible'
    | 'authentication_required'
    | 'authentication_pending'
    | 'invalid_credentials'
    | 'upstream_rate_limited'
    | 'upstream_forbidden'
    | 'quota_insufficient'
    | 'token_unavailable'
    | 'security_step_up_required'
    | 'callback_not_configured'
    | 'invalid_reset_link'
    | 'task_unavailable'
    | 'invalid_request'
    | 'conflict'
    | 'upstream_error';

export class AccountGatewayError extends Error {
    constructor(
        message: string,
        public readonly status: number,
        public readonly code: AccountGatewayErrorCode,
        public readonly retryable = false,
        public readonly messageKey = `account.errors.${code}`,
        public readonly details?: Record<string, unknown>
    ) {
        super(message);
    }
}

export function toAccountGatewayError(error: unknown): AccountGatewayError {
    if (error instanceof AccountGatewayError) return error;
    if (error instanceof NewApiAdapterError) {
        if (error.status === 401) {
            return new AccountGatewayError('登录状态已失效。', 401, 'authentication_required', false);
        }
        if (error.status === 403) {
            return new AccountGatewayError('上游拒绝了当前操作。', 403, 'upstream_forbidden', false);
        }
        if (error.status === 429) {
            return new AccountGatewayError('请求过于频繁，请稍后重试。', 429, 'upstream_rate_limited', true);
        }
        if (error.code === 'upstream_unreachable' || error.code === 'upstream_timeout') {
            return new AccountGatewayError('账户服务暂时不可用。', 503, 'integration_unavailable', true);
        }
        if (error.code === 'upstream_invalid_json' || error.code === 'upstream_invalid_auth') {
            return new AccountGatewayError('账户服务版本暂不兼容。', 502, 'integration_incompatible', false);
        }
        if (/quota|insufficient/iu.test(error.code)) {
            return new AccountGatewayError('账户额度不足。', 402, 'quota_insufficient', false);
        }
        if (error.status === 400 && /login|password|credential|用户名|密码|登录/iu.test(error.message)) {
            return new AccountGatewayError('用户名或密码不正确。', 401, 'invalid_credentials', false);
        }
        return new AccountGatewayError('账户服务请求失败。', 502, 'upstream_error', error.retryable);
    }
    return new AccountGatewayError(
        error instanceof Error ? error.message : '账户服务操作失败。',
        400,
        'invalid_request',
        false
    );
}
