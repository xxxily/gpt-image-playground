import {
    CONFIG_SCHEMA_VERSION,
    createDefaultConfig,
    parseAppConfigV3,
    serializeConfigForStorage,
    type AppConfigV3
} from '@/lib/config-migrations';
import {
    buildDesktopProviderApiKeySecretKey,
    DESKTOP_PROVIDER_API_KEY_PREFIX,
    DESKTOP_PROXY_CREDENTIAL_SECRET_KEY,
    desktopSecretStoreClearPrefix,
    desktopSecretStoreDelete,
    desktopSecretStoreGet,
    desktopSecretStoreSet,
    isTauriDesktop
} from '@/lib/desktop-runtime';
import { detectRuntimeAppLanguage } from '@/lib/i18n/language';
import { LEGACY_V2_CONFIG_STORAGE_KEY, STORAGE_KEYS } from '@/lib/storage-registry';
import * as React from 'react';

export const CONFIG_STORAGE_KEY = STORAGE_KEYS.config;
export const LEGACY_CONFIG_BACKUP_STORAGE_KEY = STORAGE_KEYS.configLegacyBackup;
export const CONFIG_CHANGED_EVENT = 'gpt-image-playground-config-changed';
export const LEGACY_CONFIG_BACKUP_CHANGED_EVENT = 'gpt-image-playground-legacy-config-backup-changed';

export type LegacyConfigBackupPayload = {
    exportedAt: string;
    legacyStorageKey: string;
    schemaVersion: number | null;
    rawConfig: unknown;
};

type ConfigListener = () => void;

const listeners = new Set<ConfigListener>();
let cachedConfig: AppConfigV3 | null = null;
let cachedRaw: string | null | undefined = undefined;
let attachedWindow: Window | null = null;
let desktopProviderApiKeys = new Map<string, string>();
let desktopProxyCredentialUrl: string | null = null;
let pendingDesktopSecretSync: Promise<void> = Promise.resolve();

function hasEmbeddedUrlCredentials(rawUrl: string): boolean {
    const trimmed = rawUrl.trim();
    if (!trimmed || !trimmed.includes('://') || !trimmed.includes('@')) return false;
    try {
        const parsed = new URL(trimmed);
        return Boolean(parsed.username || parsed.password);
    } catch {
        return /^[a-z][a-z0-9+.-]*:\/\/[^/\s@]+@/i.test(trimmed);
    }
}

function stripDesktopSecretsForLocalStorage(config: AppConfigV3): AppConfigV3 {
    const hasProxyCredentials = hasEmbeddedUrlCredentials(config.runtime.desktopProxyUrl);
    return {
        ...config,
        providerEndpoints: config.providerEndpoints.map((endpoint) =>
            endpoint.apiKey ? { ...endpoint, apiKey: '' } : endpoint
        ),
        runtime: hasProxyCredentials ? { ...config.runtime, desktopProxyUrl: '' } : config.runtime
    };
}

function overlayDesktopSecrets(config: AppConfigV3): AppConfigV3 {
    if (!isTauriDesktop()) return config;

    let endpointsChanged = false;
    const nextEndpoints = config.providerEndpoints.map((endpoint) => {
        if (endpoint.source === 'account-managed' || endpoint.apiKey) return endpoint;
        const storedKey = desktopProviderApiKeys.get(endpoint.id);
        if (!storedKey) return endpoint;
        endpointsChanged = true;
        return { ...endpoint, apiKey: storedKey };
    });

    const shouldOverlayProxy = Boolean(!config.runtime.desktopProxyUrl && desktopProxyCredentialUrl);
    if (!endpointsChanged && !shouldOverlayProxy) return config;

    return {
        ...config,
        providerEndpoints: endpointsChanged ? nextEndpoints : config.providerEndpoints,
        runtime: shouldOverlayProxy
            ? { ...config.runtime, desktopProxyUrl: desktopProxyCredentialUrl || '' }
            : config.runtime
    };
}

