'use client';

import type { HistoryTabOption } from '@/components/history/history-toolbar';
import {
    calculateHistoryTotals,
    collectHistoryPreviewImages,
    EMPTY_EXAMPLE_HISTORY,
    resolveHistoryPreviewImageSrc,
    type BatchMoveKind,
    type HistoryPanelProps,
    type HistoryPanelTab,
    type HistoryTranslateFn,
    type ImageSyncActionOptions,
    type PreviewImage,
    type RecentRangeUnit,
    type RecentSyncAction
} from '@/components/history/types';
import { copyTextToClipboard } from '@/lib/desktop-runtime';
import { isExampleHistoryImage } from '@/lib/example-history';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import type {
    HistoryImage,
    HistoryImageSyncStatus,
    HistoryMetadata,
    VisionTextHistoryMetadata,
    VisionTextSourceImageRef
} from '@/types/history';
import * as React from 'react';

const EMPTY_STRING_SET = new Set<string>();

function filterValidIds(active: boolean, rawIds: Set<string>, items: ReadonlyArray<{ id: string }>): Set<string> {
    if (!active || rawIds.size === 0) return EMPTY_STRING_SET;
    const validIds = new Set(items.map((item) => item.id));
    const next = new Set<string>();
    rawIds.forEach((id) => {
        if (validIds.has(id)) next.add(id);
    });
    return next;
}

function toggleStringSetItem(prev: Set<string>, id: string): Set<string> {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
}

