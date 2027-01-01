'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import type { WorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import {
    setSkipDeleteConfirmInStore,
    skipDeleteConfirmStore,
    useClientStore
} from '@/features/workbench/state/client-stores';
import { effectiveStorageModeClient } from '@/features/workbench/state/workbench-types';
import { blobUrlStore } from '@/lib/blob-url-store';
import { getScopedWorkspaceId } from '@/lib/creative-workspace-history';
import { db } from '@/lib/db';
import { invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import { getHistoryAssetReferenceCounts } from '@/lib/history-assets';
import { saveImageHistory } from '@/lib/image-history';
import { isS3SyncConfigConfigured, loadSyncConfig } from '@/lib/sync';
import { ALL_CREATIVE_WORKSPACES_ID } from '@/types/creative-workspace';
import type { HistoryMetadata } from '@/types/history';
import * as React from 'react';

type UseWorkbenchImageHistoryActionsParams = {
    config: WorkbenchConfigState;
    historyState: WorkbenchHistoryState;
    setImageOutputView: (view: 'grid' | number) => void;
    onError: (message: string | null) => void;
    deleteRemoteHistoryImagesRef: React.RefObject<
        (filenames: string[], nextHistory: HistoryMetadata[]) => Promise<boolean>
    >;
};

export function useWorkbenchImageHistoryActions({
    config,
    historyState,
    setImageOutputView,
    onError,
    deleteRemoteHistoryImagesRef
}: UseWorkbenchImageHistoryActionsParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const skipDeleteConfirmation = useClientStore(skipDeleteConfirmStore);
    const [pendingBatchDelete, setPendingBatchDelete] = React.useState(0);
    const [isClearHistoryDialogOpen, setIsClearHistoryDialogOpen] = React.useState(false);
    const [itemToDeleteConfirm, setItemToDeleteConfirm] = React.useState<HistoryMetadata | null>(null);
    const [dialogCheckboxStateSkipConfirm, setDialogCheckboxStateSkipConfirm] = React.useState(false);
    const [deleteRemoteWithLocal, setDeleteRemoteWithLocal] = React.useState(false);
    const [batchDeleteRemoteWithLocal, setBatchDeleteRemoteWithLocal] = React.useState(false);
    const [clearHistoryRemoteWithLocal, setClearHistoryRemoteWithLocal] = React.useState(false);

    const {
        history,
        setHistory,
        visionTextHistory,
        setDisplayedBatch,
        setDisplayedVisionTextHistoryItem,
        selectedIds,
        setSelectedIds,
        setSelectionMode,
        creativeWorkspaces,
        historyWorkspaceScope
    } = historyState;

    const desktopStoragePath = config.appConfig.runtime.desktopStoragePath;

    const handleHistorySelect = React.useCallback(
        (item: HistoryMetadata) => {
            setDisplayedVisionTextHistoryItem(null);
            const selectedBatch = item.images.map((imgInfo) => {
                const path = config.getHistoryImagePath(imgInfo);
                if (path) return { path, filename: imgInfo.filename };
                onError(`Image ${imgInfo.filename} could not be loaded.`);
                return null;
            });
            const validImages = selectedBatch.filter(Boolean) as { path: string; filename: string; size?: number }[];
            if (validImages.length > 0) {
                setDisplayedBatch(validImages);
                setImageOutputView(validImages.length > 1 ? 'grid' : 0);
            }
        },
        [config, onError, setDisplayedBatch, setDisplayedVisionTextHistoryItem, setImageOutputView]
    );

    const handleOpenClearHistoryDialog = React.useCallback(() => {
        setClearHistoryRemoteWithLocal(false);
        setIsClearHistoryDialogOpen(true);
    }, []);

    const handleConfirmClearHistory = React.useCallback(async () => {
        setIsClearHistoryDialogOpen(false);
        onError(null);

        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        const scopedHistory = history.filter((entry) => getScopedWorkspaceId(entry) === targetWorkspaceId);
        if (scopedHistory.length === 0) return;
        const snapshot = history;
        const snapshotRemoteFlag = clearHistoryRemoteWithLocal;

        try {
            const remainingHistory = history.filter((entry) => getScopedWorkspaceId(entry) !== targetWorkspaceId);
            const filenamesToDelete = Array.from(
                new Set(scopedHistory.flatMap((entry) => entry.images.map((image) => image.filename)))
            ).filter((filename) => !getHistoryAssetReferenceCounts(remainingHistory, visionTextHistory).has(filename));
            const latestSyncConfig = loadSyncConfig();
            const shouldDeleteRemote = Boolean(
                snapshotRemoteFlag &&
                    isS3SyncConfigConfigured(latestSyncConfig?.s3) &&
                    latestSyncConfig?.s3.allowRemoteDeletion
            );

            setHistory(remainingHistory, { persist: false });
            setClearHistoryRemoteWithLocal(false);

            let finalized = false;
            const finalizePurge = async () => {
                if (finalized) return;
                finalized = true;
                try {
                    if (effectiveStorageModeClient === 'indexeddb') {
                        await db.images.where('filename').anyOf(filenamesToDelete).delete();
                        filenamesToDelete.forEach((filename) => blobUrlStore.delete(filename));
                    }
                    const localStorageSaved = saveImageHistory(remainingHistory);
                    if (!localStorageSaved) throw new Error(t('workbench.history.saveClearedFailed'));
                    if (shouldDeleteRemote && filenamesToDelete.length > 0) {
                        void deleteRemoteHistoryImagesRef.current(filenamesToDelete, remainingHistory);
                    }
                } catch (e) {
                    console.error('Failed during deferred history purge:', e);
                    onError(`Failed to clear history: ${e instanceof Error ? e.message : String(e)}`);
                }
            };

            let undone = false;
            const timer = window.setTimeout(() => {
                if (undone) return;
                void finalizePurge();
            }, 5000);

            addNotice(t('workbench.history.clearedUndoNotice'), {
                tone: 'success',
                durationMs: 5000,
                action: {
                    label: t('workbench.history.undoAction'),
                    onClick: () => {
                        if (finalized) return;
                        undone = true;
                        window.clearTimeout(timer);
                        setHistory(snapshot, { persist: false });
                        setClearHistoryRemoteWithLocal(snapshotRemoteFlag);
                    }
                }
            });
        } catch (e) {
            console.error('Failed during history clearing:', e);
            onError(`Failed to clear history: ${e instanceof Error ? e.message : String(e)}`);
        }
    }, [
        addNotice,
        clearHistoryRemoteWithLocal,
        creativeWorkspaces.activeWorkspaceId,
        deleteRemoteHistoryImagesRef,
        history,
        historyWorkspaceScope,
        onError,
        setHistory,
        t,
        visionTextHistory
    ]);

    const executeDeleteItem = React.useCallback(
        async (item: HistoryMetadata, options?: { deleteRemote?: boolean }) => {
            if (!item) return;
            onError(null);

            const { images: imagesInEntry, storageModeUsed, timestamp } = item;
            const filenamesToDelete = imagesInEntry
                .map((img) => img.filename)
                .filter((filename) => !getHistoryAssetReferenceCounts([], visionTextHistory).has(filename));
            const nextHistory = history.filter((h) => h.timestamp !== timestamp);

            try {
                if (filenamesToDelete.length > 0 && storageModeUsed === 'indexeddb') {
                    await db.images.where('filename').anyOf(filenamesToDelete).delete();
                    filenamesToDelete.forEach((fn) => blobUrlStore.delete(fn));
                } else if (filenamesToDelete.length > 0 && storageModeUsed === 'fs') {
                    if (isTauriDesktop()) {
                        const results = await invokeDesktopCommand<
                            Array<{ filename: string; success: boolean; error?: string }>
                        >('delete_local_images', {
                            filenames: filenamesToDelete,
                            customStoragePath: desktopStoragePath || undefined
                        });
                        const failed = results.filter((r) => !r.success);
                        if (failed.length > 0 && failed.length === results.length) {
                            throw new Error(failed.map((r) => r.error).filter(Boolean).join('; '));
                        }
                        if (failed.length > 0) {
                            addNotice(
                                t('workbench.history.itemRemovedLocalDeleteFailed', { count: failed.length }),
                                'warning'
                            );
                            onError(
                                failed
                                    .slice(0, 3)
                                    .map((r) => `${r.filename}: ${r.error || t('workbench.history.deleteFailed')}`)
                                    .join('\n')
                            );
                        }
                    } else {
                        await db.images.where('filename').anyOf(filenamesToDelete).delete();
                        filenamesToDelete.forEach((fn) => blobUrlStore.delete(fn));
                    }
                }

                setHistory(nextHistory);
                if (options?.deleteRemote) {
                    void deleteRemoteHistoryImagesRef.current(filenamesToDelete, nextHistory);
                }
            } catch (e: unknown) {
                console.error('Error during item deletion:', e);
                const message = e instanceof Error ? e.message : 'An unexpected error occurred during deletion.';
                onError(message);
                addNotice(message, 'error');
            } finally {
                setItemToDeleteConfirm(null);
                setDeleteRemoteWithLocal(false);
            }
        },
        [addNotice, deleteRemoteHistoryImagesRef, desktopStoragePath, history, onError, setHistory, t, visionTextHistory]
    );

    const handleRequestDeleteItem = React.useCallback(
        (item: HistoryMetadata) => {
            const latestConfig = loadSyncConfig();
            const shouldOfferRemoteDelete =
                isS3SyncConfigConfigured(latestConfig?.s3) && Boolean(latestConfig?.s3.allowRemoteDeletion);
            if (!skipDeleteConfirmation || shouldOfferRemoteDelete) {
                setDialogCheckboxStateSkipConfirm(skipDeleteConfirmation);
                setDeleteRemoteWithLocal(false);
                setItemToDeleteConfirm(item);
            } else {
                void executeDeleteItem(item, { deleteRemote: false });
            }
        },
        [executeDeleteItem, skipDeleteConfirmation]
    );

    const handleConfirmDeletion = React.useCallback(() => {
        if (itemToDeleteConfirm) {
            void executeDeleteItem(itemToDeleteConfirm, { deleteRemote: deleteRemoteWithLocal });
            setSkipDeleteConfirmInStore(dialogCheckboxStateSkipConfirm);
        }
    }, [deleteRemoteWithLocal, dialogCheckboxStateSkipConfirm, executeDeleteItem, itemToDeleteConfirm]);

    const handleCancelDeletion = React.useCallback(() => {
        setItemToDeleteConfirm(null);
        setDeleteRemoteWithLocal(false);
    }, []);

    const executeBatchDelete = React.useCallback(
        async (options?: { deleteRemote?: boolean }) => {
            onError(null);
            const itemsToDelete = history.filter((h) => selectedIds.has(h.timestamp));
            if (itemsToDelete.length === 0) {
                addNotice(t('workbench.history.noSelectedItemsToDelete'), 'warning');
                return;
            }

            const fsFilenames: string[] = [];
            const indexedDbFilenames: string[] = [];
            const timestampsToDelete = new Set<number>();
            const partialDeleteFailures: string[] = [];
            const visionSourceReferenceCounts = getHistoryAssetReferenceCounts([], visionTextHistory);

            for (const item of itemsToDelete) {
                const storageMode = item.storageModeUsed || (isTauriDesktop() ? 'fs' : 'indexeddb');
                const filenames = item.images
                    .map((img) => img.filename)
                    .filter((filename) => !visionSourceReferenceCounts.has(filename));
                if (storageMode === 'indexeddb') indexedDbFilenames.push(...filenames);
                else fsFilenames.push(...filenames);
                timestampsToDelete.add(item.timestamp);
            }

            try {
                if (indexedDbFilenames.length > 0) {
                    await db.images.where('filename').anyOf(indexedDbFilenames).delete();
                    indexedDbFilenames.forEach((fn) => blobUrlStore.delete(fn));
                }

                if (fsFilenames.length > 0) {
                    if (isTauriDesktop()) {
                        const results = await invokeDesktopCommand<
                            Array<{ filename: string; success: boolean; error?: string }>
                        >('delete_local_images', {
                            filenames: fsFilenames,
                            customStoragePath: desktopStoragePath || undefined
                        });
                        const failed = results.filter((r) => !r.success);
                        if (failed.length > 0 && failed.length === results.length) {
                            throw new Error(failed.map((r) => r.error).filter(Boolean).join('; '));
                        }
                        if (failed.length > 0) {
                            partialDeleteFailures.push(
                                ...failed.map((r) => `${r.filename}: ${r.error || t('workbench.history.deleteFailed')}`)
                            );
                        }
                    } else {
                        await db.images.where('filename').anyOf(fsFilenames).delete();
                        fsFilenames.forEach((fn) => blobUrlStore.delete(fn));
                    }
                }

                const nextHistory = history.filter((h) => !timestampsToDelete.has(h.timestamp));
                setHistory(nextHistory);
                setSelectedIds(new Set());
                setSelectionMode(false);
                if (options?.deleteRemote) {
                    void deleteRemoteHistoryImagesRef.current([...indexedDbFilenames, ...fsFilenames], nextHistory);
                }
                if (partialDeleteFailures.length > 0) {
                    addNotice(
                        t('workbench.history.batchDeletedPartialLocalFailed', {
                            deleted: itemsToDelete.length,
                            failed: partialDeleteFailures.length
                        }),
                        'warning'
                    );
                    onError(partialDeleteFailures.slice(0, 3).join('\n'));
                } else {
                    addNotice(t('workbench.history.batchDeleted', { count: itemsToDelete.length }), 'success');
                }
            } catch (e: unknown) {
                console.error('Error during bulk deletion:', e);
                const message = e instanceof Error ? e.message : 'An unexpected error occurred during bulk deletion.';
                onError(message);
                addNotice(message, 'error');
            }
        },
        [
            addNotice,
            deleteRemoteHistoryImagesRef,
            desktopStoragePath,
            history,
            onError,
            selectedIds,
            setHistory,
            setSelectedIds,
            setSelectionMode,
            t,
            visionTextHistory
        ]
    );

    const handleDeleteSelected = React.useCallback(() => {
        if (selectedIds.size === 0) return;
        const latestConfig = loadSyncConfig();
        const shouldOfferRemoteDelete =
            isS3SyncConfigConfigured(latestConfig?.s3) && Boolean(latestConfig?.s3.allowRemoteDeletion);
        if (skipDeleteConfirmation && !shouldOfferRemoteDelete) {
            void executeBatchDelete({ deleteRemote: false });
            return;
        }
        setBatchDeleteRemoteWithLocal(false);
        setPendingBatchDelete(selectedIds.size);
    }, [executeBatchDelete, selectedIds.size, skipDeleteConfirmation]);

    const confirmBatchDelete = React.useCallback(() => {
        setPendingBatchDelete(0);
        void executeBatchDelete({ deleteRemote: batchDeleteRemoteWithLocal });
    }, [batchDeleteRemoteWithLocal, executeBatchDelete]);

    return {
        skipDeleteConfirmation,
        pendingBatchDelete,
        setPendingBatchDelete,
        isClearHistoryDialogOpen,
        setIsClearHistoryDialogOpen,
        itemToDeleteConfirm,
        dialogCheckboxStateSkipConfirm,
        setDialogCheckboxStateSkipConfirm,
        deleteRemoteWithLocal,
        setDeleteRemoteWithLocal,
        batchDeleteRemoteWithLocal,
        setBatchDeleteRemoteWithLocal,
        clearHistoryRemoteWithLocal,
        setClearHistoryRemoteWithLocal,
        handleHistorySelect,
        handleOpenClearHistoryDialog,
        handleConfirmClearHistory,
        handleRequestDeleteItem,
        handleConfirmDeletion,
        handleCancelDeletion,
        handleDeleteSelected,
        confirmBatchDelete
    };
}
