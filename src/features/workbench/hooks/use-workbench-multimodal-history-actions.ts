'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormHandle, WorkbenchTaskMode } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import type { WorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import { setSkipDeleteConfirmInStore } from '@/features/workbench/state/client-stores';
import { blobUrlStore } from '@/lib/blob-url-store';
import { getScopedWorkspaceId } from '@/lib/creative-workspace-history';
import { copyTextToClipboard } from '@/lib/desktop-runtime';
import {
    deleteUnreferencedHistoryAssets,
    getHistoryAssetReferenceCounts,
    loadHistoryAssetAsFile
} from '@/lib/history-assets';
import { deleteUnreferencedVideoAssets, getVideoAssetReferenceCounts } from '@/lib/video-asset-store';
import { videoBlobUrlStore } from '@/lib/video-blob-url-store';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import { ALL_CREATIVE_WORKSPACES_ID } from '@/types/creative-workspace';
import type { VisionTextHistoryMetadata } from '@/types/history';
import * as React from 'react';

type UseWorkbenchMultimodalHistoryActionsParams = {
    config: WorkbenchConfigState;
    historyState: WorkbenchHistoryState;
    skipDeleteConfirmation: boolean;
    dialogCheckboxStateSkipConfirm: boolean;
    setDialogCheckboxStateSkipConfirm: React.Dispatch<React.SetStateAction<boolean>>;
    setSelectedTaskId: React.Dispatch<React.SetStateAction<string | null>>;
    setWorkbenchPrompt: (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => void;
    setEditImageFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setEditSourceImagePreviewUrls: React.Dispatch<React.SetStateAction<string[]>>;
    setTaskMode: React.Dispatch<React.SetStateAction<WorkbenchTaskMode>>;
    scrollToEditForm: () => void;
    onError: (message: string | null) => void;
};

export function useWorkbenchMultimodalHistoryActions({
    config,
    historyState,
    skipDeleteConfirmation,
    dialogCheckboxStateSkipConfirm,
    setDialogCheckboxStateSkipConfirm,
    setSelectedTaskId,
    setWorkbenchPrompt,
    setEditImageFiles,
    setEditSourceImagePreviewUrls,
    setTaskMode,
    scrollToEditForm,
    onError
}: UseWorkbenchMultimodalHistoryActionsParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const [isClearVisionTextHistoryDialogOpen, setIsClearVisionTextHistoryDialogOpen] = React.useState(false);
    const [visionTextItemToDeleteConfirm, setVisionTextItemToDeleteConfirm] =
        React.useState<VisionTextHistoryMetadata | null>(null);
    const [pendingVisionTextBatchDeleteIds, setPendingVisionTextBatchDeleteIds] = React.useState<string[]>([]);

    const {
        history,
        visionTextHistory,
        setVisionTextHistory,
        videoHistory,
        setVideoHistory,
        setDisplayedBatch,
        displayedVisionTextHistoryItem,
        setDisplayedVisionTextHistoryItem,
        displayedVideoHistoryItem,
        setDisplayedVideoHistoryItem,
        setActiveHistoryTab,
        creativeWorkspaces,
        historyWorkspaceScope
    } = historyState;

    const desktopStoragePath = config.appConfig.runtime.desktopStoragePath;

    const handleVisionTextHistorySelect = React.useCallback(
        async (item: VisionTextHistoryMetadata) => {
            onError(null);
            setDisplayedBatch(null);
            setDisplayedVideoHistoryItem(null);
            setSelectedTaskId(null);
            setDisplayedVisionTextHistoryItem(item);
            setActiveHistoryTab('vision-text');
            setWorkbenchPrompt(item.prompt);
            config.setVisionTextTaskType(item.taskType);
            config.setVisionTextDetail(item.detail);
            config.setVisionTextResponseFormat(item.responseFormat);
            config.setVisionTextStructuredOutputEnabled(item.structuredOutputEnabled);
            config.setVisionTextMaxOutputTokens(item.maxOutputTokens);
            config.setVisionTextProviderInstanceId(item.providerInstanceId);
            config.setVisionTextModelId(item.model);
            config.setVisionTextApiCompatibility(item.apiCompatibility);

            const restoredFiles: File[] = [];
            let missingCount = 0;
            for (const sourceImage of item.sourceImages) {
                const file = await loadHistoryAssetAsFile(sourceImage, {
                    desktopStoragePath: desktopStoragePath || undefined
                });
                if (file) restoredFiles.push(file);
                else missingCount += 1;
            }

            setEditImageFiles(restoredFiles);
            setEditSourceImagePreviewUrls(restoredFiles.map((file) => URL.createObjectURL(file)));
            setTaskMode('image-to-text');
            if (missingCount > 0) {
                addNotice(t('workbench.history.visionTextRestoredMissingSources', { count: missingCount }), 'warning');
            }
            scrollToEditForm();
        },
        [
            addNotice,
            config,
            desktopStoragePath,
            onError,
            scrollToEditForm,
            setActiveHistoryTab,
            setDisplayedBatch,
            setDisplayedVideoHistoryItem,
            setDisplayedVisionTextHistoryItem,
            setEditImageFiles,
            setEditSourceImagePreviewUrls,
            setSelectedTaskId,
            setTaskMode,
            setWorkbenchPrompt,
            t
        ]
    );

    const handleVideoHistorySelect = React.useCallback(
        (item: VideoHistoryMetadata) => {
            onError(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
            setSelectedTaskId(null);
            setDisplayedVideoHistoryItem(item);
            setActiveHistoryTab('video');
        },
        [
            onError,
            setActiveHistoryTab,
            setDisplayedBatch,
            setDisplayedVideoHistoryItem,
            setDisplayedVisionTextHistoryItem,
            setSelectedTaskId
        ]
    );

    const restoreVideoHistoryToWorkbench = React.useCallback(
        async (item: VideoHistoryMetadata) => {
            onError(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
            setDisplayedVideoHistoryItem(item);
            setSelectedTaskId(null);
            setWorkbenchPrompt(item.prompt);
            setTaskMode(item.type);
            config.setProviderInstanceId(item.providerEndpointId);
            config.setVideoCatalogEntryId(item.catalogEntryId ?? '');

            const restoredFiles: File[] = [];
            let missingCount = 0;
            for (const sourceAsset of item.sourceAssets) {
                const source =
                    sourceAsset.source === 'generated-image'
                        ? 'history-image'
                        : sourceAsset.source === 'remote-url'
                          ? 'remote-url'
                          : sourceAsset.source === 'restored'
                            ? 'restored'
                            : sourceAsset.source === 'clipboard'
                              ? 'clipboard'
                              : 'uploaded';
                const storageModeUsed =
                    sourceAsset.storageModeUsed === 'fs' || sourceAsset.storageModeUsed === 'indexeddb'
                        ? sourceAsset.storageModeUsed
                        : 'indexeddb';
                const file = await loadHistoryAssetAsFile(
                    {
                        filename: sourceAsset.filename,
                        storageModeUsed,
                        mimeType: sourceAsset.mimeType,
                        size: sourceAsset.size,
                        source
                    },
                    { desktopStoragePath: desktopStoragePath || undefined }
                );
                if (file) restoredFiles.push(file);
                else missingCount += 1;
            }

            setEditImageFiles(restoredFiles);
            setEditSourceImagePreviewUrls(restoredFiles.map((file) => URL.createObjectURL(file)));
            if (missingCount > 0) {
                addNotice(t('video.notice.historyRestoredWithMissingSources', { count: missingCount }), 'warning');
            }
            scrollToEditForm();
        },
        [
            addNotice,
            config,
            desktopStoragePath,
            onError,
            scrollToEditForm,
            setDisplayedBatch,
            setDisplayedVideoHistoryItem,
            setDisplayedVisionTextHistoryItem,
            setEditImageFiles,
            setEditSourceImagePreviewUrls,
            setSelectedTaskId,
            setTaskMode,
            setWorkbenchPrompt,
            t
        ]
    );

    const handleRegenerateVideoHistory = React.useCallback(
        async (item: VideoHistoryMetadata) => {
            await restoreVideoHistoryToWorkbench(item);
            addNotice(t('video.notice.historyRestored'), 'info');
        },
        [addNotice, restoreVideoHistoryToWorkbench, t]
    );

    const handleCopyVideoPrompt = React.useCallback(
        async (prompt: string) => {
            const copied = await copyTextToClipboard(prompt);
            addNotice(
                copied ? t('video.notice.promptCopied') : t('video.notice.promptCopyFailed'),
                copied ? 'success' : 'error'
            );
        },
        [addNotice, t]
    );

    const handleCopyVideoTaskId = React.useCallback(
        async (taskId: string) => {
            const copied = await copyTextToClipboard(taskId);
            addNotice(
                copied ? t('video.notice.taskIdCopied') : t('video.notice.taskIdCopyFailed'),
                copied ? 'success' : 'error'
            );
        },
        [addNotice, t]
    );

    const removeVideoHistoryEntries = React.useCallback(
        async (ids: readonly string[]) => {
            const idSet = new Set(ids);
            if (idSet.size === 0) return;
            const itemsToDelete = videoHistory.filter((item) => idSet.has(item.id));
            if (itemsToDelete.length === 0) return;

            const nextHistory = videoHistory.filter((item) => !idSet.has(item.id));
            const sourceReferenceCounts = getHistoryAssetReferenceCounts(history, visionTextHistory);
            nextHistory.forEach((entry) => {
                entry.sourceAssets.forEach((asset) => {
                    sourceReferenceCounts.set(asset.filename, (sourceReferenceCounts.get(asset.filename) ?? 0) + 1);
                });
            });

            const refsToMaybeDelete = itemsToDelete.flatMap((item) =>
                item.sourceAssets
                    .filter((asset) => asset.storageModeUsed !== 'url')
                    .map((asset) => ({
                        filename: asset.filename,
                        storageModeUsed: asset.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                        mimeType: asset.mimeType,
                        size: asset.size,
                        source: 'history-image' as const
                    }))
            );
            const deletedFilenames = await deleteUnreferencedHistoryAssets(refsToMaybeDelete, sourceReferenceCounts, {
                desktopStoragePath: desktopStoragePath || undefined
            });
            deletedFilenames.forEach((filename) => blobUrlStore.delete(filename));

            const resultFilenamesToMaybeDelete = itemsToDelete.flatMap((item) =>
                item.resultAssets.filter((asset) => asset.storageModeUsed !== 'url').map((asset) => asset.filename)
            );
            const deletedVideoFilenames = await deleteUnreferencedVideoAssets(
                resultFilenamesToMaybeDelete,
                getVideoAssetReferenceCounts(nextHistory)
            );
            deletedVideoFilenames.forEach((filename) => videoBlobUrlStore.delete(filename));

            setVideoHistory(nextHistory);
            if (displayedVideoHistoryItem && idSet.has(displayedVideoHistoryItem.id)) {
                setDisplayedVideoHistoryItem(null);
            }
            addNotice(t('video.notice.deletedHistory', { count: itemsToDelete.length }), 'success');
        },
        [
            addNotice,
            desktopStoragePath,
            displayedVideoHistoryItem,
            history,
            setDisplayedVideoHistoryItem,
            setVideoHistory,
            t,
            videoHistory,
            visionTextHistory
        ]
    );

    const handleDeleteVideoHistoryRequest = React.useCallback(
        (item: VideoHistoryMetadata) => {
            void removeVideoHistoryEntries([item.id]);
        },
        [removeVideoHistoryEntries]
    );

    const handleDeleteSelectedVideoHistory = React.useCallback(
        (ids: string[]) => {
            if (ids.length === 0) return false;
            void removeVideoHistoryEntries(ids);
            return true;
        },
        [removeVideoHistoryEntries]
    );

    const handleClearVideoHistory = React.useCallback(() => {
        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        const scopedItems = videoHistory.filter((item) => getScopedWorkspaceId(item) === targetWorkspaceId);
        if (scopedItems.length === 0) return;
        const nextVideoHistory = videoHistory.filter((item) => getScopedWorkspaceId(item) !== targetWorkspaceId);
        const sourceRefsToMaybeDelete = scopedItems.flatMap((item) =>
            item.sourceAssets
                .filter((asset) => asset.storageModeUsed !== 'url')
                .map((asset) => ({
                    filename: asset.filename,
                    storageModeUsed: asset.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                    mimeType: asset.mimeType,
                    size: asset.size,
                    source: 'uploaded' as const
                }))
        );
        const resultFilenamesToMaybeDelete = scopedItems.flatMap((item) =>
            item.resultAssets.filter((asset) => asset.storageModeUsed !== 'url').map((asset) => asset.filename)
        );
        const referenceCounts = getHistoryAssetReferenceCounts(history, visionTextHistory);
        void deleteUnreferencedHistoryAssets(sourceRefsToMaybeDelete, referenceCounts, {
            desktopStoragePath: desktopStoragePath || undefined
        }).then((deletedFilenames) => {
            deletedFilenames.forEach((filename) => blobUrlStore.delete(filename));
        });
        void deleteUnreferencedVideoAssets(
            resultFilenamesToMaybeDelete,
            getVideoAssetReferenceCounts(nextVideoHistory)
        ).then((deletedFilenames) => {
            deletedFilenames.forEach((filename) => videoBlobUrlStore.delete(filename));
        });
        setVideoHistory(nextVideoHistory);
        if (displayedVideoHistoryItem && getScopedWorkspaceId(displayedVideoHistoryItem) === targetWorkspaceId) {
            setDisplayedVideoHistoryItem(null);
        }
        addNotice(t('video.notice.clearedHistory'), 'success');
    }, [
        addNotice,
        creativeWorkspaces.activeWorkspaceId,
        desktopStoragePath,
        displayedVideoHistoryItem,
        history,
        historyWorkspaceScope,
        setDisplayedVideoHistoryItem,
        setVideoHistory,
        t,
        videoHistory,
        visionTextHistory
    ]);

    const removeVisionTextHistoryEntries = React.useCallback(
        async (ids: readonly string[]) => {
            const idSet = new Set(ids);
            if (idSet.size === 0) return;
            const itemsToDelete = visionTextHistory.filter((item) => idSet.has(item.id));
            if (itemsToDelete.length === 0) return;

            const nextHistory = visionTextHistory.filter((item) => !idSet.has(item.id));
            const refsToMaybeDelete = itemsToDelete.flatMap((item) => item.sourceImages);
            const referenceCounts = getHistoryAssetReferenceCounts(history, nextHistory);
            const deletedFilenames = await deleteUnreferencedHistoryAssets(refsToMaybeDelete, referenceCounts, {
                desktopStoragePath: desktopStoragePath || undefined
            });
            deletedFilenames.forEach((filename) => blobUrlStore.delete(filename));

            setVisionTextHistory(nextHistory);
            if (displayedVisionTextHistoryItem && idSet.has(displayedVisionTextHistoryItem.id)) {
                setDisplayedVisionTextHistoryItem(null);
            }
            addNotice(t('workbench.history.visionTextDeleted', { count: itemsToDelete.length }), 'success');
        },
        [
            addNotice,
            desktopStoragePath,
            displayedVisionTextHistoryItem,
            history,
            setDisplayedVisionTextHistoryItem,
            setVisionTextHistory,
            t,
            visionTextHistory
        ]
    );

    const handleDeleteVisionTextHistoryRequest = React.useCallback(
        (item: VisionTextHistoryMetadata) => {
            if (skipDeleteConfirmation) {
                void removeVisionTextHistoryEntries([item.id]);
                return;
            }
            setDialogCheckboxStateSkipConfirm(skipDeleteConfirmation);
            setVisionTextItemToDeleteConfirm(item);
        },
        [removeVisionTextHistoryEntries, setDialogCheckboxStateSkipConfirm, skipDeleteConfirmation]
    );

    const handleDeleteSelectedVisionTextHistory = React.useCallback(
        (ids: string[]) => {
            if (ids.length === 0) return false;
            if (skipDeleteConfirmation) {
                void removeVisionTextHistoryEntries(ids);
                return true;
            }
            setPendingVisionTextBatchDeleteIds(ids);
            return false;
        },
        [removeVisionTextHistoryEntries, skipDeleteConfirmation]
    );

    const handleConfirmVisionTextDeletion = React.useCallback(() => {
        if (!visionTextItemToDeleteConfirm) return;
        const item = visionTextItemToDeleteConfirm;
        setVisionTextItemToDeleteConfirm(null);
        setSkipDeleteConfirmInStore(dialogCheckboxStateSkipConfirm);
        void removeVisionTextHistoryEntries([item.id]);
    }, [dialogCheckboxStateSkipConfirm, removeVisionTextHistoryEntries, visionTextItemToDeleteConfirm]);

    const handleCancelVisionTextDeletion = React.useCallback(() => {
        setVisionTextItemToDeleteConfirm(null);
    }, []);

    const confirmVisionTextBatchDelete = React.useCallback(() => {
        const ids = pendingVisionTextBatchDeleteIds;
        if (ids.length === 0) return;
        setPendingVisionTextBatchDeleteIds([]);
        void removeVisionTextHistoryEntries(ids);
    }, [pendingVisionTextBatchDeleteIds, removeVisionTextHistoryEntries]);

    const handleClearVisionTextHistory = React.useCallback(() => {
        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        if (!visionTextHistory.some((item) => getScopedWorkspaceId(item) === targetWorkspaceId)) return;
        setIsClearVisionTextHistoryDialogOpen(true);
    }, [creativeWorkspaces.activeWorkspaceId, historyWorkspaceScope, visionTextHistory]);

    const handleConfirmClearVisionTextHistory = React.useCallback(() => {
        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        const scopedItems = visionTextHistory.filter((item) => getScopedWorkspaceId(item) === targetWorkspaceId);
        if (scopedItems.length === 0) return;
        setIsClearVisionTextHistoryDialogOpen(false);
        const nextVisionTextHistory = visionTextHistory.filter(
            (item) => getScopedWorkspaceId(item) !== targetWorkspaceId
        );
        const refsToMaybeDelete = scopedItems.flatMap((item) => item.sourceImages);
        const referenceCounts = getHistoryAssetReferenceCounts(history, nextVisionTextHistory);
        void deleteUnreferencedHistoryAssets(refsToMaybeDelete, referenceCounts, {
            desktopStoragePath: desktopStoragePath || undefined
        }).then((deletedFilenames) => {
            deletedFilenames.forEach((filename) => blobUrlStore.delete(filename));
        });

        setVisionTextHistory(nextVisionTextHistory);
        if (
            displayedVisionTextHistoryItem &&
            getScopedWorkspaceId(displayedVisionTextHistoryItem) === targetWorkspaceId
        ) {
            setDisplayedVisionTextHistoryItem(null);
        }
        addNotice(t('creativeWorkspaces.notice.clearedVisionTextHistory'), 'success');
    }, [
        addNotice,
        creativeWorkspaces.activeWorkspaceId,
        desktopStoragePath,
        displayedVisionTextHistoryItem,
        history,
        historyWorkspaceScope,
        setDisplayedVisionTextHistoryItem,
        setVisionTextHistory,
        t,
        visionTextHistory
    ]);

    return {
        isClearVisionTextHistoryDialogOpen,
        setIsClearVisionTextHistoryDialogOpen,
        visionTextItemToDeleteConfirm,
        pendingVisionTextBatchDeleteIds,
        setPendingVisionTextBatchDeleteIds,
        handleVisionTextHistorySelect,
        handleVideoHistorySelect,
        restoreVideoHistoryToWorkbench,
        handleRegenerateVideoHistory,
        handleCopyVideoPrompt,
        handleCopyVideoTaskId,
        handleDeleteVideoHistoryRequest,
        handleDeleteSelectedVideoHistory,
        handleClearVideoHistory,
        handleDeleteVisionTextHistoryRequest,
        handleDeleteSelectedVisionTextHistory,
        handleConfirmVisionTextDeletion,
        handleCancelVisionTextDeletion,
        confirmVisionTextBatchDelete,
        handleClearVisionTextHistory,
        handleConfirmClearVisionTextHistory
    };
}