function enqueueDesktopSecretSync(operation: () => Promise<void>): void {
    pendingDesktopSecretSync = pendingDesktopSecretSync
        .catch(() => {})
        .then(async () => {
            try {
                await operation();
            } catch (error) {
                console.warn('Failed to sync desktop config secrets to OS keyring:', error);
            }
        });
}

export function flushDesktopConfigSecretSync(): Promise<void> {
    return pendingDesktopSecretSync;
}

function getBrowserLocalStorage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

function notifyListeners(): void {
    listeners.forEach((listener) => listener());
}

function ensureWindowListeners(): void {
    if (typeof window === 'undefined' || attachedWindow === window || typeof window.addEventListener !== 'function') {
        return;
    }
    attachedWindow = window;

    window.addEventListener('storage', (event) => {
        if (
            event.key === null ||
            event.key === CONFIG_STORAGE_KEY ||
            event.key === LEGACY_CONFIG_BACKUP_STORAGE_KEY
        ) {
            cachedConfig = null;
            cachedRaw = undefined;
            notifyListeners();
        }
    });

    window.addEventListener(CONFIG_CHANGED_EVENT, () => {
        notifyListeners();
    });

    window.addEventListener(LEGACY_CONFIG_BACKUP_CHANGED_EVENT, () => {
        notifyListeners();
    });
}

/**
 * Clean-Break v3 startup protection:
 * When `gip.v3.config` does not exist yet, check once whether a legacy pre-v3
 * config exists under `gpt-image-playground-config`. If found, preserve a single
 * raw snapshot under `gip.v3.config.legacyBackup` for one-click user JSON export
 * and initialize a clean v3 config without running cross-generation migrations.
 */
function detectAndPreserveLegacyConfigOnCleanBreak(storage: Storage): boolean {
    try {
        const legacyRaw = storage.getItem(LEGACY_V2_CONFIG_STORAGE_KEY);
        if (!legacyRaw || !legacyRaw.trim()) return false;

        if (!storage.getItem(LEGACY_CONFIG_BACKUP_STORAGE_KEY)) {
            storage.setItem(LEGACY_CONFIG_BACKUP_STORAGE_KEY, legacyRaw);
        }
        return true;
    } catch {
        return false;
    }
}

export function invalidateConfigCache(): void {
    cachedConfig = null;
    cachedRaw = undefined;
    desktopProviderApiKeys = new Map();
    desktopProxyCredentialUrl = null;
}

export function loadConfig(): AppConfigV3 {
    const storage = getBrowserLocalStorage();
    if (!storage) {
        return createDefaultConfig();
    }

    ensureWindowListeners();

    let raw: string | null = null;
    try {
        raw = storage.getItem(CONFIG_STORAGE_KEY);
    } catch {
        return createDefaultConfig({ appLanguage: detectRuntimeAppLanguage() });
    }

    if (cachedConfig && cachedRaw === raw) {
        return cachedConfig;
    }

    if (raw) {
        try {
            const parsed = overlayDesktopSecrets(
                parseAppConfigV3(JSON.parse(raw), {
                    defaultLanguage: detectRuntimeAppLanguage()
                })
            );
            cachedConfig = parsed;
            cachedRaw = raw;
            return parsed;
        } catch {
            // Fall through to clean v3 defaults on corrupt JSON
        }
    }

    const detectedLegacy = detectAndPreserveLegacyConfigOnCleanBreak(storage);
    const freshDefaults = createDefaultConfig({
        appLanguage: detectRuntimeAppLanguage()
    });

    if (detectedLegacy) {
        try {
            const serialized = JSON.stringify(freshDefaults);
            storage.setItem(CONFIG_STORAGE_KEY, serialized);
            cachedConfig = freshDefaults;
            cachedRaw = serialized;
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                window.dispatchEvent(new CustomEvent(LEGACY_CONFIG_BACKUP_CHANGED_EVENT));
            }
            return freshDefaults;
        } catch {
            // Ignore write errors in restricted storage contexts
        }
    }

    const hydratedDefaults = overlayDesktopSecrets(freshDefaults);
    cachedConfig = hydratedDefaults;
    cachedRaw = raw;
    return hydratedDefaults;
}

