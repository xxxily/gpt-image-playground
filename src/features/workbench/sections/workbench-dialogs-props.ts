import type { WorkbenchDialogs } from '@/features/workbench/workbench-dialogs';
import type { useWorkbenchBatchPlan } from '@/features/workbench/hooks/use-workbench-batch-plan';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import type { useWorkbenchImageHistoryActions } from '@/features/workbench/hooks/use-workbench-image-history-actions';
import type { useWorkbenchInputMedia } from '@/features/workbench/hooks/use-workbench-input-media';
import type { useWorkbenchMultimodalHistoryActions } from '@/features/workbench/hooks/use-workbench-multimodal-history-actions';
import type { useWorkbenchShare } from '@/features/workbench/hooks/use-workbench-share';
import type { useWorkbenchSync } from '@/features/workbench/hooks/use-workbench-sync';
import type { useWorkbenchWorkspaceLayout } from '@/features/workbench/hooks/use-workbench-workspace-layout';
import type { useWorkbenchWorkspaces } from '@/features/workbench/hooks/use-workbench-workspaces';
import {
    effectiveStorageModeClient,
    type WorkbenchTranslate
} from '@/features/workbench/state/workbench-types';
import type * as React from 'react';

export type BuildWorkbenchDialogsPropsParams = {
    t: WorkbenchTranslate;
    config: WorkbenchConfigState;
    inputMedia: ReturnType<typeof useWorkbenchInputMedia>;
    layout: ReturnType<typeof useWorkbenchWorkspaceLayout>;
    share: ReturnType<typeof useWorkbenchShare>;
    batchPlan: ReturnType<typeof useWorkbenchBatchPlan>;
    sync: ReturnType<typeof useWorkbenchSync>;
    imageHistoryActions: ReturnType<typeof useWorkbenchImageHistoryActions>;
    multimodalHistoryActions: ReturnType<typeof useWorkbenchMultimodalHistoryActions>;
    workspaces: ReturnType<typeof useWorkbenchWorkspaces>;
};

