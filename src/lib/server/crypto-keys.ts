import crypto from 'node:crypto';

export type CryptoKeyDomain =
    | 'account-secrets'
    | 'managed-task-config'
    | 'managed-task-execution'
    | 'short-link-target'
    | 'short-link-passphrase-pepper'
    | 'short-link-visit-salt';

const HKDF_SALT = Buffer.from('gpt-image-playground:v3:hkdf-salt', 'utf8');
const MIN_PRODUCTION_SECRET_BYTES = 16;

const DOMAIN_ENV_PRECEDENCE: Record<CryptoKeyDomain, readonly string[]> = {
    'account-secrets': ['ACCOUNT_GATEWAY_SECRET', 'APP_ENCRYPTION_MASTER_KEY', 'BETTER_AUTH_SECRET'],
    'managed-task-config': ['MANAGED_TASK_CONFIG_SECRET', 'APP_ENCRYPTION_MASTER_KEY', 'BETTER_AUTH_SECRET'],
    'managed-task-execution': [
        'MANAGED_TASK_EXECUTION_CREDENTIAL_SECRET',
        'MANAGED_TASK_CONFIG_SECRET',
        'APP_ENCRYPTION_MASTER_KEY',
        'BETTER_AUTH_SECRET'
    ],
    'short-link-target': ['SHORT_LINK_TARGET_SECRET', 'APP_ENCRYPTION_MASTER_KEY', 'BETTER_AUTH_SECRET'],
    'short-link-passphrase-pepper': [
        'SHORT_LINK_PASSPHRASE_PEPPER',
        'APP_ENCRYPTION_MASTER_KEY',
        'BETTER_AUTH_SECRET'
    ],
    'short-link-visit-salt': ['SHORT_LINK_VISIT_SALT', 'APP_ENCRYPTION_MASTER_KEY', 'BETTER_AUTH_SECRET']
};

function resolveMasterSecretForDomain(domain: CryptoKeyDomain, env: NodeJS.ProcessEnv = process.env): string {
    const candidates = DOMAIN_ENV_PRECEDENCE[domain];
    for (const key of candidates) {
        const value = env[key]?.trim();
        if (!value) continue;
        if (env.NODE_ENV === 'production' && Buffer.byteLength(value, 'utf8') < MIN_PRODUCTION_SECRET_BYTES) {
            throw new Error(`生产环境密钥 ${key} 长度不足（至少需要 ${MIN_PRODUCTION_SECRET_BYTES} 字节）。`);
        }
        return value;
    }

    throw new Error(`缺少加密主密钥（请配置 ${candidates[0]} 或 APP_ENCRYPTION_MASTER_KEY），已拒绝降级处理。`);
}

export function deriveDomainKey(
    domain: CryptoKeyDomain,
    purpose?: string,
    env: NodeJS.ProcessEnv = process.env
): Buffer {
    const masterSecret = resolveMasterSecretForDomain(domain, env);
    const normalizedPurpose = purpose?.trim();
    const info = normalizedPurpose
        ? `gpt-image-playground:v3:${domain}:${normalizedPurpose}`
        : `gpt-image-playground:v3:${domain}`;

    return Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(masterSecret, 'utf8'), HKDF_SALT, Buffer.from(info, 'utf8'), 32)
    );
}
