import { DEFAULT_CONFIG, type AppConfig } from './config';
import {
    buildPromptOnlyUrlParams,
    buildSharedConfigUpdates,
    hasMatchingStoredSharedConfig,
    maskSharedSecret,
    resolveClientDirectLinkConnectionMode,
    shouldPromptForConfigPersistence
} from './shared-config';
import { describe, expect, it } from 'vitest';

function withDefaultEndpointPatch(
    endpointId: string,
    patch: Partial<AppConfig['providerEndpoints'][number]>,
    extraEndpoints: AppConfig['providerEndpoints'] = [],
    overrides: Partial<AppConfig> = {}
): AppConfig {
    return {
        ...DEFAULT_CONFIG,
        ...overrides,
        providerEndpoints: [
            ...DEFAULT_CONFIG.providerEndpoints.map((ep) => (ep.id === endpointId ? { ...ep, ...patch } : ep)),
            ...extraEndpoints
        ]
    };
}

describe('shouldPromptForConfigPersistence', () => {
    it('requires apiKey, baseUrl, and model to all be present', () => {
        expect(
            shouldPromptForConfigPersistence({
                apiKey: 'sk-123',
                baseUrl: 'https://api.example.com',
                model: 'gpt-image-2'
            })
        ).toBe(true);

        expect(shouldPromptForConfigPersistence({ apiKey: 'sk-123', baseUrl: 'https://api.example.com' })).toBe(false);
        expect(shouldPromptForConfigPersistence({ apiKey: 'sk-123', model: 'gpt-image-2' })).toBe(false);
        expect(shouldPromptForConfigPersistence({ baseUrl: 'https://api.example.com', model: 'gpt-image-2' })).toBe(
            false
        );
    });

    it('does not prompt for empty configuration values', () => {
        expect(
            shouldPromptForConfigPersistence({
                apiKey: ' ',
                baseUrl: 'https://api.example.com',
                model: 'gpt-image-2'
            })
        ).toBe(false);
        expect(
            shouldPromptForConfigPersistence({
                apiKey: 'sk-123',
                baseUrl: '',
                model: 'gpt-image-2'
            })
        ).toBe(false);
        expect(
            shouldPromptForConfigPersistence({
                apiKey: 'sk-123',
                baseUrl: 'https://api.example.com',
                model: '   '
            })
        ).toBe(false);
    });

    it('skips persistence prompts for temp-only API key shares', () => {
        expect(
            shouldPromptForConfigPersistence({
                apiKey: 'sk-123',
                apiKeyTempOnly: true,
                baseUrl: 'https://api.example.com',
                model: 'gpt-image-2'
            })
        ).toBe(false);
    });
});

