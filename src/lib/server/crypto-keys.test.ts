import { deriveDomainKey } from '@/lib/server/crypto-keys';
import { describe, expect, it } from 'vitest';

describe('M2 HKDF key domain separation and fail-closed policy', () => {
    it('derives cryptographically distinct 32-byte keys per domain from APP_ENCRYPTION_MASTER_KEY', () => {
        const env: NodeJS.ProcessEnv = {
            NODE_ENV: 'production',
            APP_ENCRYPTION_MASTER_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef'
        };

        const accountKey = deriveDomainKey('account-secrets', 'token', env);
        const taskConfigKey = deriveDomainKey('managed-task-config', 'service-auth-token', env);
        const taskExecKey = deriveDomainKey('managed-task-execution', 'execution-credential', env);
        const shortTargetKey = deriveDomainKey('short-link-target', 'target-url', env);
        const shortPepperKey = deriveDomainKey('short-link-passphrase-pepper', 'scrypt-pepper', env);
        const shortVisitKey = deriveDomainKey('short-link-visit-salt', 'visitor-hash', env);

        const keys = [accountKey, taskConfigKey, taskExecKey, shortTargetKey, shortPepperKey, shortVisitKey];
        for (const key of keys) {
            expect(key.byteLength).toBe(32);
        }
        const uniqueHexes = new Set(keys.map((key) => key.toString('hex')));
        expect(uniqueHexes.size).toBe(keys.length);
    });

    it('never falls back to ADMIN_BOOTSTRAP_SECRET and fails closed when no encryption secret is configured', () => {
        const envWithOnlyBootstrap: NodeJS.ProcessEnv = {
            NODE_ENV: 'test',
            ADMIN_BOOTSTRAP_SECRET: 'bootstrap-only-secret-should-never-be-used-for-encryption'
        };

        expect(() => deriveDomainKey('account-secrets', 'token', envWithOnlyBootstrap)).toThrow(/缺少加密主密钥/u);
        expect(() => deriveDomainKey('managed-task-config', 'service-auth-token', envWithOnlyBootstrap)).toThrow(
            /缺少加密主密钥/u
        );
        expect(() => deriveDomainKey('managed-task-execution', 'execution-credential', envWithOnlyBootstrap)).toThrow(
            /缺少加密主密钥/u
        );
        expect(() => deriveDomainKey('short-link-target', 'target-url', envWithOnlyBootstrap)).toThrow(
            /缺少加密主密钥/u
        );
        expect(() => deriveDomainKey('short-link-passphrase-pepper', 'scrypt-pepper', envWithOnlyBootstrap)).toThrow(
            /缺少加密主密钥/u
        );
    });

    it('rejects weak short secrets in production', () => {
        const weakProdEnv: NodeJS.ProcessEnv = {
            NODE_ENV: 'production',
            APP_ENCRYPTION_MASTER_KEY: 'short'
        };
        expect(() => deriveDomainKey('account-secrets', 'token', weakProdEnv)).toThrow(/长度不足/u);
    });
});