export function buildWorkbenchDialogsProps({
    t,
    config,
    inputMedia,
    layout,
    share,
    batchPlan,
    sync,
    imageHistoryActions,
    multimodalHistoryActions,
    workspaces
}: BuildWorkbenchDialogsPropsParams): React.ComponentProps<typeof WorkbenchDialogs> {
    return {
        legacyBackup: {
            open: config.hasLegacyConfigBackup && !config.legacyBackupDialogDismissed,
            title: t('settings.legacyBackup.title'),
            description: t('settings.legacyBackup.description'),
            exportLabel: t('settings.legacyBackup.exportButton'),
            clearLabel: t('settings.legacyBackup.clearButton'),
            dismissLabel: t('settings.legacyBackup.dismissButton'),
            onExport: config.handleExportLegacyConfigBackup,
            onClear: config.handleClearLegacyConfigBackup,
            onDismiss: () => config.setLegacyBackupDialogDismissed(true)
        },
        secureShare: {
            open: Boolean(share.secureSharePayload) && !share.secureShareDismissed && !share.isAutoUnlockingSecureShare,
            isUnlocking: share.isUnlockingSecureShare,
            errorMessage: share.secureShareError,
            onUnlock: share.handleSecureShareUnlock,
            shareId: share.secureSharePayload ?? undefined,
            setDismissed: share.setSecureShareDismissed,
            setErrorMessage: share.setSecureShareError
        },
        sharedConfigChoice: share.pendingSharedConfigChoice,
        onUseSharedConfigTemporarily: share.handleUseSharedConfigTemporarily,
        onSaveSharedConfigLocally: share.handleSaveSharedConfigLocally,
        onIgnoreSharedConfig: share.handleIgnoreSharedConfig,
        sharedSyncConfigChoice: share.pendingSharedSyncConfigChoice,
        onSaveSharedSyncConfigOnly: share.handleSaveSharedSyncConfigOnly,
        onSaveSharedSyncConfigAndRestore: share.handleSaveSharedSyncConfigAndRestore,
        onIgnoreSharedSyncConfig: share.handleIgnoreSharedSyncConfig,
        batchPlanning: {
            open: batchPlan.isBatchPlannerOpen,
            onOpenChange: batchPlan.setIsBatchPlannerOpen,
            currentPrompt: batchPlan.batchPlannerPrompt,
            currentSourceImageCount: inputMedia.editImageFiles.length,
            currentSourceImageNames: batchPlan.currentBatchSourceImageNames,
            isPlanning: batchPlan.isBatchPlanning,
            onPlan: batchPlan.handlePlanBatch,
            onLocalPlan: batchPlan.handleLocalBatchPlan,
            onRecoverPrompt: batchPlan.handleRecoverBatchPrompt,
            batchFeature: config.batchFeatureConfig,
            hasBatchPlanningModel: config.hasBatchPlanningModel,
            onOpenBatchSettings: batchPlan.handleOpenBatchSettings
        },
        assetLibrary: {
            open: layout.assetLibraryOpen,
            onOpenChange: layout.setAssetLibraryOpen,
            initialTab: layout.assetLibraryInitialTab,
            currentSourceFiles: inputMedia.editImageFiles,
            onUseAssetFiles: layout.handleUseAssetLibraryFiles
        },
        creativeWorkspaces: {
            open: layout.creativeWorkspacesOpen,
            onOpenChange: layout.setCreativeWorkspacesOpen,
            ...workspaces.creativeWorkspacesPanelProps
        },
        featureMenu: {
            onOpenAssetLibrary: layout.handleOpenAssetLibrarySurface,
            onOpenCreativeWorkspaces: layout.handleOpenCreativeWorkspacesSurface,
            rightBoundaryPx: layout.workspaceFeatureMenuRightBoundary
        },
        syncConfirmation: {
            pending: sync.pendingImageSyncConfirmation,
            onPendingChange: sync.setPendingImageSyncConfirmation,
            onConfirm: sync.handleConfirmImageSync
        },
        largeBatchConfirmation: {
            count: batchPlan.pendingLargeBatchConfirmCount,
            title: t('batch.largeConfirm.title'),
            description: t('batch.largeConfirm.description', {
                count: batchPlan.pendingLargeBatchConfirmCount,
                threshold: config.batchFeatureConfig.confirmLargeBatchThreshold
            }),
            cancelLabel: t('batch.largeConfirm.cancel'),
            confirmLabel: t('batch.largeConfirm.confirm'),
            onCancel: () => batchPlan.setPendingLargeBatchConfirmCount(0),
            onConfirm: batchPlan.submitBatchPlanPreview
        },
        batchDelete: {
            pendingBatchDelete: imageHistoryActions.pendingBatchDelete,
            onPendingBatchDeleteChange: imageHistoryActions.setPendingBatchDelete,
            batchDeleteRemoteWithLocal: imageHistoryActions.batchDeleteRemoteWithLocal,
            onBatchDeleteRemoteWithLocalChange: imageHistoryActions.setBatchDeleteRemoteWithLocal,
            showRemoteDeleteOption: sync.showRemoteDeleteOption,
            onConfirmBatchDelete: imageHistoryActions.confirmBatchDelete,
            visionTextItemToDeleteConfirm: multimodalHistoryActions.visionTextItemToDeleteConfirm,
            dialogCheckboxStateSkipConfirm: imageHistoryActions.dialogCheckboxStateSkipConfirm,
            onDialogCheckboxStateSkipConfirmChange: imageHistoryActions.setDialogCheckboxStateSkipConfirm,
            onCancelVisionTextDeletion: multimodalHistoryActions.handleCancelVisionTextDeletion,
            onConfirmVisionTextDeletion: multimodalHistoryActions.handleConfirmVisionTextDeletion,
            pendingVisionTextBatchDeleteIds: multimodalHistoryActions.pendingVisionTextBatchDeleteIds,
            onPendingVisionTextBatchDeleteIdsChange: multimodalHistoryActions.setPendingVisionTextBatchDeleteIds,
            onConfirmVisionTextBatchDelete: multimodalHistoryActions.confirmVisionTextBatchDelete
        },
        clearHistory: {
            open: imageHistoryActions.isClearHistoryDialogOpen,
            onOpenChange: (open) => {
                imageHistoryActions.setIsClearHistoryDialogOpen(open);
                if (!open) imageHistoryActions.setClearHistoryRemoteWithLocal(false);
            },
            onConfirm: imageHistoryActions.handleConfirmClearHistory,
            isIndexedDBMode: effectiveStorageModeClient === 'indexeddb',
            showRemoteDeleteOption: sync.showRemoteDeleteOption,
            deleteRemoteValue: imageHistoryActions.clearHistoryRemoteWithLocal,
            onDeleteRemoteChange: imageHistoryActions.setClearHistoryRemoteWithLocal
        },
        clearVisionTextHistory: {
            open: multimodalHistoryActions.isClearVisionTextHistoryDialogOpen,
            onOpenChange: multimodalHistoryActions.setIsClearVisionTextHistoryDialogOpen,
            onConfirm: multimodalHistoryActions.handleConfirmClearVisionTextHistory,
            isIndexedDBMode: false,
            title: t('workbench.dialogs.clearVisionTextHistory.title'),
            description: t('workbench.dialogs.clearVisionTextHistory.description'),
            confirmLabel: t('workbench.dialogs.clearVisionTextHistory.confirm')
        }
    };
}
