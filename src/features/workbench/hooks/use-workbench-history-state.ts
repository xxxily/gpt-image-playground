'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import {
    hideExampleHistoryIdInStore,
    refreshImageHistoryStore,
    refreshVisionTextHistoryStore,
    updateImageHistoryStore,
    updateVideoHistoryStore,
    updateVisionTextHistoryStore,
    useClientStore,
    workbenchHistoryStore
} from '@/features/workbench/state/client-stores';
import { exampleHistoryMode, type DisplayedBatchImage } from '@/features/workbench/state/workbench-types';
import { buildWorkspaceHistoryStats } from '@/features/workbench/workspace/workspace-history-stats';
import { useCreativeWorkspaces } from '@/hooks/useCreativeWorkspaces';
import { filterByCreativeWorkspace, getScopedWorkspaceId } from '@/lib/creative-workspace-history';
import {
    getCreativeWorkspaceDisplayName,
    getWorkspaceNameSnapshotDisplayName
} from '@/lib/creative-workspace-store';
import {
    getVisibleExampleHistory,
    shouldShowExampleHistory,
    type ExampleHistoryMetadata
} from '@/lib/example-history';
import { saveImageHistory } from '@/lib/image-history';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import { saveVisionTextHistory } from '@/lib/vision-text-history';
import {
    ALL_CREATIVE_WORKSPACES_ID,
    type CreativeWorkspaceHistoryScope
} from '@/types/creative-workspace';
import type {
    HistoryImage,
    HistoryMetadata,
    VisionTextHistoryMetadata,
    VisionTextSourceImageRef
} from '@/types/history';
import * as React from 'react';

type UseWorkbenchHistoryStateParams = {
    getHistoryImagePath: (image: HistoryImage) => string | undefined;
    onError: (message: string | null) => void;
};