export function useHistoryPanelState(props: HistoryPanelProps, t: HistoryTranslateFn) {
    const {
        history,
        visionTextHistory = [],
        videoHistory = [],
        activeHistoryTab = 'images',
        onHistoryTabChange,
        exampleHistory,
        onOpenVisionTextHistoryViewer,
        onDeleteSelectedVisionTextHistory,
        onMoveSelectedVisionTextHistory,
        onDeleteSelectedVideoHistory,
        onMoveSelectedVideoHistory,
        getImageSrc,
        getVisionTextSourceImageSrc,
        onSendToEdit,
        selectionMode,
        selectedIds,
        onSelectAll,
        onToggleSelectionMode,
        onDownloadSingle,
        onMoveSelectedHistoryItems,
        onCancelSelection,
        onSyncUploadMetadata,
        onSyncUploadFull,
        onSyncRestore,
        onSyncRestoreMetadata,
        onSyncRestoreImages,
        onSyncSelectedHistoryItems,
        onSyncSelectedVisionTextHistory,
        onSyncVisionTextHistoryFull,
        onRestoreVisionTextHistory,
        imageSyncStatuses
    } = props;

    const [openPromptDialogTimestamp, setOpenPromptDialogTimestamp] = React.useState<number | null>(null);
    const [openCostDialogTimestamp, setOpenCostDialogTimestamp] = React.useState<number | null>(null);
    const [isTotalCostDialogOpen, setIsTotalCostDialogOpen] = React.useState(false);
    const [copiedTimestamp, setCopiedTimestamp] = React.useState<number | null>(null);
    const [previewImage, setPreviewImage] = React.useState<PreviewImage | null>(null);
    const [previewImageList, setPreviewImageList] = React.useState<PreviewImage[]>([]);
    const [previewImageListIndex, setPreviewImageListIndex] = React.useState(0);
    const [visionTextViewerItem, setVisionTextViewerItem] = React.useState<VisionTextHistoryMetadata | null>(null);
    const [visionTextViewerSourceIndex, setVisionTextViewerSourceIndex] = React.useState(0);
    const [videoDetailsItem, setVideoDetailsItem] = React.useState<VideoHistoryMetadata | null>(null);
    const [activeLocalSelectionTab, setActiveLocalSelectionTab] = React.useState<'vision-text' | 'video' | null>(null);
    const [rawSelectedVisionTextIds, setRawSelectedVisionTextIds] = React.useState<Set<string>>(new Set());
    const [rawSelectedVideoIds, setRawSelectedVideoIds] = React.useState<Set<string>>(new Set());
    const [batchMoveDialogOpen, setBatchMoveDialogOpen] = React.useState(false);
    const [batchMoveKind, setBatchMoveKind] = React.useState<BatchMoveKind>('image');
    const [syncMenuOpen, setSyncMenuOpen] = React.useState(false);
    const [syncMenuForce, setSyncMenuForce] = React.useState(false);
    const [recentSyncAction, setRecentSyncAction] = React.useState<RecentSyncAction | null>(null);
    const [recentRangeUnit, setRecentRangeUnit] = React.useState<RecentRangeUnit>('days');
    const [recentRangeAmount, setRecentRangeAmount] = React.useState('7');
    const [statusDetailOpen, setStatusDetailOpen] = React.useState(false);

    const displayHistory = history.length > 0 ? history : (exampleHistory ?? EMPTY_EXAMPLE_HISTORY);
    const showingExampleHistory = history.length === 0 && displayHistory.length > 0;
    const currentHistoryTab = activeHistoryTab ?? 'images';
    const isVisionTextTab = currentHistoryTab === 'vision-text';
    const isVideoTab = currentHistoryTab === 'video';

    const selectedVisionTextIds = React.useMemo(
        () => filterValidIds(isVisionTextTab && activeLocalSelectionTab === 'vision-text', rawSelectedVisionTextIds, visionTextHistory),
        [activeLocalSelectionTab, isVisionTextTab, rawSelectedVisionTextIds, visionTextHistory]
    );
    const selectedVideoIds = React.useMemo(
        () => filterValidIds(isVideoTab && activeLocalSelectionTab === 'video', rawSelectedVideoIds, videoHistory),
        [activeLocalSelectionTab, isVideoTab, rawSelectedVideoIds, videoHistory]
    );

    const selectionEnabled = selectionMode && !showingExampleHistory && !isVisionTextTab && !isVideoTab;
    const visionTextSelectionEnabled = isVisionTextTab && activeLocalSelectionTab === 'vision-text';
    const videoSelectionEnabled = isVideoTab && activeLocalSelectionTab === 'video';

    const activeHistoryCount = isVideoTab ? videoHistory.length : isVisionTextTab ? visionTextHistory.length : history.length;
    const activeSelectionMode = isVideoTab ? videoSelectionEnabled : isVisionTextTab ? visionTextSelectionEnabled : selectionMode;
    const activeSelectedCount = isVideoTab ? selectedVideoIds.size : isVisionTextTab ? selectedVisionTextIds.size : selectedIds.size;

    const historyTabs: HistoryTabOption[] = [
        { value: 'images', label: t('assets.kind.image'), count: showingExampleHistory ? displayHistory.length : history.length },
        { value: 'vision-text', label: t('settings.promptToolbar.visionText'), count: visionTextHistory.length },
        { value: 'video', label: t('video.history.tab'), count: videoHistory.length }
    ];

    React.useEffect(() => {
        if (currentHistoryTab !== 'images' && selectionMode) onCancelSelection();
    }, [currentHistoryTab, onCancelSelection, selectionMode]);

    const handleSelectTab = React.useCallback(
        (tab: HistoryPanelTab) => {
            if (tab !== 'images' && selectionMode) onCancelSelection();
            setActiveLocalSelectionTab(null);
            setRawSelectedVisionTextIds(new Set());
            setRawSelectedVideoIds(new Set());
            onHistoryTabChange?.(tab);
        },
        [onCancelSelection, onHistoryTabChange, selectionMode]
    );

    const hasHistoryUploadActions = Boolean(onSyncUploadFull || onSyncVisionTextHistoryFull);
    const hasHistoryRestoreActions = Boolean(onSyncRestore || onSyncRestoreImages || onRestoreVisionTextHistory);
    const hasSyncActions = Boolean(onSyncUploadMetadata || hasHistoryUploadActions || onSyncRestoreMetadata || hasHistoryRestoreActions);

    const getImageSyncStatus = React.useCallback(
        (image: HistoryImage): HistoryImageSyncStatus => image.syncStatus ?? imageSyncStatuses?.[image.filename] ?? 'local_only',
        [imageSyncStatuses]
    );

    const isHistoryItemSynced = React.useCallback(
        (item: HistoryMetadata) => item.images.length > 0 && item.images.every((image) => getImageSyncStatus(image) === 'synced'),
        [getImageSyncStatus]
    );

    const { totalCost, totalImages, averageCost } = React.useMemo(() => calculateHistoryTotals(history), [history]);

    const handleCopy = React.useCallback(async (text: string | null | undefined, timestamp: number) => {
        if (!text) return;
        const copied = await copyTextToClipboard(text);
        if (copied) {
            setCopiedTimestamp(timestamp);
            setTimeout(() => setCopiedTimestamp(null), 1500);
        } else {
            console.error('Failed to copy text.');
        }
    }, []);

    const handleOpenPreview = React.useCallback(
        (image: HistoryImage) => {
            const src = resolveHistoryPreviewImageSrc(image, getImageSrc);
            if (!src) return;

            const list = collectHistoryPreviewImages(displayHistory, getImageSrc);
            const currentIndex = list.findIndex((preview) => preview.filename === image.filename && preview.src === src);
            const nextIndex = currentIndex >= 0 ? currentIndex : 0;

            setPreviewImage(
                list[nextIndex] ?? {
                    src,
                    filename: image.filename,
                    canSendToEdit: !isExampleHistoryImage(image),
                    sizeBytes: image.size
                }
            );
            setPreviewImageList(list.length > 1 ? list : []);
            setPreviewImageListIndex(nextIndex);
        },
        [displayHistory, getImageSrc]
    );

    const handlePreviewSendToEdit = React.useCallback(async () => {
        if (!previewImage || !previewImage.canSendToEdit) return;
        await onSendToEdit(previewImage.filename);
        setPreviewImage(null);
        const editFormAnchor = document.querySelector<HTMLElement>('[data-editing-form-anchor]');
        if (editFormAnchor) {
            editFormAnchor.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, [onSendToEdit, previewImage]);

    const handleDownloadItem = React.useCallback(
        async (item: HistoryMetadata, e: React.MouseEvent) => {
            e.stopPropagation();
            await onDownloadSingle(item);
        },
        [onDownloadSingle]
    );

    const openRecentSyncDialog = React.useCallback((action: RecentSyncAction) => {
        setRecentSyncAction(action);
        setRecentRangeUnit('days');
        setRecentRangeAmount('7');
        setSyncMenuOpen(false);
    }, []);

    const runFullHistoryUpload = React.useCallback(
        async (options?: ImageSyncActionOptions) => {
            if (onSyncUploadFull) await onSyncUploadFull(options);
            if (onSyncVisionTextHistoryFull) await onSyncVisionTextHistoryFull(options);
        },
        [onSyncUploadFull, onSyncVisionTextHistoryFull]
    );

    const runFullHistoryRestore = React.useCallback(
        async (options?: ImageSyncActionOptions) => {
            if (onSyncRestoreImages || onRestoreVisionTextHistory) {
                if (onSyncRestoreImages) await onSyncRestoreImages(options);
                if (onRestoreVisionTextHistory) await onRestoreVisionTextHistory(options);
                return;
            }
            if (onSyncRestore) await onSyncRestore(options);
        },
        [onRestoreVisionTextHistory, onSyncRestore, onSyncRestoreImages]
    );

    const recentRangeValue = Number(recentRangeAmount);
    const recentRangeIsValid = Number.isFinite(recentRangeValue) && recentRangeValue > 0;
    const handleConfirmRecentSync = React.useCallback(() => {
        if (!recentSyncAction || !recentRangeIsValid) return;
        const since = Date.now() - Math.max(1, Math.floor(recentRangeValue)) * (recentRangeUnit === 'hours' ? 3600000 : 86400000);
        const action = recentSyncAction;
        setRecentSyncAction(null);
        if (action === 'upload') void runFullHistoryUpload({ since });
        else void runFullHistoryRestore({ since });
    }, [recentRangeIsValid, recentRangeUnit, recentRangeValue, recentSyncAction, runFullHistoryRestore, runFullHistoryUpload]);

    const handleVisionTextSelectItem = React.useCallback(
        (id: string) => setRawSelectedVisionTextIds((prev) => toggleStringSetItem(prev, id)),
        []
    );
    const handleVideoSelectItem = React.useCallback(
        (id: string) => setRawSelectedVideoIds((prev) => toggleStringSetItem(prev, id)),
        []
    );

    const handleDeleteSelectedVisionText = React.useCallback(async () => {
        if (selectedVisionTextIds.size === 0) return;
        if ((await onDeleteSelectedVisionTextHistory?.(Array.from(selectedVisionTextIds))) === false) return;
        setRawSelectedVisionTextIds(new Set());
        setActiveLocalSelectionTab(null);
    }, [onDeleteSelectedVisionTextHistory, selectedVisionTextIds]);

    const handleSyncSelectedVisionText = React.useCallback(async () => {
        if (selectedVisionTextIds.size > 0) await onSyncSelectedVisionTextHistory?.(Array.from(selectedVisionTextIds));
    }, [onSyncSelectedVisionTextHistory, selectedVisionTextIds]);

    const handleDeleteSelectedVideo = React.useCallback(async () => {
        if (selectedVideoIds.size === 0) return;
        if ((await onDeleteSelectedVideoHistory?.(Array.from(selectedVideoIds))) === false) return;
        setRawSelectedVideoIds(new Set());
        setActiveLocalSelectionTab(null);
    }, [onDeleteSelectedVideoHistory, selectedVideoIds]);

    const handleSyncSelectedHistory = React.useCallback(async () => {
        if (selectedIds.size > 0) await onSyncSelectedHistoryItems?.(Array.from(selectedIds));
    }, [onSyncSelectedHistoryItems, selectedIds]);

    const handleToggleMultiSelect = React.useCallback(() => {
        if (isVideoTab) {
            setActiveLocalSelectionTab((prev) => (prev === 'video' ? null : 'video'));
            setRawSelectedVideoIds(new Set());
            return;
        }
        if (isVisionTextTab) {
            setActiveLocalSelectionTab((prev) => (prev === 'vision-text' ? null : 'vision-text'));
            setRawSelectedVisionTextIds(new Set());
            return;
        }
        onToggleSelectionMode();
    }, [isVideoTab, isVisionTextTab, onToggleSelectionMode]);

    const handleToggleSelectAll = React.useCallback(() => {
        if (isVideoTab) {
            setRawSelectedVideoIds((prev) =>
                videoHistory.filter((item) => prev.has(item.id)).length === videoHistory.length
                    ? new Set()
                    : new Set(videoHistory.map((item) => item.id))
            );
            return;
        }
        if (isVisionTextTab) {
            setRawSelectedVisionTextIds((prev) =>
                visionTextHistory.filter((item) => prev.has(item.id)).length === visionTextHistory.length
                    ? new Set()
                    : new Set(visionTextHistory.map((item) => item.id))
            );
            return;
        }
        if (selectedIds.size === history.length) onSelectAll([]);
        else onSelectAll(history.map((h) => h.timestamp));
    }, [history, isVideoTab, isVisionTextTab, onSelectAll, selectedIds.size, videoHistory, visionTextHistory]);

    const handleConfirmBatchMove = React.useCallback(
        async (workspaceId: string) => {
            if (batchMoveKind === 'video') {
                if (selectedVideoIds.size === 0) return;
                if ((await onMoveSelectedVideoHistory?.(workspaceId, Array.from(selectedVideoIds))) === false) return;
                setRawSelectedVideoIds(new Set());
                setActiveLocalSelectionTab(null);
                return;
            }
            if (batchMoveKind === 'vision-text') {
                if (selectedVisionTextIds.size === 0) return;
                if ((await onMoveSelectedVisionTextHistory?.(workspaceId, Array.from(selectedVisionTextIds))) === false) return;
                setRawSelectedVisionTextIds(new Set());
                setActiveLocalSelectionTab(null);
                return;
            }
            if (selectedIds.size > 0) await onMoveSelectedHistoryItems?.(workspaceId, Array.from(selectedIds));
        },
        [batchMoveKind, onMoveSelectedHistoryItems, onMoveSelectedVideoHistory, onMoveSelectedVisionTextHistory, selectedIds, selectedVideoIds, selectedVisionTextIds]
    );

    const openBatchMoveDialog = React.useCallback((kind: BatchMoveKind) => {
        setBatchMoveKind(kind);
        setBatchMoveDialogOpen(true);
    }, []);

    const batchMoveSelectedCount =
        batchMoveKind === 'video' ? selectedVideoIds.size : batchMoveKind === 'vision-text' ? selectedVisionTextIds.size : selectedIds.size;

    const handleOpenVisionTextViewer = React.useCallback(
        (item: VisionTextHistoryMetadata, sourceImageIndex: number) => {
            setVisionTextViewerItem(item);
            setVisionTextViewerSourceIndex(sourceImageIndex);
            onOpenVisionTextHistoryViewer?.(item, sourceImageIndex);
        },
        [onOpenVisionTextHistoryViewer]
    );

    const getVisionTextSourceSrc = React.useCallback(
        (ref: VisionTextSourceImageRef) => getVisionTextSourceImageSrc?.(ref),
        [getVisionTextSourceImageSrc]
    );

    const clearVideoSelection = React.useCallback(() => {
        setRawSelectedVideoIds(new Set());
        setActiveLocalSelectionTab(null);
    }, []);

    const clearVisionTextSelection = React.useCallback(() => {
        setRawSelectedVisionTextIds(new Set());
        setActiveLocalSelectionTab(null);
    }, []);

    const closePreview = React.useCallback(() => {
        setPreviewImage(null);
        setPreviewImageList([]);
        setPreviewImageListIndex(0);
    }, []);

    const navigatePreview = React.useCallback(
        (nextIndex: number) => {
            if (previewImageList[nextIndex]) {
                setPreviewImage(previewImageList[nextIndex]);
                setPreviewImageListIndex(nextIndex);
            }
        },
        [previewImageList]
    );

    return {
        openPromptDialogTimestamp,
        setOpenPromptDialogTimestamp,
        openCostDialogTimestamp,
        setOpenCostDialogTimestamp,
        isTotalCostDialogOpen,
        setIsTotalCostDialogOpen,
        copiedTimestamp,
        previewImage,
        previewImageList,
        previewImageListIndex,
        closePreview,
        navigatePreview,
        visionTextViewerItem,
        setVisionTextViewerItem,
        visionTextViewerSourceIndex,
        videoDetailsItem,
        setVideoDetailsItem,
        batchMoveDialogOpen,
        setBatchMoveDialogOpen,
        batchMoveSelectedCount,
        syncMenuOpen,
        setSyncMenuOpen,
        syncMenuForce,
        setSyncMenuForce,
        recentSyncAction,
        setRecentSyncAction,
        recentRangeUnit,
        setRecentRangeUnit,
        recentRangeAmount,
        setRecentRangeAmount,
        recentRangeIsValid,
        statusDetailOpen,
        setStatusDetailOpen,
        displayHistory,
        currentHistoryTab,
        isVisionTextTab,
        isVideoTab,
        selectedVisionTextIds,
        selectedVideoIds,
        selectionEnabled,
        visionTextSelectionEnabled,
        videoSelectionEnabled,
        activeHistoryCount,
        activeSelectionMode,
        activeSelectedCount,
        historyTabs,
        hasHistoryUploadActions,
        hasHistoryRestoreActions,
        hasSyncActions,
        totalCost,
        totalImages,
        averageCost,
        isHistoryItemSynced,
        handleSelectTab,
        handleCopy,
        handleOpenPreview,
        handlePreviewSendToEdit,
        handleDownloadItem,
        openRecentSyncDialog,
        runFullHistoryUpload,
        runFullHistoryRestore,
        handleConfirmRecentSync,
        handleVisionTextSelectItem,
        handleDeleteSelectedVisionText,
        handleSyncSelectedVisionText,
        handleVideoSelectItem,
        handleDeleteSelectedVideo,
        handleSyncSelectedHistory,
        handleToggleMultiSelect,
        handleToggleSelectAll,
        handleConfirmBatchMove,
        openBatchMoveDialog,
        handleOpenVisionTextViewer,
        getVisionTextSourceSrc,
        clearVideoSelection,
        clearVisionTextSelection
    };
}
