import { afterEach, describe, expect, it, vi } from 'vitest';

const originalSecret = process.env.ACCOUNT_GATEWAY_SECRET;

afterEach(() => {
    vi.resetModules();
    if (originalSecret === undefined) delete process.env.ACCOUNT_GATEWAY_SECRET;
    else process.env.ACCOUNT_GATEWAY_SECRET = originalSecret;
});

describe('account secret envelope', () => {
    it('encrypts with purpose-bound authenticated encryption', async () => {
        process.env.ACCOUNT_GATEWAY_SECRET = 'account-secret-test-value';
        const { decryptAccountSecret, encryptAccountSecret } = await import('@/lib/server/account-secret');
        const plaintext = 'sk-sensitive-value';
        const ciphertext = encryptAccountSecret(plaintext, 'token');

        expect(ciphertext).toMatch(/^v1:/u);
        expect(ciphertext).not.toContain(plaintext);
        expect(decryptAccountSecret(ciphertext, 'token')).toBe(plaintext);
        expect(() => decryptAccountSecret(ciphertext, 'session')).toThrow();
    });
});
