import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    clearSyncConfig,
    DEFAULT_SYNC_CONFIG,
    flushDesktopSyncSecretSync,
    hydrateDesktopSyncSecrets,
    loadSyncConfig,
    resetDesktopSyncSecretCache,
    saveSyncConfig,
    SYNC_CONFIG_STORAGE_KEY,
    type SyncProviderConfig
} from './provider-config';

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

function installBrowserEnv(options: { tauri?: boolean } = {}) {
    const store = new Map<string, string>();
    const localStorage = {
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
    const dispatchEvent = vi.fn(() => true);
    vi.stubGlobal('window', {
        localStorage,
        dispatchEvent,
        ...(options.tauri ? { __TAURI_INTERNALS__: {} } : {})
    });
    vi.stubGlobal('localStorage', localStorage);
    resetDesktopSyncSecretCache();
    return { localStorage, dispatchEvent };
}

function makeS3Config(overrides: Partial<SyncProviderConfig['s3']> = {}): SyncProviderConfig {
    return {
        ...DEFAULT_SYNC_CONFIG,
        s3: {
            ...DEFAULT_SYNC_CONFIG.s3,
            endpoint: 'https://s3.example.com',
            bucket: 'my-bucket',
            accessKeyId: 'AKIA_TEST_KEY',
            secretAccessKey: 'super-secret-s3-access-key',
            profileId: 'work-profile',
            ...overrides
        }
    };
}

afterEach(async () => {
    await flushDesktopSyncSecretSync();
    keyringState.entries.clear();
    keyringState.invoke.mockClear();
    resetDesktopSyncSecretCache();
    vi.unstubAllGlobals();
});

describe('S3 sync provider config OS Keyring integration', () => {
    it('stores S3 secretAccessKey in OS keyring with zero plaintext in localStorage and hydrates on cold start', async () => {
        const { localStorage } = installBrowserEnv({ tauri: true });
        saveSyncConfig(makeS3Config());
        await flushDesktopSyncSecretSync();

        // Immediate synchronous read sees secret
        expect(loadSyncConfig()?.s3.secretAccessKey).toBe('super-secret-s3-access-key');

        // Persisted localStorage has ZERO plaintext secretAccessKey
        const rawStored = localStorage.getItem(SYNC_CONFIG_STORAGE_KEY) || '';
        expect(rawStored).toContain('AKIA_TEST_KEY');
        expect(rawStored).not.toContain('super-secret-s3-access-key');
        expect(keyringState.entries.get('s3_secret:work-profile')).toBe('super-secret-s3-access-key');

        // Simulate cold restart
        resetDesktopSyncSecretCache();
        expect(loadSyncConfig()?.s3.secretAccessKey).toBe('');

        // Hydrate from OS Keyring
        const hydrated = await hydrateDesktopSyncSecrets();
        expect(hydrated?.s3.secretAccessKey).toBe('super-secret-s3-access-key');
        expect(loadSyncConfig()?.s3.secretAccessKey).toBe('super-secret-s3-access-key');
        expect(localStorage.getItem(SYNC_CONFIG_STORAGE_KEY)).not.toContain('super-secret-s3-access-key');
    });

    it('migrates legacy inline S3 secretAccessKey in localStorage to keyring and scrubs disk on hydrate', async () => {
        const { localStorage } = installBrowserEnv({ tauri: true });
        localStorage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(makeS3Config({ secretAccessKey: 'legacy-inline-s3' })));

        const hydrated = await hydrateDesktopSyncSecrets();
        expect(hydrated?.s3.secretAccessKey).toBe('legacy-inline-s3');
        expect(keyringState.entries.get('s3_secret:work-profile')).toBe('legacy-inline-s3');
        expect(localStorage.getItem(SYNC_CONFIG_STORAGE_KEY)).not.toContain('legacy-inline-s3');
    });

    it('clears s3_secret prefix in keyring on clearSyncConfig', async () => {
        installBrowserEnv({ tauri: true });
        saveSyncConfig(makeS3Config());
        await flushDesktopSyncSecretSync();
        expect(keyringState.entries.get('s3_secret:work-profile')).toBe('super-secret-s3-access-key');

        clearSyncConfig();
        await flushDesktopSyncSecretSync();
        expect(keyringState.entries.size).toBe(0);
    });

    it('keeps Web localStorage persistence unchanged without invoking keyring IPC', async () => {
        const { localStorage } = installBrowserEnv({ tauri: false });
        saveSyncConfig(makeS3Config());
        await flushDesktopSyncSecretSync();

        expect(localStorage.getItem(SYNC_CONFIG_STORAGE_KEY)).toContain('super-secret-s3-access-key');
        expect(keyringState.invoke).not.toHaveBeenCalled();
    });
});
