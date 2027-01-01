import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    CONFIG_STORAGE_KEY,
    LEGACY_CONFIG_BACKUP_STORAGE_KEY,
    buildLegacyConfigBackupPayload,
    clearLegacyConfigBackup,
    flushDesktopConfigSecretSync,
    hasLegacyConfigBackup,
    hydrateDesktopConfigSecrets,
    invalidateConfigCache,
    loadConfig,
    resetConfigToDefaults,
    saveConfig
} from './config';
import { CONFIG_SCHEMA_VERSION, isDesktopBuildOrRuntime } from './config-migrations';
import { LEGACY_V2_CONFIG_STORAGE_KEY } from './storage-registry';

const keyringState = vi.hoisted(() => ({
    entries: new Map<string, string>(),
    invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
        if (command === 'secret_store_get') {
            return keyringState.entries.get(String(args?.key ?? '')) ?? null;
        }
        if (command === 'secret_store_set') {
            keyringState.entries.set(String(args?.key ?? ''), String(args?.value ?? ''));
            return undefined;
        }
        if (command === 'secret_store_delete') {
            keyringState.entries.delete(String(args?.key ?? ''));
            return undefined;
        }
        if (command === 'secret_store_clear_prefix') {
            const prefix = String(args?.prefix ?? '');
            for (const key of Array.from(keyringState.entries.keys())) {
                if (key.startsWith(prefix)) keyringState.entries.delete(key);
            }
            return undefined;
        }
        return undefined;
    })
}));

vi.mock('@tauri-apps/api/core', () => ({
    invoke: keyringState.invoke,
    convertFileSrc: vi.fn((path: string) => path),
    Channel: class {}
}));

function createLocalStorageMock() {
    const store = new Map<string, string>();
    return {
        getItem: vi.fn((key: string) => store.get(key) ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store.set(key, value);
        }),
        removeItem: vi.fn((key: string) => {
            store.delete(key);
        }),
        clear: vi.fn(() => {
            store.clear();
        })
    };
}

function installBrowserEnv(options: { tauri?: boolean } = {}) {
    const localStorage = createLocalStorageMock();
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const addEventListener = vi.fn((type: string, handler: (event: unknown) => void) => {
        let bucket = listeners.get(type);
        if (!bucket) {
            bucket = new Set();
            listeners.set(type, bucket);
        }
        bucket.add(handler);
    });
    const dispatchEvent = vi.fn((event: { type?: string }) => {
        const type = event?.type;
        if (!type) return true;
        listeners.get(type)?.forEach((handler) => handler(event));
        return true;
    });
    vi.stubGlobal('window', {
        localStorage,
        addEventListener,
        dispatchEvent,
        ...(options.tauri ? { __TAURI_INTERNALS__: {} } : {})
    });
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('navigator', { languages: ['zh-CN'], language: 'zh-CN' });
    invalidateConfigCache();
    return { localStorage, listeners, dispatchEvent };
}

afterEach(async () => {
    await flushDesktopConfigSecretSync();
    keyringState.entries.clear();
    keyringState.invoke.mockClear();
    invalidateConfigCache();
    vi.unstubAllGlobals();
    delete process.env.NEXT_PUBLIC_DESKTOP_BUILD;
});

describe('config-store caching and invalidation', () => {
    it('returns the cached config reference when raw storage has not changed', () => {
        const { localStorage } = installBrowserEnv();
        saveConfig({ appLanguage: 'en-US' });

        const parseSpy = vi.spyOn(JSON, 'parse');
        const first = loadConfig();
        const second = loadConfig();

        expect(first).toBe(second);
        expect(parseSpy).not.toHaveBeenCalled();
        expect(localStorage.getItem).toHaveBeenCalledWith(CONFIG_STORAGE_KEY);
        parseSpy.mockRestore();
    });

    it('invalidates cache when saveConfig updates storage or storage event fires', () => {
        const { localStorage, listeners } = installBrowserEnv();
        const first = loadConfig();
        saveConfig({ runtime: { maxConcurrentTasks: 6 } });
        const second = loadConfig();

        expect(second).not.toBe(first);
        expect(second.runtime.maxConcurrentTasks).toBe(6);

        localStorage.setItem(
            CONFIG_STORAGE_KEY,
            JSON.stringify({ ...second, runtime: { ...second.runtime, maxConcurrentTasks: 2 } })
        );
        listeners.get('storage')?.forEach((handler) => handler({ key: CONFIG_STORAGE_KEY }));

        const third = loadConfig();
        expect(third.runtime.maxConcurrentTasks).toBe(2);
    });
});

