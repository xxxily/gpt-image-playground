'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { HistoryImageCard } from '@/components/history/history-image-card';
import {
    getNormalizedRect,
    rectIntersects,
    type SelectionRect
} from '@/components/history/types';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { isExampleHistoryItem, type ExampleHistoryMetadata } from '@/lib/example-history';
import { cn } from '@/lib/utils';
import type { HistoryImage, HistoryMetadata, ImageStorageMode } from '@/types/history';
import { useVirtualizer } from '@tanstack/react-virtual';
import { CloudUpload, Download, FolderInput, Trash2 } from 'lucide-react';
import * as React from 'react';

function computeGridColumnCount(width: number): number {
    if (width >= 1024) return 5;
    if (width >= 768) return 4;
    if (width >= 640) return 3;
    return 2;
}

type HistoryImageGridProps = {
    displayHistory: Array<HistoryMetadata | ExampleHistoryMetadata>;
    scrollContainerRef: React.RefObject<HTMLDivElement | null>;
    selectionEnabled: boolean;
    selectedIds: Set<number>;
    isSyncing?: boolean;
    showWorkspaceBadges: boolean;
    getWorkspaceLabel?: (entry: { workspaceId?: string; workspaceNameSnapshot?: string }) => string | undefined;
    isHistoryItemSynced: (item: HistoryMetadata) => boolean;
    openPromptDialogTimestamp: number | null;
    setOpenPromptDialogTimestamp: React.Dispatch<React.SetStateAction<number | null>>;
    openCostDialogTimestamp: number | null;
    setOpenCostDialogTimestamp: React.Dispatch<React.SetStateAction<number | null>>;
    copiedTimestamp: number | null;
    canBatchMove: boolean;
    canSyncSelected: boolean;
    onOpenBatchMove: () => void;
    onDownloadAllSelected: () => void | Promise<void>;
    onSyncSelected: () => void | Promise<void>;
    onDeleteSelected: () => void | Promise<void>;
    onCancelSelection: () => void;
    onSelectItem: (id: number) => void;
    onReplaceSelectedItems: (ids: number[]) => void;
    onSelectImage: (item: HistoryMetadata) => void;
    onOpenPreview: (image: HistoryImage, storageMode: ImageStorageMode) => void;
    onCopyPrompt: (text: string | null | undefined, timestamp: number) => void | Promise<void>;
    onDownloadItem: (item: HistoryMetadata, event: React.MouseEvent) => void | Promise<void>;
    onSyncHistoryItem?: (item: HistoryMetadata) => void | Promise<void>;
    onDeleteItemRequest: (item: HistoryMetadata) => void;
    itemPendingDeleteConfirmation: HistoryMetadata | null;
    onConfirmDeletion: () => void;
    onCancelDeletion: () => void;
    deletePreferenceDialogValue: boolean;
    onDeletePreferenceDialogChange: (isChecked: boolean) => void;
    showRemoteDeleteOption?: boolean;
    deleteRemoteDialogValue?: boolean;
    onDeleteRemoteDialogChange?: (isChecked: boolean) => void;
    onDeleteExampleItem?: (item: ExampleHistoryMetadata) => void;
};

