'use client';

import { loadHiddenExampleHistoryIds, saveHiddenExampleHistoryIds } from '@/lib/example-history';
import { loadImageHistory, saveImageHistory } from '@/lib/image-history';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import {
    SYNC_CONFIG_CHANGED_EVENT,
    loadSyncConfig,
    type SyncProviderConfig
} from '@/lib/sync';
import { loadVideoHistory, saveVideoHistory } from '@/lib/video-history';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import { loadVisionTextHistory, saveVisionTextHistory } from '@/lib/vision-text-history';
import {
    LEFT_RESOURCE_PANE_ID,
    RIGHT_RESOURCE_PANE_ID,
    loadWorkspaceLayoutState,
    loadWorkspacePanelPreferences,
    normalizeWorkspaceLayoutState,
    saveWorkspaceLayoutState
} from '@/lib/workspace-panel-preferences';
import type { HistoryMetadata, VisionTextHistoryMetadata } from '@/types/history';
import type { WorkspaceLayoutState, WorkspacePanelTab } from '@/types/workspace-panel';
import * as React from 'react';

type Listener = () => void;

export type ClientStore<T> = {
    subscribe: (listener: Listener) => () => void;
    getSnapshot: () => T;
    getServerSnapshot: () => T;
    setState: (updater: T | ((prev: T) => T)) => T;
    reload: () => T;
    resetForTests: () => void;
};

export function createClientStore<T>(options: {
    serverSnapshot: T;
    loadClientSnapshot: () => T;
    attachExternalListeners?: (onExternalChange: () => void) => () => void;
}): ClientStore<T> {
    const listeners = new Set<Listener>();
    let initialized = false;
    let currentState: T = options.serverSnapshot;
    let detachExternal: (() => void) | null = null;

    const notify = () => {
        listeners.forEach((listener) => listener());
    };

    const ensureInitialized = (): T => {
        if (typeof window === 'undefined') return options.serverSnapshot;
        if (!initialized) {
            currentState = options.loadClientSnapshot();
            initialized = true;
        }
        return currentState;
    };

    const subscribe = (listener: Listener) => {
        listeners.add(listener);
        if (typeof window !== 'undefined' && !detachExternal && options.attachExternalListeners) {
            detachExternal = options.attachExternalListeners(() => {
                if (typeof window === 'undefined') return;
                currentState = options.loadClientSnapshot();
                initialized = true;
                notify();
            });
        }
        return () => {
            listeners.delete(listener);
            if (listeners.size === 0 && detachExternal) {
                detachExternal();
                detachExternal = null;
            }
        };
    };

    const setState = (updater: T | ((prev: T) => T)): T => {
        const prev = ensureInitialized();
        const next = typeof updater === 'function' ? (updater as (current: T) => T)(prev) : updater;
        if (Object.is(next, prev)) return prev;
        currentState = next;
        initialized = true;
        notify();
        return next;
    };

    const reload = (): T => {
        if (typeof window === 'undefined') return options.serverSnapshot;
        currentState = options.loadClientSnapshot();
        initialized = true;
        notify();
        return currentState;
    };

    const resetForTests = () => {
        if (detachExternal) {
            detachExternal();
            detachExternal = null;
        }
        initialized = false;
        currentState = options.serverSnapshot;
        listeners.clear();
    };

    return {
        subscribe,
        getSnapshot: ensureInitialized,
        getServerSnapshot: () => options.serverSnapshot,
        setState,
        reload,
        resetForTests
    };
}

export function useClientStore<T>(store: ClientStore<T>): T {
    return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}

// --- History & Example History Store ---

export type WorkbenchHistoryStoreState = {
    hydrated: boolean;
    history: HistoryMetadata[];
    visionTextHistory: VisionTextHistoryMetadata[];
    videoHistory: VideoHistoryMetadata[];
    hiddenExampleHistoryIds: Set<number>;
    preserveImageStorage: boolean;
    preserveVisionTextStorage: boolean;
    preserveVideoStorage: boolean;
};

const SERVER_HISTORY_STATE: WorkbenchHistoryStoreState = {
    hydrated: false,
    history: [],
    visionTextHistory: [],
    videoHistory: [],
    hiddenExampleHistoryIds: new Set<number>(),
    preserveImageStorage: false,
    preserveVisionTextStorage: false,
    preserveVideoStorage: false
};