describe('hasMatchingStoredSharedConfig', () => {
    it('matches saved OpenAI config after trimming shared and stored values', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: ' sk-saved ',
                    baseUrl: ' https://relay.example.com/v1 ',
                    model: 'gpt-image-2'
                },
                withDefaultEndpointPatch('openai:default', {
                    apiKey: 'sk-saved',
                    apiBaseUrl: 'https://relay.example.com/v1'
                })
            )
        ).toBe(true);
    });

    it('matches any stored provider endpoint with the same shared endpoint and key', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'relay-key',
                    baseUrl: 'https://relay.example.com/v1',
                    model: 'gpt-image-2'
                },
                withDefaultEndpointPatch('openai:default', {}, [
                    {
                        id: 'openai:relay',
                        provider: 'openai-compatible',
                        name: 'relay.example.com',
                        apiKey: 'relay-key',
                        apiBaseUrl: 'https://relay.example.com/v1',
                        protocol: 'openai-images',
                        enabled: true
                    }
                ])
            )
        ).toBe(true);
    });

    it('matches stored endpoint credentials even when the shared instance id differs', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'relay-key',
                    baseUrl: 'https://relay.example.com/v1',
                    model: 'gpt-image-2',
                    providerInstanceId: 'openai:sender-relay'
                },
                withDefaultEndpointPatch('openai:default', {}, [
                    {
                        id: 'openai:local-relay',
                        provider: 'openai-compatible',
                        name: 'relay.example.com',
                        apiKey: 'relay-key',
                        apiBaseUrl: 'https://relay.example.com/v1',
                        protocol: 'openai-images',
                        enabled: true
                    }
                ])
            )
        ).toBe(true);
    });

    it('matches the provider implied by the shared model', () => {
        const config: AppConfig = {
            ...DEFAULT_CONFIG,
            providerEndpoints: DEFAULT_CONFIG.providerEndpoints.map((ep) => {
                if (ep.id === 'openai:default') {
                    return {
                        ...ep,
                        apiKey: 'different-openai-key',
                        apiBaseUrl: 'https://different-openai.example.com/v1'
                    };
                }
                if (ep.id === 'google:default') {
                    return {
                        ...ep,
                        apiKey: 'gemini-saved-key',
                        apiBaseUrl: 'https://gemini-relay.example.com/v1beta'
                    };
                }
                return ep;
            })
        };
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'gemini-saved-key',
                    baseUrl: 'https://gemini-relay.example.com/v1beta',
                    model: 'gemini-3.1-flash-image-preview'
                },
                config
            )
        ).toBe(true);
    });

    it('does not match when the saved provider config differs', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'sk-shared',
                    baseUrl: 'https://relay.example.com/v1',
                    model: 'gpt-image-2'
                },
                withDefaultEndpointPatch('openai:default', {
                    apiKey: 'sk-saved',
                    apiBaseUrl: 'https://relay.example.com/v1'
                })
            )
        ).toBe(false);
    });

    it('matches saved credentials on the shared provider endpoint', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'relay-key',
                    baseUrl: 'https://relay.example.com',
                    model: 'gpt-image-2',
                    providerInstanceId: 'openai:relay'
                },
                withDefaultEndpointPatch('openai:default', {}, [
                    {
                        id: 'openai:relay',
                        provider: 'openai-compatible',
                        name: 'relay.example.com',
                        apiKey: 'relay-key',
                        apiBaseUrl: 'https://relay.example.com/v1',
                        protocol: 'openai-images',
                        enabled: true
                    }
                ])
            )
        ).toBe(true);
    });

    it('does not match a fresh local config with unsaved shared values', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'sk-shared',
                    baseUrl: 'https://relay.example.com/v1',
                    model: 'gpt-image-2'
                },
                DEFAULT_CONFIG
            )
        ).toBe(false);
    });

    it('does not match incomplete shared config', () => {
        expect(
            hasMatchingStoredSharedConfig(
                {
                    apiKey: 'sk-saved',
                    baseUrl: 'https://relay.example.com/v1'
                },
                withDefaultEndpointPatch('openai:default', {
                    apiKey: 'sk-saved',
                    apiBaseUrl: 'https://relay.example.com/v1'
                })
            )
        ).toBe(false);
    });
});

describe('buildPromptOnlyUrlParams', () => {
    it('keeps prompt text while dropping shared config and autostart', () => {
        expect(
            buildPromptOnlyUrlParams({
                prompt: 'draw a moonlit cat',
                promoProfileId: 'promo-profile-1',
                apiKey: 'sk-123',
                baseUrl: 'https://api.example.com',
                model: 'gpt-image-2',
                videoTaskMode: 'image-to-video',
                videoCatalogEntryId: 'openai:relay::sora-2',
                videoRawModelId: 'sora-2',
                autostart: true
            })
        ).toEqual({
            prompt: 'draw a moonlit cat',
            promoProfileId: 'promo-profile-1',
            videoTaskMode: 'image-to-video',
            videoCatalogEntryId: 'openai:relay::sora-2',
            videoRawModelId: 'sora-2'
        });
    });

    it('returns an empty object when no prompt was shared', () => {
        expect(buildPromptOnlyUrlParams({ apiKey: 'sk-123', model: 'gpt-image-2' })).toEqual({});
    });
});

