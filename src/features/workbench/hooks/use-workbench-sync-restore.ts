'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import type { useWorkbenchSyncCore } from '@/features/workbench/hooks/use-workbench-sync-core';
import type { ImageSyncActionOptions } from '@/features/workbench/sync-confirmation-dialog';
import {
    createSyncDebugEntry,
    formatFullHistorySyncScopeLabel,
    formatImageSyncScopeLabel,
    formatVisionTextSyncScopeLabel,
    getLatestSyncManifestKey
} from '@/features/workbench/utils/sync-scopes';
import { blobUrlStore } from '@/lib/blob-url-store';
import {
    downloadAndRestoreSnapshot,
    previewRestoreSnapshot,
    type RestoreSyncMode,
    type SharedSyncRestoreOptions
} from '@/lib/sync';
import type { HistoryMetadata, VisionTextHistoryMetadata } from '@/types/history';
import * as React from 'react';

type SyncCore = ReturnType<typeof useWorkbenchSyncCore>;

type UseWorkbenchSyncRestoreParams = {
    core: SyncCore;
    flushImageHistoryForSync: () => boolean;
    flushVisionTextHistoryForSync: () => boolean;
    refreshImageHistoryFromStorage: () => HistoryMetadata[];
    refreshVisionTextHistoryFromStorage: () => VisionTextHistoryMetadata[];
    refreshStoredAppConfig: () => void;
    clearDisplayedSelection: () => void;
    runSharedSyncRestoreRef: React.RefObject<((restoreOptions: SharedSyncRestoreOptions) => void) | null>;
    executeSyncUploadFullHistory: (options?: ImageSyncActionOptions) => Promise<void>;
    executeSyncUploadVisionText: (options?: ImageSyncActionOptions) => Promise<void>;
    executeSyncUploadImages: (options?: ImageSyncActionOptions) => Promise<void>;
    onError: (message: string | null) => void;
};

