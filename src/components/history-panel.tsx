'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { HistoryBatchMoveDialog } from '@/components/history/history-batch-move-dialog';
import { HistoryImageGrid } from '@/components/history/history-image-grid';
import {
    HistoryRecentSyncDialog,
    HistorySyncMenu,
    HistorySyncStatusBanner
} from '@/components/history/history-sync-controls';
import { HistoryCardHeader, HistoryTabBar } from '@/components/history/history-toolbar';
import type { HistoryPanelProps, HistoryPanelTab, ImageSyncActionOptions } from '@/components/history/types';
import { useHistoryPanelState } from '@/components/history/use-history-panel-state';
import { VideoHistoryDetailsDialog } from '@/components/history/video-history-details-dialog';
import { VideoHistorySection } from '@/components/history/video-history-section';
import { VisionTextHistoryList } from '@/components/history/vision-text-history-list';
import { VisionTextHistoryViewer } from '@/components/history/vision-text-history-viewer';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { WorkbenchCard } from '@/components/ui/workbench-card';
import { ZoomViewer } from '@/components/zoom-viewer';
import { CloudUpload, FolderInput, Trash2 } from 'lucide-react';
import * as React from 'react';

export type { HistoryPanelProps, HistoryPanelTab, ImageSyncActionOptions };