describe('buildSharedConfigUpdates', () => {
    it('creates a new provider endpoint for a shared OpenAI relay endpoint', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'sk-shared-openai-key',
                baseUrl: 'https://relay.example.com/v1',
                model: 'gpt-image-2'
            },
            DEFAULT_CONFIG,
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );

        const sharedEndpoint = updates.providerEndpoints?.find(
            (ep) =>
                ep.apiKey === 'sk-shared-openai-key' &&
                ep.apiBaseUrl === 'https://relay.example.com/v1'
        );

        expect(sharedEndpoint).toMatchObject({
            name: 'relay.example.com',
            modelIds: ['gpt-image-2']
        });
        expect(updates.runtime).toMatchObject({
            connectionMode: 'direct'
        });
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'openai:default')).toMatchObject({
            apiKey: '',
            apiBaseUrl: ''
        });
    });

    it('keeps proxy mode unchanged for official OpenAI URLs', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'sk-shared-openai-key',
                baseUrl: 'https://api.openai.com/v1',
                model: 'gpt-image-2'
            },
            DEFAULT_CONFIG,
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'openai:default')).toMatchObject({
            apiKey: 'sk-shared-openai-key',
            apiBaseUrl: 'https://api.openai.com/v1'
        });
        expect(updates.runtime?.connectionMode).toBeUndefined();
    });

    it('updates the matching provider endpoint when the shared base URL already exists', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'relay-updated-key',
                baseUrl: 'https://relay.example.com/v1',
                model: 'gpt-image-2'
            },
            withDefaultEndpointPatch('openai:default', {}, [
                {
                    id: 'openai:relay',
                    provider: 'openai-compatible',
                    name: 'relay.example.com',
                    apiKey: 'relay-original-key',
                    apiBaseUrl: 'https://relay.example.com/v1',
                    protocol: 'openai-images',
                    modelIds: ['gpt-image-2'],
                    enabled: true
                }
            ]),
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );

        expect(updates.providerEndpoints?.find((ep) => ep.id === 'openai:relay')).toMatchObject({
            apiKey: 'relay-updated-key',
            apiBaseUrl: 'https://relay.example.com/v1',
            modelIds: ['gpt-image-2']
        });
    });

    it('creates a Gemini provider endpoint without overwriting OpenAI settings', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'gemini-shared-key',
                baseUrl: 'https://gemini-relay.example.com/v1beta',
                model: 'gemini-3.1-flash-image-preview'
            },
            withDefaultEndpointPatch('openai:default', {
                apiKey: 'sk-existing-openai-key',
                apiBaseUrl: 'https://api.openai.com/v1'
            }),
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );

        const sharedEndpoint = updates.providerEndpoints?.find(
            (ep) =>
                ep.provider === 'google-gemini' &&
                ep.apiKey === 'gemini-shared-key' &&
                ep.apiBaseUrl === 'https://gemini-relay.example.com/v1beta'
        );

        expect(sharedEndpoint).toMatchObject({
            name: 'gemini-relay.example.com',
            modelIds: ['gemini-3.1-flash-image-preview']
        });
        expect(updates.runtime).toMatchObject({
            connectionMode: 'direct'
        });
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'openai:default')).toMatchObject({
            apiKey: 'sk-existing-openai-key',
            apiBaseUrl: 'https://api.openai.com/v1'
        });
    });

    it('registers unknown shared models in modelCatalog without losing provider detection', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'sk-custom-key',
                baseUrl: 'https://custom-openai.example.com/v1',
                model: 'my-custom-image-model'
            },
            DEFAULT_CONFIG,
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );

        const sharedEndpoint = updates.providerEndpoints?.find(
            (ep) =>
                ep.apiKey === 'sk-custom-key' &&
                ep.apiBaseUrl === 'https://custom-openai.example.com/v1'
        );

        expect(sharedEndpoint).toMatchObject({
            name: 'custom-openai.example.com',
            modelIds: ['my-custom-image-model']
        });
        expect(
            updates.modelCatalog?.find(
                (entry) => entry.rawModelId === 'my-custom-image-model' && entry.providerEndpointId === sharedEndpoint?.id
            )
        ).toBeTruthy();
        expect(updates.runtime).toMatchObject({
            connectionMode: 'direct'
        });
    });

    it('selects and updates the shared provider endpoint when present', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'relay-key',
                baseUrl: 'https://relay.example.com',
                model: 'gpt-image-2',
                providerInstanceId: 'openai:relay'
            },
            withDefaultEndpointPatch('openai:default', {}, [
                {
                    id: 'openai:relay',
                    provider: 'openai-compatible',
                    name: 'relay.example.com',
                    apiKey: '',
                    apiBaseUrl: '',
                    protocol: 'openai-images',
                    enabled: true
                }
            ]),
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );

        expect(updates.runtime).toMatchObject({
            connectionMode: 'direct'
        });
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'openai:relay')).toMatchObject({
            apiKey: 'relay-key',
            apiBaseUrl: 'https://relay.example.com',
            modelIds: ['gpt-image-2']
        });
    });

    it('updates the targeted provider endpoint for API-key-only shares', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'relay-updated-key',
                model: 'gpt-image-2',
                providerInstanceId: 'openai:relay'
            },
            withDefaultEndpointPatch('openai:default', {}, [
                {
                    id: 'openai:relay',
                    provider: 'openai-compatible',
                    name: 'relay.example.com',
                    apiKey: 'relay-original-key',
                    apiBaseUrl: 'https://relay.example.com/v1',
                    protocol: 'openai-images',
                    modelIds: ['gpt-image-2'],
                    enabled: true
                }
            ]),
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );

        expect(updates.runtime).toMatchObject({
            connectionMode: 'direct'
        });
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'openai:relay')).toMatchObject({
            apiKey: 'relay-updated-key',
            apiBaseUrl: 'https://relay.example.com/v1',
            modelIds: ['gpt-image-2']
        });
    });

    it('maps SenseNova shared config to SenseNova endpoint', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'sense-key',
                baseUrl: 'https://token.sensenova.cn/v1',
                model: 'sensenova-u1-fast'
            },
            DEFAULT_CONFIG,
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'sensenova:default')).toMatchObject({
            apiKey: 'sense-key',
            apiBaseUrl: 'https://token.sensenova.cn/v1'
        });
    });

    it('maps Seedream shared config to Seedream endpoint', () => {
        const updates = buildSharedConfigUpdates(
            {
                apiKey: 'seed-key',
                baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
                model: 'doubao-seedream-5.0-lite'
            },
            DEFAULT_CONFIG,
            { clientDirectLinkPriority: true, modelFallback: 'gpt-image-2' }
        );
        expect(updates.providerEndpoints?.find((ep) => ep.id === 'seedream:default')).toMatchObject({
            apiKey: 'seed-key',
            apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3'
        });
    });
});