export type AppConfigPartialUpdate = Partial<
    Omit<AppConfigV3, 'visionText' | 'promptPolish' | 'video' | 'batch' | 'runtime'>
> & {
    visionText?: Partial<AppConfigV3['visionText']>;
    promptPolish?: Partial<AppConfigV3['promptPolish']>;
    video?: Partial<AppConfigV3['video']>;
    batch?: Partial<AppConfigV3['batch']>;
    runtime?: Partial<AppConfigV3['runtime']>;
};

export function mergeConfigPatch(existing: AppConfigV3, patch: AppConfigPartialUpdate): AppConfigV3 {
    return serializeConfigForStorage({
        ...existing,
        ...patch,
        schemaVersion: CONFIG_SCHEMA_VERSION,
        visionText: patch.visionText ? { ...existing.visionText, ...patch.visionText } : existing.visionText,
        promptPolish: patch.promptPolish
            ? { ...existing.promptPolish, ...patch.promptPolish }
            : existing.promptPolish,
        video: patch.video
            ? {
                  taskDefaults: patch.video.taskDefaults
                      ? { ...existing.video.taskDefaults, ...patch.video.taskDefaults }
                      : existing.video.taskDefaults,
                  syncOptions: patch.video.syncOptions
                      ? { ...existing.video.syncOptions, ...patch.video.syncOptions }
                      : existing.video.syncOptions
              }
            : existing.video,
        batch: patch.batch ? { ...existing.batch, ...patch.batch } : existing.batch,
        runtime: patch.runtime ? { ...existing.runtime, ...patch.runtime } : existing.runtime
    });
}

export function saveConfig(patch: AppConfigPartialUpdate): AppConfigV3 {
    const existing = loadConfig();
    const merged = mergeConfigPatch(existing, patch);
    const isDesktop = isTauriDesktop();

    const previousEndpointIds = new Set(
        existing.providerEndpoints
            .filter((endpoint) => endpoint.source !== 'account-managed')
            .map((endpoint) => endpoint.id)
    );
    const previousApiKeys = new Map(desktopProviderApiKeys);
    const previousProxyCredential = desktopProxyCredentialUrl;

    if (isDesktop) {
        const nextApiKeys = new Map<string, string>();
        for (const endpoint of merged.providerEndpoints) {
            if (endpoint.source === 'account-managed') continue;
            const trimmedKey = endpoint.apiKey.trim();
            if (trimmedKey) {
                nextApiKeys.set(endpoint.id, trimmedKey);
            }
        }
        desktopProviderApiKeys = nextApiKeys;
        desktopProxyCredentialUrl = hasEmbeddedUrlCredentials(merged.runtime.desktopProxyUrl)
            ? merged.runtime.desktopProxyUrl.trim()
            : null;

        enqueueDesktopSecretSync(async () => {
            const currentIds = new Set<string>();
            for (const endpoint of merged.providerEndpoints) {
                if (endpoint.source === 'account-managed') continue;
                currentIds.add(endpoint.id);
                const nextKey = nextApiKeys.get(endpoint.id) ?? '';
                const prevKey = previousApiKeys.get(endpoint.id) ?? '';
                const secretKey = buildDesktopProviderApiKeySecretKey(endpoint.id);
                if (nextKey) {
                    if (nextKey !== prevKey) {
                        await desktopSecretStoreSet(secretKey, nextKey);
                    }
                } else if (prevKey || previousEndpointIds.has(endpoint.id)) {
                    await desktopSecretStoreDelete(secretKey);
                }
            }
            for (const prevId of previousEndpointIds) {
                if (!currentIds.has(prevId)) {
                    await desktopSecretStoreDelete(buildDesktopProviderApiKeySecretKey(prevId));
                }
            }

            if (desktopProxyCredentialUrl) {
                if (desktopProxyCredentialUrl !== previousProxyCredential) {
                    await desktopSecretStoreSet(DESKTOP_PROXY_CREDENTIAL_SECRET_KEY, desktopProxyCredentialUrl);
                }
            } else if (previousProxyCredential !== null || patch.runtime?.desktopProxyUrl !== undefined) {
                await desktopSecretStoreDelete(DESKTOP_PROXY_CREDENTIAL_SECRET_KEY);
            }
        });
    }

    const storage = getBrowserLocalStorage();
    if (storage) {
        try {
            const forStorage = isDesktop ? stripDesktopSecretsForLocalStorage(merged) : merged;
            const serialized = JSON.stringify(forStorage);
            storage.setItem(CONFIG_STORAGE_KEY, serialized);
            cachedConfig = merged;
            cachedRaw = serialized;
        } catch {
            cachedConfig = merged;
        }
    } else {
        cachedConfig = merged;
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
            new CustomEvent(CONFIG_CHANGED_EVENT, {
                detail: { changedKeys: Object.keys(patch) }
            })
        );
    }

    notifyListeners();
    return merged;
}

