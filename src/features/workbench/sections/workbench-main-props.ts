import type { EditingForm } from '@/components/editing-form';
import type { WorkbenchShell } from '@/features/workbench/page/workbench-shell';
import type { useWorkbenchBatchPlan } from '@/features/workbench/hooks/use-workbench-batch-plan';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import type { useWorkbenchHistoryMedia } from '@/features/workbench/hooks/use-workbench-history-media';
import type { WorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import type { useWorkbenchImageHistoryActions } from '@/features/workbench/hooks/use-workbench-image-history-actions';
import type { useWorkbenchInputMedia } from '@/features/workbench/hooks/use-workbench-input-media';
import type { useWorkbenchMultimodalHistoryActions } from '@/features/workbench/hooks/use-workbench-multimodal-history-actions';
import type { useWorkbenchShare } from '@/features/workbench/hooks/use-workbench-share';
import type { useWorkbenchShowcase } from '@/features/workbench/hooks/use-workbench-showcase';
import type { WorkbenchSubmissionState } from '@/features/workbench/hooks/use-workbench-submission';
import type { useWorkbenchSync } from '@/features/workbench/hooks/use-workbench-sync';
import type { useWorkbenchWorkspaceLayout } from '@/features/workbench/hooks/use-workbench-workspace-layout';
import type { useWorkbenchWorkspaces } from '@/features/workbench/hooks/use-workbench-workspaces';
import type { WorkbenchTranslate } from '@/features/workbench/state/workbench-types';
import {
    CONFIGURATION_REQUIRED_MESSAGE_KEY,
    getConfigurationGuidanceTarget,
    getConfigurationGuidanceTargetForMessage
} from '@/lib/configuration-guidance';
import { ALL_CREATIVE_WORKSPACES_ID } from '@/types/creative-workspace';
import type * as React from 'react';

type ShellProps = React.ComponentProps<typeof WorkbenchShell>;

export function buildWorkbenchEditingFormProps(args: {
    config: WorkbenchConfigState;
    inputMedia: ReturnType<typeof useWorkbenchInputMedia>;
    share: ReturnType<typeof useWorkbenchShare>;
    batchPlan: ReturnType<typeof useWorkbenchBatchPlan>;
    submission: WorkbenchSubmissionState;
    batchDisabledByShare: boolean;
}): React.ComponentProps<typeof EditingForm> {
    const { config, inputMedia, share, batchPlan, submission, batchDisabledByShare } = args;
    return {
        onSubmit: submission.handleEditSubmit,
        editModel: config.editModel,
        setEditModel: config.setEditModel,
        providerInstanceId: config.providerInstanceId,
        setProviderInstanceId: config.setProviderInstanceId,
        videoCatalogEntryId: config.videoCatalogEntryId,
        setVideoCatalogEntryId: config.setVideoCatalogEntryId,
        taskMode: config.taskMode,
        setTaskMode: config.setTaskMode,
        visionTextProviderInstanceId: config.visionTextProviderInstanceId,
        setVisionTextProviderInstanceId: config.setVisionTextProviderInstanceId,
        visionTextModelId: config.visionTextModelId,
        setVisionTextModelId: config.setVisionTextModelId,
        visionTextTaskType: config.visionTextTaskType,
        setVisionTextTaskType: config.setVisionTextTaskType,
        visionTextDetail: config.visionTextDetail,
        setVisionTextDetail: config.setVisionTextDetail,
        visionTextResponseFormat: config.visionTextResponseFormat,
        setVisionTextResponseFormat: config.setVisionTextResponseFormat,
        visionTextStreamingEnabled: config.visionTextStreamingEnabled,
        setVisionTextStreamingEnabled: config.setVisionTextStreamingEnabled,
        visionTextStructuredOutputEnabled: config.visionTextStructuredOutputEnabled,
        setVisionTextStructuredOutputEnabled: config.setVisionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens: config.visionTextMaxOutputTokens,
        setVisionTextMaxOutputTokens: config.setVisionTextMaxOutputTokens,
        visionTextSystemPrompt: config.visionTextSystemPrompt,
        setVisionTextSystemPrompt: config.setVisionTextSystemPrompt,
        visionTextApiCompatibility: config.visionTextApiCompatibility,
        setVisionTextApiCompatibility: config.setVisionTextApiCompatibility,
        imageFiles: inputMedia.editImageFiles,
        sourceImagePreviewUrls: inputMedia.editSourceImagePreviewUrls,
        setImageFiles: inputMedia.setEditImageFiles,
        setSourceImagePreviewUrls: inputMedia.setEditSourceImagePreviewUrls,
        maxImages: config.editReferenceImageConstraints.maxImages,
        editN: config.editN,
        setEditN: config.setEditN,
        editSize: config.editSize,
        setEditSize: config.setEditSize,
        scenarioSelectedEditSize: config.scenarioSelectedEditSize,
        setScenarioSelectedEditSize: config.setScenarioSelectedEditSize,
        editCustomWidth: config.editCustomWidth,
        setEditCustomWidth: config.setEditCustomWidth,
        editCustomHeight: config.editCustomHeight,
        setEditCustomHeight: config.setEditCustomHeight,
        editQuality: config.editQuality,
        setEditQuality: config.setEditQuality,
        editComplexity: config.editComplexity,
        setEditComplexity: config.setEditComplexity,
        outputFormat: config.outputFormat,
        setOutputFormat: config.setOutputFormat,
        compression: config.compression,
        setCompression: config.setCompression,
        background: config.background,
        setBackground: config.setBackground,
        moderation: config.moderation,
        setModeration: config.setModeration,
        editBrushSize: config.editBrushSize,
        setEditBrushSize: config.setEditBrushSize,
        editShowMaskEditor: inputMedia.editShowMaskEditor,
        setEditShowMaskEditor: inputMedia.setEditShowMaskEditor,
        editGeneratedMaskFile: inputMedia.editGeneratedMaskFile,
        setEditGeneratedMaskFile: inputMedia.setEditGeneratedMaskFile,
        editIsMaskSaved: inputMedia.editIsMaskSaved,
        setEditIsMaskSaved: inputMedia.setEditIsMaskSaved,
        editOriginalImageSize: inputMedia.editOriginalImageSize,
        setEditOriginalImageSize: inputMedia.setEditOriginalImageSize,
        editDrawnPoints: inputMedia.editDrawnPoints,
        setEditDrawnPoints: inputMedia.setEditDrawnPoints,
        editMaskPreviewUrl: inputMedia.editMaskPreviewUrl,
        setEditMaskPreviewUrl: inputMedia.setEditMaskPreviewUrl,
        enableStreaming: config.enableStreaming,
        setEnableStreaming: config.setEnableStreaming,
        partialImages: config.partialImages,
        setPartialImages: config.setPartialImages,
        promptHistoryLimit: config.appConfig.runtime.promptHistoryLimit,
        customImageModels: config.customImageModels,
        appConfig: config.appConfig,
        clientDirectLinkPriority: config.clientDirectLinkPriority,
        shareApiKey: config.shareApiKey,
        shareApiBaseUrl: config.shareApiBaseUrl,
        shareProviderInstanceId: config.shareProviderInstanceId,
        shareProviderLabel: config.shareProviderLabel,
        promoProfileId: share.promoProfileId,
        batchDisabledByShare,
        onOpenBatchPlanner: batchPlan.handleOpenBatchPlanner,
        onOpenVisionTextSettings: config.handleOpenVisionTextSettings,
        onOpenPromptPolishSettings: config.handleOpenPromptPolishSettings,
        onPromptSettled: share.handlePromptSettled
    };
}

export function buildWorkbenchOutputProps(args: {
    t: WorkbenchTranslate;
    error: string | null;
    onDismissError: () => void;
    config: WorkbenchConfigState;
    inputMedia: ReturnType<typeof useWorkbenchInputMedia>;
    historyState: WorkbenchHistoryState;
    historyMedia: ReturnType<typeof useWorkbenchHistoryMedia>;
    submission: WorkbenchSubmissionState;
    batchPlan: ReturnType<typeof useWorkbenchBatchPlan>;
    showcase: ReturnType<typeof useWorkbenchShowcase>;
    batchDisabledByShare: boolean;
}): Pick<
    ShellProps,
    'errorState' | 'batchOutput' | 'videoOutput' | 'textOutput' | 'imageOutput' | 'taskTracker' | 'showcaseGuide'
> {
    const {
        t,
        error,
        onDismissError,
        config,
        inputMedia,
        historyState,
        historyMedia,
        submission,
        batchPlan,
        showcase,
        batchDisabledByShare
    } = args;

    const guidanceTarget = getConfigurationGuidanceTargetForMessage(error, submission.errorGuidanceFallbackKind, {
        source: 'api-error'
    });
    const displayedMessage = guidanceTarget ? t(CONFIGURATION_REQUIRED_MESSAGE_KEY) : error;

    return {
        errorState: {
            error,
            displayedMessage,
            guidanceTarget,
            onConfigureGuidance: config.openConfigurationGuidanceTarget,
            onDismiss: onDismissError
        },
        batchOutput: {
            plan: batchPlan.batchPreviewPlan,
            isLoading: batchPlan.isBatchPlanning,
            error: batchPlan.batchOutputError,
            onPlanChange: batchPlan.handleBatchPlanChange,
            onRegenerate: batchPlan.handleRegenerateBatchPlan,
            onConfirm: batchPlan.handleConfirmBatchPlan,
            onDismiss: batchPlan.handleDismissBatchPlan,
            onConfigureError: batchPlan.handleOpenBatchSettings,
            confirmDisabled: Boolean(batchPlan.batchPreviewCompatibilityError || batchDisabledByShare),
            canRegenerate: batchPlan.batchPreviewSource === 'ai-plan' && !batchDisabledByShare,
            imageEditRuntime: batchPlan.batchImageEditRuntime
        },
        videoOutput: {
            shouldShow: !historyState.displayedBatch && submission.shouldShowVideoOutput,
            task: submission.displayedVideoTask,
            onCancel: (jobId) => void submission.videoManager.cancel(jobId),
            onDismiss: (jobId) => {
                if (submission.activeVideoTask?.jobId === jobId) {
                    void submission.videoManager.dismiss(jobId);
                    return;
                }
                historyState.setDisplayedVideoHistoryItem(null);
            },
            onConfigureError: config.handleOpenVideoSettings
        },
        textOutput: {
            shouldShow:
                !historyState.displayedBatch &&
                Boolean(historyState.displayedVisionTextHistoryItem || submission.selectedTask?.mode === 'image-to-text'),
            text: submission.outputText,
            structured: submission.outputStructured,
            isLoading: submission.outputIsLoading,
            taskStartedAt: submission.selectedTask?.startedAt,
            sourceLabel: submission.outputSourceLabel,
            createdAt: submission.outputCreatedAt,
            durationMs: submission.outputDurationMs,
            usage: submission.outputUsage,
            isHistoryReplay: Boolean(historyState.displayedVisionTextHistoryItem),
            onSendToGenerator: submission.handleSendTextToGenerator,
            onReplacePrompt: submission.handleReplacePromptFromText,
            onAppendPrompt: submission.handleAppendPromptFromText
        },
        imageOutput: {
            imageBatch: submission.outputBatch,
            viewMode: historyState.displayedBatch
                ? historyState.displayedBatch.length > 1
                    ? 'grid'
                    : 0
                : submission.imageOutputView,
            onViewChange: submission.setImageOutputView,
            altText: 'Generated image output',
            isLoading: submission.outputIsLoading,
            taskStartedAt: submission.selectedTask?.startedAt,
            onSendToEdit: historyMedia.handleSendToEdit,
            currentMode: submission.outputMode === 'edit' ? 'edit' : 'generate',
            baseImagePreviewUrl: inputMedia.editSourceImagePreviewUrls[0] || null,
            streamingPreviewImages: submission.outputStreaming
        },
        taskTracker: {
            tasks: submission.tasks,
            onCancel: submission.handleTaskCancelOrDismiss,
            onRetry: submission.handleTaskRetry,
            onRetryAllFailed: submission.handleRetryAllFailedTasks,
            onClearFailed: submission.handleClearFailedTasks,
            onConfigureError: config.openConfigurationGuidanceTarget,
            onSelectTask: (id) => {
                submission.setSelectedTaskId(id);
                historyState.setDisplayedBatch(null);
                historyState.setDisplayedVisionTextHistoryItem(null);
            },
            selectedTaskId: submission.selectedTaskId || undefined,
            maxConcurrent: config.appConfig.runtime.maxConcurrentTasks || 3
        },
        showcaseGuide: {
            open: showcase.showcaseGuideOpen,
            topic: showcase.showcaseGuideTopic,
            showcaseCase: showcase.showcaseGuideCase,
            currentPrompt: showcase.showcaseGuideCurrentPrompt,
            currentSourceImageCount: inputMedia.editImageFiles.length,
            compatibility: showcase.showcaseModelCompatibility,
            modelLabel: config.editModelDefinition.label,
            recommendedModelLabels: showcase.showcaseRecommendedModels,
            history: historyState.history,
            getHistoryImageSrc: config.getImageSrc,
            onLoadHistoryImage: showcase.loadShowcaseHistoryImage,
            onOpenChange: showcase.handleShowcaseGuideOpenChange,
            onOpenModelSettings: () => {
                showcase.handleShowcaseGuideOpenChange(false);
                config.openConfigurationGuidanceTarget(
                    getConfigurationGuidanceTarget('image', {
                        intent: 'select-task-model',
                        taskCapability:
                            showcase.showcaseGuideCase?.recipe.taskMode === 'image-edit'
                                ? 'image.edit'
                                : 'image.generate'
                    })
                );
            },
            onConfirm: showcase.handleApplyShowcaseGuide
        }
    };
}

export function buildWorkbenchWorkspaceAndHistoryProps(args: {
    config: WorkbenchConfigState;
    inputMedia: ReturnType<typeof useWorkbenchInputMedia>;
    layout: ReturnType<typeof useWorkbenchWorkspaceLayout>;
    historyState: WorkbenchHistoryState;
    historyMedia: ReturnType<typeof useWorkbenchHistoryMedia>;
    imageHistoryActions: ReturnType<typeof useWorkbenchImageHistoryActions>;
    multimodalHistoryActions: ReturnType<typeof useWorkbenchMultimodalHistoryActions>;
    workspaces: ReturnType<typeof useWorkbenchWorkspaces>;
    submission: WorkbenchSubmissionState;
    sync: ReturnType<typeof useWorkbenchSync>;
}): Pick<ShellProps, 'workspace' | 'historyPanel'> {
    const {
        config,
        inputMedia,
        layout,
        historyState,
        historyMedia,
        imageHistoryActions,
        multimodalHistoryActions,
        workspaces,
        submission,
        sync
    } = args;

    return {
        workspace: {
            left: {
                tab: layout.leftWorkspacePanelTab,
                active: layout.leftWorkspacePanelActive,
                collapsed: layout.leftWorkspacePanelCollapsed,
                widthPx: layout.leftWorkspacePanelWidth
            },
            right: {
                tab: layout.rightWorkspacePanelTab,
                active: layout.rightWorkspacePanelActive,
                collapsed: layout.rightWorkspacePanelCollapsed,
                widthPx: layout.rightWorkspacePanelWidth
            },
            currentSourceFiles: inputMedia.editImageFiles,
            creativeWorkspacesPanelProps: workspaces.creativeWorkspacesPanelProps,
            featureMenuRightBoundary: layout.workspaceFeatureMenuRightBoundary,
            onPanelTabChange: layout.handleWorkspacePanelTabChange,
            onPanelClose: layout.handleWorkspacePanelClose,
            onPanelCollapseChange: layout.handleWorkspacePanelCollapseChange,
            onPanelWidthChange: layout.handleWorkspacePanelWidthChange,
            onPanelResizeEnd: layout.handleWorkspacePanelResizeEnd,
            onPanelReset: layout.handleWorkspacePanelReset,
            onUseAssetLibraryFiles: layout.handleUseAssetLibraryFiles,
            onOpenAssetLibrarySurface: layout.handleOpenAssetLibrarySurface
        },
        historyPanel: {
            history: historyState.scopedImageHistory,
            visionTextHistory: historyState.scopedVisionTextHistory,
            videoHistory: historyState.scopedVideoHistory,
            showWorkspaceBadges: historyState.historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID,
            getWorkspaceLabel: historyState.getHistoryWorkspaceLabel,
            activeHistoryTab: historyState.activeHistoryTab,
            onHistoryTabChange: historyState.setActiveHistoryTab,
            exampleHistory: historyState.showExampleHistory ? historyState.visibleExampleHistory : undefined,
            onSelectImage: imageHistoryActions.handleHistorySelect,
            onSelectVisionTextHistory: (item) => void multimodalHistoryActions.handleVisionTextHistorySelect(item),
            onSelectVideoHistory: multimodalHistoryActions.handleVideoHistorySelect,
            onDeleteVisionTextHistoryRequest: multimodalHistoryActions.handleDeleteVisionTextHistoryRequest,
            onDeleteSelectedVisionTextHistory: multimodalHistoryActions.handleDeleteSelectedVisionTextHistory,
            onMoveSelectedVisionTextHistory: workspaces.handleMoveSelectedVisionTextHistoryToWorkspace,
            onClearVisionTextHistory: multimodalHistoryActions.handleClearVisionTextHistory,
            onDeleteVideoHistoryRequest: multimodalHistoryActions.handleDeleteVideoHistoryRequest,
            onDeleteSelectedVideoHistory: multimodalHistoryActions.handleDeleteSelectedVideoHistory,
            onMoveSelectedVideoHistory: workspaces.handleMoveSelectedVideoHistoryToWorkspace,
            onClearVideoHistory: multimodalHistoryActions.handleClearVideoHistory,
            onCopyVideoPrompt: multimodalHistoryActions.handleCopyVideoPrompt,
            onCopyVideoTaskId: multimodalHistoryActions.handleCopyVideoTaskId,
            onRegenerateVideoHistory: multimodalHistoryActions.handleRegenerateVideoHistory,
            onRestoreVideoHistoryToWorkbench: multimodalHistoryActions.restoreVideoHistoryToWorkbench,
            onSendVisionTextHistoryToGenerator: submission.handleSendTextToGenerator,
            onReplacePromptFromVisionTextHistory: submission.handleReplacePromptFromText,
            onAppendPromptFromVisionTextHistory: submission.handleAppendPromptFromText,
            onClearHistory: imageHistoryActions.handleOpenClearHistoryDialog,
            getImageSrc: config.getImageSrc,
            getVisionTextSourceImageSrc: historyState.getVisionTextSourceImageSrc,
            onSendToEdit: historyMedia.handleSendToEdit,
            onDeleteExampleItem: historyState.handleDeleteExampleHistoryItem,
            onDeleteItemRequest: imageHistoryActions.handleRequestDeleteItem,
            itemPendingDeleteConfirmation: imageHistoryActions.itemToDeleteConfirm,
            onConfirmDeletion: imageHistoryActions.handleConfirmDeletion,
            onCancelDeletion: imageHistoryActions.handleCancelDeletion,
            deletePreferenceDialogValue: imageHistoryActions.dialogCheckboxStateSkipConfirm,
            onDeletePreferenceDialogChange: imageHistoryActions.setDialogCheckboxStateSkipConfirm,
            showRemoteDeleteOption: sync.showRemoteDeleteOption,
            deleteRemoteDialogValue: imageHistoryActions.deleteRemoteWithLocal,
            onDeleteRemoteDialogChange: imageHistoryActions.setDeleteRemoteWithLocal,
            selectionMode: historyState.selectionMode,
            selectedIds: historyState.selectedIds,
            onSelectItem: historyState.handleSelectItem,
            onSelectAll: historyState.handleSelectAll,
            onReplaceSelectedItems: historyState.handleReplaceSelectedItems,
            onToggleSelectionMode: historyState.handleToggleSelectionMode,
            onDownloadSingle: historyMedia.handleDownloadSingle,
            onDownloadAllSelected: historyMedia.handleDownloadAllSelected,
            workspaces: historyState.creativeWorkspaces.workspaces,
            currentWorkspaceScope: historyState.historyWorkspaceScope,
            onCreateWorkspaceForBatchMove: workspaces.handleCreateCreativeWorkspaceForBatchMove,
            onMoveSelectedHistoryItems: workspaces.handleMoveSelectedImageHistoryToWorkspace,
            onDeleteSelected: imageHistoryActions.handleDeleteSelected,
            onCancelSelection: historyState.handleCancelSelection,
            onSyncUploadMetadata: sync.showCloudSyncFeatures ? sync.handleSyncUploadMetadata : undefined,
            onSyncUploadFull: sync.showCloudSyncFeatures ? sync.handleSyncFullHistoryUpload : undefined,
            onSyncRestoreMetadata: sync.showCloudSyncFeatures ? sync.handleSyncRestoreMetadata : undefined,
            onSyncRestoreImages: sync.showCloudSyncFeatures ? sync.handleRestoreFullHistory : undefined,
            onSyncHistoryItem: sync.showCloudSyncFeatures ? sync.handleSyncHistoryItem : undefined,
            onSyncSelectedHistoryItems: sync.showCloudSyncFeatures ? sync.handleSyncSelectedHistoryItems : undefined,
            onSyncVisionTextHistoryItem: sync.showCloudSyncFeatures ? sync.handleSyncVisionTextHistoryItem : undefined,
            onSyncSelectedVisionTextHistory: sync.showCloudSyncFeatures
                ? sync.handleSyncSelectedVisionTextHistory
                : undefined,
            onSyncVisionTextHistoryFull: undefined,
            onRestoreVisionTextHistory: undefined,
            syncAutoSyncEnabled: Boolean(sync.syncConfig?.autoSync.enabled),
            onSyncAutoSyncChange: sync.showCloudSyncFeatures ? sync.handleSyncAutoSyncChange : undefined,
            isSyncing: sync.isSyncing,
            syncStatus: sync.syncStatus
        }
    };
}
