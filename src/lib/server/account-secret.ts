import { deriveDomainKey } from '@/lib/server/crypto-keys';
import crypto from 'node:crypto';

const ENVELOPE_VERSION = 'v1';

function getEncryptionKey(purpose: string): Buffer {
    return deriveDomainKey('account-secrets', purpose);
}

export function encryptAccountSecret(value: string, purpose: string): string {
    const normalizedPurpose = purpose.trim();
    if (!normalizedPurpose) throw new Error('账户密钥用途不能为空。');

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(normalizedPurpose), iv);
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
    const normalizedPurpose = purpose.trim();
    if (!normalizedPurpose) throw new Error('账户密钥用途不能为空。');
    const [version, ivValue, tagValue, encryptedValue] = value.split(':');
    if (version !== ENVELOPE_VERSION || !ivValue || !tagValue || !encryptedValue) return null;

    const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        getEncryptionKey(normalizedPurpose),
        Buffer.from(ivValue, 'base64url')
    );
    decipher.setAAD(Buffer.from(`gpt-image-account:${normalizedPurpose}`));
    decipher.setAuthTag(Buffer.from(tagValue, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encryptedValue, 'base64url')), decipher.final()]).toString(
        'utf8'
    );
}

export function accountSecretFingerprint(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
}