export async function hydrateDesktopConfigSecrets(): Promise<AppConfigV3> {
    if (!isTauriDesktop()) {
        return loadConfig();
    }

    const storage = getBrowserLocalStorage();
    const current = loadConfig();
    const nextApiKeys = new Map<string, string>(desktopProviderApiKeys);
    let nextProxyCredential = desktopProxyCredentialUrl;
    let shouldScrubLocalStorage = false;

    for (const endpoint of current.providerEndpoints) {
        if (endpoint.source === 'account-managed') continue;
        const secretKey = buildDesktopProviderApiKeySecretKey(endpoint.id);
        const inlineKey = endpoint.apiKey.trim();
        if (inlineKey) {
            nextApiKeys.set(endpoint.id, inlineKey);
            shouldScrubLocalStorage = true;
            try {
                await desktopSecretStoreSet(secretKey, inlineKey);
            } catch (error) {
                console.warn(`Failed to migrate desktop API key for ${endpoint.id} into OS keyring:`, error);
            }
            continue;
        }

        try {
            const keyringValue = await desktopSecretStoreGet(secretKey);
            if (keyringValue) {
                nextApiKeys.set(endpoint.id, keyringValue);
            }
        } catch (error) {
            console.warn(`Failed to hydrate desktop API key for ${endpoint.id} from OS keyring:`, error);
        }
    }

    const inlineProxyUrl = current.runtime.desktopProxyUrl.trim();
    if (hasEmbeddedUrlCredentials(inlineProxyUrl)) {
        nextProxyCredential = inlineProxyUrl;
        shouldScrubLocalStorage = true;
        try {
            await desktopSecretStoreSet(DESKTOP_PROXY_CREDENTIAL_SECRET_KEY, inlineProxyUrl);
        } catch (error) {
            console.warn('Failed to migrate desktop proxy credentials into OS keyring:', error);
        }
    } else if (!inlineProxyUrl) {
        try {
            const keyringProxy = await desktopSecretStoreGet(DESKTOP_PROXY_CREDENTIAL_SECRET_KEY);
            if (keyringProxy && hasEmbeddedUrlCredentials(keyringProxy)) {
                nextProxyCredential = keyringProxy;
            }
        } catch (error) {
            console.warn('Failed to hydrate desktop proxy credentials from OS keyring:', error);
        }
    }

    desktopProviderApiKeys = nextApiKeys;
    desktopProxyCredentialUrl = nextProxyCredential;

    const hydrated = overlayDesktopSecrets(stripDesktopSecretsForLocalStorage(current));

    if (storage && shouldScrubLocalStorage) {
        try {
            const scrubbed = JSON.stringify(stripDesktopSecretsForLocalStorage(hydrated));
            storage.setItem(CONFIG_STORAGE_KEY, scrubbed);
            cachedRaw = scrubbed;
        } catch {
            // ignore storage write errors
        }
    }

    cachedConfig = hydrated;

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
            new CustomEvent(CONFIG_CHANGED_EVENT, {
                detail: { changedKeys: ['providerEndpoints', 'runtime'] }
            })
        );
    }
    notifyListeners();

    return hydrated;
}