describe('resolveClientDirectLinkConnectionMode', () => {
    it('forces direct mode from the effective OpenAI Base URL at submit time', () => {
        expect(
            resolveClientDirectLinkConnectionMode(
                withDefaultEndpointPatch(
                    'openai:default',
                    { apiBaseUrl: 'https://relay.example.com/v1' },
                    [],
                    { runtime: { ...DEFAULT_CONFIG.runtime, connectionMode: 'proxy' } }
                ),
                { clientDirectLinkPriority: true, model: 'gpt-image-2' }
            )
        ).toBe('direct');
    });

    it('keeps proxy mode for official OpenAI URLs at submit time', () => {
        expect(
            resolveClientDirectLinkConnectionMode(
                withDefaultEndpointPatch(
                    'openai:default',
                    { apiBaseUrl: 'https://api.openai.com/v1' },
                    [],
                    { runtime: { ...DEFAULT_CONFIG.runtime, connectionMode: 'proxy' } }
                ),
                { clientDirectLinkPriority: true, model: 'gpt-image-2' }
            )
        ).toBe('proxy');
    });

    it('uses the submitted model provider when forcing Gemini direct mode', () => {
        const config: AppConfig = {
            ...DEFAULT_CONFIG,
            runtime: { ...DEFAULT_CONFIG.runtime, connectionMode: 'proxy' },
            providerEndpoints: DEFAULT_CONFIG.providerEndpoints.map((ep) => {
                if (ep.id === 'openai:default') return { ...ep, apiBaseUrl: 'https://api.openai.com/v1' };
                if (ep.id === 'google:default') return { ...ep, apiBaseUrl: 'https://gemini-relay.example.com/v1beta' };
                return ep;
            })
        };
        expect(
            resolveClientDirectLinkConnectionMode(config, {
                clientDirectLinkPriority: true,
                model: 'gemini-3.1-flash-image-preview'
            })
        ).toBe('direct');
    });
});

describe('maskSharedSecret', () => {
    it('masks long secrets without exposing the full value', () => {
        expect(maskSharedSecret('sk-abcdef123456')).toBe('sk-a…3456');
    });

    it('does not echo short secrets', () => {
        expect(maskSharedSecret('sk-1')).toBe('已提供');
    });
});
