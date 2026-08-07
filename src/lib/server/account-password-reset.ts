import { decryptAccountSecret, encryptAccountSecret } from '@/lib/server/account-secret';
import { recordAuditLog } from '@/lib/server/audit';
import { getSqliteClient } from '@/lib/server/db';
import { hashSha256Hex } from '@/lib/server/security';

export const ACCOUNT_PASSWORD_RESET_COOKIE = 'gpt_image_account_password_reset';
const COOKIE_PATH = '/api/account/auth/password-reset';
const ENVELOPE_PURPOSE = 'password-reset-callback';
const ENVELOPE_TTL_MS = 10 * 60 * 1000;

export type AccountPasswordResetEnvelope = {
    email: string;
    token: string;
    integrationId: string;
    integrationEpoch: number;
    expiresAt: number;
};

function readCookie(request: Request, name: string): string | null {
    const header = request.headers.get('cookie');
    if (!header) return null;
    for (const segment of header.split(';')) {
        const separator = segment.indexOf('=');
        if (separator < 0 || segment.slice(0, separator).trim() !== name) continue;
        try {
            return decodeURIComponent(segment.slice(separator + 1).trim());
        } catch {
            return null;
        }
    }
    return null;
}

function isEnvelope(value: unknown): value is AccountPasswordResetEnvelope {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<AccountPasswordResetEnvelope>;
    return (
        typeof candidate.email === 'string' &&
        candidate.email.length > 0 &&
        candidate.email.length <= 320 &&
        typeof candidate.token === 'string' &&
        candidate.token.length > 0 &&
        candidate.token.length <= 4096 &&
        typeof candidate.integrationId === 'string' &&
        candidate.integrationId.length > 0 &&
        Number.isSafeInteger(candidate.integrationEpoch) &&
        Number.isSafeInteger(candidate.expiresAt)
    );
}

export function createAccountPasswordResetEnvelope(input: {
    email: string;
    token: string;
    integrationId: string;
    integrationEpoch: number;
    now?: number;
}): { value: string; expiresAt: number } {
    const now = input.now ?? Date.now();
    const envelope: AccountPasswordResetEnvelope = {
        email: input.email.trim().toLowerCase(),
        token: input.token.trim(),
        integrationId: input.integrationId,
        integrationEpoch: input.integrationEpoch,
        expiresAt: now + ENVELOPE_TTL_MS
    };
    return {
        value: encryptAccountSecret(JSON.stringify(envelope), ENVELOPE_PURPOSE),
        expiresAt: envelope.expiresAt
    };
}

export function readAccountPasswordResetEnvelope(
    request: Request,
    now = Date.now()
): AccountPasswordResetEnvelope | null {
    const encrypted = readCookie(request, ACCOUNT_PASSWORD_RESET_COOKIE);
    if (!encrypted) return null;
    try {
        const decrypted = decryptAccountSecret(encrypted, ENVELOPE_PURPOSE);
        if (!decrypted) return null;
        const parsed = JSON.parse(decrypted) as unknown;
        if (!isEnvelope(parsed) || parsed.expiresAt <= now) return null;
        return parsed;
    } catch {
        return null;
    }
}

function cookieAttributes(value: string, expiresAt: number, request: Request): string[] {
    const secure = process.env.NODE_ENV === 'production' || request.url.startsWith('https:');
    const attributes = [
        `${ACCOUNT_PASSWORD_RESET_COOKIE}=${encodeURIComponent(value)}`,
        `Path=${COOKIE_PATH}`,
        'HttpOnly',
        'SameSite=Lax',
        `Max-Age=${Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))}`,
        `Expires=${new Date(expiresAt).toUTCString()}`
    ];
    if (secure) attributes.push('Secure');
    return attributes;
}

export function appendAccountPasswordResetCookie(
    response: Response,
    value: string,
    expiresAt: number,
    request: Request
): void {
    response.headers.append('Set-Cookie', cookieAttributes(value, expiresAt, request).join('; '));
}

export function appendClearedAccountPasswordResetCookie(response: Response, request: Request): void {
    response.headers.append('Set-Cookie', cookieAttributes('', 0, request).join('; '));
}

export async function revokeSessionsAfterPasswordReset(envelope: AccountPasswordResetEnvelope): Promise<number> {
    const now = Date.now();
    const result = getSqliteClient()
        .prepare(
            `UPDATE "account_sessions"
             SET "status" = 'revoked', "revokedAt" = ?, "updatedAt" = ?
             WHERE "integrationId" = ? AND "integrationEpoch" = ? AND "status" = 'active'
               AND "shadowUserId" IN (
                   SELECT "id" FROM "account_shadow_users"
                   WHERE "integrationId" = ? AND "integrationEpoch" = ? AND LOWER("email") = LOWER(?)
               );`
        )
        .run(
            now,
            now,
            envelope.integrationId,
            envelope.integrationEpoch,
            envelope.integrationId,
            envelope.integrationEpoch,
            envelope.email
        );
    const revokedSessionCount = Number(result.changes || 0);
    try {
        await recordAuditLog({
            actorUserId: null,
            actorType: 'system',
            action: 'account_password_reset',
            targetType: 'account_shadow_user',
            targetId: `${envelope.integrationId}:${envelope.integrationEpoch}:${hashSha256Hex(envelope.email).slice(0, 16)}`,
            metadata: {
                integrationId: envelope.integrationId,
                integrationEpoch: envelope.integrationEpoch,
                revokedSessionCount
            }
        });
    } catch {
        console.error('[account] password reset audit write failed');
    }
    return revokedSessionCount;
}