describe('Clean-Break v3 legacy config detection and backup lifecycle', () => {
    it('preserves raw pre-v3 snapshot on first load and initializes clean v3 defaults', () => {
        const { localStorage } = installBrowserEnv();
        const legacyV2 = {
            schemaVersion: 2,
            openaiApiKey: 'sk-legacy-v2',
            providerEndpoints: [{ id: 'openai:default', apiKey: 'sk-legacy-v2' }]
        };
        localStorage.setItem(LEGACY_V2_CONFIG_STORAGE_KEY, JSON.stringify(legacyV2));

        const config = loadConfig();

        expect(config.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
        expect(config.providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe('');
        expect(hasLegacyConfigBackup()).toBe(true);
        expect(localStorage.getItem(LEGACY_CONFIG_BACKUP_STORAGE_KEY)).toBe(JSON.stringify(legacyV2));
        expect(localStorage.getItem(CONFIG_STORAGE_KEY)).toBeTruthy();

        const backup = buildLegacyConfigBackupPayload();
        expect(backup).toMatchObject({
            legacyStorageKey: LEGACY_V2_CONFIG_STORAGE_KEY,
            schemaVersion: 2,
            rawConfig: legacyV2
        });

        clearLegacyConfigBackup();
        expect(hasLegacyConfigBackup()).toBe(false);
        expect(localStorage.getItem(LEGACY_CONFIG_BACKUP_STORAGE_KEY)).toBeNull();
        expect(localStorage.getItem(LEGACY_V2_CONFIG_STORAGE_KEY)).toBeNull();
    });

    it('resetConfigToDefaults restores fresh v3 config without deleting unrelated keys', () => {
        const { localStorage } = installBrowserEnv();
        saveConfig({ runtime: { maxConcurrentTasks: 9 } });
        expect(loadConfig().runtime.maxConcurrentTasks).toBe(9);

        const reset = resetConfigToDefaults();
        expect(reset.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
        expect(reset.runtime.maxConcurrentTasks).toBe(3);
        expect(localStorage.getItem(CONFIG_STORAGE_KEY)).toContain('"schemaVersion":3');
    });
});

describe('M3 OS Keyring secret storage and hydration on Tauri desktop', () => {
    it('writes zero plaintext API keys and proxy credentials to localStorage and hydrates them on cold start', async () => {
        const { localStorage } = installBrowserEnv({ tauri: true });
        const base = loadConfig();

        saveConfig({
            providerEndpoints: base.providerEndpoints.map((ep) =>
                ep.id === 'openai:default' ? { ...ep, apiKey: 'sk-live-desktop-secret' } : ep
            ),
            runtime: {
                desktopProxyMode: 'manual',
                desktopProxyUrl: 'http://alice:s3cr3t@127.0.0.1:7890'
            }
        });
        await flushDesktopConfigSecretSync();

        // In-memory loadConfig() sees secrets immediately
        const active = loadConfig();
        expect(active.providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe(
            'sk-live-desktop-secret'
        );
        expect(active.runtime.desktopProxyUrl).toBe('http://alice:s3cr3t@127.0.0.1:7890');

        // Persisted localStorage contains ZERO plaintext secrets
        const rawStored = localStorage.getItem(CONFIG_STORAGE_KEY) || '';
        expect(rawStored).not.toContain('sk-live-desktop-secret');
        expect(rawStored).not.toContain('alice');
        expect(rawStored).not.toContain('s3cr3t');

        // OS Keyring holds both secrets under canonical namespaces
        expect(keyringState.entries.get('provider_api_key:openai:default')).toBe('sk-live-desktop-secret');
        expect(keyringState.entries.get('proxy_credential:desktop')).toBe('http://alice:s3cr3t@127.0.0.1:7890');

        // Simulate cold restart: drop all in-memory caches
        invalidateConfigCache();
        expect(loadConfig().providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe('');
        expect(loadConfig().runtime.desktopProxyUrl).toBe('');

        // Startup hydration restores secrets into memory while keeping localStorage scrubbed
        const hydrated = await hydrateDesktopConfigSecrets();
        expect(hydrated.providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe(
            'sk-live-desktop-secret'
        );
        expect(hydrated.runtime.desktopProxyUrl).toBe('http://alice:s3cr3t@127.0.0.1:7890');
        expect(loadConfig().providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe(
            'sk-live-desktop-secret'
        );
        expect(localStorage.getItem(CONFIG_STORAGE_KEY)).not.toContain('sk-live-desktop-secret');
    });

    it('keeps non-credential proxy URL in localStorage and clears keyring credential entry', async () => {
        const { localStorage } = installBrowserEnv({ tauri: true });

        saveConfig({
            runtime: { desktopProxyMode: 'manual', desktopProxyUrl: 'http://alice:pass@127.0.0.1:7890' }
        });
        await flushDesktopConfigSecretSync();
        expect(keyringState.entries.get('proxy_credential:desktop')).toBe('http://alice:pass@127.0.0.1:7890');

        saveConfig({
            runtime: { desktopProxyMode: 'manual', desktopProxyUrl: 'http://127.0.0.1:7890' }
        });
        await flushDesktopConfigSecretSync();
        expect(keyringState.entries.has('proxy_credential:desktop')).toBe(false);
        expect(localStorage.getItem(CONFIG_STORAGE_KEY)).toContain('http://127.0.0.1:7890');
    });

    it('migrates legacy inline plaintext secrets in localStorage into keyring and scrubs disk on hydrate', async () => {
        const { localStorage } = installBrowserEnv({ tauri: true });
        const base = loadConfig();
        localStorage.setItem(
            CONFIG_STORAGE_KEY,
            JSON.stringify({
                ...base,
                providerEndpoints: base.providerEndpoints.map((ep) =>
                    ep.id === 'openai:default' ? { ...ep, apiKey: 'sk-pre-keyring-inline' } : ep
                ),
                runtime: {
                    ...base.runtime,
                    desktopProxyMode: 'manual',
                    desktopProxyUrl: 'socks5://bob:pw@127.0.0.1:1080'
                }
            })
        );
        invalidateConfigCache();

        const hydrated = await hydrateDesktopConfigSecrets();
        expect(hydrated.providerEndpoints.find((ep) => ep.id === 'openai:default')?.apiKey).toBe(
            'sk-pre-keyring-inline'
        );
        expect(hydrated.runtime.desktopProxyUrl).toBe('socks5://bob:pw@127.0.0.1:1080');
        expect(keyringState.entries.get('provider_api_key:openai:default')).toBe('sk-pre-keyring-inline');
        expect(keyringState.entries.get('proxy_credential:desktop')).toBe('socks5://bob:pw@127.0.0.1:1080');

        const scrubbed = localStorage.getItem(CONFIG_STORAGE_KEY) || '';
        expect(scrubbed).not.toContain('sk-pre-keyring-inline');
        expect(scrubbed).not.toContain('bob:pw');
    });

    it('clears keyring provider_api_key prefix and proxy credential on resetConfigToDefaults', async () => {
        installBrowserEnv({ tauri: true });
        const base = loadConfig();
        saveConfig({
            providerEndpoints: base.providerEndpoints.map((ep) =>
                ep.id === 'openai:default' ? { ...ep, apiKey: 'sk-to-reset' } : ep
            ),
            runtime: { desktopProxyUrl: 'http://user:pw@proxy.local:8080' }
        });
        await flushDesktopConfigSecretSync();
        expect(keyringState.entries.size).toBe(2);

        resetConfigToDefaults();
        await flushDesktopConfigSecretSync();
        expect(keyringState.entries.size).toBe(0);
    });

    it('keeps Web localStorage persistence unchanged without invoking keyring IPC', async () => {
        const { localStorage } = installBrowserEnv({ tauri: false });
        const base = loadConfig();

        saveConfig({
            providerEndpoints: base.providerEndpoints.map((ep) =>
                ep.id === 'openai:default' ? { ...ep, apiKey: 'sk-web-browser-key' } : ep
            )
        });
        await flushDesktopConfigSecretSync();

        expect(localStorage.getItem(CONFIG_STORAGE_KEY)).toContain('sk-web-browser-key');
        expect(keyringState.invoke).not.toHaveBeenCalled();
    });
});

describe('isDesktopBuildOrRuntime', () => {
    it('detects NEXT_PUBLIC_DESKTOP_BUILD=1 and Tauri runtime reliably in browser bundles', () => {
        installBrowserEnv();
        expect(isDesktopBuildOrRuntime()).toBe(false);

        process.env.NEXT_PUBLIC_DESKTOP_BUILD = '1';
        expect(isDesktopBuildOrRuntime()).toBe(true);
        delete process.env.NEXT_PUBLIC_DESKTOP_BUILD;

        vi.stubGlobal('window', {
            localStorage: createLocalStorageMock(),
            addEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
            __TAURI_INTERNALS__: {}
        });
        expect(isDesktopBuildOrRuntime()).toBe(true);
    });
});
