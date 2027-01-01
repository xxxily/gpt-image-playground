'use client';

import { useWorkbenchSyncCore } from '@/features/workbench/hooks/use-workbench-sync-core';
import { useWorkbenchSyncRestore } from '@/features/workbench/hooks/use-workbench-sync-restore';
import { useWorkbenchSyncUpload } from '@/features/workbench/hooks/use-workbench-sync-upload';
import type { SharedSyncRestoreOptions } from '@/lib/sync';
import type { HistoryMetadata, VisionTextHistoryMetadata } from '@/types/history';
import type * as React from 'react';

type UseWorkbenchSyncParams = {
    isInitialLoad: boolean;
    history: HistoryMetadata[];
    visionTextHistory: VisionTextHistoryMetadata[];
    hasActiveImageTasks: boolean;
    skipNextHistoryAutoSyncRef: React.RefObject<boolean>;
    historyAutoSyncBaselineRef: React.RefObject<HistoryMetadata[] | null>;
    flushImageHistoryForSync: () => boolean;
    flushVisionTextHistoryForSync: () => boolean;
    refreshImageHistoryFromStorage: () => HistoryMetadata[];
    refreshVisionTextHistoryFromStorage: () => VisionTextHistoryMetadata[];
    refreshStoredAppConfig: () => void;
    clearDisplayedSelection: () => void;
    deleteRemoteHistoryImagesRef: React.RefObject<
        (filenames: string[], nextHistory: HistoryMetadata[]) => Promise<boolean>
    >;
    runSharedSyncRestoreRef: React.RefObject<((restoreOptions: SharedSyncRestoreOptions) => void) | null>;
    onError: (message: string | null) => void;
};

export function useWorkbenchSync(params: UseWorkbenchSyncParams) {
    const core = useWorkbenchSyncCore({
        isInitialLoad: params.isInitialLoad,
        history: params.history,
        hasActiveImageTasks: params.hasActiveImageTasks,
        skipNextHistoryAutoSyncRef: params.skipNextHistoryAutoSyncRef,
        historyAutoSyncBaselineRef: params.historyAutoSyncBaselineRef,
        refreshImageHistoryFromStorage: params.refreshImageHistoryFromStorage,
        deleteRemoteHistoryImagesRef: params.deleteRemoteHistoryImagesRef,
        onError: params.onError
    });

    const upload = useWorkbenchSyncUpload({
        core,
        history: params.history,
        visionTextHistory: params.visionTextHistory,
        flushImageHistoryForSync: params.flushImageHistoryForSync,
        flushVisionTextHistoryForSync: params.flushVisionTextHistoryForSync,
        refreshImageHistoryFromStorage: params.refreshImageHistoryFromStorage,
        refreshVisionTextHistoryFromStorage: params.refreshVisionTextHistoryFromStorage,
        onError: params.onError
    });

    const restore = useWorkbenchSyncRestore({
        core,
        flushImageHistoryForSync: params.flushImageHistoryForSync,
        flushVisionTextHistoryForSync: params.flushVisionTextHistoryForSync,
        refreshImageHistoryFromStorage: params.refreshImageHistoryFromStorage,
        refreshVisionTextHistoryFromStorage: params.refreshVisionTextHistoryFromStorage,
        refreshStoredAppConfig: params.refreshStoredAppConfig,
        clearDisplayedSelection: params.clearDisplayedSelection,
        runSharedSyncRestoreRef: params.runSharedSyncRestoreRef,
        executeSyncUploadFullHistory: upload.executeSyncUploadFullHistory,
        executeSyncUploadVisionText: upload.executeSyncUploadVisionText,
        executeSyncUploadImages: upload.executeSyncUploadImages,
        onError: params.onError
    });

    return {
        syncConfig: core.syncConfig,
        isSyncing: core.isSyncing,
        syncStatus: core.syncStatus,
        pendingImageSyncConfirmation: core.pendingImageSyncConfirmation,
        setPendingImageSyncConfirmation: core.setPendingImageSyncConfirmation,
        showCloudSyncFeatures: core.showCloudSyncFeatures,
        showRemoteDeleteOption: core.showRemoteDeleteOption,
        handleSyncAutoSyncChange: core.handleSyncAutoSyncChange,
        handleSyncUploadMetadata: upload.handleSyncUploadMetadata,
        handleSyncHistoryItem: upload.handleSyncHistoryItem,
        handleSyncFullHistoryUpload: upload.handleSyncFullHistoryUpload,
        handleSyncVisionTextHistoryItem: upload.handleSyncVisionTextHistoryItem,
        handleSyncSelectedHistoryItems: upload.handleSyncSelectedHistoryItems,
        handleSyncSelectedVisionTextHistory: upload.handleSyncSelectedVisionTextHistory,
        handleSyncRestoreMetadata: restore.handleSyncRestoreMetadata,
        handleRestoreFullHistory: restore.handleRestoreFullHistory,
        handleConfirmImageSync: restore.handleConfirmImageSync
    };
}
