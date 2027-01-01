'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import { syncConfigStore, useClientStore } from '@/features/workbench/state/client-stores';
import type { AutoSyncPendingState } from '@/features/workbench/state/workbench-types';
import { collectHistoryImageTimestamps } from '@/features/workbench/history/history-timestamps';
import type { PendingImageSyncConfirmation } from '@/features/workbench/sync-confirmation-dialog';
import {
    POLISHING_PROMPT_CONFIG_KEYS,
    createEmptyAutoSyncScopes,
    formatImageSyncScopeLabel,
    hasAnyAutoSyncScope,
    intersectAutoSyncScopes,
    mergeAutoSyncScopes
} from '@/features/workbench/utils/sync-scopes';
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock';
import { CONFIG_CHANGED_EVENT, loadConfig, type AppConfig } from '@/lib/config';
import { PROMPT_HISTORY_CHANGED_EVENT } from '@/lib/prompt-history';
import { USER_PROMPT_TEMPLATES_CHANGED_EVENT } from '@/lib/prompt-template-storage';
import {
    buildBasePrefix,
    createSyncStatusDetails,
    deleteRemoteImages,
    isS3SyncConfigConfigured,
    loadSyncConfig,
    saveSyncConfig,
    uploadSnapshot,
    type SyncAutoSyncScopes,
    type SyncProviderConfig,
    type SyncResult,
    type SyncStatusDetails
} from '@/lib/sync';
import type { HistoryMetadata } from '@/types/history';
import * as React from 'react';

type UseWorkbenchSyncCoreParams = {
    isInitialLoad: boolean;
    history: HistoryMetadata[];
    hasActiveImageTasks: boolean;
    skipNextHistoryAutoSyncRef: React.RefObject<boolean>;
    historyAutoSyncBaselineRef: React.RefObject<HistoryMetadata[] | null>;
    refreshImageHistoryFromStorage: () => HistoryMetadata[];
    deleteRemoteHistoryImagesRef: React.RefObject<
        (filenames: string[], nextHistory: HistoryMetadata[]) => Promise<boolean>
    >;
    onError: (message: string | null) => void;
};

export function createImageSyncScopes(): SyncAutoSyncScopes {
    return {
        appConfig: false,
        polishingPrompts: false,
        promptHistory: false,
        promptTemplates: false,
        imageHistory: true,
        imageBlobs: true,
        visionTextHistory: false,
        visionTextSourceImages: false,
        videoHistory: false,
        videoSourceImages: false,
        videoThumbnails: false,
        videoFiles: false
    };
}

export function createVisionTextSyncScopes(): SyncAutoSyncScopes {
    return {
        appConfig: false,
        polishingPrompts: false,
        promptHistory: false,
        promptTemplates: false,
        imageHistory: false,
        imageBlobs: false,
        visionTextHistory: true,
        visionTextSourceImages: true,
        videoHistory: false,
        videoSourceImages: false,
        videoThumbnails: false,
        videoFiles: false
    };
}

export function createFullHistorySyncScopes(): SyncAutoSyncScopes {
    return {
        appConfig: false,
        polishingPrompts: false,
        promptHistory: false,
        promptTemplates: false,
        imageHistory: true,
        imageBlobs: true,
        visionTextHistory: true,
        visionTextSourceImages: true,
        videoHistory: true,
        videoSourceImages: true,
        videoThumbnails: true,
        videoFiles: false
    };
}

