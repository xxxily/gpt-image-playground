export type StorageMedium = 'localStorage' | 'sessionStorage' | 'indexedDB' | 'filesystem';
export type StorageGroup = 'config' | 'history' | 'sync' | 'assets' | 'workspace' | 'ui' | 'cache';
export type StorageSensitivity = 'public' | 'user-content' | 'sensitive' | 'secret';

export type StorageRegistryEntry = {
    id: string;
    medium: StorageMedium;
    key: string;
    group: StorageGroup;
    sensitivity: StorageSensitivity;
    synced: boolean;
    exported: boolean;
    clearable: boolean;
    retention: 'until-user-clears' | 'session' | 'cache' | 'external';
    description: string;
};

export type LocalStorageBackup = {
    createdAt: number;
    entries: Record<string, string>;
};

/**
 * Legacy v1/v2 localStorage key kept exclusively as a read-once detection/cleanup
 * sentinel for the v3 Clean-Break backup prompt. Never written by v3 runtime code.
 */
export const LEGACY_V2_CONFIG_STORAGE_KEY = 'gpt-image-playground-config';

/**
 * Canonical v3 browser storage keys (all under the `gip.v3.*` namespace).
 * Every `localStorage` / `sessionStorage` access across `src/` must use one of
 * these keys or prefixes, enforced by `src/lib/storage-registry.test.ts`.
 */
export const STORAGE_KEYS = {
    config: 'gip.v3.config',
    configBackupPrefix: 'gip.v3.config.backup.',
    configBackupIndex: 'gip.v3.config.backupIndex',
    configLegacyBackup: 'gip.v3.config.legacyBackup',
    syncConfig: 'gip.v3.sync.config',
    syncDeviceId: 'gip.v3.sync.deviceId',
    imageHistory: 'gip.v3.history.images',
    promptHistory: 'gip.v3.history.prompts',
    visionTextHistory: 'gip.v3.history.visionText',
    videoHistory: 'gip.v3.history.video',
    hiddenExampleHistory: 'gip.v3.history.hiddenExamples',
    managedTaskRecords: 'gip.v3.tasks.managedRecords',
    managedTaskAppInstanceId: 'gip.v3.tasks.appInstanceId',
    userPromptTemplates: 'gip.v3.assets.promptTemplates',
    pinnedPromptTemplateCategories: 'gip.v3.assets.pinnedCategories',
    assetLibraryCustomCategories: 'gip.v3.assets.customCategories',
    inspirationSites: 'gip.v3.assets.inspirationSites',
    creativeWorkspaces: 'gip.v3.workspaces',
    theme: 'gip.v3.ui.theme',
    formPreferences: 'gip.v3.ui.formOptions',
    workspaceLayout: 'gip.v3.ui.workspaceLayout',
    workspaceLayoutPanel: 'gip.v3.ui.workspaceLayout.panel',
    floatingFeatureMenuPosition: 'gip.v3.ui.floatingMenuPos',
    skipDeleteConfirm: 'gip.v3.ui.skipDeleteConfirm',
    dismissedNotices: 'gip.v3.ui.dismissedNotices',
    promptDraftGenerate: 'gip.v3.ui.promptDraft.generate',
    promptDraftEdit: 'gip.v3.ui.promptDraft.edit',
    batchPlanDraft: 'gip.v3.ui.batchPlanDraft',
    showcaseCatalogCache: 'gip.v3.cache.showcaseCatalog',
    showcaseAnalyticsQueue: 'gip.v3.cache.showcaseAnalyticsQueue',
    showcaseImpressionsSession: 'gip.v3.session.showcaseImpressions',
    unlockThrottleSessionPrefix: 'gip.v3.session.unlockThrottle.'
} as const;