export function resetConfigToDefaults(): AppConfigV3 {
    const isDesktop = isTauriDesktop();
    const storage = getBrowserLocalStorage();
    if (storage) {
        try {
            storage.removeItem(CONFIG_STORAGE_KEY);
        } catch {
            // ignore
        }
    }
    invalidateConfigCache();
    if (isDesktop) {
        enqueueDesktopSecretSync(async () => {
            await desktopSecretStoreClearPrefix(DESKTOP_PROVIDER_API_KEY_PREFIX);
            await desktopSecretStoreDelete(DESKTOP_PROXY_CREDENTIAL_SECRET_KEY);
        });
    }
    const defaults = createDefaultConfig({ appLanguage: detectRuntimeAppLanguage() });
    if (storage) {
        try {
            const serialized = JSON.stringify(defaults);
            storage.setItem(CONFIG_STORAGE_KEY, serialized);
            cachedConfig = defaults;
            cachedRaw = serialized;
        } catch {
            // ignore
        }
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(CONFIG_CHANGED_EVENT, { detail: { changedKeys: ['*'] } }));
    }
    notifyListeners();
    return defaults;
}

export function getLegacyConfigBackupRaw(): string | null {
    const storage = getBrowserLocalStorage();
    if (!storage) return null;
    try {
        const snapshot = storage.getItem(LEGACY_CONFIG_BACKUP_STORAGE_KEY);
        if (snapshot && snapshot.trim()) return snapshot;
        const legacy = storage.getItem(LEGACY_V2_CONFIG_STORAGE_KEY);
        return legacy && legacy.trim() ? legacy : null;
    } catch {
        return null;
    }
}

export function hasLegacyConfigBackup(): boolean {
    return getLegacyConfigBackupRaw() !== null;
}

export function buildLegacyConfigBackupPayload(): LegacyConfigBackupPayload | null {
    const raw = getLegacyConfigBackupRaw();
    if (!raw) return null;
    let parsed: unknown = raw;
    let schemaVersion: number | null = null;
    try {
        const json = JSON.parse(raw) as unknown;
        parsed = json;
        if (json && typeof json === 'object' && 'schemaVersion' in json) {
            const candidate = (json as { schemaVersion?: unknown }).schemaVersion;
            if (typeof candidate === 'number' && Number.isInteger(candidate)) {
                schemaVersion = candidate;
            }
        }
    } catch {
        parsed = raw;
    }

    return {
        exportedAt: new Date().toISOString(),
        legacyStorageKey: LEGACY_V2_CONFIG_STORAGE_KEY,
        schemaVersion,
        rawConfig: parsed
    };
}

export function clearLegacyConfigBackup(): void {
    const storage = getBrowserLocalStorage();
    if (storage) {
        try {
            storage.removeItem(LEGACY_CONFIG_BACKUP_STORAGE_KEY);
            storage.removeItem(LEGACY_V2_CONFIG_STORAGE_KEY);
        } catch {
            // ignore
        }
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(LEGACY_CONFIG_BACKUP_CHANGED_EVENT));
    }
    notifyListeners();
}

export function subscribeConfig(listener: ConfigListener): () => void {
    ensureWindowListeners();
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const SERVER_SNAPSHOT: AppConfigV3 = createDefaultConfig({
    isDesktop: process.env.NEXT_PUBLIC_DESKTOP_BUILD === '1'
});

export function getConfigSnapshot(): AppConfigV3 {
    return loadConfig();
}

export function getServerConfigSnapshot(): AppConfigV3 {
    return SERVER_SNAPSHOT;
}

export function useAppConfig(): AppConfigV3 {
    return React.useSyncExternalStore(subscribeConfig, getConfigSnapshot, getServerConfigSnapshot);
}

export function useHasLegacyConfigBackup(): boolean {
    const subscribe = React.useCallback((listener: () => void) => subscribeConfig(listener), []);
    const getSnapshot = React.useCallback(() => hasLegacyConfigBackup(), []);
    return React.useSyncExternalStore(subscribe, getSnapshot, () => false);
}
