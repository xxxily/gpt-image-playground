'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import {
    createFullHistorySyncScopes,
    createImageSyncScopes,
    createVisionTextSyncScopes,
    type useWorkbenchSyncCore
} from '@/features/workbench/hooks/use-workbench-sync-core';
import type { ImageSyncActionOptions } from '@/features/workbench/sync-confirmation-dialog';
import {
    formatFullHistorySyncScopeLabel,
    formatImageSyncScopeLabel,
    formatVisionTextSyncScopeLabel
} from '@/features/workbench/utils/sync-scopes';
import { loadConfig } from '@/lib/config';
import { previewUploadSnapshot, uploadSnapshot, type SyncAutoSyncScopes } from '@/lib/sync';
import type { HistoryMetadata, VisionTextHistoryMetadata } from '@/types/history';
import * as React from 'react';

type SyncCore = ReturnType<typeof useWorkbenchSyncCore>;

type UploadScopeConfig = {
    scopeLabel: string;
    actionLabel: string;
    syncScopes: SyncAutoSyncScopes;
    uploadProgressLabel: (completed: number, total: number) => string;
    emptyProgressLabel: string;
    skippedSuffix: (skipped: number) => string;
    defaultError: string;
    fallbackCatchError: string;
    flushBeforeUpload: () => boolean;
    refreshAfterSuccess: () => void;
};

type UseWorkbenchSyncUploadParams = {
    core: SyncCore;
    history: HistoryMetadata[];
    visionTextHistory: VisionTextHistoryMetadata[];
    flushImageHistoryForSync: () => boolean;
    flushVisionTextHistoryForSync: () => boolean;
    refreshImageHistoryFromStorage: () => HistoryMetadata[];
    refreshVisionTextHistoryFromStorage: () => VisionTextHistoryMetadata[];
    onError: (message: string | null) => void;
};

