import crypto from 'node:crypto';

const ENVELOPE_VERSION = 'v1';

function getAccountGatewaySecret(): string {
    const configured =
        process.env.ACCOUNT_GATEWAY_SECRET?.trim() ||
        process.env.BETTER_AUTH_SECRET?.trim() ||
        process.env.ADMIN_BOOTSTRAP_SECRET?.trim();
    if (!configured) {
        throw new Error('缺少 ACCOUNT_GATEWAY_SECRET 或 BETTER_AUTH_SECRET，无法保护 New API 账户凭证。');
    }
    return configured;
}

function getEncryptionKey(): Buffer {
    return crypto.createHash('sha256').update(getAccountGatewaySecret()).digest();
}

export function encryptAccountSecret(value: string, purpose: string): string {
    const normalizedPurpose = purpose.trim();
    if (!normalizedPurpose) throw new Error('账户密钥用途不能为空。');

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
    cipher.setAAD(Buffer.from(`gpt-image-account:${normalizedPurpose}`));
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
        ENVELOPE_VERSION,
        iv.toString('base64url'),
        tag.toString('base64url'),
        ciphertext.toString('base64url')
    ].join(':');
}

export function decryptAccountSecret(value: string | null | undefined, purpose: string): string | null {
    if (!value) return null;
    const [version, ivValue, tagValue, encryptedValue] = value.split(':');
    if (version !== ENVELOPE_VERSION || !ivValue || !tagValue || !encryptedValue) return null;

    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(ivValue, 'base64url'));
    decipher.setAAD(Buffer.from(`gpt-image-account:${purpose.trim()}`));
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encryptedValue, 'base64url')), decipher.final()]).toString(
        'utf8'
    );
}

export function accountSecretFingerprint(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
}
