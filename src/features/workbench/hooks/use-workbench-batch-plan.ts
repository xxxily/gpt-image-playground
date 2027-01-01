'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormData, EditingFormHandle } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import {
    buildBatchPlanSubmitParamsList,
    evaluateBatchPreviewCompatibility
} from '@/features/workbench/state/batch-plan-builders';
import type { SubmitParams } from '@/hooks/useTaskManager';
import { isBatchImageEditPlan, type BatchImageEditRuntime } from '@/lib/batch-image-edit';
import { planBatchPrompts } from '@/lib/batch-plan';
import type { BatchPlan } from '@/lib/batch-plan-core';
import {
    loadBatchPlanDraft,
    resolveActiveBatchPlanFormSnapshot,
    saveBatchPlanDraft,
    type BatchPlanDraft,
    type BatchPlanFormSnapshot
} from '@/lib/batch-plan-draft';
import {
    CONFIGURATION_REQUIRED_MESSAGE_KEY,
    getConfigurationGuidanceTarget,
    isConfigurationRequiredMessage
} from '@/lib/configuration-guidance';
import { getImageModel } from '@/lib/model-registry';
import * as React from 'react';

type UseWorkbenchBatchPlanParams = {
    config: WorkbenchConfigState;
    editingFormRef: React.RefObject<EditingFormHandle | null>;
    editImageFiles: File[];
    getWorkbenchPrompt: () => string;
    setWorkbenchPrompt: (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => void;
    scrollToEditForm: () => void;
    announceGenerationStatus: (message: string) => void;
    scrollToImageOutputOnMobile: () => void;
    buildSubmitParams: (formData: EditingFormData) => SubmitParams;
    submitTasks: (paramsList: SubmitParams[]) => string[];
    setSelectedTaskId: React.Dispatch<React.SetStateAction<string | null>>;
    clearDisplayedOutputs: () => void;
    isBatchPlannerOpen: boolean;
    setIsBatchPlannerOpen: React.Dispatch<React.SetStateAction<boolean>>;
    batchDisabledByShare: boolean;
};

export function useWorkbenchBatchPlan({
    config,
    editingFormRef,
    editImageFiles,
    getWorkbenchPrompt,
    setWorkbenchPrompt,
    scrollToEditForm,
    announceGenerationStatus,
    scrollToImageOutputOnMobile,
    buildSubmitParams,
    submitTasks,
    setSelectedTaskId,
    clearDisplayedOutputs,
    isBatchPlannerOpen,
    setIsBatchPlannerOpen,
    batchDisabledByShare
}: UseWorkbenchBatchPlanParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const [batchPlannerPrompt, setBatchPlannerPrompt] = React.useState('');
    const [batchPlanDraft, setBatchPlanDraft] = React.useState<BatchPlanDraft | null>(null);
    const [batchImageEditRuntime, setBatchImageEditRuntime] = React.useState<BatchImageEditRuntime | null>(null);
    const [batchPlanPreviewError, setBatchPlanPreviewError] = React.useState<string | null>(null);
    const [isBatchPlanning, setIsBatchPlanning] = React.useState(false);
    const [pendingLargeBatchConfirmCount, setPendingLargeBatchConfirmCount] = React.useState(0);

    const {
        appConfig,
        customImageModels,
        batchFeatureConfig,
        clientDirectLinkPriority,
        editModel,
        providerInstanceId,
        videoCatalogEntryId,
        editN,
        editSize,
        editCustomWidth,
        editCustomHeight,
        editQuality,
        outputFormat,
        compression,
        background,
        moderation,
        visionTextProviderInstanceId,
        visionTextModelId,
        visionTextTaskType,
        visionTextDetail,
        visionTextResponseFormat,
        visionTextStreamingEnabled,
        visionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens,
        visionTextSystemPrompt,
        visionTextApiCompatibility,
        getImageReferenceNotice,
        openConfigurationGuidanceTarget,
        showConfigurationRequiredNotice
    } = config;

    const currentBatchSourceImageNames = React.useMemo(
        () => editImageFiles.map((file) => file.name).slice(0, 12),
        [editImageFiles]
    );

    const renderFallbackBatchFormSnapshot = React.useMemo<BatchPlanFormSnapshot>(
        () => ({
            taskMode: editImageFiles.length > 0 ? 'image-edit' : 'image-generate',
            n: editN[0],
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: editQuality,
            output_format: outputFormat,
            ...(outputFormat === 'jpeg' || outputFormat === 'webp' ? { output_compression: compression[0] } : {}),
            background,
            moderation,
            model: editModel,
            providerInstanceId
        }),
        [
            background,
            compression,
            editCustomHeight,
            editCustomWidth,
            editImageFiles.length,
            editModel,
            editN,
            editQuality,
            editSize,
            moderation,
            outputFormat,
            providerInstanceId
        ]
    );

    const buildCurrentBatchFormSnapshot = React.useCallback((): BatchPlanFormSnapshot => {
        return resolveActiveBatchPlanFormSnapshot(
            editingFormRef.current?.getBatchFormSnapshot(),
            renderFallbackBatchFormSnapshot
        );
    }, [editingFormRef, renderFallbackBatchFormSnapshot]);

    const persistBatchDraft = React.useCallback((nextDraft: BatchPlanDraft) => {
        saveBatchPlanDraft(nextDraft);
        setBatchPlanDraft(nextDraft);
    }, []);

    const handleOpenBatchPlanner = React.useCallback(
        (_snapshot: BatchPlanFormSnapshot, prompt: string) => {
            if (batchDisabledByShare) {
                addNotice(t('batch.error.disabledByShare'), 'warning');
                return;
            }
            setBatchPlannerPrompt(prompt);
            setBatchPlanPreviewError(null);
            setIsBatchPlannerOpen(true);
        },
        [addNotice, batchDisabledByShare, setIsBatchPlannerOpen, t]
    );

    const handleOpenBatchSettings = React.useCallback(() => {
        setIsBatchPlannerOpen(false);
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('batch'));
    }, [openConfigurationGuidanceTarget, setIsBatchPlannerOpen]);

    const handleRecoverBatchPrompt = React.useCallback(
        (prompt: string) => {
            setWorkbenchPrompt(prompt);
            scrollToEditForm();
        },
        [scrollToEditForm, setWorkbenchPrompt]
    );

    const handlePlanBatch = React.useCallback(
        async (params: {
            planningMode: BatchPlanDraft['planningMode'];
            countMode: BatchPlanDraft['countMode'];
            targetCount?: number;
            maxCount: number;
            adjustmentInstruction: string;
        }) => {
            if (batchDisabledByShare) {
                const message = t('batch.error.disabledByShare');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }
            const sourceText = getWorkbenchPrompt().trim();
            const sourceImageCount = editImageFiles.length;
            const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
            const formSnapshot = buildCurrentBatchFormSnapshot();

            setIsBatchPlanning(true);
            setBatchPlanPreviewError(null);
            setBatchImageEditRuntime(null);

            try {
                const result = await planBatchPrompts({
                    sourceText,
                    sourceImageCount,
                    planningMode: params.planningMode,
                    countMode: params.countMode,
                    ...(params.targetCount !== undefined ? { targetCount: params.targetCount } : {}),
                    maxCount: params.maxCount,
                    adjustmentInstruction: params.adjustmentInstruction,
                    previousPlan: storedDraft?.preview ?? null,
                    config: appConfig,
                    clientDirectLinkPriority
                });

                persistBatchDraft({
                    source: 'ai-plan',
                    sourceText,
                    sourceImageCount,
                    sourceImageNames: currentBatchSourceImageNames,
                    planningMode: params.planningMode,
                    countMode: params.countMode,
                    ...(params.targetCount !== undefined ? { targetCount: params.targetCount } : {}),
                    maxCount: params.maxCount,
                    adjustmentInstruction: params.adjustmentInstruction,
                    formSnapshot,
                    preview: result.plan,
                    updatedAt: Date.now()
                });
            } catch (batchError) {
                const message = batchError instanceof Error ? batchError.message : t('batch.dialog.submitError');
                if (isConfigurationRequiredMessage(message)) {
                    setBatchPlanPreviewError(t(CONFIGURATION_REQUIRED_MESSAGE_KEY));
                    showConfigurationRequiredNotice('batch');
                } else {
                    setBatchPlanPreviewError(message);
                }
                throw batchError;
            } finally {
                setIsBatchPlanning(false);
            }
        },
        [
            addNotice,
            appConfig,
            batchDisabledByShare,
            batchPlanDraft,
            buildCurrentBatchFormSnapshot,
            clientDirectLinkPriority,
            currentBatchSourceImageNames,
            editImageFiles.length,
            getWorkbenchPrompt,
            persistBatchDraft,
            showConfigurationRequiredNotice,
            t
        ]
    );

    const handleBatchPlanChange = React.useCallback(
        (plan: BatchPlan) => {
            const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
            if (!storedDraft) return;
            persistBatchDraft({ ...storedDraft, preview: plan, updatedAt: Date.now() });
            setBatchPlanPreviewError(null);
        },
        [batchPlanDraft, persistBatchDraft]
    );

    const handleLocalBatchPlan = React.useCallback(
        (draft: BatchPlanDraft, runtime?: BatchImageEditRuntime) => {
            persistBatchDraft({
                ...draft,
                formSnapshot: buildCurrentBatchFormSnapshot(),
                updatedAt: Date.now()
            });
            setBatchImageEditRuntime(runtime ?? null);
            setBatchPlanPreviewError(null);
        },
        [buildCurrentBatchFormSnapshot, persistBatchDraft]
    );

    const handleRegenerateBatchPlan = React.useCallback(
        async (instruction: string) => {
            if (batchDisabledByShare) {
                const message = t('batch.error.disabledByShare');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }
            const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
            if (!storedDraft || !storedDraft.preview) return;

            setIsBatchPlanning(true);
            setBatchPlanPreviewError(null);
            setBatchImageEditRuntime(null);

            try {
                const sourceText = getWorkbenchPrompt().trim();
                const sourceImageCount = editImageFiles.length;
                const result = await planBatchPrompts({
                    sourceText,
                    sourceImageCount,
                    planningMode: storedDraft.planningMode,
                    countMode: storedDraft.countMode,
                    ...(storedDraft.targetCount !== undefined ? { targetCount: storedDraft.targetCount } : {}),
                    maxCount: storedDraft.maxCount,
                    adjustmentInstruction: instruction,
                    previousPlan: storedDraft.preview,
                    config: appConfig,
                    clientDirectLinkPriority
                });
                persistBatchDraft({
                    ...storedDraft,
                    sourceText,
                    sourceImageCount,
                    sourceImageNames: currentBatchSourceImageNames,
                    preview: result.plan,
                    updatedAt: Date.now()
                });
            } catch (batchError) {
                const message = batchError instanceof Error ? batchError.message : t('batch.dialog.submitError');
                if (isConfigurationRequiredMessage(message)) {
                    setBatchPlanPreviewError(t(CONFIGURATION_REQUIRED_MESSAGE_KEY));
                    showConfigurationRequiredNotice('batch');
                } else {
                    setBatchPlanPreviewError(message);
                }
            } finally {
                setIsBatchPlanning(false);
            }
        },
        [
            addNotice,
            appConfig,
            batchDisabledByShare,
            batchPlanDraft,
            clientDirectLinkPriority,
            currentBatchSourceImageNames,
            editImageFiles.length,
            getWorkbenchPrompt,
            persistBatchDraft,
            showConfigurationRequiredNotice,
            t
        ]
    );

    const handleDismissBatchPlan = React.useCallback(() => {
        const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
        if (!storedDraft) return;
        persistBatchDraft({ ...storedDraft, preview: null, updatedAt: Date.now() });
        setBatchPlanPreviewError(null);
    }, [batchPlanDraft, persistBatchDraft]);

    const submitBatchPlanPreview = React.useCallback(() => {
        if (batchDisabledByShare) {
            const message = t('batch.error.disabledByShare');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }
        const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
        if (!storedDraft || !storedDraft.preview) return;
        const plan = storedDraft.preview;
        const enabledTasks = plan.tasks.filter((task) => task.enabled && task.prompt.trim());
        if (enabledTasks.length === 0) return;

        const formSnapshot = buildCurrentBatchFormSnapshot();
        const snapshotModelDefinition = getImageModel(formSnapshot.model as EditingFormData['model'], customImageModels);
        const isImageEdit = isBatchImageEditPlan(plan);
        const planWantsSourceImages = isImageEdit || plan.sourceImageCount > 0;

        if (isImageEdit && (!batchImageEditRuntime || batchImageEditRuntime.inputs.length === 0)) {
            const message = t('batch.imageEdit.error.filesMissing');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }
        if (planWantsSourceImages && !snapshotModelDefinition.supportsEditing) {
            const message = t('batch.error.editUnsupported');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }
        if (
            (isImageEdit ? plan.sharedReferenceImageCount > 0 : plan.sourceImageCount > 0) &&
            editImageFiles.length === 0
        ) {
            const message = t('batch.error.sourceImagesMissing');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }

        let built: { paramsList: SubmitParams[]; ignoredOverrideFields: string[] };
        try {
            built = buildBatchPlanSubmitParamsList({
                plan,
                enabledTasks,
                formSnapshot,
                batchImageEditRuntime,
                editImageFiles,
                customImageModels,
                providerEndpoints: appConfig.providerEndpoints,
                videoCatalogEntryId,
                visionTextFields: {
                    visionTextProviderInstanceId,
                    visionTextModelId,
                    visionTextTaskType,
                    visionTextDetail,
                    visionTextResponseFormat,
                    visionTextStreamingEnabled,
                    visionTextStructuredOutputEnabled,
                    visionTextMaxOutputTokens,
                    visionTextSystemPrompt,
                    visionTextApiCompatibility
                },
                buildSubmitParams,
                t
            });
        } catch (err) {
            const message = err instanceof Error ? err.message : t('batch.error.invalidParams');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }

        if (built.ignoredOverrideFields.length > 0) {
            addNotice(
                t('batch.warning.json.overridesIgnoredFields', {
                    fields: built.ignoredOverrideFields.join(', ')
                }),
                'warning'
            );
        }

        const taskIds = submitTasks(built.paramsList);
        if (taskIds.length > 0) setSelectedTaskId(taskIds[0]);
        clearDisplayedOutputs();
        persistBatchDraft({ ...storedDraft, preview: null, updatedAt: Date.now() });
        if (isImageEdit) setBatchImageEditRuntime(null);
        setPendingLargeBatchConfirmCount(0);
        setBatchPlanPreviewError(null);
        addNotice(t('batch.notice.created', { count: enabledTasks.length }), 'success');
        announceGenerationStatus(t('batch.notice.announced', { count: enabledTasks.length }));
        scrollToImageOutputOnMobile();
    }, [
        addNotice,
        announceGenerationStatus,
        appConfig.providerEndpoints,
        batchDisabledByShare,
        batchImageEditRuntime,
        batchPlanDraft,
        buildCurrentBatchFormSnapshot,
        buildSubmitParams,
        clearDisplayedOutputs,
        customImageModels,
        editImageFiles,
        persistBatchDraft,
        scrollToImageOutputOnMobile,
        setSelectedTaskId,
        submitTasks,
        t,
        videoCatalogEntryId,
        visionTextApiCompatibility,
        visionTextDetail,
        visionTextMaxOutputTokens,
        visionTextModelId,
        visionTextProviderInstanceId,
        visionTextResponseFormat,
        visionTextStreamingEnabled,
        visionTextStructuredOutputEnabled,
        visionTextSystemPrompt,
        visionTextTaskType
    ]);

    const handleConfirmBatchPlan = React.useCallback(() => {
        const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
        const enabledCount =
            storedDraft?.preview?.tasks.filter((task) => task.enabled && task.prompt.trim()).length ?? 0;
        const threshold = batchFeatureConfig.confirmLargeBatchThreshold;
        if (enabledCount > 0 && threshold > 0 && enabledCount > threshold) {
            setPendingLargeBatchConfirmCount(enabledCount);
            return;
        }
        submitBatchPlanPreview();
    }, [batchFeatureConfig.confirmLargeBatchThreshold, batchPlanDraft, submitBatchPlanPreview]);

    const batchPreviewPlan = batchPlanDraft?.preview ?? null;
    const batchPreviewSource = batchPlanDraft?.source ?? 'ai-plan';
    const batchPreviewCompatibilityError = React.useMemo(
        () =>
            evaluateBatchPreviewCompatibility({
                batchPreviewPlan,
                batchImageEditRuntime,
                batchPreviewFormSnapshot: renderFallbackBatchFormSnapshot,
                editImageFiles,
                customImageModels,
                getImageReferenceNotice,
                t
            }),
        [
            batchImageEditRuntime,
            batchPreviewPlan,
            customImageModels,
            editImageFiles,
            getImageReferenceNotice,
            renderFallbackBatchFormSnapshot,
            t
        ]
    );
    const batchOutputError =
        batchPlanPreviewError ||
        batchPreviewCompatibilityError ||
        (batchPreviewPlan && batchDisabledByShare ? t('batch.error.disabledByShare') : null);

    return {
        isBatchPlannerOpen,
        setIsBatchPlannerOpen,
        batchPlannerPrompt,
        isBatchPlanning,
        batchImageEditRuntime,
        batchPreviewPlan,
        batchPreviewSource,
        batchPreviewCompatibilityError,
        batchOutputError,
        currentBatchSourceImageNames,
        pendingLargeBatchConfirmCount,
        setPendingLargeBatchConfirmCount,
        handleOpenBatchPlanner,
        handleOpenBatchSettings,
        handleRecoverBatchPrompt,
        handlePlanBatch,
        handleBatchPlanChange,
        handleLocalBatchPlan,
        handleRegenerateBatchPlan,
        handleDismissBatchPlan,
        submitBatchPlanPreview,
        handleConfirmBatchPlan
    };
}