export const STORAGE_REGISTRY: readonly StorageRegistryEntry[] = [
    {
        id: 'app-config',
        medium: 'localStorage',
        key: STORAGE_KEYS.config,
        group: 'config',
        sensitivity: 'secret',
        synced: true,
        exported: true,
        clearable: true,
        retention: 'until-user-clears',
        description: 'AppConfig v3: provider endpoints, model catalog, task defaults, and runtime preferences.'
    },
    {
        id: 'app-config-backups',
        medium: 'localStorage',
        key: `${STORAGE_KEYS.configBackupPrefix}*`,
        group: 'config',
        sensitivity: 'secret',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Short local backup chain created before importing app configuration.'
    },
    {
        id: 'app-config-backup-index',
        medium: 'localStorage',
        key: STORAGE_KEYS.configBackupIndex,
        group: 'config',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Index of local pre-import app configuration backups.'
    },
    {
        id: 'app-config-legacy-backup',
        medium: 'localStorage',
        key: STORAGE_KEYS.configLegacyBackup,
        group: 'config',
        sensitivity: 'secret',
        synced: false,
        exported: true,
        clearable: true,
        retention: 'until-user-clears',
        description: 'One-time raw snapshot of pre-v3 config retained for user JSON export before clean reset.'
    },
    {
        id: 'sync-config',
        medium: 'localStorage',
        key: STORAGE_KEYS.syncConfig,
        group: 'sync',
        sensitivity: 'secret',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'S3-compatible sync endpoint, bucket, credentials, and auto-sync preferences.'
    },
    {
        id: 'sync-device-id',
        medium: 'localStorage',
        key: STORAGE_KEYS.syncDeviceId,
        group: 'sync',
        sensitivity: 'sensitive',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Device identifier used to separate sync revisions and tombstones.'
    },
    {
        id: 'image-history',
        medium: 'localStorage',
        key: STORAGE_KEYS.imageHistory,
        group: 'history',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Image generation history metadata.'
    },
    {
        id: 'prompt-history',
        medium: 'localStorage',
        key: STORAGE_KEYS.promptHistory,
        group: 'history',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Prompt history entries.'
    },
    {
        id: 'vision-text-history',
        medium: 'localStorage',
        key: STORAGE_KEYS.visionTextHistory,
        group: 'history',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Vision-text history metadata and source references.'
    },
    {
        id: 'video-history',
        medium: 'localStorage',
        key: STORAGE_KEYS.videoHistory,
        group: 'history',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Video generation history metadata.'
    },
    {
        id: 'hidden-example-history',
        medium: 'localStorage',
        key: STORAGE_KEYS.hiddenExampleHistory,
        group: 'history',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Ids of built-in example history items dismissed by the user.'
    },
    {
        id: 'managed-task-records',
        medium: 'localStorage',
        key: STORAGE_KEYS.managedTaskRecords,
        group: 'history',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Client-side tracking records for server-managed generation tasks.'
    },
    {
        id: 'managed-task-app-instance',
        medium: 'localStorage',
        key: STORAGE_KEYS.managedTaskAppInstanceId,
        group: 'ui',
        sensitivity: 'sensitive',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Per-browser app instance identifier attached to managed task requests.'
    },
    {
        id: 'prompt-templates',
        medium: 'localStorage',
        key: STORAGE_KEYS.userPromptTemplates,
        group: 'assets',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'User-authored prompt templates.'
    },
    {
        id: 'pinned-prompt-template-categories',
        medium: 'localStorage',
        key: STORAGE_KEYS.pinnedPromptTemplateCategories,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Pinned prompt template category ids.'
    },
    {
        id: 'asset-categories',
        medium: 'localStorage',
        key: STORAGE_KEYS.assetLibraryCustomCategories,
        group: 'assets',
        sensitivity: 'user-content',
        synced: false,
        exported: true,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Custom asset library categories.'
    },
    {
        id: 'inspiration-sites',
        medium: 'localStorage',
        key: STORAGE_KEYS.inspirationSites,
        group: 'assets',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'User-configured inspiration sites and visibility preferences.'
    },
    {
        id: 'creative-workspaces',
        medium: 'localStorage',
        key: STORAGE_KEYS.creativeWorkspaces,
        group: 'workspace',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Creative workspace list and workspace tombstones.'
    },
    {
        id: 'theme',
        medium: 'localStorage',
        key: STORAGE_KEYS.theme,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Selected UI color theme (light, dark, or system).'
    },
    {
        id: 'form-preferences',
        medium: 'localStorage',
        key: STORAGE_KEYS.formPreferences,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Generation form option preferences.'
    },
    {
        id: 'workspace-layout',
        medium: 'localStorage',
        key: `${STORAGE_KEYS.workspaceLayout}*`,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Workbench panel layout and side-panel preference state.'
    },
    {
        id: 'floating-menu-position',
        medium: 'localStorage',
        key: STORAGE_KEYS.floatingFeatureMenuPosition,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Floating action menu position offset.'
    },
    {
        id: 'skip-delete-confirm',
        medium: 'localStorage',
        key: STORAGE_KEYS.skipDeleteConfirm,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Whether to skip confirmation dialogs when deleting history items.'
    },
    {
        id: 'dismissed-notices',
        medium: 'localStorage',
        key: STORAGE_KEYS.dismissedNotices,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Dismissed informational notice keys.'
    },
    {
        id: 'prompt-draft',
        medium: 'localStorage',
        key: 'gip.v3.ui.promptDraft.*',
        group: 'ui',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Recoverable prompt drafts for generate and edit flows.'
    },
    {
        id: 'batch-plan-draft',
        medium: 'localStorage',
        key: STORAGE_KEYS.batchPlanDraft,
        group: 'ui',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'Batch planning draft state.'
    },
    {
        id: 'showcase-catalog-cache',
        medium: 'localStorage',
        key: STORAGE_KEYS.showcaseCatalogCache,
        group: 'cache',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'cache',
        description: 'Cached showcase topic catalog response.'
    },
    {
        id: 'showcase-analytics-queue',
        medium: 'localStorage',
        key: STORAGE_KEYS.showcaseAnalyticsQueue,
        group: 'cache',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'cache',
        description: 'Queued showcase telemetry events waiting to be flushed.'
    },
    {
        id: 'showcase-impressions-session',
        medium: 'sessionStorage',
        key: STORAGE_KEYS.showcaseImpressionsSession,
        group: 'cache',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'session',
        description: 'Per-session deduplicated showcase impression markers.'
    },
    {
        id: 'unlock-throttle-session',
        medium: 'sessionStorage',
        key: `${STORAGE_KEYS.unlockThrottleSessionPrefix}*`,
        group: 'ui',
        sensitivity: 'public',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'session',
        description: 'Per-session backoff throttle state for secure share unlock attempts.'
    },
    {
        id: 'image-blobs',
        medium: 'indexedDB',
        key: 'ImageDB.images',
        group: 'history',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'IndexedDB image blobs and image blob metadata.'
    },
    {
        id: 'video-blobs',
        medium: 'indexedDB',
        key: 'ImageDB.videoBlobs',
        group: 'history',
        sensitivity: 'user-content',
        synced: true,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'IndexedDB video blobs, thumbnails, and spritesheets.'
    },
    {
        id: 'video-jobs',
        medium: 'indexedDB',
        key: 'ImageDB.videoJobs',
        group: 'history',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'IndexedDB resumable async video generation job records.'
    },
    {
        id: 'asset-library-items',
        medium: 'indexedDB',
        key: 'ImageDB.assetLibraryItems',
        group: 'assets',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'IndexedDB user asset library item metadata.'
    },
    {
        id: 'asset-library-blobs',
        medium: 'indexedDB',
        key: 'ImageDB.assetLibraryBlobs',
        group: 'assets',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: true,
        retention: 'until-user-clears',
        description: 'IndexedDB user asset library binary blobs.'
    },
    {
        id: 'desktop-generated-files',
        medium: 'filesystem',
        key: '$APPLOCALDATA/generated-images/',
        group: 'history',
        sensitivity: 'user-content',
        synced: false,
        exported: false,
        clearable: false,
        retention: 'external',
        description: 'Desktop-only locally saved image files under the hardened Tauri sandbox.'
    }
] as const;

