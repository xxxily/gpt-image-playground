'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormData, EditingFormHandle } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import type { WorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import { useWorkbenchTaskRecovery } from '@/features/workbench/hooks/use-workbench-task-recovery';
import {
    buildDisplayedVideoTaskFromHistory,
    buildWorkbenchSubmitParams,
    deriveWorkbenchOutputModel
} from '@/features/workbench/state/submission-builders';
import type { ShowcaseAttributionState } from '@/features/workbench/state/workbench-types';
import { fileToUint8Array, getFileMimeType } from '@/features/workbench/utils/image-files';
import {
    buildVideoGenerationParametersFromDefaults,
    buildVideoSourceRole,
    pickVideoDefaultCatalogEntry
} from '@/features/workbench/utils/video-defaults';
import { collectRunningWorkspaceIds } from '@/features/workbench/workspace/workspace-history-stats';
import { useTaskManager, type SubmitParams } from '@/hooks/useTaskManager';
import { useVideoTaskManager, type VideoConnectionMode, type VideoTaskSubmitInput } from '@/hooks/useVideoTaskManager';
import { loadConfig, mergeConfigPatch } from '@/lib/config';
import {
    CONFIGURATION_REQUIRED_ACTION_KEY,
    CONFIGURATION_REQUIRED_MESSAGE_KEY,
    getConfigurationGuidanceTargetForMessage,
    isConfigurationRequiredMessage,
    type ConfigurationGuidanceKind
} from '@/lib/configuration-guidance';
import { persistHistorySourceImages } from '@/lib/history-assets';
import { findModelCatalogEntry, resolveDefaultModelCatalogEntry } from '@/lib/provider-model-catalog';
import type { VideoSourceAssetRef } from '@/lib/video-types';
import * as React from 'react';

