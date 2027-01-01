'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormData } from '@/components/editing-form';
import { useWorkbenchBatchPlan } from '@/features/workbench/hooks/use-workbench-batch-plan';
import { useWorkbenchConfig } from '@/features/workbench/hooks/use-workbench-config';
import { useWorkbenchHistoryMedia } from '@/features/workbench/hooks/use-workbench-history-media';
import { useWorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import { useWorkbenchImageHistoryActions } from '@/features/workbench/hooks/use-workbench-image-history-actions';
import { useWorkbenchInputMedia } from '@/features/workbench/hooks/use-workbench-input-media';
import { useWorkbenchMultimodalHistoryActions } from '@/features/workbench/hooks/use-workbench-multimodal-history-actions';
import { useWorkbenchShare } from '@/features/workbench/hooks/use-workbench-share';
import { useWorkbenchShowcase } from '@/features/workbench/hooks/use-workbench-showcase';
import { useWorkbenchSubmission } from '@/features/workbench/hooks/use-workbench-submission';
import { useWorkbenchSync } from '@/features/workbench/hooks/use-workbench-sync';
import { useWorkbenchWorkspaceLayout } from '@/features/workbench/hooks/use-workbench-workspace-layout';
import { useWorkbenchWorkspaces } from '@/features/workbench/hooks/use-workbench-workspaces';
import { WorkbenchView } from '@/features/workbench/sections/workbench-view';
import type { ShareTextApplyResult, ShowcaseAttributionState } from '@/features/workbench/state/workbench-types';
import type { SharedSyncRestoreOptions } from '@/lib/sync';
import type { HistoryMetadata } from '@/types/history';
import { useRouter } from 'next/navigation';
import * as React from 'react';

export default function HomePage() {
    const router = useRouter();
    const { t } = useAppLanguage();

    // Cross-domain coordination refs (updated in effects, never read during render).
    const latestTaskErrorKeyRef = React.useRef<string | null>(null);
    const applyShareUrlTextRef = React.useRef<(text: string) => ShareTextApplyResult>(() => ({ recognized: false }));
    const deleteRemoteHistoryImagesRef = React.useRef<
        (filenames: string[], nextHistory: HistoryMetadata[]) => Promise<boolean>
    >(async () => false);
    const runSharedSyncRestoreRef = React.useRef<((restoreOptions: SharedSyncRestoreOptions) => void) | null>(null);
    const handleEditSubmitRef = React.useRef<(formData: EditingFormData) => void>(() => {});

    // Shared workbench UI error & top-level cross-hook flags.
    const [manualErrorState, setManualErrorState] = React.useState<{
        manualError: string | null;
        capturedTaskErrorKey: string | null;
    }>({ manualError: null, capturedTaskErrorKey: null });
    const [isBatchPlannerOpen, setIsBatchPlannerOpen] = React.useState(false);
    const [batchDisabledByShare, setBatchDisabledByShare] = React.useState(false);
    const [showcaseAttribution, setShowcaseAttribution] = React.useState<ShowcaseAttributionState | null>(null);

    const setError = React.useCallback((nextError: string | null) => {
        setManualErrorState({
            manualError: nextError,
            capturedTaskErrorKey: latestTaskErrorKeyRef.current
        });
    }, []);

    // 1. Runtime configuration, form preferences, keyring hydration & Clean-Break legacy backup.
    const config = useWorkbenchConfig();

    // 2. Prompt editing, source images, mask editor, global drag/drop & clipboard paste.
    const inputMedia = useWorkbenchInputMedia({
        desktopProxyConfig: config.desktopProxyConfig,
        editReferenceImageConstraints: config.editReferenceImageConstraints,
        getImageReferenceNotice: config.getImageReferenceNotice,
        isBatchPlannerOpen,
        applyShareUrlTextRef
    });

    // 3. Split-pane workspace layout & asset/workspace drawers.
    const layout = useWorkbenchWorkspaceLayout({
        addImageFilesToEdit: inputMedia.addImageFilesToEdit,
        scrollToEditForm: inputMedia.scrollToEditForm
    });

    // 4. Persisted history stores, workspace scoping & selection state.
    const historyState = useWorkbenchHistoryState({
        getHistoryImagePath: config.getHistoryImagePath,
        onError: setError
    });

    // 5. Image/vision-text/video task queues, recovery, output model & submission.
    const submission = useWorkbenchSubmission({
        config,
        historyState,
        showcaseAttribution,
        setWorkbenchPrompt: inputMedia.setWorkbenchPrompt,
        appendWorkbenchPrompt: inputMedia.appendWorkbenchPrompt,
        scrollToEditForm: inputMedia.scrollToEditForm,
        announceGenerationStatus: inputMedia.announceGenerationStatus,
        scrollToImageOutputOnMobile: inputMedia.scrollToImageOutputOnMobile,
        setError,
        latestTaskErrorKeyRef
    });

    React.useEffect(() => {
        handleEditSubmitRef.current = submission.handleEditSubmit;
    }, [submission.handleEditSubmit]);

    const clearDisplayedOutputs = React.useCallback(() => {
        historyState.setDisplayedBatch(null);
        historyState.setDisplayedVisionTextHistoryItem(null);
    }, [historyState]);

    const clearDisplayedSelection = React.useCallback(() => {
        historyState.setDisplayedBatch(null);
        submission.setSelectedTaskId(null);
    }, [historyState, submission]);

    // 6. Batch prompt planning, overrides & batch submission.
    const batchPlan = useWorkbenchBatchPlan({
        config,
        editingFormRef: inputMedia.editingFormRef,
        editImageFiles: inputMedia.editImageFiles,
        getWorkbenchPrompt: inputMedia.getWorkbenchPrompt,
        setWorkbenchPrompt: inputMedia.setWorkbenchPrompt,
        scrollToEditForm: inputMedia.scrollToEditForm,
        announceGenerationStatus: inputMedia.announceGenerationStatus,
        scrollToImageOutputOnMobile: inputMedia.scrollToImageOutputOnMobile,
        buildSubmitParams: submission.buildSubmitParams,
        submitTasks: submission.submitTasks,
        setSelectedTaskId: submission.setSelectedTaskId,
        clearDisplayedOutputs,
        isBatchPlannerOpen,
        setIsBatchPlannerOpen,
        batchDisabledByShare
    });

    // 7. Share URL parsing, secure share unlock & shared config choices.
    const share = useWorkbenchShare({
        config,
        setSettledEditPrompt: inputMedia.setSettledEditPrompt,
        setWorkbenchPrompt: inputMedia.setWorkbenchPrompt,
        handleEditSubmitRef,
        applyShareUrlTextRef,
        runSharedSyncRestoreRef,
        setBatchDisabledByShare
    });

    // 8. Showcase deep-link guide, recipe compatibility & attribution.
    const showcase = useWorkbenchShowcase({
        config,
        editImageFiles: inputMedia.editImageFiles,
        setEditImageFiles: inputMedia.setEditImageFiles,
        setEditSourceImagePreviewUrls: inputMedia.setEditSourceImagePreviewUrls,
        settledEditPrompt: inputMedia.settledEditPrompt,
        getWorkbenchPrompt: inputMedia.getWorkbenchPrompt,
        setWorkbenchPrompt: inputMedia.setWorkbenchPrompt,
        scrollToEditForm: inputMedia.scrollToEditForm,
        showcaseAttribution,
        setShowcaseAttribution
    });

    // 9. History image downloads & send-to-edit.
    const historyMedia = useWorkbenchHistoryMedia({
        history: historyState.history,
        selectedIds: historyState.selectedIds,
        editImageFiles: inputMedia.editImageFiles,
        desktopStoragePath: config.appConfig.runtime.desktopStoragePath,
        desktopProxyConfig: config.desktopProxyConfig,
        setEditImageFiles: inputMedia.setEditImageFiles,
        setEditSourceImagePreviewUrls: inputMedia.setEditSourceImagePreviewUrls,
        setTaskMode: config.setTaskMode,
        onError: setError
    });

    // 10. Image, vision-text & video history selection, deletion & clear flows.
    const imageHistoryActions = useWorkbenchImageHistoryActions({
        config,
        historyState,
        setImageOutputView: submission.setImageOutputView,
        onError: setError,
        deleteRemoteHistoryImagesRef
    });

    const multimodalHistoryActions = useWorkbenchMultimodalHistoryActions({
        config,
        historyState,
        skipDeleteConfirmation: imageHistoryActions.skipDeleteConfirmation,
        dialogCheckboxStateSkipConfirm: imageHistoryActions.dialogCheckboxStateSkipConfirm,
        setDialogCheckboxStateSkipConfirm: imageHistoryActions.setDialogCheckboxStateSkipConfirm,
        setSelectedTaskId: submission.setSelectedTaskId,
        setWorkbenchPrompt: inputMedia.setWorkbenchPrompt,
        setEditImageFiles: inputMedia.setEditImageFiles,
        setEditSourceImagePreviewUrls: inputMedia.setEditSourceImagePreviewUrls,
        setTaskMode: config.setTaskMode,
        scrollToEditForm: inputMedia.scrollToEditForm,
        onError: setError
    });

    // 11. Creative workspace CRUD, batch history moves & deletion plans.
    const workspaces = useWorkbenchWorkspaces({
        historyState,
        desktopStoragePath: config.appConfig.runtime.desktopStoragePath,
        runningWorkspaceIds: submission.runningWorkspaceIds
    });

    // 12. Cloud S3 snapshot sync, auto-sync & restore flows.
    const sync = useWorkbenchSync({
        isInitialLoad: historyState.isInitialLoad,
        history: historyState.history,
        visionTextHistory: historyState.visionTextHistory,
        hasActiveImageTasks: submission.hasActiveImageTasks,
        skipNextHistoryAutoSyncRef: historyState.skipNextHistoryAutoSyncRef,
        historyAutoSyncBaselineRef: historyState.historyAutoSyncBaselineRef,
        flushImageHistoryForSync: historyState.flushImageHistoryForSync,
        flushVisionTextHistoryForSync: historyState.flushVisionTextHistoryForSync,
        refreshImageHistoryFromStorage: historyState.refreshImageHistoryFromStorage,
        refreshVisionTextHistoryFromStorage: historyState.refreshVisionTextHistoryFromStorage,
        refreshStoredAppConfig: config.refreshStoredAppConfig,
        clearDisplayedSelection,
        deleteRemoteHistoryImagesRef,
        runSharedSyncRestoreRef,
        onError: setError
    });

    // Derived effective error: surfaces any newly failed task error without set-state-in-effect.
    const effectiveError =
        submission.latestTaskErrorKey && submission.latestTaskErrorKey !== manualErrorState.capturedTaskErrorKey
            ? submission.latestTaskErrorMessage
            : manualErrorState.manualError;

    const handleDismissError = React.useCallback(() => setError(null), [setError]);

    const handleOpenShowcaseAttribution = React.useCallback(
        (topicSlug: string, caseSlug: string) => {
            router.push(`/topics?topic=${encodeURIComponent(topicSlug)}&case=${encodeURIComponent(caseSlug)}`);
        },
        [router]
    );

    const handleClearShowcaseAttribution = React.useCallback(() => {
        setShowcaseAttribution(null);
    }, []);

    return (
        <WorkbenchView
            t={t}
            error={effectiveError}
            onDismissError={handleDismissError}
            onOpenShowcaseAttribution={handleOpenShowcaseAttribution}
            onClearShowcaseAttribution={handleClearShowcaseAttribution}
            batchDisabledByShare={batchDisabledByShare}
            config={config}
            inputMedia={inputMedia}
            layout={layout}
            historyState={historyState}
            historyMedia={historyMedia}
            imageHistoryActions={imageHistoryActions}
            multimodalHistoryActions={multimodalHistoryActions}
            workspaces={workspaces}
            submission={submission}
            batchPlan={batchPlan}
            share={share}
            showcase={showcase}
            sync={sync}
        />
    );
}