export const workbenchHistoryStore = createClientStore<WorkbenchHistoryStoreState>({
    serverSnapshot: SERVER_HISTORY_STATE,
    loadClientSnapshot: () => {
        const storedImage = loadImageHistory();
        const storedVisionText = loadVisionTextHistory();
        const storedVideo = loadVideoHistory();
        return {
            hydrated: true,
            history: storedImage.history,
            visionTextHistory: storedVisionText.history,
            videoHistory: storedVideo.history,
            hiddenExampleHistoryIds: new Set(loadHiddenExampleHistoryIds()),
            preserveImageStorage: storedImage.shouldPreserveStoredValue,
            preserveVisionTextStorage: storedVisionText.shouldPreserveStoredValue,
            preserveVideoStorage: storedVideo.shouldPreserveStoredValue
        };
    }
});

export function updateImageHistoryStore(
    updater: HistoryMetadata[] | ((prev: HistoryMetadata[]) => HistoryMetadata[]),
    options?: { persist?: boolean }
): { history: HistoryMetadata[]; saved: boolean } {
    let saved = true;
    const nextState = workbenchHistoryStore.setState((prev) => {
        const nextHistory = typeof updater === 'function' ? updater(prev.history) : updater;
        if (options?.persist !== false) {
            saved = saveImageHistory(nextHistory);
        }
        return {
            ...prev,
            history: nextHistory,
            preserveImageStorage: options?.persist === false ? prev.preserveImageStorage : false
        };
    });
    return { history: nextState.history, saved };
}

export function refreshImageHistoryStore(): HistoryMetadata[] {
    const refreshed = loadImageHistory();
    workbenchHistoryStore.setState((prev) => ({
        ...prev,
        history: refreshed.history,
        preserveImageStorage: refreshed.shouldPreserveStoredValue
    }));
    return refreshed.history;
}

export function updateVisionTextHistoryStore(
    updater: VisionTextHistoryMetadata[] | ((prev: VisionTextHistoryMetadata[]) => VisionTextHistoryMetadata[]),
    options?: { persist?: boolean }
): { history: VisionTextHistoryMetadata[]; saved: boolean } {
    let saved = true;
    const nextState = workbenchHistoryStore.setState((prev) => {
        const nextHistory = typeof updater === 'function' ? updater(prev.visionTextHistory) : updater;
        if (options?.persist !== false) {
            saved = saveVisionTextHistory(nextHistory);
        }
        return {
            ...prev,
            visionTextHistory: nextHistory,
            preserveVisionTextStorage: options?.persist === false ? prev.preserveVisionTextStorage : false
        };
    });
    return { history: nextState.visionTextHistory, saved };
}

export function refreshVisionTextHistoryStore(): VisionTextHistoryMetadata[] {
    const refreshed = loadVisionTextHistory();
    workbenchHistoryStore.setState((prev) => ({
        ...prev,
        visionTextHistory: refreshed.history,
        preserveVisionTextStorage: refreshed.shouldPreserveStoredValue
    }));
    return refreshed.history;
}

export function updateVideoHistoryStore(
    updater: VideoHistoryMetadata[] | ((prev: VideoHistoryMetadata[]) => VideoHistoryMetadata[]),
    options?: { persist?: boolean }
): { history: VideoHistoryMetadata[]; saved: boolean } {
    let saved = true;
    const nextState = workbenchHistoryStore.setState((prev) => {
        const nextHistory = typeof updater === 'function' ? updater(prev.videoHistory) : updater;
        if (options?.persist !== false) {
            saved = saveVideoHistory(nextHistory);
        }
        return {
            ...prev,
            videoHistory: nextHistory,
            preserveVideoStorage: options?.persist === false ? prev.preserveVideoStorage : false
        };
    });
    return { history: nextState.videoHistory, saved };
}

export function hideExampleHistoryIdInStore(timestamp: number): void {
    workbenchHistoryStore.setState((prev) => {
        const next = new Set(prev.hiddenExampleHistoryIds);
        next.add(timestamp);
        saveHiddenExampleHistoryIds(Array.from(next));
        return { ...prev, hiddenExampleHistoryIds: next };
    });
}