function HistoryPanelImpl(props: HistoryPanelProps) {
    const {
        visionTextHistory = [],
        videoHistory = [],
        showWorkspaceBadges = false,
        getWorkspaceLabel,
        onSelectImage,
        onSelectVisionTextHistory,
        onDeleteVisionTextHistoryRequest,
        onMoveSelectedVisionTextHistory,
        onClearVisionTextHistory,
        onSelectVideoHistory,
        onDeleteVideoHistoryRequest,
        onMoveSelectedVideoHistory,
        onClearVideoHistory,
        onCopyVideoPrompt,
        onCopyVideoTaskId,
        onRegenerateVideoHistory,
        onRestoreVideoHistoryToWorkbench,
        onSendVisionTextHistoryToGenerator,
        onReplacePromptFromVisionTextHistory,
        onAppendPromptFromVisionTextHistory,
        onClearHistory,
        onDeleteItemRequest,
        itemPendingDeleteConfirmation,
        onConfirmDeletion,
        onCancelDeletion,
        deletePreferenceDialogValue,
        onDeletePreferenceDialogChange,
        showRemoteDeleteOption,
        deleteRemoteDialogValue,
        onDeleteRemoteDialogChange,
        onDeleteExampleItem,
        selectedIds,
        onSelectItem,
        onReplaceSelectedItems,
        onDownloadAllSelected,
        workspaces = [],
        currentWorkspaceScope = '',
        onCreateWorkspaceForBatchMove,
        onMoveSelectedHistoryItems,
        onDeleteSelected,
        onCancelSelection,
        onSyncUploadMetadata,
        onSyncRestoreMetadata,
        onSyncHistoryItem,
        onSyncSelectedHistoryItems,
        onSyncVisionTextHistoryItem,
        onSyncSelectedVisionTextHistory,
        onSyncVideoHistoryItem,
        syncAutoSyncEnabled,
        onSyncAutoSyncChange,
        isSyncing,
        syncStatusLabel,
        syncStatus
    } = props;

    const { t, formatDateTime } = useAppLanguage();
    const cardContentRef = React.useRef<HTMLDivElement | null>(null);
    const state = useHistoryPanelState(props, t);

    const canRenderBatchMoveDialog = Boolean(
        onCreateWorkspaceForBatchMove &&
            (onMoveSelectedHistoryItems || onMoveSelectedVisionTextHistory || onMoveSelectedVideoHistory)
    );

    return (
        <>
            <div className='flex h-full w-full min-w-0 flex-col gap-2'>
                <HistoryTabBar
                    tabs={state.historyTabs}
                    currentTab={state.currentHistoryTab}
                    onSelectTab={state.handleSelectTab}
                    trailingAction={
                        state.hasSyncActions ? (
                            <HistorySyncMenu
                                open={state.syncMenuOpen}
                                onOpenChange={state.setSyncMenuOpen}
                                force={state.syncMenuForce}
                                onForceChange={state.setSyncMenuForce}
                                isSyncing={isSyncing}
                                syncAutoSyncEnabled={syncAutoSyncEnabled}
                                onSyncAutoSyncChange={onSyncAutoSyncChange}
                                onSyncUploadMetadata={onSyncUploadMetadata}
                                hasHistoryUploadActions={state.hasHistoryUploadActions}
                                onRunFullHistoryUpload={state.runFullHistoryUpload}
                                onSyncRestoreMetadata={onSyncRestoreMetadata}
                                hasHistoryRestoreActions={state.hasHistoryRestoreActions}
                                onRunFullHistoryRestore={state.runFullHistoryRestore}
                                onOpenRecentSyncDialog={state.openRecentSyncDialog}
                            />
                        ) : undefined
                    }
                />

                <WorkbenchCard className='min-h-0'>
                    <HistoryCardHeader
                        currentTab={state.currentHistoryTab}
                        activeHistoryCount={state.activeHistoryCount}
                        activeSelectionMode={state.activeSelectionMode}
                        activeSelectedCount={state.activeSelectedCount}
                        totalCost={state.totalCost}
                        totalImages={state.totalImages}
                        averageCost={state.averageCost}
                        isTotalCostDialogOpen={state.isTotalCostDialogOpen}
                        onTotalCostDialogOpenChange={state.setIsTotalCostDialogOpen}
                        onToggleMultiSelect={state.handleToggleMultiSelect}
                        onToggleSelectAll={state.handleToggleSelectAll}
                        onClearActiveHistory={
                            state.isVideoTab
                                ? onClearVideoHistory
                                : state.isVisionTextTab
                                  ? onClearVisionTextHistory
                                  : onClearHistory
                        }
                    />
                    <HistorySyncStatusBanner
                        syncStatus={syncStatus}
                        syncStatusLabel={syncStatusLabel}
                        statusDetailOpen={state.statusDetailOpen}
                        onToggleStatusDetail={() => state.setStatusDetailOpen((value) => !value)}
                    />
                    <CardContent ref={cardContentRef} className='flex-grow overflow-y-auto p-4'>
                        {state.isVideoTab ? (
                            <VideoHistorySection
                                items={videoHistory}
                                selectionEnabled={state.videoSelectionEnabled}
                                selectedIds={state.selectedVideoIds}
                                canBatchMove={Boolean(onMoveSelectedVideoHistory && onCreateWorkspaceForBatchMove)}
                                showWorkspaceBadges={showWorkspaceBadges}
                                getWorkspaceLabel={getWorkspaceLabel}
                                isSyncing={isSyncing}
                                onSelectItem={state.handleVideoSelectItem}
                                onOpenBatchMove={() => state.openBatchMoveDialog('video')}
                                onDeleteSelected={state.handleDeleteSelectedVideo}
                                onCancelSelection={state.clearVideoSelection}
                                onSelectHistory={onSelectVideoHistory}
                                onOpenDetails={state.setVideoDetailsItem}
                                onDeleteItem={onDeleteVideoHistoryRequest}
                                onCopyPrompt={onCopyVideoPrompt}
                                onCopyTaskId={onCopyVideoTaskId}
                                onRegenerate={onRegenerateVideoHistory}
                                onRestore={onRestoreVideoHistoryToWorkbench}
                                onSyncItem={onSyncVideoHistoryItem}
                            />
                        ) : state.isVisionTextTab ? (
                            <>
                                {state.visionTextSelectionEnabled && state.selectedVisionTextIds.size > 0 && (
                                    <div
                                        aria-live='polite'
                                        className='app-panel-subtle mb-3 flex flex-col gap-2 rounded-xl border px-3 py-2 sm:flex-row sm:items-center sm:justify-between'>
                                        <span className='text-foreground text-sm font-medium'>
                                            <LocalizedMessage id='history.selected' />{' '}
                                            {state.selectedVisionTextIds.size}{' '}
                                            <LocalizedMessage id='assets.batch.itemsCount' />
                                        </span>
                                        <div className='flex flex-wrap items-center gap-1.5'>
                                            {onMoveSelectedVisionTextHistory && onCreateWorkspaceForBatchMove && (
                                                <Button
                                                    variant='outline'
                                                    size='sm'
                                                    onClick={() => state.openBatchMoveDialog('vision-text')}
                                                    className='text-foreground h-7 rounded-lg px-3 text-xs'
                                                    aria-label={t('history.batchMove.buttonAria')}>
                                                    <FolderInput size={13} className='mr-1' />
                                                    {t('history.batchMove.button')}
                                                </Button>
                                            )}
                                            {onSyncSelectedVisionTextHistory && (
                                                <Button
                                                    variant='outline'
                                                    size='sm'
                                                    onClick={state.handleSyncSelectedVisionText}
                                                    disabled={isSyncing}
                                                    className='text-foreground h-7 rounded-lg px-3 text-xs'>
                                                    <CloudUpload size={13} className='mr-1' />
                                                    {t('history.selection.sync')}
                                                </Button>
                                            )}
                                            <Button
                                                size='sm'
                                                variant='destructive'
                                                onClick={state.handleDeleteSelectedVisionText}
                                                className='h-7 rounded-lg px-3 text-xs'>
                                                <Trash2 size={13} className='mr-1' />
                                                <LocalizedMessage id='assets.action.delete' />
                                            </Button>
                                            <Button
                                                variant='outline'
                                                size='sm'
                                                onClick={state.clearVisionTextSelection}
                                                className='text-muted-foreground hidden h-7 rounded-lg px-3 text-xs min-[420px]:inline-flex'>
                                                <LocalizedMessage id='tasks.cancel' />
                                            </Button>
                                        </div>
                                    </div>
                                )}
                                <VisionTextHistoryList
                                    items={visionTextHistory}
                                    getSourceImageSrc={state.getVisionTextSourceSrc}
                                    selectionMode={state.visionTextSelectionEnabled}
                                    selectedIds={state.selectedVisionTextIds}
                                    onSelectItem={state.handleVisionTextSelectItem}
                                    onSelectHistory={(item) => onSelectVisionTextHistory?.(item)}
                                    onOpenViewer={state.handleOpenVisionTextViewer}
                                    onDeleteItem={(item) => onDeleteVisionTextHistoryRequest?.(item)}
                                    onSendToGenerator={(prompt) => onSendVisionTextHistoryToGenerator?.(prompt)}
                                    onSyncItem={onSyncVisionTextHistoryItem}
                                    isSyncing={isSyncing}
                                    showWorkspaceBadges={showWorkspaceBadges}
                                    getWorkspaceLabel={getWorkspaceLabel}
                                />
                            </>
                        ) : (
                            <HistoryImageGrid
                                displayHistory={state.displayHistory}
                                scrollContainerRef={cardContentRef}
                                selectionEnabled={state.selectionEnabled}
                                selectedIds={selectedIds}
                                isSyncing={isSyncing}
                                showWorkspaceBadges={showWorkspaceBadges}
                                getWorkspaceLabel={getWorkspaceLabel}
                                isHistoryItemSynced={state.isHistoryItemSynced}
                                openPromptDialogTimestamp={state.openPromptDialogTimestamp}
                                setOpenPromptDialogTimestamp={state.setOpenPromptDialogTimestamp}
                                openCostDialogTimestamp={state.openCostDialogTimestamp}
                                setOpenCostDialogTimestamp={state.setOpenCostDialogTimestamp}
                                copiedTimestamp={state.copiedTimestamp}
                                canBatchMove={Boolean(onMoveSelectedHistoryItems && onCreateWorkspaceForBatchMove)}
                                canSyncSelected={Boolean(onSyncSelectedHistoryItems)}
                                onOpenBatchMove={() => state.openBatchMoveDialog('image')}
                                onDownloadAllSelected={onDownloadAllSelected}
                                onSyncSelected={state.handleSyncSelectedHistory}
                                onDeleteSelected={onDeleteSelected}
                                onCancelSelection={onCancelSelection}
                                onSelectItem={onSelectItem}
                                onReplaceSelectedItems={onReplaceSelectedItems}
                                onSelectImage={onSelectImage}
                                onOpenPreview={state.handleOpenPreview}
                                onCopyPrompt={state.handleCopy}
                                onDownloadItem={state.handleDownloadItem}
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
                        )}
                    </CardContent>
                </WorkbenchCard>
            </div>
            <HistoryRecentSyncDialog
                action={state.recentSyncAction}
                historyNoun={t('settings.promptToolbar.history')}
                rangeUnit={state.recentRangeUnit}
                rangeAmount={state.recentRangeAmount}
                rangeIsValid={state.recentRangeIsValid}
                onClose={() => state.setRecentSyncAction(null)}
                onRangeUnitChange={state.setRecentRangeUnit}
                onRangeAmountChange={state.setRecentRangeAmount}
                onConfirm={state.handleConfirmRecentSync}
            />
            <ZoomViewer
                src={state.previewImage?.src ?? null}
                open={!!state.previewImage}
                onClose={state.closePreview}
                onSendToEdit={state.previewImage?.canSendToEdit ? state.handlePreviewSendToEdit : undefined}
                images={state.previewImageList}
                currentIndex={state.previewImageListIndex}
                onNavigate={state.navigatePreview}
            />
            <VisionTextHistoryViewer
                item={state.visionTextViewerItem}
                open={!!state.visionTextViewerItem}
                initialSourceImageIndex={state.visionTextViewerSourceIndex}
                getSourceImageSrc={state.getVisionTextSourceSrc}
                onClose={() => state.setVisionTextViewerItem(null)}
                onRestore={(item) => {
                    state.setVisionTextViewerItem(null);
                    onSelectVisionTextHistory?.(item);
                }}
                onSendToGenerator={(prompt) => {
                    state.setVisionTextViewerItem(null);
                    onSendVisionTextHistoryToGenerator?.(prompt);
                }}
                onReplacePrompt={(prompt) => onReplacePromptFromVisionTextHistory?.(prompt)}
                onAppendPrompt={(prompt) => onAppendPromptFromVisionTextHistory?.(prompt)}
            />
            <VideoHistoryDetailsDialog
                item={state.videoDetailsItem}
                open={!!state.videoDetailsItem}
                onOpenChange={(open) => {
                    if (!open) state.setVideoDetailsItem(null);
                }}
                onCopyPrompt={onCopyVideoPrompt}
                onCopyTaskId={onCopyVideoTaskId}
                onRegenerate={onRegenerateVideoHistory}
                onRestore={onRestoreVideoHistoryToWorkbench}
                formatDateTime={formatDateTime}
                t={t}
            />
            {canRenderBatchMoveDialog && onCreateWorkspaceForBatchMove && (
                <HistoryBatchMoveDialog
                    open={state.batchMoveDialogOpen}
                    selectedCount={state.batchMoveSelectedCount}
                    workspaces={workspaces}
                    currentWorkspaceScope={currentWorkspaceScope}
                    onOpenChange={state.setBatchMoveDialogOpen}
                    onCreateWorkspace={onCreateWorkspaceForBatchMove}
                    onConfirmMove={state.handleConfirmBatchMove}
                />
            )}
        </>
    );
}

export const HistoryPanel = React.memo(HistoryPanelImpl);
