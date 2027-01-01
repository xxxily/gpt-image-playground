import { describe, expect, it } from 'vitest';
import {
    CONFIG_SCHEMA_VERSION,
    buildExportedConfig,
    maskSecrets,
    maskUrlCredentials,
    validateImportedConfig
} from './config-export';
import { createDefaultConfig } from './config-migrations';

describe('maskSecrets and maskUrlCredentials', () => {
    it('masks api keys, passwords, tokens, cookies, and credentials', () => {
        const masked = maskSecrets({
            apiKey: 'sk-2',
            s3Secret: 'shh',
            authToken: 'tok-123',
            sessionCookie: 'sid=abc',
            proxyCredential: 'cred-xyz',
            name: 'plain'
        });
        expect(masked.apiKey).toBe('<<masked>>');
        expect(masked.s3Secret).toBe('<<masked>>');
        expect(masked.authToken).toBe('<<masked>>');
        expect(masked.sessionCookie).toBe('<<masked>>');
        expect(masked.proxyCredential).toBe('<<masked>>');
        expect(masked.name).toBe('plain');
    });

    it('masks embedded URL credentials such as desktopProxyUrl', () => {
        expect(maskUrlCredentials('http://alice:s3cr3t@127.0.0.1:7890')).toContain('<<masked>>');
        expect(maskUrlCredentials('http://alice:s3cr3t@127.0.0.1:7890')).not.toContain('alice');
        expect(maskUrlCredentials('http://alice:s3cr3t@127.0.0.1:7890')).not.toContain('s3cr3t');
        expect(maskUrlCredentials('socks5://user:pass@proxy.example.com:1080')).not.toContain('pass');
        expect(maskUrlCredentials('https://api.openai.com/v1')).toBe('https://api.openai.com/v1');

        const masked = maskSecrets({
            runtime: {
                desktopProxyUrl: 'http://proxyuser:proxypass@127.0.0.1:7890'
            }
        });
        const runtime = masked.runtime as Record<string, unknown>;
        expect(String(runtime.desktopProxyUrl)).not.toContain('proxyuser');
        expect(String(runtime.desktopProxyUrl)).not.toContain('proxypass');
    });

    it('recurses into arrays of provider records and preserves empty strings', () => {
        const masked = maskSecrets({
            providerEndpoints: [
                { apiKey: 'sk-array', name: 'main' },
                { apiKey: '', name: 'empty' }
            ]
        });
        const endpoints = masked.providerEndpoints as Array<Record<string, unknown>>;

        expect(endpoints[0].apiKey).toBe('<<masked>>');
        expect(endpoints[0].name).toBe('main');
        expect(endpoints[1].apiKey).toBe('');
    });
});

describe('buildExportedConfig', () => {
    it('includes secrets when includeSecrets=true', () => {
        const base = createDefaultConfig();
        base.providerEndpoints[0].apiKey = 'sk-1';
        base.runtime.desktopProxyUrl = 'http://user:pass@127.0.0.1:7890';

        const exported = buildExportedConfig({ config: base, includeSecrets: true });
        expect(exported.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
        expect(exported.includesSecrets).toBe(true);
        expect(exported.config.providerEndpoints).toEqual(
            expect.arrayContaining([expect.objectContaining({ apiKey: 'sk-1' })])
        );
        expect((exported.config.runtime as Record<string, unknown>).desktopProxyUrl).toBe(
            'http://user:pass@127.0.0.1:7890'
        );
    });

    it('masks secrets and proxy URL credentials when includeSecrets=false', () => {
        const base = createDefaultConfig();
        base.providerEndpoints[0].apiKey = 'sk-1';
        base.runtime.desktopProxyUrl = 'http://user:pass@127.0.0.1:7890';

        const exported = buildExportedConfig({ config: base, includeSecrets: false });
        expect(exported.config.providerEndpoints).toEqual(
            expect.arrayContaining([expect.objectContaining({ apiKey: '<<masked>>' })])
        );
        expect(String((exported.config.runtime as Record<string, unknown>).desktopProxyUrl)).not.toContain('pass');
    });
});

describe('validateImportedConfig', () => {
    it('rejects non-object and missing or non-v3 schemaVersion', () => {
        const r1 = validateImportedConfig('not-an-object');
        expect(r1.ok).toBe(false);
        if (!r1.ok) expect(r1.error).toBe('invalidJson');

        expect(validateImportedConfig({ config: {} }).ok).toBe(false);
        expect(validateImportedConfig({ schemaVersion: 2, config: {} }).ok).toBe(false);
        expect(validateImportedConfig({ schemaVersion: CONFIG_SCHEMA_VERSION + 1, config: {} }).ok).toBe(false);
    });

    it('strips masked sentinel values when importing a valid v3 payload', () => {
        const base = createDefaultConfig();
        base.providerEndpoints[0].apiKey = 'sk-secret';
        base.providerEndpoints[0].apiBaseUrl = 'https://api.example.com/v1';
        const exported = buildExportedConfig({ config: base, includeSecrets: false });

        const r = validateImportedConfig(exported);
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.schemaVersion).toBe(3);
            expect(r.includesSecrets).toBe(false);
            expect(r.config.providerEndpoints[0].apiBaseUrl).toBe('https://api.example.com/v1');
            expect(r.config.providerEndpoints[0].apiKey).toBe('');
        }
    });
});
