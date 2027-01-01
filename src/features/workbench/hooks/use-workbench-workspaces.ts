'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import type { WorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import { getImageMimeTypeFromFilename } from '@/features/workbench/utils/image-files';
import { blobUrlStore } from '@/lib/blob-url-store';
import { buildWorkspaceDeletionPlan } from '@/lib/creative-workspace-deletion';
import { moveHistoryEntriesToWorkspace } from '@/lib/creative-workspace-history';
import {
    compareCreativeWorkspacesByDisplayOrder,
    getCreativeWorkspaceDisplayName
} from '@/lib/creative-workspace-store';
import { deleteUnreferencedHistoryAssets, getHistoryAssetReferenceCounts } from '@/lib/history-assets';
import { deleteUnreferencedVideoAssets, getVideoAssetReferenceCounts } from '@/lib/video-asset-store';
import { videoBlobUrlStore } from '@/lib/video-blob-url-store';
import { DEFAULT_CREATIVE_WORKSPACE_ID } from '@/types/creative-workspace';
import * as React from 'react';

type UseWorkbenchWorkspacesParams = {
    historyState: WorkbenchHistoryState;
    desktopStoragePath: string;
    runningWorkspaceIds: readonly string[];
};

export function useWorkbenchWorkspaces({
    historyState,
    desktopStoragePath,
    runningWorkspaceIds
}: UseWorkbenchWorkspacesParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const {
        creativeWorkspaces,
        defaultWorkspaceName,
        history,
        setHistory,
        visionTextHistory,
        setVisionTextHistory,
        videoHistory,
        setVideoHistory,
        displayedBatch,
        setDisplayedBatch,
        displayedVisionTextHistoryItem,
        setDisplayedVisionTextHistoryItem,
        displayedVideoHistoryItem,
        setDisplayedVideoHistoryItem,
        setSelectedIds,
        setSelectionMode,
        historyWorkspaceScope,
        setHistoryWorkspaceScope,
        workspaceHistoryStats
    } = historyState;

    const handleCreateCreativeWorkspace = React.useCallback(
        (input: { name: string; description?: string; color?: string }) => {
            const result = creativeWorkspaces.createWorkspace(input);
            if (!result.ok) return result;
            setHistoryWorkspaceScope(result.workspace.id);
            addNotice(t('creativeWorkspaces.notice.created'), 'success');
            return { ok: true as const, workspaceId: result.workspace.id };
        },
        [addNotice, creativeWorkspaces, setHistoryWorkspaceScope, t]
    );

    const handleCreateCreativeWorkspaceForBatchMove = React.useCallback(
        (input: { name: string; description?: string; color?: string }) => {
            const result = creativeWorkspaces.createWorkspace(input, { activate: false });
            if (!result.ok) return result;
            addNotice(t('creativeWorkspaces.notice.created'), 'success');
            return { ok: true as const, workspaceId: result.workspace.id };
        },
        [addNotice, creativeWorkspaces, t]
    );

    const handleMoveSelectedImageHistoryToWorkspace = React.useCallback(
        async (workspaceId: string, ids: number[]) => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) {
                addNotice(t('history.batchMove.notice.missingWorkspace'), 'error');
                return false;
            }
            const targetName = getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            const result = moveHistoryEntriesToWorkspace(
                history,
                ids.map(String),
                { workspaceId, workspaceNameSnapshot: targetName },
                (entry) => String(entry.timestamp)
            );
            if (result.moved.length === 0) {
                addNotice(
                    result.unchanged.length > 0
                        ? t('history.batchMove.notice.alreadyInTarget')
                        : t('history.batchMove.notice.emptySelection'),
                    'warning'
                );
                return false;
            }
            setHistory(result.entries);
            setSelectedIds(new Set());
            setSelectionMode(false);
            addNotice(
                t('history.batchMove.notice.success', { count: result.moved.length, name: targetName }),
                'success'
            );
            return true;
        },
        [
            addNotice,
            creativeWorkspaces.workspaces,
            defaultWorkspaceName,
            history,
            setHistory,
            setSelectedIds,
            setSelectionMode,
            t
        ]
    );

    const handleMoveSelectedVisionTextHistoryToWorkspace = React.useCallback(
        async (workspaceId: string, ids: string[]) => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) {
                addNotice(t('history.batchMove.notice.missingWorkspace'), 'error');
                return false;
            }
            const targetName = getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            const result = moveHistoryEntriesToWorkspace(
                visionTextHistory,
                ids,
                { workspaceId, workspaceNameSnapshot: targetName },
                (entry) => entry.id
            );
            if (result.moved.length === 0) {
                addNotice(
                    result.unchanged.length > 0
                        ? t('history.batchMove.notice.alreadyInTarget')
                        : t('history.batchMove.notice.emptySelection'),
                    'warning'
                );
                return false;
            }
            setVisionTextHistory(result.entries);
            if (displayedVisionTextHistoryItem && ids.includes(displayedVisionTextHistoryItem.id)) {
                setDisplayedVisionTextHistoryItem(
                    result.entries.find((entry) => entry.id === displayedVisionTextHistoryItem.id) ?? null
                );
            }
            addNotice(
                t('history.batchMove.notice.success', { count: result.moved.length, name: targetName }),
                'success'
            );
            return true;
        },
        [
            addNotice,
            creativeWorkspaces.workspaces,
            defaultWorkspaceName,
            displayedVisionTextHistoryItem,
            setDisplayedVisionTextHistoryItem,
            setVisionTextHistory,
            t,
            visionTextHistory
        ]
    );

    const handleMoveSelectedVideoHistoryToWorkspace = React.useCallback(
        async (workspaceId: string, ids: string[]) => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) {
                addNotice(t('history.batchMove.notice.missingWorkspace'), 'error');
                return false;
            }
            const targetName = getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            const result = moveHistoryEntriesToWorkspace(
                videoHistory,
                ids,
                { workspaceId, workspaceNameSnapshot: targetName },
                (entry) => entry.id
            );
            if (result.moved.length === 0) {
                addNotice(
                    result.unchanged.length > 0
                        ? t('history.batchMove.notice.alreadyInTarget')
                        : t('history.batchMove.notice.emptySelection'),
                    'warning'
                );
                return false;
            }
            setVideoHistory(result.entries);
            if (displayedVideoHistoryItem && ids.includes(displayedVideoHistoryItem.id)) {
                setDisplayedVideoHistoryItem(
                    result.entries.find((entry) => entry.id === displayedVideoHistoryItem.id) ?? null
                );
            }
            addNotice(
                t('history.batchMove.notice.success', { count: result.moved.length, name: targetName }),
                'success'
            );
            return true;
        },
        [
            addNotice,
            creativeWorkspaces.workspaces,
            defaultWorkspaceName,
            displayedVideoHistoryItem,
            setDisplayedVideoHistoryItem,
            setVideoHistory,
            t,
            videoHistory
        ]
    );

    const handleEnterCreativeWorkspace = React.useCallback(
        (workspaceId: string) => {
            if (!creativeWorkspaces.enterWorkspace(workspaceId)) return;
            setHistoryWorkspaceScope(workspaceId);
            setSelectedIds(new Set());
            setSelectionMode(false);
        },
        [creativeWorkspaces, setHistoryWorkspaceScope, setSelectedIds, setSelectionMode]
    );

    const handleRenameCreativeWorkspace = React.useCallback(
        (workspaceId: string, name: string, description?: string, color?: string) =>
            creativeWorkspaces.renameWorkspace(workspaceId, name, description, color),
        [creativeWorkspaces]
    );

    const handleToggleCreativeWorkspacePinned = React.useCallback(
        (workspaceId: string, pinned: boolean) => {
            creativeWorkspaces.setWorkspacePinned(workspaceId, pinned);
        },
        [creativeWorkspaces]
    );

    const handleArchiveCreativeWorkspace = React.useCallback(
        (workspaceId: string, archived: boolean) => {
            if (!creativeWorkspaces.setWorkspaceArchived(workspaceId, archived)) return;
            if (archived && historyWorkspaceScope === workspaceId) {
                setHistoryWorkspaceScope(DEFAULT_CREATIVE_WORKSPACE_ID);
            }
        },
        [creativeWorkspaces, historyWorkspaceScope, setHistoryWorkspaceScope]
    );

    const handleDeleteCreativeWorkspace = React.useCallback(
        async (workspaceId: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) return { ok: false, reason: 'missing' };

            const plan = buildWorkspaceDeletionPlan({
                workspaceId,
                imageHistory: history,
                visionTextHistory,
                videoHistory,
                runningWorkspaceIds
            });
            if (plan.blockedReasons.length > 0) {
                return { ok: false, reason: plan.blockedReasons[0] };
            }

            const imageTimestampSet = new Set(plan.localImageHistoryTimestamps);
            const visionTextIdSet = new Set(plan.localVisionTextHistoryIds);
            const videoIdSet = new Set(plan.localVideoHistoryIds);
            const imageItemsToDelete = history.filter((item) => imageTimestampSet.has(item.timestamp));
            const visionTextItemsToDelete = visionTextHistory.filter((item) => visionTextIdSet.has(item.id));
            const videoItemsToDelete = videoHistory.filter((item) => videoIdSet.has(item.id));
            const remainingImageHistory = history.filter((item) => !imageTimestampSet.has(item.timestamp));
            const remainingVisionTextHistory = visionTextHistory.filter((item) => !visionTextIdSet.has(item.id));
            const remainingVideoHistory = videoHistory.filter((item) => !videoIdSet.has(item.id));

            const historyAssetReferenceCounts = getHistoryAssetReferenceCounts(
                remainingImageHistory,
                remainingVisionTextHistory
            );
            for (const item of remainingVideoHistory) {
                for (const asset of item.sourceAssets) {
                    if (asset.storageModeUsed === 'url') continue;
                    historyAssetReferenceCounts.set(
                        asset.filename,
                        (historyAssetReferenceCounts.get(asset.filename) ?? 0) + 1
                    );
                }
            }

            const imageOutputRefs = imageItemsToDelete.flatMap((item) =>
                item.images.map((image) => ({
                    filename: image.filename,
                    path: image.path,
                    storageModeUsed: item.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                    size: image.size,
                    mimeType: getImageMimeTypeFromFilename(image.filename),
                    source: 'history-image' as const
                }))
            );
            const videoSourceRefs = videoItemsToDelete.flatMap((item) =>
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
            const deletedHistoryAssetFilenames = await deleteUnreferencedHistoryAssets(
                [...imageOutputRefs, ...visionTextItemsToDelete.flatMap((item) => item.sourceImages), ...videoSourceRefs],
                historyAssetReferenceCounts,
                { desktopStoragePath: desktopStoragePath || undefined }
            );
            deletedHistoryAssetFilenames.forEach((filename) => blobUrlStore.delete(filename));

            const videoResultFilenames = videoItemsToDelete.flatMap((item) =>
                item.resultAssets.filter((asset) => asset.storageModeUsed !== 'url').map((asset) => asset.filename)
            );
            const deletedVideoFilenames = await deleteUnreferencedVideoAssets(
                videoResultFilenames,
                getVideoAssetReferenceCounts(remainingVideoHistory)
            );
            deletedVideoFilenames.forEach((filename) => videoBlobUrlStore.delete(filename));

            const fallbackWorkspaceId =
                creativeWorkspaces.workspaces
                    .filter((item) => item.id !== workspaceId && item.status === 'active')
                    .sort(compareCreativeWorkspacesByDisplayOrder)[0]?.id ?? DEFAULT_CREATIVE_WORKSPACE_ID;

            setHistory(remainingImageHistory);
            setVisionTextHistory(remainingVisionTextHistory);
            setVideoHistory(remainingVideoHistory);
            if (displayedVisionTextHistoryItem && visionTextIdSet.has(displayedVisionTextHistoryItem.id)) {
                setDisplayedVisionTextHistoryItem(null);
            }
            if (displayedVideoHistoryItem && videoIdSet.has(displayedVideoHistoryItem.id)) {
                setDisplayedVideoHistoryItem(null);
            }
            if (
                displayedBatch &&
                imageItemsToDelete.some((item) =>
                    item.images.some((image) => displayedBatch.some((displayed) => displayed.filename === image.filename))
                )
            ) {
                setDisplayedBatch(null);
            }
            setSelectedIds((current) => {
                const next = new Set(current);
                for (const timestamp of imageTimestampSet) next.delete(timestamp);
                return next;
            });
            if (historyWorkspaceScope === workspaceId) {
                setHistoryWorkspaceScope(fallbackWorkspaceId);
            }

            const removed = creativeWorkspaces.removeWorkspaceMetadata(workspaceId);
            if (!removed) return { ok: false, reason: 'missing' };
            addNotice(t('creativeWorkspaces.notice.deleted'), 'success');
            return { ok: true };
        },
        [
            addNotice,
            creativeWorkspaces,
            desktopStoragePath,
            displayedBatch,
            displayedVideoHistoryItem,
            displayedVisionTextHistoryItem,
            history,
            historyWorkspaceScope,
            runningWorkspaceIds,
            setDisplayedBatch,
            setDisplayedVideoHistoryItem,
            setDisplayedVisionTextHistoryItem,
            setHistory,
            setHistoryWorkspaceScope,
            setSelectedIds,
            setVideoHistory,
            setVisionTextHistory,
            t,
            videoHistory,
            visionTextHistory
        ]
    );

    const creativeWorkspacesPanelProps = React.useMemo(
        () => ({
            workspaces: creativeWorkspaces.workspaces,
            activeWorkspaceId: creativeWorkspaces.activeWorkspaceId,
            historyScope: historyWorkspaceScope,
            statsByWorkspaceId: workspaceHistoryStats,
            onCreateWorkspace: handleCreateCreativeWorkspace,
            onEnterWorkspace: handleEnterCreativeWorkspace,
            onRenameWorkspace: handleRenameCreativeWorkspace,
            onToggleWorkspacePinned: handleToggleCreativeWorkspacePinned,
            onArchiveWorkspace: handleArchiveCreativeWorkspace,
            onDeleteWorkspace: handleDeleteCreativeWorkspace,
            onHistoryScopeChange: setHistoryWorkspaceScope
        }),
        [
            creativeWorkspaces.activeWorkspaceId,
            creativeWorkspaces.workspaces,
            handleArchiveCreativeWorkspace,
            handleCreateCreativeWorkspace,
            handleDeleteCreativeWorkspace,
            handleEnterCreativeWorkspace,
            handleRenameCreativeWorkspace,
            handleToggleCreativeWorkspacePinned,
            historyWorkspaceScope,
            setHistoryWorkspaceScope,
            workspaceHistoryStats
        ]
    );

    return {
        handleCreateCreativeWorkspaceForBatchMove,
        handleMoveSelectedImageHistoryToWorkspace,
        handleMoveSelectedVisionTextHistoryToWorkspace,
        handleMoveSelectedVideoHistoryToWorkspace,
        creativeWorkspacesPanelProps
    };
}
