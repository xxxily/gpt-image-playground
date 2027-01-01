import { DEFAULT_CONFIG } from './config';
import {
    SEEDREAM_DEFAULT_BASE_URL,
    SENSENOVA_DEFAULT_BASE_URL,
    getProviderCredentialConfig,
    getProviderDefaultBaseUrl,
    normalizeOpenAICompatibleBaseUrl
} from './provider-config';
import { describe, expect, it } from 'vitest';

describe('provider credential config', () => {
    it('returns provider-specific default API base URLs', () => {
        expect(getProviderDefaultBaseUrl('sensenova')).toBe(SENSENOVA_DEFAULT_BASE_URL);
        expect(getProviderDefaultBaseUrl('seedream')).toBe(SEEDREAM_DEFAULT_BASE_URL);
        expect(getProviderDefaultBaseUrl('google')).toContain('generativelanguage.googleapis.com');
        expect(getProviderDefaultBaseUrl('openai')).toBe('https://api.openai.com/v1');
    });

    it('normalizes OpenAI-compatible base URLs from common user input forms', () => {
        expect(normalizeOpenAICompatibleBaseUrl('api.example.com')).toBe('https://api.example.com/v1');
        expect(normalizeOpenAICompatibleBaseUrl('api.example.com/')).toBe('https://api.example.com/v1');
        expect(normalizeOpenAICompatibleBaseUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
        expect(normalizeOpenAICompatibleBaseUrl('http://localhost:11434/')).toBe('http://localhost:11434/v1');
        expect(normalizeOpenAICompatibleBaseUrl('https://api.example.com/custom/')).toBe('https://api.example.com/custom');
        expect(normalizeOpenAICompatibleBaseUrl('https://api.example.com/v1?tenant=a#hash')).toBe('https://api.example.com/v1');
        expect(normalizeOpenAICompatibleBaseUrl('   ')).toBe('');
    });

    it('extracts credentials for the selected provider only', () => {
        expect(
            getProviderCredentialConfig(
                {
                    ...DEFAULT_CONFIG,
                    providerEndpoints: DEFAULT_CONFIG.providerEndpoints.map((ep) => {
                        if (ep.id === 'seedream:default') {
                            return { ...ep, apiKey: 'seedream-key', apiBaseUrl: 'https://seedream.example/v3' };
                        }
                        if (ep.id === 'openai:default') {
                            return { ...ep, apiKey: 'openai-key' };
                        }
                        return ep;
                    })
                },
                'seedream'
            )
        ).toEqual({
            apiKey: 'seedream-key',
            apiBaseUrl: 'https://seedream.example/v3',
            providerLabel: 'Seedream',
            providerInstanceId: 'seedream:default',
            providerInstanceName: 'Seedream'
        });
    });

    it('resolves credentials from a named provider endpoint', () => {
        expect(
            getProviderCredentialConfig(
                {
                    ...DEFAULT_CONFIG,
                    providerEndpoints: [
                        ...DEFAULT_CONFIG.providerEndpoints.map((ep) =>
                            ep.id === 'openai:default'
                                ? { ...ep, apiKey: 'default-key', apiBaseUrl: 'https://api.openai.com/v1' }
                                : ep
                        ),
                        {
                            id: 'openai:relay',
                            provider: 'openai-compatible',
                            name: 'relay.example.com',
                            apiKey: 'relay-key',
                            apiBaseUrl: 'https://relay.example.com/v1',
                            protocol: 'openai-images',
                            enabled: true
                        }
                    ]
                },
                'openai',
                'openai:relay'
            )
        ).toMatchObject({
            apiKey: 'relay-key',
            apiBaseUrl: 'https://relay.example.com/v1',
            providerInstanceId: 'openai:relay',
            providerInstanceName: 'relay.example.com'
        });
    });

    it('normalizes OpenAI-compatible endpoint base URLs when resolving credentials', () => {
        expect(
            getProviderCredentialConfig(
                {
                    ...DEFAULT_CONFIG,
                    providerEndpoints: [
                        ...DEFAULT_CONFIG.providerEndpoints,
                        {
                            id: 'openai:relay-domain-only',
                            provider: 'openai-compatible',
                            name: 'relay.example.com',
                            apiKey: 'relay-key',
                            apiBaseUrl: 'relay.example.com/',
                            protocol: 'openai-images',
                            enabled: true
                        }
                    ]
                },
                'openai',
                'openai:relay-domain-only'
            )
        ).toMatchObject({
            apiBaseUrl: 'https://relay.example.com/v1'
        });
    });

    it('does not apply OpenAI /v1 normalization to non-OpenAI providers', () => {
        expect(
            getProviderCredentialConfig(
                {
                    ...DEFAULT_CONFIG,
                    providerEndpoints: DEFAULT_CONFIG.providerEndpoints.map((ep) =>
                        ep.id === 'seedream:default' ? { ...ep, apiBaseUrl: 'https://ark.example.com/api/v3/' } : ep
                    )
                },
                'seedream'
            ).apiBaseUrl
        ).toBe('https://ark.example.com/api/v3/');
    });
});
