import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG_STORAGE_KEY, invalidateConfigCache, loadConfig, saveConfig } from './config';
import {
    CONFIG_SCHEMA_VERSION,
    createDefaultConfig,
    parseAppConfigV3,
    serializeConfigForStorage
} from './config-migrations';

function createLocalStorageMock() {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
            store.set(key, value);
        },
        removeItem: (key: string) => {
            store.delete(key);
        },
        clear: () => {
            store.clear();
        }
    };
}

function installBrowserStorage() {
    const localStorage = createLocalStorageMock();
    vi.stubGlobal('window', {
        localStorage,
        addEventListener: vi.fn(),
        dispatchEvent: vi.fn()
    });
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' });
    invalidateConfigCache();
    return localStorage;
}

afterEach(() => {
    invalidateConfigCache();
    vi.unstubAllGlobals();
});

describe('config schema v3 parsing and serialization', () => {
    it('creates a clean v3 config with grouped domains and canonical default endpoints', () => {
        const config = createDefaultConfig({ appLanguage: 'en-US' });

        expect(config.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
        expect(config.schemaVersion).toBe(3);
        expect(config.appLanguage).toBe('en-US');
        expect(config.providerEndpoints.map((endpoint) => endpoint.id)).toEqual(
            expect.arrayContaining(['openai:default', 'google:default', 'sensenova:default', 'seedream:default'])
        );
        expect(config.runtime.connectionMode).toBe('proxy');
        expect(config.runtime.maxConcurrentTasks).toBe(3);
    });

    it('rejects non-v3 payloads by falling back cleanly to v3 defaults (no cross-generation migration)', () => {
        const parsed = parseAppConfigV3({
            schemaVersion: 2,
            openaiApiKey: 'sk-legacy-v2',
            providerEndpoints: [
                {
                    id: 'openai:default',
                    provider: 'openai',
                    name: 'Legacy OpenAI',
                    apiKey: 'sk-legacy-v2',
                    apiBaseUrl: 'https://legacy.example.com/v1',
                    protocol: 'openai-images'
                }
            ]
        });

        expect(parsed.schemaVersion).toBe(3);
        expect(parsed.providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe('');
    });

    it('persists only canonical v3 schema fields on saveConfig', () => {
        const localStorage = installBrowserStorage();

        saveConfig({
            providerEndpoints: [
                {
                    id: 'openai:canonical',
                    provider: 'openai',
                    name: 'Canonical OpenAI',
                    apiKey: 'sk-canonical',
                    apiBaseUrl: 'https://canonical.example.com/v1',
                    protocol: 'openai-images',
                    enabled: true
                }
            ],
            runtime: {
                maxConcurrentTasks: 5
            }
        });

        const stored = JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY) || '{}') as Record<string, unknown>;
        expect(stored.schemaVersion).toBe(3);
        expect(stored.openaiApiKey).toBeUndefined();
        expect(stored.providerInstances).toBeUndefined();
        expect(stored.providerEndpoints).toEqual(
            expect.arrayContaining([expect.objectContaining({ id: 'openai:canonical', apiKey: 'sk-canonical' })])
        );
        expect((stored.runtime as Record<string, unknown>).maxConcurrentTasks).toBe(5);
        expect(loadConfig().runtime.maxConcurrentTasks).toBe(5);
    });

    it('preserves user-customized provider endpoints while clamping invalid runtime values', () => {
        const stored = serializeConfigForStorage({
            schemaVersion: CONFIG_SCHEMA_VERSION,
            appLanguage: 'invalid-language' as never,
            providerEndpoints: [
                {
                    id: 'relay:custom',
                    provider: 'openai-compatible',
                    name: 'Custom Relay',
                    apiKey: 'sk-custom',
                    apiBaseUrl: 'https://relay.example.com/v1',
                    protocol: 'openai-chat-completions',
                    modelIds: ['model-a', 'model-a', 'model-b'],
                    enabled: true
                }
            ],
            runtime: {
                connectionMode: 'proxy',
                maxConcurrentTasks: 99,
                promptHistoryLimit: -1,
                hiddenPromptToolbarButtons: ['video'],
                desktopStorageMode: 'auto',
                desktopStoragePath: '',
                desktopProxyMode: 'disabled',
                desktopProxyUrl: '',
                desktopPublicServiceMode: 'current',
                desktopPublicServiceUrl: '',
                desktopDebugMode: false
            }
        });

        expect(stored.providerEndpoints).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    id: 'relay:custom',
                    modelIds: ['model-a', 'model-b']
                })
            ])
        );
        expect(stored.schemaVersion).toBe(3);
        expect(stored.runtime.maxConcurrentTasks).toBe(10);
        expect(stored.runtime.promptHistoryLimit).toBeGreaterThan(0);
    });
});
