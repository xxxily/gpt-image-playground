import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG, invalidateConfigCache, loadConfig, saveConfig } from './config';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

afterEach(() => {
    invalidateConfigCache();
    vi.unstubAllGlobals();
});

describe('config language persistence', () => {
    it('falls back to the runtime language when no config is stored', () => {
        const localStorage = createLocalStorageMock();
        vi.stubGlobal('window', { localStorage, addEventListener: vi.fn(), dispatchEvent: vi.fn() });
        vi.stubGlobal('localStorage', localStorage);
        vi.stubGlobal('navigator', { languages: ['en-GB'], language: 'en-GB' });
        invalidateConfigCache();

        const config = loadConfig();
        expect(config.appLanguage).toBe('en-US');
    });

    it('normalizes app language before saving', () => {
        const localStorage = createLocalStorageMock();
        const dispatchEvent = vi.fn();
        vi.stubGlobal('window', { localStorage, addEventListener: vi.fn(), dispatchEvent });
        vi.stubGlobal('localStorage', localStorage);
        vi.stubGlobal('navigator', { languages: ['zh-CN'], language: 'zh-CN' });
        invalidateConfigCache();

        saveConfig({ ...DEFAULT_CONFIG, appLanguage: 'en-US' });
        const parsed = JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY) || '{}') as { appLanguage?: string };

        expect(parsed.appLanguage).toBe('en-US');
        expect(dispatchEvent).toHaveBeenCalled();
    });

    it('persists provider endpoint credentials cleanly inside providerEndpoints', () => {
        const localStorage = createLocalStorageMock();
        vi.stubGlobal('window', { localStorage, addEventListener: vi.fn(), dispatchEvent: vi.fn() });
        vi.stubGlobal('localStorage', localStorage);
        vi.stubGlobal('navigator', { languages: ['zh-CN'], language: 'zh-CN' });
        invalidateConfigCache();

        saveConfig({
            providerEndpoints: [
                {
                    id: 'openai:default',
                    provider: 'openai',
                    name: 'OpenAI',
                    apiKey: 'sk-existing',
                    apiBaseUrl: 'https://relay.example.com/v1',
                    protocol: 'openai-images',
                    isDefault: true,
                    enabled: true
                }
            ]
        });

        const config = loadConfig();

        expect(config.providerEndpoints.find((endpoint) => endpoint.id === 'openai:default')).toMatchObject({
            apiKey: 'sk-existing',
            apiBaseUrl: 'https://relay.example.com/v1'
        });
    });
});