type UseWorkbenchSubmissionParams = {
    config: WorkbenchConfigState;
    historyState: WorkbenchHistoryState;
    showcaseAttribution: ShowcaseAttributionState | null;
    setWorkbenchPrompt: (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => void;
    appendWorkbenchPrompt: (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => void;
    scrollToEditForm: () => void;
    announceGenerationStatus: (message: string) => void;
    scrollToImageOutputOnMobile: () => void;
    setError: (message: string | null) => void;
    latestTaskErrorKeyRef: React.RefObject<string | null>;
};

export function useWorkbenchSubmission({
    config,
    historyState,
    showcaseAttribution,
    setWorkbenchPrompt,
    appendWorkbenchPrompt,
    scrollToEditForm,
    announceGenerationStatus,
    scrollToImageOutputOnMobile,
    setError,
    latestTaskErrorKeyRef
}: UseWorkbenchSubmissionParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const {
        appConfig,
        accountWorkbenchProvider,
        clientDirectLinkPriority,
        urlConfigOverridesRef,
        enableStreaming,
        partialImages,
        taskMode,
        setTaskMode,
        getImageReferenceNotice,
        openConfigurationGuidanceTarget,
        showConfigurationRequiredNotice
    } = config;

    const {
        isInitialLoad,
        displayedBatch,
        setDisplayedBatch,
        displayedVisionTextHistoryItem,
        setDisplayedVisionTextHistoryItem,
        displayedVideoHistoryItem,
        currentWorkspaceTaskScope,
        handleImageHistoryEntry,
        handleVisionTextHistoryEntry,
        handleVideoHistoryEntry
    } = historyState;

    const [selectedTaskId, setSelectedTaskId] = React.useState<string | null>(null);
    const [imageOutputViewState, setImageOutputViewState] = React.useState<{
        key: string | null;
        view: 'grid' | number;
    }>({ key: null, view: 'grid' });

    const { tasks, submitTask, submitTasks, cancelTask, retryTask, clearCompleted } = useTaskManager(
        appConfig.runtime.maxConcurrentTasks || 3,
        handleImageHistoryEntry,
        appConfig.visionText.historyEnabled ? handleVisionTextHistoryEntry : undefined
    );

    const videoManager = useVideoTaskManager({
        connectionMode: appConfig.runtime.connectionMode === 'direct' ? 'direct' : 'proxy',
        pollingBaseIntervalMs: appConfig.video.taskDefaults.pollingIntervalSeconds * 1000,
        pollingMaxIntervalMs: appConfig.video.taskDefaults.pollingMaxIntervalSeconds * 1000,
        pollingTimeoutMs: appConfig.video.taskDefaults.pollingTimeoutMinutes * 60 * 1000,
        onHistoryEntry: appConfig.video.taskDefaults.saveHistoryEnabled ? handleVideoHistoryEntry : undefined,
        onNotice: (message) => addNotice(message, 'warning'),
        autoDownload: appConfig.video.taskDefaults.autoDownloadEnabled
    });

    useWorkbenchTaskRecovery({
        appConfig,
        isInitialLoad,
        tasks,
        videoTasks: videoManager.tasks,
        submitTasks,
        setSelectedTaskId
    });

    const activeVideoTask = videoManager.tasks[0] ?? null;
    const displayedVideoTask = React.useMemo(() => {
        if (activeVideoTask) return activeVideoTask;
        return displayedVideoHistoryItem ? buildDisplayedVideoTaskFromHistory(displayedVideoHistoryItem) : null;
    }, [activeVideoTask, displayedVideoHistoryItem]);

    const isVideoTaskMode = taskMode === 'text-to-video' || taskMode === 'image-to-video';
    const shouldShowVideoOutput = isVideoTaskMode || Boolean(displayedVideoHistoryItem || activeVideoTask);
    const videoConnectionMode: VideoConnectionMode = appConfig.runtime.connectionMode === 'direct' ? 'direct' : 'proxy';

    const selectedTask = React.useMemo(
        () => tasks.find((task) => task.id === selectedTaskId) || tasks[tasks.length - 1],
        [tasks, selectedTaskId]
    );

    const latestTaskError = React.useMemo(
        () => [...tasks].reverse().find((task) => task.status === 'error' && task.error),
        [tasks]
    );
    const latestTaskErrorKey = latestTaskError?.error
        ? `${latestTaskError.id}:${latestTaskError.completedAt ?? ''}:${latestTaskError.error}`
        : null;

    React.useEffect(() => {
        latestTaskErrorKeyRef.current = latestTaskErrorKey;
    }, [latestTaskErrorKey, latestTaskErrorKeyRef]);

    const activeTaskDoneKey =
        !displayedBatch && selectedTask?.status === 'done' && selectedTask.result
            ? `${selectedTask.id}:${selectedTask.result.images.length}`
            : null;
    const imageOutputView: 'grid' | number =
        activeTaskDoneKey && imageOutputViewState.key !== activeTaskDoneKey
            ? selectedTask!.result!.images.length > 1
                ? 'grid'
                : 0
            : imageOutputViewState.view;

    const setImageOutputView = React.useCallback(
        (view: 'grid' | number) => {
            setImageOutputViewState({ key: activeTaskDoneKey, view });
        },
        [activeTaskDoneKey]
    );

    const handleTaskCancelOrDismiss = React.useCallback(
        (id: string) => {
            const task = tasks.find((item) => item.id === id);
            cancelTask(id);
            if (task?.status === 'error') setError(null);
        },
        [cancelTask, setError, tasks]
    );

    const handleTaskRetry = React.useCallback(
        (id: string) => {
            if (retryTask(id)) {
                setError(null);
                setSelectedTaskId(id);
                setDisplayedBatch(null);
                setDisplayedVisionTextHistoryItem(null);
            }
        },
        [retryTask, setDisplayedBatch, setDisplayedVisionTextHistoryItem, setError]
    );

    const handleRetryAllFailedTasks = React.useCallback(() => {
        let firstRetriedTaskId: string | null = null;
        for (const task of tasks) {
            if (task.status !== 'error') continue;
            if (retryTask(task.id)) firstRetriedTaskId ??= task.id;
        }
        if (firstRetriedTaskId) {
            setError(null);
            setSelectedTaskId(firstRetriedTaskId);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
        }
    }, [retryTask, setDisplayedBatch, setDisplayedVisionTextHistoryItem, setError, tasks]);

    const handleClearFailedTasks = React.useCallback(() => {
        const currentSelected = tasks.find((item) => item.id === selectedTaskId);
        clearCompleted();
        setError(null);
        if (
            currentSelected &&
            currentSelected.status !== 'running' &&
            currentSelected.status !== 'streaming' &&
            currentSelected.status !== 'queued'
        ) {
            setSelectedTaskId(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
        }
    }, [clearCompleted, selectedTaskId, setDisplayedBatch, setDisplayedVisionTextHistoryItem, setError, tasks]);

    const errorGuidanceFallbackKind: ConfigurationGuidanceKind =
        selectedTask?.mode === 'image-to-text' || latestTaskError?.mode === 'image-to-text' ? 'visionText' : 'image';

    const outputModel = React.useMemo(
        () =>
            deriveWorkbenchOutputModel({
                displayedBatch,
                displayedVisionTextHistoryItem,
                selectedTask
            }),
        [displayedBatch, displayedVisionTextHistoryItem, selectedTask]
    );

    const buildSubmitParams = React.useCallback(
        (formData: EditingFormData): SubmitParams =>
            buildWorkbenchSubmitParams({
                formData,
                baseConfig: loadConfig(),
                urlConfigOverrides: urlConfigOverridesRef.current,
                accountWorkbenchProvider,
                clientDirectLinkPriority,
                enableStreaming,
                partialImages,
                currentWorkspaceTaskScope,
                showcaseAttribution: showcaseAttribution?.metadata ?? null,
                getImageReferenceNotice
            }),
        [
            accountWorkbenchProvider,
            clientDirectLinkPriority,
            currentWorkspaceTaskScope,
            enableStreaming,
            getImageReferenceNotice,
            partialImages,
            showcaseAttribution,
            urlConfigOverridesRef
        ]
    );

    const submitVideoTaskFromForm = React.useCallback(
        async (formData: EditingFormData, sourceImages: File[], mode: 'text-to-video' | 'image-to-video') => {
            const cfg = mergeConfigPatch(loadConfig(), urlConfigOverridesRef.current);
            const videoTaskCapability = mode === 'image-to-video' ? 'video.imageToVideo' : 'video.generate';
            const selectedEntry = formData.videoCatalogEntryId
                ? findModelCatalogEntry(cfg, { catalogEntryId: formData.videoCatalogEntryId })
                : null;
            const selectedVideoEntry =
                selectedEntry &&
                selectedEntry.enabled !== false &&
                selectedEntry.capabilities.tasks.includes(videoTaskCapability)
                    ? selectedEntry
                    : null;
            const modelEntry =
                selectedVideoEntry ||
                pickVideoDefaultCatalogEntry(cfg, mode, formData.providerInstanceId || undefined) ||
                resolveDefaultModelCatalogEntry(cfg, videoTaskCapability);

            if (!modelEntry) {
                showConfigurationRequiredNotice('video', { taskCapability: videoTaskCapability });
                return;
            }
            const endpoint = cfg.providerEndpoints.find((item) => item.id === modelEntry.providerEndpointId);
            if (!endpoint) {
                showConfigurationRequiredNotice('video', { taskCapability: videoTaskCapability });
                return;
            }
            if (!endpoint.apiKey?.trim()) {
                showConfigurationRequiredNotice('video', {
                    intent: 'edit-endpoint',
                    providerEndpointId: endpoint.id,
                    taskCapability: videoTaskCapability
                });
                return;
            }

            const parameters = buildVideoGenerationParametersFromDefaults(cfg, mode);
            const sourcePersistResult = await persistHistorySourceImages(sourceImages, {
                storageMode: cfg.runtime.desktopStorageMode,
                desktopStoragePath: cfg.runtime.desktopStoragePath || undefined,
                source: 'uploaded',
                timestamp: Date.now()
            });
            if (sourcePersistResult.failedCount > 0) {
                addNotice(t('video.notice.sourceAssetsPartial', { count: sourcePersistResult.failedCount }), 'warning');
            }
            const sourceAssetRefs: VideoSourceAssetRef[] = sourcePersistResult.refs.map((ref, index) => ({
                filename: ref.filename,
                role: buildVideoSourceRole(mode, index),
                storageModeUsed: ref.storageModeUsed,
                mimeType: ref.mimeType,
                size: ref.size,
                width: ref.width,
                height: ref.height,
                sha256: ref.sha256,
                source:
                    ref.source === 'history-image' ||
                    ref.source === 'remote-url' ||
                    ref.source === 'restored' ||
                    ref.source === 'clipboard'
                        ? ref.source
                        : 'uploaded',
                syncStatus: ref.syncStatus
            }));
            const sourceImagePayload = await Promise.all(
                sourceImages.map(async (file, index) => ({
                    filename: file.name,
                    mimeType: getFileMimeType(file),
                    role: sourceAssetRefs[index].role,
                    bytes: await fileToUint8Array(file)
                }))
            );
            const submitInput: VideoTaskSubmitInput = {
                connectionMode: videoConnectionMode,
                taskMode: mode,
                endpoint,
                catalogEntry: modelEntry,
                prompt: formData.prompt,
                parameters,
                sourceImages: sourceImagePayload,
                sourceAssetRefs,
                workspaceScope: currentWorkspaceTaskScope,
                autoDownload: cfg.video.taskDefaults.autoDownloadEnabled
            };

            const record = await videoManager.submit(submitInput);
            if (record) {
                announceGenerationStatus(
                    mode === 'image-to-video'
                        ? t('video.notice.submittedImageToVideo')
                        : t('video.notice.submittedTextToVideo')
                );
                scrollToImageOutputOnMobile();
            }
        },
        [
            addNotice,
            announceGenerationStatus,
            currentWorkspaceTaskScope,
            scrollToImageOutputOnMobile,
            showConfigurationRequiredNotice,
            t,
            urlConfigOverridesRef,
            videoConnectionMode,
            videoManager
        ]
    );

    const handleEditSubmit = React.useCallback(
        (formData: EditingFormData) => {
            setError(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
            if (formData.taskMode === 'text-to-video' || formData.taskMode === 'image-to-video') {
                const sourceImages = formData.imageFiles;
                const resolvedMode = sourceImages.length > 0 ? 'image-to-video' : 'text-to-video';
                void submitVideoTaskFromForm(formData, sourceImages, resolvedMode);
                return;
            }
            let submitParams: SubmitParams;
            try {
                submitParams = buildSubmitParams(formData);
            } catch (err) {
                const message = err instanceof Error ? err.message : t('workbench.submission.invalidParams');
                if (isConfigurationRequiredMessage(message)) {
                    const target = getConfigurationGuidanceTargetForMessage(
                        message,
                        formData.taskMode === 'image-to-text' ? 'visionText' : 'image',
                        { source: 'workbench' }
                    );
                    setError(message);
                    addNotice(t(CONFIGURATION_REQUIRED_MESSAGE_KEY), {
                        tone: 'warning',
                        durationMs: 8000,
                        action: target
                            ? {
                                  label: t(CONFIGURATION_REQUIRED_ACTION_KEY),
                                  onClick: () => openConfigurationGuidanceTarget(target)
                              }
                            : undefined
                    });
                } else {
                    setError(message);
                    addNotice(message, 'warning');
                }
                return;
            }
            const taskId = submitTask(submitParams);
            setSelectedTaskId(taskId);
            announceGenerationStatus(
                formData.taskMode === 'image-to-text'
                    ? t('workbench.submission.announcedVisionText')
                    : formData.taskMode === 'image-edit'
                      ? t('workbench.submission.announcedEdit')
                      : t('workbench.submission.announcedGenerate')
            );
            scrollToImageOutputOnMobile();
        },
        [
            addNotice,
            announceGenerationStatus,
            buildSubmitParams,
            openConfigurationGuidanceTarget,
            scrollToImageOutputOnMobile,
            setDisplayedBatch,
            setDisplayedVisionTextHistoryItem,
            setError,
            submitTask,
            submitVideoTaskFromForm,
            t
        ]
    );

    const handleReplacePromptFromText = React.useCallback(
        (prompt: string) => {
            setWorkbenchPrompt(prompt);
            setTaskMode('image-generate');
            scrollToEditForm();
        },
        [scrollToEditForm, setTaskMode, setWorkbenchPrompt]
    );
    const handleAppendPromptFromText = React.useCallback(
        (prompt: string) => {
            appendWorkbenchPrompt(prompt);
            setTaskMode('image-generate');
            scrollToEditForm();
        },
        [appendWorkbenchPrompt, scrollToEditForm, setTaskMode]
    );
    const handleSendTextToGenerator = React.useCallback(
        (prompt: string) => {
            setWorkbenchPrompt(prompt);
            setTaskMode('image-generate');
            scrollToEditForm();
        },
        [scrollToEditForm, setTaskMode, setWorkbenchPrompt]
    );

    const hasActiveImageTasks = React.useMemo(
        () =>
            tasks.some((task) => task.status === 'queued' || task.status === 'running' || task.status === 'streaming'),
        [tasks]
    );
    const runningWorkspaceIds = React.useMemo(
        () => collectRunningWorkspaceIds({ imageTasks: tasks, videoTasks: videoManager.tasks }),
        [tasks, videoManager.tasks]
    );

    return {
        tasks,
        submitTasks,
        videoManager,
        activeVideoTask,
        displayedVideoTask,
        shouldShowVideoOutput,
        selectedTaskId,
        setSelectedTaskId,
        selectedTask,
        latestTaskErrorKey,
        latestTaskErrorMessage: latestTaskError?.error ?? null,
        errorGuidanceFallbackKind,
        imageOutputView,
        setImageOutputView,
        ...outputModel,
        buildSubmitParams,
        handleTaskCancelOrDismiss,
        handleTaskRetry,
        handleRetryAllFailedTasks,
        handleClearFailedTasks,
        handleEditSubmit,
        handleReplacePromptFromText,
        handleAppendPromptFromText,
        handleSendTextToGenerator,
        hasActiveImageTasks,
        runningWorkspaceIds
    };
}

export type WorkbenchSubmissionState = ReturnType<typeof useWorkbenchSubmission>;