export function getStorageRegistryEntries(group?: StorageGroup): StorageRegistryEntry[] {
    return STORAGE_REGISTRY.filter((entry) => group === undefined || entry.group === group).map((entry) => ({
        ...entry
    }));
}

export function getClearableLocalStorageKeys(groups: readonly StorageGroup[]): string[] {
    const wanted = new Set(groups);
    return STORAGE_REGISTRY.filter(
        (entry) => entry.medium === 'localStorage' && entry.clearable && wanted.has(entry.group)
    ).map((entry) => entry.key);
}

export function matchesStorageRegistryPattern(pattern: string, key: string): boolean {
    if (!pattern.includes('*')) return pattern === key;
    const escaped = pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return new RegExp(`^${escaped.join('.*')}$`).test(key);
}

export function isRegisteredBrowserStorageKey(medium: 'localStorage' | 'sessionStorage', key: string): boolean {
    return STORAGE_REGISTRY.some(
        (entry) => entry.medium === medium && matchesStorageRegistryPattern(entry.key, key)
    );
}

export function createLocalStorageBackup(
    storage: Pick<Storage, 'getItem' | 'key' | 'length'>,
    groups: readonly StorageGroup[]
): LocalStorageBackup {
    const patterns = getClearableLocalStorageKeys(groups);
    const entries: Record<string, string> = {};
    for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (!key || !patterns.some((pattern) => matchesStorageRegistryPattern(pattern, key))) continue;
        const value = storage.getItem(key);
        if (value !== null) entries[key] = value;
    }
    return { createdAt: Date.now(), entries };
}

export function clearLocalStorageByRegistry(
    storage: Pick<Storage, 'key' | 'length' | 'removeItem'>,
    groups: readonly StorageGroup[]
): string[] {
    const patterns = getClearableLocalStorageKeys(groups);
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key && patterns.some((pattern) => matchesStorageRegistryPattern(pattern, key))) keys.push(key);
    }
    keys.forEach((key) => storage.removeItem(key));
    return keys;
}