export function HistoryImageGrid({
    displayHistory,
    scrollContainerRef,
    selectionEnabled,
    selectedIds,
    isSyncing,
    showWorkspaceBadges,
    getWorkspaceLabel,
    isHistoryItemSynced,
    openPromptDialogTimestamp,
    setOpenPromptDialogTimestamp,
    openCostDialogTimestamp,
    setOpenCostDialogTimestamp,
    copiedTimestamp,
    canBatchMove,
    canSyncSelected,
    onOpenBatchMove,
    onDownloadAllSelected,
    onSyncSelected,
    onDeleteSelected,
    onCancelSelection,
    onSelectItem,
    onReplaceSelectedItems,
    onSelectImage,
    onOpenPreview,
    onCopyPrompt,
    onDownloadItem,
    onSyncHistoryItem,
    onDeleteItemRequest,
    itemPendingDeleteConfirmation,
    onConfirmDeletion,
    onCancelDeletion,
    deletePreferenceDialogValue,
    onDeletePreferenceDialogChange,
    showRemoteDeleteOption,
    deleteRemoteDialogValue,
    onDeleteRemoteDialogChange,
    onDeleteExampleItem
}: HistoryImageGridProps) {
    const { t } = useAppLanguage();
    const gridRef = React.useRef<HTMLDivElement | null>(null);
    const virtualRegionRef = React.useRef<HTMLDivElement | null>(null);
    const [columnCount, setColumnCount] = React.useState(2);
    const [scrollMargin, setScrollMargin] = React.useState(0);
    const [selectionRect, setSelectionRect] = React.useState<SelectionRect | null>(null);
    const dragSelectionRef = React.useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        rafId: number | null;
        latestX: number;
        latestY: number;
        hasStarted: boolean;
        baseSelectedIds: Set<number>;
    } | null>(null);
    const suppressNextClickRef = React.useRef(false);

    React.useEffect(() => {
        const node = scrollContainerRef.current;
        if (!node) return;
        const applyWidth = (width: number) => {
            const next = computeGridColumnCount(width);
            setColumnCount((prev) => (prev === next ? prev : next));
        };
        if (typeof ResizeObserver === 'undefined') {
            const rafId = window.requestAnimationFrame(() => applyWidth(node.clientWidth));
            return () => window.cancelAnimationFrame(rafId);
        }
        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry) applyWidth(entry.contentRect.width);
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, [scrollContainerRef]);

    const safeColumnCount = Math.max(1, columnCount);
    const rowCount = Math.max(1, Math.ceil(displayHistory.length / safeColumnCount));
    // eslint-disable-next-line react-hooks/incompatible-library -- @tanstack/react-virtual returns an imperative virtualizer instance that cannot be auto-memoized by React Compiler
    const rowVirtualizer = useVirtualizer({
        count: displayHistory.length === 0 ? 0 : rowCount,
        getScrollElement: () => scrollContainerRef.current,
        estimateSize: () => 320,
        overscan: 4,
        scrollMargin,
        getItemKey: (rowIndex) => {
            const item = displayHistory[rowIndex * safeColumnCount];
            return item ? item.timestamp : rowIndex;
        }
    });

    React.useEffect(() => {
        const region = virtualRegionRef.current;
        const scroller = scrollContainerRef.current;
        if (!region || !scroller) return;
        const update = () => {
            let next = 0;
            let node: HTMLElement | null = region;
            while (node && node !== scroller) {
                next += node.offsetTop;
                node = node.offsetParent as HTMLElement | null;
            }
            setScrollMargin((prev) => (prev === next ? prev : next));
        };
        if (typeof ResizeObserver === 'undefined') {
            const rafId = window.requestAnimationFrame(update);
            return () => window.cancelAnimationFrame(rafId);
        }
        const observer = new ResizeObserver(update);
        observer.observe(scroller);
        observer.observe(region);
        return () => observer.disconnect();
    }, [scrollContainerRef, displayHistory.length, columnCount]);

    React.useEffect(
        () => () => {
            const dragState = dragSelectionRef.current;
            if (dragState?.rafId !== null && dragState?.rafId !== undefined) {
                window.cancelAnimationFrame(dragState.rafId);
            }
        },
        []
    );

    const updateDragSelection = React.useCallback(
        (currentX: number, currentY: number) => {
            const rect = getNormalizedRect(
                dragSelectionRef.current?.startX ?? currentX,
                dragSelectionRef.current?.startY ?? currentY,
                currentX,
                currentY
            );

            setSelectionRect(rect);

            if (!gridRef.current) return;

            const dragState = dragSelectionRef.current;
            const nextSelectedIds = new Set(dragState?.baseSelectedIds ?? selectedIds);
            const cards = gridRef.current.querySelectorAll<HTMLElement>('[data-history-card-id]');

            cards.forEach((card) => {
                const rawId = card.dataset.historyCardId;
                if (!rawId) return;

                if (rectIntersects(card.getBoundingClientRect(), rect)) {
                    nextSelectedIds.add(Number(rawId));
                }
            });

            onReplaceSelectedItems(Array.from(nextSelectedIds));
        },
        [onReplaceSelectedItems, selectedIds]
    );

    const handleGridPointerDown = React.useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            if (!selectionEnabled) return;
            if (event.pointerType !== 'mouse') return;
            if (event.button !== 0) return;

            const target = event.target;
            if (!(target instanceof HTMLElement)) return;

            const openPreviewTrigger = target.closest('[data-history-card-open]');
            const blockedInteractive = target.closest('input,label,a,[data-slot="dialog-trigger"],[role="checkbox"]');
            const button = target.closest('button');

            if (blockedInteractive || (button && !openPreviewTrigger)) return;

            dragSelectionRef.current = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                rafId: null,
                latestX: event.clientX,
                latestY: event.clientY,
                hasStarted: false,
                baseSelectedIds: new Set(selectedIds)
            };
        },
        [selectedIds, selectionEnabled]
    );

    const handleGridPointerMove = React.useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            const dragState = dragSelectionRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            dragState.latestX = event.clientX;
            dragState.latestY = event.clientY;

            if (!dragState.hasStarted) {
                const deltaX = Math.abs(event.clientX - dragState.startX);
                const deltaY = Math.abs(event.clientY - dragState.startY);

                if (Math.max(deltaX, deltaY) < 6) return;

                dragState.hasStarted = true;
                suppressNextClickRef.current = true;
                event.preventDefault();
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.setPointerCapture(event.pointerId);
                }
                setSelectionRect(getNormalizedRect(dragState.startX, dragState.startY, event.clientX, event.clientY));
            }

            if (dragState.rafId !== null) return;

            dragState.rafId = window.requestAnimationFrame(() => {
                dragState.rafId = null;
                updateDragSelection(dragState.latestX, dragState.latestY);
            });
        },
        [updateDragSelection]
    );

    const finishDragSelection = React.useCallback(
        (event: React.PointerEvent<HTMLDivElement>) => {
            const dragState = dragSelectionRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            if (dragState.rafId !== null) {
                window.cancelAnimationFrame(dragState.rafId);
                dragState.rafId = null;
            }

            if (dragState.hasStarted) {
                updateDragSelection(dragState.latestX, dragState.latestY);
            }
            dragSelectionRef.current = null;
            setSelectionRect(null);

            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
        },
        [updateDragSelection]
    );

    const handleGridClickCapture = React.useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        if (!suppressNextClickRef.current) return;

        suppressNextClickRef.current = false;
        event.preventDefault();
        event.stopPropagation();
    }, []);

    if (displayHistory.length === 0) {
        return (
            <div className='text-on-panel-faint flex h-full items-center justify-center'>
                <p>
                    <LocalizedMessage id='common.generatedImagesWillAppearHere' />
                </p>
            </div>
        );
    }

    return (
        <>
            {selectionEnabled && selectedIds.size > 0 && (
                <div
                    aria-live='polite'
                    className='app-panel-subtle mb-3 flex flex-col gap-2 rounded-xl border px-3 py-2 sm:flex-row sm:items-center sm:justify-between'>
                    <div className='flex items-center gap-2'>
                        <span className='text-foreground text-sm font-medium'>
                            <LocalizedMessage id='history.selected' /> {selectedIds.size}{' '}
                            <LocalizedMessage id='assets.batch.itemsCount' />
                        </span>
                    </div>
                    <div className='flex flex-wrap items-center gap-1.5'>
                        <Button
                            variant='outline'
                            size='sm'
                            onClick={onDownloadAllSelected}
                            className='text-foreground h-7 rounded-lg px-3 text-xs'>
                            <Download size={13} className='mr-1' />
                            <LocalizedMessage id='assets.action.download' />
                        </Button>
                        {canBatchMove && (
                            <Button
                                variant='outline'
                                size='sm'
                                onClick={onOpenBatchMove}
                                className='text-foreground h-7 rounded-lg px-3 text-xs'
                                aria-label={t('history.batchMove.buttonAria')}>
                                <FolderInput size={13} className='mr-1' />
                                {t('history.batchMove.button')}
                            </Button>
                        )}
                        {canSyncSelected && (
                            <Button
                                variant='outline'
                                size='sm'
                                onClick={onSyncSelected}
                                disabled={isSyncing}
                                className='text-foreground h-7 rounded-lg px-3 text-xs'>
                                <CloudUpload size={13} className='mr-1' />
                                {t('history.selection.sync')}
                            </Button>
                        )}
                        <Button
                            size='sm'
                            variant='destructive'
                            onClick={onDeleteSelected}
                            className='h-7 rounded-lg px-3 text-xs'>
                            <Trash2 size={13} className='mr-1' />
                            <LocalizedMessage id='assets.action.delete' />
                        </Button>
                        <div className='bg-border mx-1 h-4 w-px' />
                        <Button
                            variant='outline'
                            size='sm'
                            onClick={onCancelSelection}
                            className='text-muted-foreground hidden h-7 rounded-lg px-3 text-xs min-[420px]:inline-flex'>
                            <LocalizedMessage id='tasks.cancel' />
                        </Button>
                    </div>
                </div>
            )}
            <div className='relative' ref={virtualRegionRef}>
                <div
                    ref={gridRef}
                    onPointerDown={handleGridPointerDown}
                    onPointerMove={handleGridPointerMove}
                    onPointerUp={finishDragSelection}
                    onPointerCancel={finishDragSelection}
                    onClickCapture={handleGridClickCapture}
                    className={cn('relative w-full', selectionEnabled ? 'cursor-crosshair select-none' : '')}
                    style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
                    {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                        const startCol = virtualRow.index * safeColumnCount;
                        const rowItems = displayHistory.slice(startCol, startCol + safeColumnCount);
                        return (
                            <div
                                key={virtualRow.key}
                                data-index={virtualRow.index}
                                ref={rowVirtualizer.measureElement}
                                style={{
                                    position: 'absolute',
                                    top: 0,
                                    left: 0,
                                    width: '100%',
                                    transform: `translateY(${virtualRow.start - rowVirtualizer.options.scrollMargin}px)`
                                }}>
                                <div
                                    className='grid gap-4 pb-4'
                                    style={{
                                        gridTemplateColumns: `repeat(${safeColumnCount}, minmax(0, 1fr))`
                                    }}>
                                    {rowItems.map((item, colIdx) => {
                                        const itemIndex = startCol + colIdx;
                                        const itemKey = item.timestamp;
                                        const isExampleItem = isExampleHistoryItem(item);
                                        const showImageSyncBadge = Boolean(onSyncHistoryItem && !isExampleItem);
                                        const itemIsSynced = showImageSyncBadge ? isHistoryItemSynced(item) : false;
                                        return (
                                            <HistoryImageCard
                                                key={itemKey}
                                                item={item}
                                                itemIndex={itemIndex}
                                                selectionEnabled={selectionEnabled}
                                                isSelected={selectedIds.has(itemKey)}
                                                isSyncing={isSyncing}
                                                showImageSyncBadge={showImageSyncBadge}
                                                itemIsSynced={itemIsSynced}
                                                workspaceLabel={
                                                    showWorkspaceBadges && !isExampleItem
                                                        ? getWorkspaceLabel?.(item)
                                                        : undefined
                                                }
                                                openPromptDialogTimestamp={openPromptDialogTimestamp}
                                                setOpenPromptDialogTimestamp={setOpenPromptDialogTimestamp}
                                                openCostDialogTimestamp={openCostDialogTimestamp}
                                                setOpenCostDialogTimestamp={setOpenCostDialogTimestamp}
                                                copiedTimestamp={copiedTimestamp}
                                                onSelectItem={onSelectItem}
                                                onSelectImage={onSelectImage}
                                                onOpenPreview={onOpenPreview}
                                                onCopyPrompt={onCopyPrompt}
                                                onDownloadItem={onDownloadItem}
                                                onSyncHistoryItem={onSyncHistoryItem}
                                                onDeleteItemRequest={onDeleteItemRequest}
                                                itemPendingDeleteConfirmation={itemPendingDeleteConfirmation}
                                                onConfirmDeletion={onConfirmDeletion}
                                                onCancelDeletion={onCancelDeletion}
                                                deletePreferenceDialogValue={deletePreferenceDialogValue}
                                                onDeletePreferenceDialogChange={onDeletePreferenceDialogChange}
                                                showRemoteDeleteOption={showRemoteDeleteOption}
                                                deleteRemoteDialogValue={deleteRemoteDialogValue}
                                                onDeleteRemoteDialogChange={onDeleteRemoteDialogChange}
                                                onDeleteExampleItem={onDeleteExampleItem}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>
                {selectionRect && selectionRect.width > 0 && selectionRect.height > 0 && (
                    <div
                        aria-hidden='true'
                        className='pointer-events-none fixed z-50 border border-blue-500/60 bg-blue-500/15'
                        style={{
                            left: selectionRect.left,
                            top: selectionRect.top,
                            width: selectionRect.width,
                            height: selectionRect.height
                        }}
                    />
                )}
            </div>
        </>
    );
}