export function useWorkbenchSyncUpload({
    core,
    history,
    visionTextHistory,
    flushImageHistoryForSync,
    flushVisionTextHistoryForSync,
    refreshImageHistoryFromStorage,
    refreshVisionTextHistoryFromStorage,
    onError
}: UseWorkbenchSyncUploadParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const {
        setIsSyncing,
        setSyncStatus,
        setPendingImageSyncConfirmation,
        getSyncContext,
        updateSyncStatus,
        addSyncWarnings,
        requireSyncConfig
    } = core;

    const runScopedUpload = React.useCallback(
        async (options: ImageSyncActionOptions, cfg: UploadScopeConfig) => {
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                t('sync.upload.packingScope', { scope: cfg.scopeLabel }),
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            onError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!cfg.flushBeforeUpload()) return;

                const context = getSyncContext(config, startedAt);
                updateSyncStatus(
                    t('sync.upload.packingScope', { scope: cfg.scopeLabel }),
                    { ...context, operation: 'upload', mode: 'full', phase: 'snapshot' },
                    { operation: 'upload-images', inProgress: true, done: false }
                );

                const result = await uploadSnapshot({
                    config,
                    appConfig: loadConfig(),
                    mode: 'full',
                    force: options.force,
                    since: options.since,
                    filenames: options.filenames,
                    syncScopes: cfg.syncScopes,
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r };
                        if (r.phase === 'upload-images') {
                            updateSyncStatus(
                                r.totalImages > 0
                                    ? cfg.uploadProgressLabel(r.completedImages, r.totalImages)
                                    : cfg.emptyProgressLabel,
                                progressResult,
                                { operation: 'upload-images', inProgress: true, done: false }
                            );
                        } else if (r.phase === 'upload-manifest') {
                            updateSyncStatus(
                                t('sync.upload.uploadingManifestScope', { scope: cfg.scopeLabel }),
                                progressResult,
                                { operation: 'upload-images', inProgress: true, done: false }
                            );
                        } else {
                            updateSyncStatus(
                                t('sync.upload.packingScope', { scope: cfg.scopeLabel }),
                                progressResult,
                                { operation: 'upload-images', inProgress: true, done: false }
                            );
                        }
                    }
                });

                if (result.ok) {
                    const completedLabel = t('sync.upload.completedAction', { action: cfg.actionLabel });
                    updateSyncStatus(
                        completedLabel,
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages ? cfg.skippedSuffix(result.skippedImages) : '';
                    addNotice(
                        `${completedLabel}${skippedText}: ${result.manifestKey || context.basePrefix}`,
                        'success'
                    );
                    addSyncWarnings(result.warnings);
                    cfg.refreshAfterSuccess();
                } else {
                    const msg = result.error || cfg.defaultError;
                    updateSyncStatus(
                        t('sync.upload.failedAction', { action: cfg.actionLabel }),
                        { ...context, ...result, error: msg },
                        { operation: 'upload-images', inProgress: false, done: true, success: false }
                    );
                    onError(msg);
                    addNotice(msg, 'error');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : cfg.fallbackCatchError;
                updateSyncStatus(
                    t('sync.upload.failedAction', { action: cfg.actionLabel }),
                    { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt, completedAt: Date.now(), error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                onError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, addSyncWarnings, getSyncContext, onError, requireSyncConfig, setIsSyncing, setSyncStatus, t, updateSyncStatus]
    );

    const handleSyncUploadMetadata = React.useCallback(async () => {
        setIsSyncing(true);
        const startedAt = Date.now();
        updateSyncStatus(
            t('sync.upload.packingMetadata'),
            { operation: 'upload', mode: 'metadata', phase: 'snapshot', startedAt },
            { operation: 'upload-metadata', inProgress: true, done: false }
        );
        onError(null);

        try {
            const config = requireSyncConfig();
            if (!config) {
                setSyncStatus(null);
                return;
            }
            if (!flushImageHistoryForSync()) return;

            const context = getSyncContext(config, startedAt);
            updateSyncStatus(
                t('sync.upload.packingMetadata'),
                { ...context, operation: 'upload', mode: 'metadata', phase: 'snapshot' },
                { operation: 'upload-metadata', inProgress: true, done: false }
            );

            const result = await uploadSnapshot({
                config,
                appConfig: loadConfig(),
                mode: 'metadata',
                onProgress: (r) => {
                    const label =
                        r.phase === 'upload-images'
                            ? t('sync.upload.preparingMetadataManifest')
                            : r.phase === 'upload-manifest'
                              ? t('sync.upload.uploadingMetadataManifest')
                              : t('sync.upload.packingMetadata');
                    updateSyncStatus(label, { ...context, ...r }, { operation: 'upload-metadata', inProgress: true, done: false });
                }
            });

            if (result.ok) {
                updateSyncStatus(
                    t('sync.upload.metadataCompleted'),
                    { ...context, ...result },
                    { operation: 'upload-metadata', inProgress: false, done: true, success: true }
                );
                addNotice(
                    t('sync.upload.metadataCompletedNotice', { target: result.manifestKey || context.basePrefix }),
                    'success'
                );
                addSyncWarnings(result.warnings);
            } else {
                const msg = result.error || t('sync.upload.unknownError');
                updateSyncStatus(
                    t('sync.upload.metadataFailed'),
                    { ...context, ...result, error: msg },
                    { operation: 'upload-metadata', inProgress: false, done: true, success: false }
                );
                onError(msg);
                addNotice(msg, 'error');
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : t('sync.upload.s3Failed');
            updateSyncStatus(
                t('sync.upload.metadataFailed'),
                { operation: 'upload', mode: 'metadata', phase: 'snapshot', startedAt, completedAt: Date.now(), error: message },
                { operation: 'upload-metadata', inProgress: false, done: true, success: false }
            );
            onError(message);
            addNotice(message, 'error');
        } finally {
            setIsSyncing(false);
        }
    }, [addNotice, addSyncWarnings, flushImageHistoryForSync, getSyncContext, onError, requireSyncConfig, setIsSyncing, setSyncStatus, t, updateSyncStatus]);

    const executeSyncUploadImages = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel =
                options.scopeLabel ??
                (options.filenames?.length
                    ? t('sync.scope.selectedImageCount', { count: options.filenames.length })
                    : formatImageSyncScopeLabel(options.since, t));
            await runScopedUpload(options, {
                scopeLabel,
                actionLabel: options.force
                    ? t('sync.upload.actionForceScope', { scope: scopeLabel })
                    : t('sync.upload.actionScope', { scope: scopeLabel }),
                syncScopes: createImageSyncScopes(),
                uploadProgressLabel: (c, total) =>
                    t('sync.upload.progressScope', { scope: scopeLabel, completed: c, total }),
                emptyProgressLabel: t('sync.upload.emptyScope', { scope: scopeLabel }),
                skippedSuffix: (n) => t('sync.upload.skippedExistingImages', { count: n }),
                defaultError: t('sync.upload.unknownError'),
                fallbackCatchError: t('sync.upload.s3Failed'),
                flushBeforeUpload: flushImageHistoryForSync,
                refreshAfterSuccess: () => {
                    refreshImageHistoryFromStorage();
                }
            });
        },
        [flushImageHistoryForSync, refreshImageHistoryFromStorage, runScopedUpload, t]
    );

    const handleSyncHistoryItem = React.useCallback(
        async (item: HistoryMetadata) => {
            const filenames = Array.from(new Set(item.images.map((image) => image.filename).filter(Boolean)));
            if (filenames.length === 0) return;

            const imageCountLabel =
                filenames.length === 1
                    ? t('sync.scope.currentSingleImage')
                    : t('sync.scope.currentMultiImages', { count: filenames.length });
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                t('sync.upload.syncingScope', { scope: imageCountLabel }),
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            onError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync()) return;

                const preview = await previewUploadSnapshot({
                    config,
                    filenames,
                    syncScopes: createImageSyncScopes()
                });
                if (preview.totalImages === 0) {
                    const message = t('sync.upload.currentImageUnreadable');
                    updateSyncStatus(
                        t('sync.upload.currentImageFailed'),
                        { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt, completedAt: Date.now(), error: message },
                        { operation: 'upload-images', inProgress: false, done: true, success: false }
                    );
                    addNotice(message, 'warning');
                    return;
                }

                const context = getSyncContext(config, startedAt);
                const result = await uploadSnapshot({
                    config,
                    appConfig: loadConfig(),
                    mode: 'full',
                    filenames,
                    syncScopes: createImageSyncScopes(),
                    onProgress: (r) => {
                        const label =
                            r.phase === 'upload-images'
                                ? r.totalImages > 0
                                    ? t('sync.upload.progressScope', {
                                          scope: imageCountLabel,
                                          completed: r.completedImages,
                                          total: r.totalImages
                                      })
                                    : t('sync.upload.syncingManifestScope', { scope: imageCountLabel })
                                : r.phase === 'upload-manifest'
                                  ? t('sync.upload.uploadingManifestScope', { scope: imageCountLabel })
                                  : t('sync.upload.syncingScope', { scope: imageCountLabel });
                        updateSyncStatus(label, { ...context, ...r }, { operation: 'upload-images', inProgress: true, done: false });
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        t('sync.upload.completedAction', { action: imageCountLabel }),
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages
                        ? t('sync.upload.skippedExistingImages', { count: result.skippedImages })
                        : '';
                    addNotice(
                        t('sync.upload.scopeCompletedNotice', { scope: imageCountLabel, skipped: skippedText }),
                        'success'
                    );
                    addSyncWarnings(result.warnings);
                    refreshImageHistoryFromStorage();
                    return;
                }

                const message = result.error || t('sync.upload.currentImageFailedNotice');
                updateSyncStatus(
                    t('sync.upload.currentImageFailed'),
                    { ...context, ...result, error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                onError(message);
                addNotice(message, 'error');
            } catch (err) {
                const message = err instanceof Error ? err.message : t('sync.upload.currentImageFailedNotice');
                updateSyncStatus(
                    t('sync.upload.currentImageFailed'),
                    { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt, completedAt: Date.now(), error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                onError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, addSyncWarnings, flushImageHistoryForSync, getSyncContext, onError, refreshImageHistoryFromStorage, requireSyncConfig, setIsSyncing, setSyncStatus, t, updateSyncStatus]
    );

    const executeSyncUploadFullHistory = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel = formatFullHistorySyncScopeLabel(options.since, t);
            await runScopedUpload(options, {
                scopeLabel,
                actionLabel: options.force
                    ? t('sync.upload.actionForceScope', { scope: scopeLabel })
                    : t('sync.upload.actionScope', { scope: scopeLabel }),
                syncScopes: createFullHistorySyncScopes(),
                uploadProgressLabel: (c, total) =>
                    t('sync.upload.fullProgress', { scope: scopeLabel, completed: c, total }),
                emptyProgressLabel: t('sync.upload.syncingManifestScope', { scope: scopeLabel }),
                skippedSuffix: (n) => t('sync.upload.skippedExistingImages', { count: n }),
                defaultError: t('sync.upload.unknownError'),
                fallbackCatchError: t('sync.upload.fullFailed'),
                flushBeforeUpload: () => flushImageHistoryForSync() && flushVisionTextHistoryForSync(),
                refreshAfterSuccess: () => {
                    refreshImageHistoryFromStorage();
                    refreshVisionTextHistoryFromStorage();
                }
            });
        },
        [flushImageHistoryForSync, flushVisionTextHistoryForSync, refreshImageHistoryFromStorage, refreshVisionTextHistoryFromStorage, runScopedUpload, t]
    );

    const executeSyncUploadVisionText = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel =
                options.scopeLabel ??
                (options.filenames?.length
                    ? t('sync.scope.currentVisionText')
                    : formatVisionTextSyncScopeLabel(options.since, t));
            await runScopedUpload(options, {
                scopeLabel,
                actionLabel: options.force
                    ? t('sync.upload.actionForceScope', { scope: scopeLabel })
                    : t('sync.upload.actionScope', { scope: scopeLabel }),
                syncScopes: createVisionTextSyncScopes(),
                uploadProgressLabel: (c, total) =>
                    t('sync.upload.visionTextProgress', { scope: scopeLabel, completed: c, total }),
                emptyProgressLabel: t('sync.upload.syncingManifestScope', { scope: scopeLabel }),
                skippedSuffix: (n) => t('sync.upload.skippedExistingSources', { count: n }),
                defaultError: t('sync.upload.visionTextFailed'),
                fallbackCatchError: t('sync.upload.visionTextFailed'),
                flushBeforeUpload: flushVisionTextHistoryForSync,
                refreshAfterSuccess: () => {
                    refreshVisionTextHistoryFromStorage();
                }
            });
        },
        [flushVisionTextHistoryForSync, refreshVisionTextHistoryFromStorage, runScopedUpload, t]
    );

    const handleSyncFullHistoryUpload = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel = formatFullHistorySyncScopeLabel(options.since, t);
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                t('sync.upload.previewCounting', { scope: scopeLabel }),
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            onError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync() || !flushVisionTextHistoryForSync()) return;

                const preview = await previewUploadSnapshot({
                    config,
                    force: options.force,
                    since: options.since,
                    syncScopes: createFullHistorySyncScopes()
                });
                setSyncStatus(null);
                setPendingImageSyncConfirmation({
                    operation: 'upload',
                    target: 'all',
                    options,
                    title: options.force
                        ? t('sync.upload.confirmForceTitle', { scope: scopeLabel })
                        : t('sync.upload.confirmTitle', { scope: scopeLabel }),
                    description: options.force
                        ? t('sync.upload.confirmForceDescription')
                        : t('sync.upload.confirmDescription'),
                    confirmLabel: options.force
                        ? t('sync.upload.confirmForceButton')
                        : t('sync.upload.confirmButton'),
                    preview
                });
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : t('sync.upload.previewFailedNotice');
                updateSyncStatus(
                    t('sync.upload.previewFailed'),
                    { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt, completedAt: Date.now(), error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                onError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, flushImageHistoryForSync, flushVisionTextHistoryForSync, onError, requireSyncConfig, setIsSyncing, setPendingImageSyncConfirmation, setSyncStatus, t, updateSyncStatus]
    );

    const handleSyncVisionTextHistoryItem = React.useCallback(
        async (item: VisionTextHistoryMetadata) => {
            const filenames = Array.from(new Set(item.sourceImages.map((image) => image.filename).filter(Boolean)));
            if (filenames.length === 0) return;
            await executeSyncUploadVisionText({ historyType: 'vision-text', filenames });
        },
        [executeSyncUploadVisionText]
    );

    const handleSyncSelectedHistoryItems = React.useCallback(
        async (ids: number[]) => {
            const selectedTimestampSet = new Set(ids);
            const selectedItems = history.filter((item) => selectedTimestampSet.has(item.timestamp));
            const filenames = Array.from(
                new Set(selectedItems.flatMap((item) => item.images.map((image) => image.filename).filter(Boolean)))
            );
            if (selectedItems.length === 0 || filenames.length === 0) {
                addNotice(t('sync.notice.selectedImagesEmpty'), 'warning');
                return;
            }
            await executeSyncUploadImages({
                historyType: 'image',
                filenames,
                scopeLabel:
                    selectedItems.length === 1
                        ? t('sync.scope.selectedSingleImageHistory')
                        : t('sync.scope.selectedMultiImageHistory', { count: selectedItems.length })
            });
        },
        [addNotice, executeSyncUploadImages, history, t]
    );

    const handleSyncSelectedVisionTextHistory = React.useCallback(
        async (ids: string[]) => {
            const selectedIdSet = new Set(ids);
            const selectedItems = visionTextHistory.filter((item) => selectedIdSet.has(item.id));
            const filenames = Array.from(
                new Set(
                    selectedItems.flatMap((item) => item.sourceImages.map((image) => image.filename).filter(Boolean))
                )
            );
            if (selectedItems.length === 0 || filenames.length === 0) {
                addNotice(t('sync.notice.selectedVisionTextEmpty'), 'warning');
                return;
            }
            await executeSyncUploadVisionText({
                historyType: 'vision-text',
                filenames,
                scopeLabel:
                    selectedItems.length === 1
                        ? t('sync.scope.selectedSingleVisionText')
                        : t('sync.scope.selectedMultiVisionText', { count: selectedItems.length })
            });
        },
        [addNotice, executeSyncUploadVisionText, t, visionTextHistory]
    );

    return {
        handleSyncUploadMetadata,
        executeSyncUploadImages,
        handleSyncHistoryItem,
        executeSyncUploadFullHistory,
        executeSyncUploadVisionText,
        handleSyncFullHistoryUpload,
        handleSyncVisionTextHistoryItem,
        handleSyncSelectedHistoryItems,
        handleSyncSelectedVisionTextHistory
    };
}