export function useWorkbenchSyncCore({
    isInitialLoad,
    history,
    hasActiveImageTasks,
    skipNextHistoryAutoSyncRef,
    historyAutoSyncBaselineRef,
    refreshImageHistoryFromStorage,
    deleteRemoteHistoryImagesRef,
    onError
}: UseWorkbenchSyncCoreParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const syncConfig = useClientStore(syncConfigStore);
    const [isSyncing, setIsSyncing] = React.useState(false);
    const [syncStatus, setSyncStatus] = React.useState<SyncStatusDetails | null>(null);
    const [pendingImageSyncConfirmation, setPendingImageSyncConfirmation] =
        React.useState<PendingImageSyncConfirmation | null>(null);

    const autoSyncSuppressedRef = React.useRef(false);
    const autoSyncTimerRef = React.useRef<number | null>(null);
    const autoSyncPendingRef = React.useRef<AutoSyncPendingState | null>(null);
    const autoSyncInFlightRef = React.useRef(false);
    const wakeLockNoticeShownRef = React.useRef(false);
    const backgroundWorkNoticeShownRef = React.useRef(false);
    const performAutoSyncRef = React.useRef<() => Promise<void>>(async () => {});

    const hasConfiguredNetworkSync = isS3SyncConfigConfigured(syncConfig?.s3);
    const showCloudSyncFeatures = hasConfiguredNetworkSync || !syncConfig?.ui.hideWhenUnconfigured;
    const showRemoteDeleteOption = hasConfiguredNetworkSync && Boolean(syncConfig?.s3.allowRemoteDeletion);

    const hasForegroundLongRunningWork = isSyncing || hasActiveImageTasks;
    const wakeLock = useScreenWakeLock(hasForegroundLongRunningWork);

    React.useEffect(() => {
        if (!hasForegroundLongRunningWork) {
            wakeLockNoticeShownRef.current = false;
            backgroundWorkNoticeShownRef.current = false;
            return;
        }
        if (wakeLockNoticeShownRef.current) return;
        if (!wakeLock.supported || wakeLock.error) {
            wakeLockNoticeShownRef.current = true;
            addNotice(t('sync.wakeLock.unsupported'), 'warning');
        }
    }, [addNotice, hasForegroundLongRunningWork, t, wakeLock.error, wakeLock.supported]);

    React.useEffect(() => {
        if (!hasForegroundLongRunningWork) return;
        const handleVisibilityChange = () => {
            if (document.visibilityState !== 'hidden' || backgroundWorkNoticeShownRef.current) return;
            backgroundWorkNoticeShownRef.current = true;
            addNotice(t('sync.wakeLock.backgrounded'), 'warning');
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, [addNotice, hasForegroundLongRunningWork, t]);

    const getSyncContext = React.useCallback(
        (config: SyncProviderConfig, startedAt: number): Partial<SyncResult> => ({
            bucket: config.s3.bucket,
            basePrefix: buildBasePrefix(config.s3.profileId, config.s3.prefix),
            startedAt
        }),
        []
    );

    const updateSyncStatus = React.useCallback(
        (
            operationLabel: string,
            result?: Partial<SyncResult>,
            options?: Parameters<typeof createSyncStatusDetails>[2]
        ) => {
            setSyncStatus(createSyncStatusDetails(operationLabel, result, options));
        },
        []
    );

    const addSyncWarnings = React.useCallback(
        (warnings: string[] | undefined) => {
            for (const warning of warnings ?? []) {
                addNotice(warning, 'warning');
            }
        },
        [addNotice]
    );

    const requireSyncConfig = React.useCallback((): SyncProviderConfig | null => {
        const config = syncConfigStore.reload();
        if (!isS3SyncConfigConfigured(config?.s3)) {
            const message = t('sync.notice.missingConfig');
            onError(message);
            addNotice(message, 'warning');
            return null;
        }
        return config;
    }, [addNotice, onError, t]);

    const handleSyncAutoSyncChange = React.useCallback(
        (enabled: boolean) => {
            const config = syncConfigStore.reload();
            if (!config || !isS3SyncConfigConfigured(config.s3)) {
                addNotice(t('sync.notice.missingConfig'), 'warning');
                return;
            }
            const nextConfig: SyncProviderConfig = {
                ...config,
                autoSync: { ...config.autoSync, enabled },
                updatedAt: Date.now()
            };
            saveSyncConfig(nextConfig);
            syncConfigStore.setState(nextConfig);

            if (!enabled) {
                autoSyncPendingRef.current = null;
                if (autoSyncTimerRef.current !== null) {
                    window.clearTimeout(autoSyncTimerRef.current);
                    autoSyncTimerRef.current = null;
                }
            }
            addNotice(enabled ? t('sync.notice.autoSyncEnabled') : t('sync.notice.autoSyncDisabled'), 'success');
        },
        [addNotice, t]
    );

    const performAutoSync = React.useCallback(async () => {
        if (autoSyncInFlightRef.current) return;
        const pending = autoSyncPendingRef.current;
        if (!pending || !hasAnyAutoSyncScope(pending.scopes)) return;

        const config = syncConfigStore.reload();
        if (!config?.autoSync.enabled || !isS3SyncConfigConfigured(config.s3)) {
            autoSyncPendingRef.current = null;
            return;
        }

        const scopes = intersectAutoSyncScopes(pending.scopes, config.autoSync.scopes);
        if (!hasAnyAutoSyncScope(scopes)) {
            autoSyncPendingRef.current = null;
            return;
        }

        autoSyncPendingRef.current = null;
        autoSyncInFlightRef.current = true;
        const startedAt = Date.now();
        const shouldUploadImages = scopes.imageBlobs && pending.since !== undefined;
        const mode = shouldUploadImages ? 'full' : 'metadata';
        const scopeLabel = shouldUploadImages
            ? formatImageSyncScopeLabel(pending.since, t)
            : t('sync.scope.configAndRecords');
        const context = getSyncContext(config, startedAt);
        const operation = shouldUploadImages ? 'upload-images' : 'upload-metadata';

        setIsSyncing(true);
        updateSyncStatus(
            t('sync.auto.syncing', { scope: scopeLabel }),
            { ...context, operation: 'upload', mode, phase: 'snapshot' },
            { operation, inProgress: true, done: false }
        );

        try {
            const result = await uploadSnapshot({
                config,
                appConfig: loadConfig(),
                mode,
                since: shouldUploadImages ? pending.since : undefined,
                syncScopes: scopes,
                onProgress: (r) => {
                    const progressResult = { ...context, ...r };
                    if (r.phase === 'upload-images' && shouldUploadImages) {
                        updateSyncStatus(
                            r.totalImages > 0
                                ? t('sync.auto.uploadingProgress', {
                                      scope: scopeLabel,
                                      completed: r.completedImages,
                                      total: r.totalImages
                                  })
                                : t('sync.auto.syncingManifest', { scope: scopeLabel }),
                            progressResult,
                            { operation, inProgress: true, done: false }
                        );
                    } else if (r.phase === 'upload-manifest') {
                        updateSyncStatus(t('sync.auto.uploadingManifest', { scope: scopeLabel }), progressResult, {
                            operation,
                            inProgress: true,
                            done: false
                        });
                    } else {
                        updateSyncStatus(t('sync.auto.syncing', { scope: scopeLabel }), progressResult, {
                            operation,
                            inProgress: true,
                            done: false
                        });
                    }
                }
            });

            if (result.ok) {
                updateSyncStatus(
                    t('sync.auto.completed', { scope: scopeLabel }),
                    { ...context, ...result },
                    { operation, inProgress: false, done: true, success: true }
                );
                addSyncWarnings(result.warnings);
                if (shouldUploadImages) refreshImageHistoryFromStorage();
            } else {
                const message = result.error || t('sync.auto.failedDefault');
                updateSyncStatus(
                    t('sync.auto.failed', { scope: scopeLabel }),
                    { ...context, ...result, error: message },
                    { operation, inProgress: false, done: true, success: false }
                );
                addNotice(message, 'error');
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : t('sync.auto.failedDefault');
            updateSyncStatus(
                t('sync.auto.failed', { scope: scopeLabel }),
                { ...context, operation: 'upload', mode, phase: 'snapshot', completedAt: Date.now(), error: message },
                { operation, inProgress: false, done: true, success: false }
            );
            addNotice(message, 'error');
        } finally {
            autoSyncInFlightRef.current = false;
            setIsSyncing(false);
            const queuedAutoSync = autoSyncPendingRef.current as AutoSyncPendingState | null;
            if (queuedAutoSync && hasAnyAutoSyncScope(queuedAutoSync.scopes)) {
                const latestConfig = loadSyncConfig();
                const delay = latestConfig?.autoSync.debounceMs ?? 3000;
                autoSyncTimerRef.current = window.setTimeout(() => {
                    autoSyncTimerRef.current = null;
                    void performAutoSyncRef.current();
                }, delay);
            }
        }
    }, [addNotice, addSyncWarnings, getSyncContext, refreshImageHistoryFromStorage, t, updateSyncStatus]);

    React.useEffect(() => {
        performAutoSyncRef.current = performAutoSync;
    }, [performAutoSync]);

    const scheduleAutoSync = React.useCallback(
        (requestedScopes: Partial<SyncAutoSyncScopes>, options?: { since?: number }) => {
            if (autoSyncSuppressedRef.current) return;
            const config = syncConfigStore.reload();
            if (!config?.autoSync.enabled || !isS3SyncConfigConfigured(config.s3)) return;

            const scopes = intersectAutoSyncScopes(requestedScopes, config.autoSync.scopes);
            if (!hasAnyAutoSyncScope(scopes)) return;

            const current = autoSyncPendingRef.current ?? { scopes: createEmptyAutoSyncScopes() };
            const nextSince =
                options?.since === undefined
                    ? current.since
                    : current.since === undefined
                      ? options.since
                      : Math.min(current.since, options.since);
            autoSyncPendingRef.current = {
                scopes: mergeAutoSyncScopes(current.scopes, scopes),
                since: nextSince
            };

            if (autoSyncTimerRef.current !== null) {
                window.clearTimeout(autoSyncTimerRef.current);
            }
            autoSyncTimerRef.current = window.setTimeout(() => {
                autoSyncTimerRef.current = null;
                void performAutoSyncRef.current();
            }, config.autoSync.debounceMs);
        },
        []
    );

    React.useEffect(() => {
        return () => {
            if (autoSyncTimerRef.current !== null) {
                window.clearTimeout(autoSyncTimerRef.current);
            }
        };
    }, []);

    React.useEffect(() => {
        const handleConfigAutoSync = (event: Event) => {
            const changedKeys = (event as CustomEvent<{ changedKeys?: string[] }>).detail?.changedKeys ?? [];
            if (changedKeys.length === 0) return;
            const hasPolishingChange = changedKeys.some((key) =>
                POLISHING_PROMPT_CONFIG_KEYS.has(key as keyof AppConfig)
            );
            const hasAppConfigChange = changedKeys.some(
                (key) => !POLISHING_PROMPT_CONFIG_KEYS.has(key as keyof AppConfig)
            );
            scheduleAutoSync({ appConfig: hasAppConfigChange, polishingPrompts: hasPolishingChange });
        };
        const handlePromptHistoryAutoSync = () => scheduleAutoSync({ promptHistory: true });
        const handlePromptTemplatesAutoSync = () => scheduleAutoSync({ promptTemplates: true });

        window.addEventListener(CONFIG_CHANGED_EVENT, handleConfigAutoSync);
        window.addEventListener(PROMPT_HISTORY_CHANGED_EVENT, handlePromptHistoryAutoSync);
        window.addEventListener(USER_PROMPT_TEMPLATES_CHANGED_EVENT, handlePromptTemplatesAutoSync);
        return () => {
            window.removeEventListener(CONFIG_CHANGED_EVENT, handleConfigAutoSync);
            window.removeEventListener(PROMPT_HISTORY_CHANGED_EVENT, handlePromptHistoryAutoSync);
            window.removeEventListener(USER_PROMPT_TEMPLATES_CHANGED_EVENT, handlePromptTemplatesAutoSync);
        };
    }, [scheduleAutoSync]);

    React.useEffect(() => {
        if (isInitialLoad) return;
        const previousHistory = historyAutoSyncBaselineRef.current;
        if (!previousHistory) {
            historyAutoSyncBaselineRef.current = history;
            return;
        }
        if (skipNextHistoryAutoSyncRef.current) {
            skipNextHistoryAutoSyncRef.current = false;
            historyAutoSyncBaselineRef.current = history;
            return;
        }
        const previousTimestamps = collectHistoryImageTimestamps(previousHistory);
        const currentTimestamps = collectHistoryImageTimestamps(history);
        const changedTimestamps: number[] = [];
        for (const [filename, timestamp] of currentTimestamps) {
            if (previousTimestamps.get(filename) !== timestamp) {
                changedTimestamps.push(timestamp);
            }
        }
        historyAutoSyncBaselineRef.current = history;
        if (changedTimestamps.length === 0) return;
        scheduleAutoSync(
            { imageHistory: true, imageBlobs: true },
            { since: Math.max(0, Math.min(...changedTimestamps) - 1000) }
        );
    }, [history, historyAutoSyncBaselineRef, isInitialLoad, scheduleAutoSync, skipNextHistoryAutoSyncRef]);

    const deleteRemoteHistoryImages = React.useCallback(
        async (filenames: string[], nextHistory: HistoryMetadata[]): Promise<boolean> => {
            const config = requireSyncConfig();
            if (!config) return false;
            if (!config.s3.allowRemoteDeletion) {
                addNotice(t('sync.remoteDelete.disabled'), 'warning');
                return false;
            }

            const startedAt = Date.now();
            const context = getSyncContext(config, startedAt);
            setIsSyncing(true);
            updateSyncStatus(
                t('sync.remoteDelete.inProgress'),
                { ...context, operation: 'upload', mode: 'metadata', phase: 'upload-images' },
                { operation: 'upload-images', inProgress: true, done: false }
            );

            try {
                const result = await deleteRemoteImages({
                    config,
                    filenames,
                    imageHistory: nextHistory,
                    onProgress: (r) => {
                        updateSyncStatus(
                            r.phase === 'upload-manifest'
                                ? t('sync.remoteDelete.updatingManifest')
                                : t('sync.remoteDelete.progress', {
                                      completed: r.completedImages,
                                      total: r.totalImages
                                  }),
                            { ...context, ...r },
                            { operation: 'upload-images', inProgress: true, done: false }
                        );
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        t('sync.remoteDelete.completed'),
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    addNotice(
                        t('sync.remoteDelete.completedNotice', { count: result.completedImages }),
                        'success'
                    );
                    return true;
                }

                const message = result.error || t('sync.remoteDelete.failedDefault');
                updateSyncStatus(
                    t('sync.remoteDelete.failed'),
                    { ...context, ...result, error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                addNotice(t('sync.remoteDelete.localDeletedRemoteFailed', { message }), 'warning');
                return false;
            } catch (err) {
                const message = err instanceof Error ? err.message : t('sync.remoteDelete.failedDefault');
                updateSyncStatus(
                    t('sync.remoteDelete.failed'),
                    {
                        ...context,
                        operation: 'upload',
                        mode: 'metadata',
                        phase: 'upload-images',
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                addNotice(t('sync.remoteDelete.localDeletedRemoteFailed', { message }), 'warning');
                return false;
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, getSyncContext, requireSyncConfig, t, updateSyncStatus]
    );

    React.useEffect(() => {
        deleteRemoteHistoryImagesRef.current = deleteRemoteHistoryImages;
    }, [deleteRemoteHistoryImages, deleteRemoteHistoryImagesRef]);

    return {
        syncConfig,
        isSyncing,
        setIsSyncing,
        syncStatus,
        setSyncStatus,
        pendingImageSyncConfirmation,
        setPendingImageSyncConfirmation,
        hasConfiguredNetworkSync,
        showCloudSyncFeatures,
        showRemoteDeleteOption,
        autoSyncSuppressedRef,
        getSyncContext,
        updateSyncStatus,
        addSyncWarnings,
        requireSyncConfig,
        handleSyncAutoSyncChange
    };
}