// --- Skip Delete Confirmation Store ---

export const skipDeleteConfirmStore = createClientStore<boolean>({
    serverSnapshot: false,
    loadClientSnapshot: () => {
        try {
            return window.localStorage.getItem(STORAGE_KEYS.skipDeleteConfirm) === 'true';
        } catch {
            return false;
        }
    },
    attachExternalListeners: (onExternalChange) => {
        const handleStorage = (event: StorageEvent) => {
            if (event.key === null || event.key === STORAGE_KEYS.skipDeleteConfirm) {
                onExternalChange();
            }
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }
});

export function setSkipDeleteConfirmInStore(nextValue: boolean): void {
    try {
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(STORAGE_KEYS.skipDeleteConfirm, String(nextValue));
        }
    } catch {
        // ignore storage errors
    }
    skipDeleteConfirmStore.setState(nextValue);
}

// --- Sync Config Store ---

export const syncConfigStore = createClientStore<SyncProviderConfig | null>({
    serverSnapshot: null,
    loadClientSnapshot: () => loadSyncConfig(),
    attachExternalListeners: (onExternalChange) => {
        window.addEventListener(SYNC_CONFIG_CHANGED_EVENT, onExternalChange);
        window.addEventListener('storage', onExternalChange);
        return () => {
            window.removeEventListener(SYNC_CONFIG_CHANGED_EVENT, onExternalChange);
            window.removeEventListener('storage', onExternalChange);
        };
    }
});

// --- Workspace Layout & Viewport Store ---

export type WorkspaceLayoutStoreState = {
    containerWidth: number;
    layout: WorkspaceLayoutState;
    canSplit: boolean;
    leftTab: WorkspacePanelTab;
    rightTab: WorkspacePanelTab;
    assetLibraryInitialTab: 'assets' | 'inspiration';
};

const SERVER_WORKSPACE_LAYOUT_STATE: WorkspaceLayoutStoreState = {
    containerWidth: 1440,
    layout: normalizeWorkspaceLayoutState(null, 1440).layout,
    canSplit: false,
    leftTab: 'workspaces',
    rightTab: 'assets',
    assetLibraryInitialTab: 'assets'
};

function loadWorkspaceLayoutSnapshotFromWindow(): WorkspaceLayoutStoreState {
    const width = window.innerWidth;
    const loaded = loadWorkspaceLayoutState(width);
    const preferences = loadWorkspacePanelPreferences();
    const duplicateSideTabs = preferences.leftTab === preferences.rightTab;
    const layout =
        duplicateSideTabs && loaded.leftPane.active && loaded.rightPane.active
            ? {
                  ...loaded.layout,
                  panes: loaded.layout.panes.map((pane) =>
                      pane.id ===
                      (loaded.layout.activeAuxiliaryPaneId === LEFT_RESOURCE_PANE_ID
                          ? RIGHT_RESOURCE_PANE_ID
                          : LEFT_RESOURCE_PANE_ID)
                          ? { ...pane, active: false, collapsed: false }
                          : pane
                  )
              }
            : loaded.layout;
    if (layout !== loaded.layout) {
        saveWorkspaceLayoutState({ ...layout, lastUpdatedAt: Date.now() });
    }
    return {
        containerWidth: width,
        layout,
        canSplit: loaded.canSplit,
        leftTab: preferences.leftTab,
        rightTab: preferences.rightTab,
        assetLibraryInitialTab: preferences.lastTab === 'workspaces' ? 'assets' : preferences.lastTab
    };
}

export const workspaceLayoutStore = createClientStore<WorkspaceLayoutStoreState>({
    serverSnapshot: SERVER_WORKSPACE_LAYOUT_STATE,
    loadClientSnapshot: loadWorkspaceLayoutSnapshotFromWindow,
    attachExternalListeners: (onExternalChange) => {
        window.addEventListener('resize', onExternalChange);
        return () => window.removeEventListener('resize', onExternalChange);
    }
});

export function resetWorkbenchClientStoresForTests(): void {
    workbenchHistoryStore.resetForTests();
    skipDeleteConfirmStore.resetForTests();
    syncConfigStore.resetForTests();
    workspaceLayoutStore.resetForTests();
}