export function useWorkbenchSyncRestore({
    core,
    flushImageHistoryForSync,
    flushVisionTextHistoryForSync,
    refreshImageHistoryFromStorage,
    refreshVisionTextHistoryFromStorage,
    refreshStoredAppConfig,
    clearDisplayedSelection,
    runSharedSyncRestoreRef,
    executeSyncUploadFullHistory,
    executeSyncUploadVisionText,
    executeSyncUploadImages,
    onError
}: UseWorkbenchSyncRestoreParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const {
        setIsSyncing,
        setSyncStatus,
        pendingImageSyncConfirmation,
        setPendingImageSyncConfirmation,
        autoSyncSuppressedRef,
        getSyncContext,
        updateSyncStatus,
        requireSyncConfig
    } = core;

    const runSyncRestore = React.useCallback(
        async (mode: RestoreSyncMode, options: ImageSyncActionOptions = {}) => {
            const isImageRestore = mode === 'images';
            const isVisionTextRestore = options.historyType === 'vision-text';
            const operation = isImageRestore ? 'restore-images' : 'restore-metadata';
            const scopeLabel = isImageRestore
                ? isVisionTextRestore
                    ? formatVisionTextSyncScopeLabel(options.since, t)
                    : formatImageSyncScopeLabel(options.since, t)
                : t('sync.scope.configAndRecords');
            const preparingLabel = isImageRestore
                ? t('sync.restore.preparingScope', { scope: scopeLabel })
                : t('sync.restore.preparingMetadata');
            const completeLabel = isImageRestore
                ? options.force
                    ? t('sync.restore.completedForceScope', { scope: scopeLabel })
                    : t('sync.restore.completedScope', { scope: scopeLabel })
                : t('sync.restore.completedMetadata');
            const failedLabel = isImageRestore
                ? options.force
                    ? t('sync.restore.failedForceScope', { scope: scopeLabel })
                    : t('sync.restore.failedScope', { scope: scopeLabel })
                : t('sync.restore.failedMetadata');

            setIsSyncing(true);
            autoSyncSuppressedRef.current = true;
            const startedAt = Date.now();
            updateSyncStatus(
                preparingLabel,
                {
                    operation: 'restore',
                    mode,
                    phase: 'download-manifest',
                    startedAt,
                    debug: [createSyncDebugEntry('restore:start', `Starting restore for ${scopeLabel}.`, startedAt)]
                },
                { operation, inProgress: true, done: false }
            );
            onError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync()) return;
                if ((isVisionTextRestore || !isImageRestore) && !flushVisionTextHistoryForSync()) return;

                const context = getSyncContext(config, startedAt);
                updateSyncStatus(
                    t('sync.restore.findingManifest'),
                    { ...context, operation: 'restore', mode, phase: 'download-manifest' },
                    { operation, inProgress: true, done: false }
                );

                let manifestKey = options.manifestKey;
                if (!manifestKey) {
                    manifestKey = getLatestSyncManifestKey(config);
                    updateSyncStatus(
                        t('sync.restore.readingManifest'),
                        {
                            ...context,
                            operation: 'restore',
                            mode,
                            phase: 'download-manifest',
                            manifestKey,
                            debug: [
                                createSyncDebugEntry(
                                    'restore:manifest',
                                    `Reading latest manifest pointer: ${manifestKey}`,
                                    startedAt
                                )
                            ]
                        },
                        { operation, inProgress: true, done: false }
                    );
                }
                if (!manifestKey) {
                    const message = t('sync.restore.noSnapshotNotice');
                    updateSyncStatus(
                        t('sync.restore.noSnapshot'),
                        { ...context, operation: 'restore', mode, phase: 'download-manifest', completedAt: Date.now(), error: message },
                        { operation, inProgress: false, done: true, success: false }
                    );
                    addNotice(message, 'warning');
                    return;
                }

                updateSyncStatus(
                    isImageRestore
                        ? t('sync.restore.downloadingScope', { scope: scopeLabel })
                        : t('sync.restore.restoringMetadata'),
                    { ...context, operation: 'restore', mode, phase: 'download-manifest', manifestKey },
                    { operation, inProgress: true, done: false }
                );

                const result = await downloadAndRestoreSnapshot(config, manifestKey, {
                    mode,
                    force: options.force,
                    since: options.since,
                    historyType: options.historyType,
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r, manifestKey };
                        const label =
                            r.phase === 'download-images'
                                ? t('sync.restore.downloadProgress', {
                                      scope: scopeLabel,
                                      completed: r.completedImages,
                                      total: r.totalImages
                                  })
                                : r.phase === 'restore-images'
                                  ? t('sync.restore.writeProgress', {
                                        scope: scopeLabel,
                                        completed: r.completedImages,
                                        total: r.totalImages
                                    })
                                  : r.phase === 'restore-metadata'
                                    ? t('sync.restore.restoringMetadataProgress')
                                    : isImageRestore
                                      ? t('sync.restore.restoringScopeProgress', { scope: scopeLabel })
                                      : t('sync.restore.restoringMetadataProgress');
                        updateSyncStatus(label, progressResult, { operation, inProgress: true, done: false });
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        completeLabel,
                        { ...context, ...result, manifestKey },
                        { operation, inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages
                        ? isVisionTextRestore
                            ? t('sync.restore.skippedVisionSources', { count: result.skippedImages })
                            : t('sync.restore.skippedImages', { count: result.skippedImages })
                        : '';
                    addNotice(`${completeLabel}${skippedText}: ${manifestKey}`, 'success');
                    if (!isImageRestore) refreshStoredAppConfig();
                    refreshImageHistoryFromStorage();
                    refreshVisionTextHistoryFromStorage();
                    blobUrlStore.clearAll();
                    clearDisplayedSelection();
                } else {
                    const msg = result.error || t('sync.restore.unknownError');
                    updateSyncStatus(
                        failedLabel,
                        { ...context, ...result, manifestKey, error: msg },
                        { operation, inProgress: false, done: true, success: false }
                    );
                    onError(msg);
                    addNotice(msg, 'error');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : t('sync.restore.genericError');
                updateSyncStatus(
                    failedLabel,
                    { operation: 'restore', mode, phase: 'download-manifest', startedAt, completedAt: Date.now(), error: message },
                    { operation, inProgress: false, done: true, success: false }
                );
                onError(message);
                addNotice(message, 'error');
            } finally {
                autoSyncSuppressedRef.current = false;
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            autoSyncSuppressedRef,
            clearDisplayedSelection,
            flushImageHistoryForSync,
            flushVisionTextHistoryForSync,
            getSyncContext,
            onError,
            refreshImageHistoryFromStorage,
            refreshStoredAppConfig,
            refreshVisionTextHistoryFromStorage,
            requireSyncConfig,
            setIsSyncing,
            setSyncStatus,
            t,
            updateSyncStatus
        ]
    );

    React.useEffect(() => {
        runSharedSyncRestoreRef.current = (restoreOptions) => {
            const shouldRestoreImages = restoreOptions.imageRestoreScope !== 'none';
            if (!restoreOptions.restoreMetadata && !shouldRestoreImages) {
                addNotice(t('sync.restore.sharedNoRestoreNeeded'), 'success');
                return;
            }
            const mode: RestoreSyncMode = shouldRestoreImages
                ? restoreOptions.restoreMetadata
                    ? 'full'
                    : 'images'
                : 'metadata';
            const since =
                restoreOptions.imageRestoreScope === 'recent' && restoreOptions.recentMs
                    ? Date.now() - restoreOptions.recentMs
                    : undefined;
            addNotice(t('sync.restore.sharedStarting'), 'info');
            void runSyncRestore(mode, { since });
        };
        return () => {
            runSharedSyncRestoreRef.current = null;
        };
    }, [addNotice, runSharedSyncRestoreRef, runSyncRestore, t]);

    const handleSyncRestoreMetadata = React.useCallback(() => runSyncRestore('metadata'), [runSyncRestore]);

    const handleRestoreFullHistory = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel = formatFullHistorySyncScopeLabel(options.since, t);
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                t('sync.restore.previewCounting', { scope: scopeLabel }),
                {
                    operation: 'restore',
                    mode: 'images',
                    phase: 'download-manifest',
                    startedAt,
                    debug: [createSyncDebugEntry('preview:start', `Preparing restore preview for ${scopeLabel}.`, startedAt)]
                },
                { operation: 'restore-images', inProgress: true, done: false }
            );
            onError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                const context = getSyncContext(config, startedAt);
                const manifestKey = getLatestSyncManifestKey(config);
                const preview = await previewRestoreSnapshot(config, manifestKey, {
                    mode: 'images',
                    force: options.force,
                    since: options.since,
                    onProgress: (r) => {
                        updateSyncStatus(
                            r.phase === 'download-images'
                                ? t('sync.restore.previewCheckingLocal', {
                                      completed: r.completedImages,
                                      total: r.totalImages
                                  })
                                : t('sync.restore.readingManifest'),
                            { ...context, ...r, manifestKey },
                            { operation: 'restore-images', inProgress: true, done: false }
                        );
                    }
                });
                setSyncStatus(null);
                setPendingImageSyncConfirmation({
                    operation: 'restore',
                    target: 'all',
                    options: { ...options, manifestKey },
                    title: options.force
                        ? t('sync.restore.confirmForceTitle', { scope: scopeLabel })
                        : t('sync.restore.confirmTitle', { scope: scopeLabel }),
                    description: options.force
                        ? t('sync.restore.confirmForceDescription')
                        : t('sync.restore.confirmDescription'),
                    confirmLabel: options.force
                        ? t('sync.restore.confirmForceButton')
                        : t('sync.restore.confirmButton'),
                    preview
                });
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : t('sync.restore.previewFailedNotice');
                updateSyncStatus(
                    t('sync.restore.previewFailed'),
                    { operation: 'restore', mode: 'images', phase: 'download-manifest', startedAt, completedAt: Date.now(), error: message },
                    { operation: 'restore-images', inProgress: false, done: true, success: false }
                );
                onError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, getSyncContext, onError, requireSyncConfig, setIsSyncing, setPendingImageSyncConfirmation, setSyncStatus, t, updateSyncStatus]
    );

    const handleConfirmImageSync = React.useCallback(() => {
        const pending = pendingImageSyncConfirmation;
        if (!pending) return;
        setPendingImageSyncConfirmation(null);
        if (pending.operation === 'upload') {
            if (pending.target === 'all') {
                void executeSyncUploadFullHistory(pending.options);
                return;
            }
            if (pending.target === 'vision-text') {
                void executeSyncUploadVisionText(pending.options);
                return;
            }
            void executeSyncUploadImages(pending.options);
            return;
        }
        void runSyncRestore('images', pending.options);
    }, [
        executeSyncUploadFullHistory,
        executeSyncUploadImages,
        executeSyncUploadVisionText,
        pendingImageSyncConfirmation,
        runSyncRestore,
        setPendingImageSyncConfirmation
    ]);

    return {
        handleSyncRestoreMetadata,
        handleRestoreFullHistory,
        handleConfirmImageSync
    };
}