export function useWorkbenchHistoryState({ getHistoryImagePath, onError }: UseWorkbenchHistoryStateParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();
    const creativeWorkspaces = useCreativeWorkspaces();

    const storeState = useClientStore(workbenchHistoryStore);
    const {
        hydrated,
        history,
        visionTextHistory,
        videoHistory,
        hiddenExampleHistoryIds,
        preserveImageStorage,
        preserveVisionTextStorage
    } = storeState;
    const isInitialLoad = !hydrated;

    const [displayedBatch, setDisplayedBatch] = React.useState<DisplayedBatchImage[] | null>(null);
    const [displayedVisionTextHistoryItem, setDisplayedVisionTextHistoryItem] =
        React.useState<VisionTextHistoryMetadata | null>(null);
    const [displayedVideoHistoryItem, setDisplayedVideoHistoryItem] = React.useState<VideoHistoryMetadata | null>(null);
    const [activeHistoryTab, setActiveHistoryTab] = React.useState<'images' | 'vision-text' | 'video'>('images');
    const [exampleHistoryRevealed, setExampleHistoryRevealed] = React.useState(false);

    const [selectedIds, setSelectedIds] = React.useState<Set<number>>(() => new Set());
    const [selectionMode, setSelectionMode] = React.useState(false);

    const skipNextHistoryAutoSyncRef = React.useRef(false);
    const historyAutoSyncBaselineRef = React.useRef<HistoryMetadata[] | null>(null);

    const [historyScopeState, setHistoryScopeState] = React.useState<{
        scope: CreativeWorkspaceHistoryScope;
        syncedActiveWorkspaceId: string;
    }>(() => ({
        scope: creativeWorkspaces.activeWorkspaceId,
        syncedActiveWorkspaceId: creativeWorkspaces.activeWorkspaceId
    }));

    const historyWorkspaceScope: CreativeWorkspaceHistoryScope =
        historyScopeState.scope === ALL_CREATIVE_WORKSPACES_ID
            ? ALL_CREATIVE_WORKSPACES_ID
            : historyScopeState.syncedActiveWorkspaceId === creativeWorkspaces.activeWorkspaceId
              ? historyScopeState.scope
              : creativeWorkspaces.activeWorkspaceId;

    const setHistoryWorkspaceScope = React.useCallback(
        (nextScope: CreativeWorkspaceHistoryScope) => {
            setHistoryScopeState({
                scope: nextScope,
                syncedActiveWorkspaceId: creativeWorkspaces.activeWorkspaceId
            });
        },
        [creativeWorkspaces.activeWorkspaceId]
    );

    const setHistory = React.useCallback(
        (
            updater: HistoryMetadata[] | ((prev: HistoryMetadata[]) => HistoryMetadata[]),
            options?: { persist?: boolean }
        ) => {
            const { saved } = updateImageHistoryStore(updater, options);
            if (!saved) {
                onError(t('workbench.history.saveImageFailed'));
            }
            return saved;
        },
        [onError, t]
    );

    const setVisionTextHistory = React.useCallback(
        (
            updater: VisionTextHistoryMetadata[] | ((prev: VisionTextHistoryMetadata[]) => VisionTextHistoryMetadata[]),
            options?: { persist?: boolean }
        ) => {
            const { saved } = updateVisionTextHistoryStore(updater, options);
            if (!saved) {
                onError(t('workbench.history.saveVisionTextFailed'));
            }
            return saved;
        },
        [onError, t]
    );

    const setVideoHistory = React.useCallback(
        (
            updater: VideoHistoryMetadata[] | ((prev: VideoHistoryMetadata[]) => VideoHistoryMetadata[]),
            options?: { persist?: boolean }
        ) => {
            const { saved } = updateVideoHistoryStore(updater, options);
            if (!saved) {
                onError(t('video.error.historySaveFailed'));
            }
            return saved;
        },
        [onError, t]
    );

    const visibleExampleHistory = React.useMemo(
        () => getVisibleExampleHistory(hiddenExampleHistoryIds),
        [hiddenExampleHistoryIds]
    );

    const canShowExampleHistory =
        !isInitialLoad &&
        history.length === 0 &&
        shouldShowExampleHistory({
            mode: exampleHistoryMode,
            historyLength: history.length,
            visibleExampleCount: visibleExampleHistory.length
        });

    React.useEffect(() => {
        if (!canShowExampleHistory) return;

        let cancelled = false;
        let timeoutId: number | null = null;
        let idleId: number | null = null;
        const browserWindow = window as Window &
            typeof globalThis & {
                requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
                cancelIdleCallback?: (handle: number) => void;
            };

        const revealExamples = () => {
            const reveal = () => {
                if (cancelled) return;
                setExampleHistoryRevealed(true);
            };
            if (typeof browserWindow.requestIdleCallback === 'function') {
                idleId = browserWindow.requestIdleCallback(reveal, { timeout: 1600 });
            } else {
                timeoutId = browserWindow.setTimeout(reveal, 450);
            }
        };

        if (document.readyState === 'complete') {
            revealExamples();
        } else {
            browserWindow.addEventListener('load', revealExamples, { once: true });
        }

        return () => {
            cancelled = true;
            browserWindow.removeEventListener('load', revealExamples);
            if (idleId !== null && typeof browserWindow.cancelIdleCallback === 'function') {
                browserWindow.cancelIdleCallback(idleId);
            }
            if (timeoutId !== null) {
                browserWindow.clearTimeout(timeoutId);
            }
        };
    }, [canShowExampleHistory]);

    const showExampleHistory = exampleHistoryRevealed && canShowExampleHistory;

    const handleDeleteExampleHistoryItem = React.useCallback((item: ExampleHistoryMetadata) => {
        hideExampleHistoryIdInStore(item.timestamp);
    }, []);

    const flushImageHistoryForSync = React.useCallback((): boolean => {
        if (isInitialLoad || preserveImageStorage) return true;
        const saved = saveImageHistory(history);
        if (!saved) {
            const message = t('workbench.history.saveImageFailed');
            onError(message);
            addNotice(message, 'error');
        }
        return saved;
    }, [addNotice, history, isInitialLoad, onError, preserveImageStorage, t]);

    const flushVisionTextHistoryForSync = React.useCallback((): boolean => {
        if (isInitialLoad || preserveVisionTextStorage) return true;
        const saved = saveVisionTextHistory(visionTextHistory);
        if (!saved) {
            const message = t('workbench.history.saveVisionTextFailed');
            onError(message);
            addNotice(message, 'error');
        }
        return saved;
    }, [addNotice, isInitialLoad, onError, preserveVisionTextStorage, t, visionTextHistory]);

    const refreshImageHistoryFromStorage = React.useCallback(() => {
        const refreshedHistory = refreshImageHistoryStore();
        skipNextHistoryAutoSyncRef.current = true;
        historyAutoSyncBaselineRef.current = refreshedHistory;
        return refreshedHistory;
    }, []);

    const refreshVisionTextHistoryFromStorage = React.useCallback(() => {
        return refreshVisionTextHistoryStore();
    }, []);

    const handleImageHistoryEntry = React.useCallback(
        (entry: HistoryMetadata) => {
            setHistory((prev) => [entry, ...prev]);
            if (getScopedWorkspaceId(entry) !== creativeWorkspaces.activeWorkspaceId) {
                addNotice(t('creativeWorkspaces.notice.taskCompletedElsewhere'), 'info');
            }
        },
        [addNotice, creativeWorkspaces.activeWorkspaceId, setHistory, t]
    );

    const handleVisionTextHistoryEntry = React.useCallback(
        (entry: VisionTextHistoryMetadata) => {
            setVisionTextHistory((prev) => [entry, ...prev]);
            if (getScopedWorkspaceId(entry) !== creativeWorkspaces.activeWorkspaceId) {
                addNotice(t('creativeWorkspaces.notice.taskCompletedElsewhere'), 'info');
            }
            if (entry.syncStatus === 'partial') {
                addNotice(t('workbench.history.visionTextPartialSources'), 'warning');
            }
        },
        [addNotice, creativeWorkspaces.activeWorkspaceId, setVisionTextHistory, t]
    );

    const handleVideoHistoryEntry = React.useCallback(
        (entry: VideoHistoryMetadata) => {
            setVideoHistory((prev) => [entry, ...prev.filter((item) => item.id !== entry.id)]);
            setDisplayedVideoHistoryItem(entry);
            if (getScopedWorkspaceId(entry) !== creativeWorkspaces.activeWorkspaceId) {
                addNotice(t('creativeWorkspaces.notice.taskCompletedElsewhere'), 'info');
            }
        },
        [addNotice, creativeWorkspaces.activeWorkspaceId, setVideoHistory, t]
    );

    const defaultWorkspaceName = t('creativeWorkspaces.defaultName');
    const activeCreativeWorkspace = React.useMemo(
        () =>
            creativeWorkspaces.workspaces.find((workspace) => workspace.id === creativeWorkspaces.activeWorkspaceId) ??
            creativeWorkspaces.activeWorkspace,
        [creativeWorkspaces.activeWorkspace, creativeWorkspaces.activeWorkspaceId, creativeWorkspaces.workspaces]
    );
    const activeWorkspaceDisplayName = React.useMemo(
        () => getCreativeWorkspaceDisplayName(activeCreativeWorkspace, defaultWorkspaceName),
        [activeCreativeWorkspace, defaultWorkspaceName]
    );
    const currentWorkspaceTaskScope = React.useMemo(
        () => ({
            workspaceId: activeCreativeWorkspace.id,
            workspaceNameSnapshot: activeWorkspaceDisplayName
        }),
        [activeCreativeWorkspace.id, activeWorkspaceDisplayName]
    );

    const scopedImageHistory = React.useMemo(
        () => filterByCreativeWorkspace(history, historyWorkspaceScope),
        [history, historyWorkspaceScope]
    );
    const scopedVisionTextHistory = React.useMemo(
        () => filterByCreativeWorkspace(visionTextHistory, historyWorkspaceScope),
        [historyWorkspaceScope, visionTextHistory]
    );
    const scopedVideoHistory = React.useMemo(
        () => filterByCreativeWorkspace(videoHistory, historyWorkspaceScope),
        [historyWorkspaceScope, videoHistory]
    );
    const workspaceHistoryStats = React.useMemo(
        () => buildWorkspaceHistoryStats({ imageHistory: history, visionTextHistory, videoHistory }),
        [history, videoHistory, visionTextHistory]
    );

    const getHistoryWorkspaceLabel = React.useCallback(
        (entry: { workspaceId?: string; workspaceNameSnapshot?: string }) => {
            const workspaceId = getScopedWorkspaceId(entry);
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (workspace) return getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            return (
                getWorkspaceNameSnapshotDisplayName(workspaceId, entry.workspaceNameSnapshot, defaultWorkspaceName) ??
                workspaceId
            );
        },
        [creativeWorkspaces.workspaces, defaultWorkspaceName]
    );

    const getVisionTextSourceImageSrc = React.useCallback(
        (ref: VisionTextSourceImageRef): string | undefined => {
            return getHistoryImagePath({
                filename: ref.filename,
                ...(ref.path ? { path: ref.path } : {}),
                ...(typeof ref.size === 'number' ? { size: ref.size } : {}),
                ...(ref.syncStatus ? { syncStatus: ref.syncStatus } : {})
            });
        },
        [getHistoryImagePath]
    );

    const handleToggleSelectionMode = React.useCallback(() => {
        setSelectionMode((prev) => !prev);
        setSelectedIds(new Set());
    }, []);
    const handleSelectItem = React.useCallback((id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);
    const handleSelectAll = React.useCallback((ids: number[]) => {
        setSelectedIds(new Set(ids));
    }, []);
    const handleReplaceSelectedItems = React.useCallback((ids: number[]) => {
        setSelectedIds(new Set(ids));
    }, []);
    const handleCancelSelection = React.useCallback(() => {
        setSelectedIds(new Set());
        setSelectionMode(false);
    }, []);

    return {
        isInitialLoad,
        history,
        setHistory,
        visionTextHistory,
        setVisionTextHistory,
        videoHistory,
        setVideoHistory,
        showExampleHistory,
        visibleExampleHistory,
        handleDeleteExampleHistoryItem,
        displayedBatch,
        setDisplayedBatch,
        displayedVisionTextHistoryItem,
        setDisplayedVisionTextHistoryItem,
        displayedVideoHistoryItem,
        setDisplayedVideoHistoryItem,
        activeHistoryTab,
        setActiveHistoryTab,
        selectedIds,
        setSelectedIds,
        selectionMode,
        setSelectionMode,
        handleToggleSelectionMode,
        handleSelectItem,
        handleSelectAll,
        handleReplaceSelectedItems,
        handleCancelSelection,
        skipNextHistoryAutoSyncRef,
        historyAutoSyncBaselineRef,
        flushImageHistoryForSync,
        flushVisionTextHistoryForSync,
        refreshImageHistoryFromStorage,
        refreshVisionTextHistoryFromStorage,
        handleImageHistoryEntry,
        handleVisionTextHistoryEntry,
        handleVideoHistoryEntry,
        creativeWorkspaces,
        defaultWorkspaceName,
        activeCreativeWorkspace,
        activeWorkspaceDisplayName,
        currentWorkspaceTaskScope,
        historyWorkspaceScope,
        setHistoryWorkspaceScope,
        scopedImageHistory,
        scopedVisionTextHistory,
        scopedVideoHistory,
        workspaceHistoryStats,
        getHistoryWorkspaceLabel,
        getVisionTextSourceImageSrc
    };
}

export type WorkbenchHistoryState = ReturnType<typeof useWorkbenchHistoryState>;
