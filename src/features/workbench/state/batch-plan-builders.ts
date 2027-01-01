import type { EditingFormData } from '@/components/editing-form';
import type {
    ImageReferenceNoticeFormatter,
    VisionTextFormFields
} from '@/features/workbench/state/submission-builders';
import type { WorkbenchTranslate } from '@/features/workbench/state/workbench-types';
import { clampBatchOverrideImageCount } from '@/features/workbench/submission/batch-overrides';
import type { BatchTaskMetadata, SubmitParams } from '@/hooks/useTaskManager';
import { isBatchImageEditPlan, type BatchImageEditPlanItem, type BatchImageEditRuntime } from '@/lib/batch-image-edit';
import type { BatchPlan, BatchPlanItem, BatchTaskOverrides } from '@/lib/batch-plan-core';
import type { BatchPlanFormSnapshot } from '@/lib/batch-plan-draft';
import { getImageReferenceConstraints, validateImageReferenceFiles } from '@/lib/image-reference-limits';
import { getAllImageModels, getImageModel, type StoredCustomImageModel } from '@/lib/model-registry';
import { findImageEndpoint, type ProviderEndpoint } from '@/lib/provider-model-catalog';
import { getPresetDimensions } from '@/lib/size-utils';

export function resolveWorkbenchBatchTaskOverrides(args: {
    task: BatchPlanItem;
    formSnapshot: BatchPlanFormSnapshot;
    useSourceImages: boolean;
    customImageModels: StoredCustomImageModel[];
    providerEndpoints: readonly ProviderEndpoint[];
}): { overrides: BatchTaskOverrides; ignoredFields: string[] } {
    const { task, formSnapshot, useSourceImages, customImageModels, providerEndpoints } = args;
    const rawOverrides = task.overrides ?? {};
    const resolvedOverrides: BatchTaskOverrides = {};
    const ignoredFields: string[] = [];
    const requestedModel = rawOverrides.model?.trim();
    const selectedModel = requestedModel
        ? (getAllImageModels(customImageModels).find((model) => model.id === requestedModel) ?? null)
        : null;
    const taskModelDefinition =
        selectedModel && (!useSourceImages || selectedModel.supportsEditing)
            ? selectedModel
            : getImageModel(formSnapshot.model, customImageModels);

    if (rawOverrides.n !== undefined) {
        resolvedOverrides.n = clampBatchOverrideImageCount(rawOverrides.n);
    }

    const requestedSize = rawOverrides.size?.trim();
    if (requestedSize) {
        const presetDimensions = getPresetDimensions(
            requestedSize,
            taskModelDefinition.id as EditingFormData['model'],
            customImageModels
        );
        const explicitCustomSize = /^\d+x\d+$/u.test(requestedSize) && taskModelDefinition.supportsCustomSize;
        if (
            requestedSize === 'auto' ||
            (requestedSize === 'custom' && taskModelDefinition.supportsCustomSize) ||
            presetDimensions ||
            explicitCustomSize
        ) {
            resolvedOverrides.size = requestedSize;
        } else {
            ignoredFields.push('size');
        }
    }

    if (rawOverrides.quality !== undefined) {
        if (
            (rawOverrides.quality === 'low' ||
                rawOverrides.quality === 'medium' ||
                rawOverrides.quality === 'high' ||
                rawOverrides.quality === 'xhigh' ||
                rawOverrides.quality === 'max' ||
                rawOverrides.quality === 'auto') &&
            taskModelDefinition.supportsQuality
        ) {
            resolvedOverrides.quality = rawOverrides.quality;
        } else {
            ignoredFields.push('quality');
        }
    }

    if (rawOverrides.output_format !== undefined) {
        if (
            (rawOverrides.output_format === 'png' ||
                rawOverrides.output_format === 'jpeg' ||
                rawOverrides.output_format === 'webp') &&
            taskModelDefinition.supportsOutputFormat
        ) {
            resolvedOverrides.output_format = rawOverrides.output_format;
        } else {
            ignoredFields.push('output_format');
        }
    }

    const resolvedOutputFormat = resolvedOverrides.output_format || formSnapshot.output_format;
    if (rawOverrides.output_compression !== undefined) {
        if (
            taskModelDefinition.supportsCompression &&
            (resolvedOutputFormat === 'jpeg' || resolvedOutputFormat === 'webp') &&
            Number.isFinite(rawOverrides.output_compression)
        ) {
            resolvedOverrides.output_compression = Math.max(0, Math.min(100, Math.round(rawOverrides.output_compression)));
        } else {
            ignoredFields.push('output_compression');
        }
    }

    if (rawOverrides.background !== undefined) {
        if (
            (rawOverrides.background === 'transparent' ||
                rawOverrides.background === 'opaque' ||
                rawOverrides.background === 'auto') &&
            taskModelDefinition.supportsBackground
        ) {
            resolvedOverrides.background = rawOverrides.background;
        } else {
            ignoredFields.push('background');
        }
    }

    if (rawOverrides.moderation !== undefined) {
        if ((rawOverrides.moderation === 'low' || rawOverrides.moderation === 'auto') && taskModelDefinition.supportsModeration) {
            resolvedOverrides.moderation = rawOverrides.moderation;
        } else {
            ignoredFields.push('moderation');
        }
    }

    if (requestedModel) {
        if (selectedModel && (!useSourceImages || selectedModel.supportsEditing)) {
            resolvedOverrides.model = requestedModel;
        } else {
            ignoredFields.push('model');
        }
    }

    const modelForProvider = (resolvedOverrides.model || formSnapshot.model) as EditingFormData['model'];
    const modelProvider = getImageModel(modelForProvider, customImageModels).provider;
    const overrideProviderInstanceId = rawOverrides.providerInstanceId?.trim();
    if (overrideProviderInstanceId) {
        const matchedEndpoint = findImageEndpoint(providerEndpoints, modelProvider, overrideProviderInstanceId);
        if (matchedEndpoint?.id === overrideProviderInstanceId) {
            resolvedOverrides.providerInstanceId = overrideProviderInstanceId;
        } else {
            ignoredFields.push('providerInstanceId');
        }
    }

    return { overrides: resolvedOverrides, ignoredFields };
}

export function buildBatchPlanSubmitParamsList(args: {
    plan: BatchPlan;
    enabledTasks: BatchPlanItem[];
    formSnapshot: BatchPlanFormSnapshot;
    batchImageEditRuntime: BatchImageEditRuntime | null;
    editImageFiles: File[];
    customImageModels: StoredCustomImageModel[];
    providerEndpoints: readonly ProviderEndpoint[];
    videoCatalogEntryId: string;
    visionTextFields: VisionTextFormFields;
    buildSubmitParams: (formData: EditingFormData) => SubmitParams;
    t: WorkbenchTranslate;
}): { paramsList: SubmitParams[]; ignoredOverrideFields: string[] } {
    const {
        plan,
        enabledTasks,
        formSnapshot,
        batchImageEditRuntime,
        editImageFiles,
        customImageModels,
        providerEndpoints,
        videoCatalogEntryId,
        visionTextFields,
        buildSubmitParams,
        t
    } = args;

    const isImageEdit = isBatchImageEditPlan(plan);
    const planWantsSourceImages = isImageEdit || plan.sourceImageCount > 0;
    const runtimeInputById =
        isImageEdit && batchImageEditRuntime
            ? new Map(batchImageEditRuntime.inputs.map((input) => [input.id, input]))
            : null;
    const batchLabel = plan.summary.trim() || t('batch.defaultLabel');
    const snapshotModel = formSnapshot.model as EditingFormData['model'];
    const ignoredOverrideFields = new Set<string>();

    const paramsList = enabledTasks.map((task, index) => {
        const { overrides, ignoredFields } = resolveWorkbenchBatchTaskOverrides({
            task,
            formSnapshot,
            useSourceImages: planWantsSourceImages,
            customImageModels,
            providerEndpoints
        });
        ignoredFields.forEach((field) => ignoredOverrideFields.add(field));

        let imageFiles: File[] = [];
        let imageEditBatchMeta: Partial<BatchTaskMetadata> = {};
        if (isImageEdit) {
            const editTask = task as BatchImageEditPlanItem;
            const runtimeInput = runtimeInputById?.get(editTask.inputImageId);
            if (!runtimeInput) throw new Error(t('batch.imageEdit.error.filesMissing'));
            imageFiles = [runtimeInput.file, ...editImageFiles];
            imageEditBatchMeta = {
                batchInputImageId: editTask.inputImageId,
                batchInputImageFilename: editTask.inputImageFilename,
                batchInputImageRelativePath: editTask.inputImageRelativePath,
                batchInputImageOrder: editTask.inputImageOrder,
                batchVariantIndex: editTask.variantIndex ?? 1,
                batchVariantTotal: editTask.variantTotal ?? 1
            };
        } else if (planWantsSourceImages) {
            imageFiles = editImageFiles;
        }

        const taskModel = (overrides.model || snapshotModel) as EditingFormData['model'];
        const taskOutputFormat = overrides.output_format || formSnapshot.output_format;
        const formData: EditingFormData = {
            taskMode: planWantsSourceImages ? 'image-edit' : 'image-generate',
            prompt: task.prompt.trim(),
            n: overrides.n ?? formSnapshot.n,
            size: (overrides.size ?? formSnapshot.size) as EditingFormData['size'],
            customWidth: formSnapshot.customWidth,
            customHeight: formSnapshot.customHeight,
            quality: overrides.quality ?? formSnapshot.quality,
            ...(formSnapshot.complexity ? { complexity: formSnapshot.complexity } : {}),
            output_format: taskOutputFormat,
            ...(overrides.output_compression !== undefined
                ? { output_compression: overrides.output_compression }
                : formSnapshot.output_compression !== undefined
                  ? { output_compression: formSnapshot.output_compression }
                  : {}),
            background: overrides.background ?? formSnapshot.background,
            moderation: overrides.moderation ?? formSnapshot.moderation,
            imageFiles,
            maskFile: null,
            model: taskModel,
            providerInstanceId:
                overrides.providerInstanceId ??
                getImageModel(taskModel, customImageModels).instanceId ??
                formSnapshot.providerInstanceId,
            providerOptions: formSnapshot.providerOptions,
            videoCatalogEntryId,
            ...visionTextFields
        };
        if (taskOutputFormat === 'png') {
            delete formData.output_compression;
        }

        return {
            ...buildSubmitParams(formData),
            batchId: plan.batchId,
            batchIndex: index + 1,
            batchTotal: enabledTasks.length,
            batchLabel,
            ...imageEditBatchMeta
        };
    });

    return { paramsList, ignoredOverrideFields: Array.from(ignoredOverrideFields) };
}

export function evaluateBatchPreviewCompatibility(args: {
    batchPreviewPlan: BatchPlan | null;
    batchImageEditRuntime: BatchImageEditRuntime | null;
    batchPreviewFormSnapshot: BatchPlanFormSnapshot;
    editImageFiles: File[];
    customImageModels: StoredCustomImageModel[];
    getImageReferenceNotice: ImageReferenceNoticeFormatter;
    t: WorkbenchTranslate;
}): string | null {
    const {
        batchPreviewPlan,
        batchImageEditRuntime,
        batchPreviewFormSnapshot,
        editImageFiles,
        customImageModels,
        getImageReferenceNotice,
        t
    } = args;

    if (!batchPreviewPlan) return null;

    const batchPreviewImageEditPlan = isBatchImageEditPlan(batchPreviewPlan) ? batchPreviewPlan : null;
    const batchPreviewModelDefinition = getImageModel(
        batchPreviewFormSnapshot.model as EditingFormData['model'],
        customImageModels
    );

    if (batchPreviewImageEditPlan) {
        if (!batchImageEditRuntime || batchImageEditRuntime.inputs.length === 0) {
            return t('batch.imageEdit.error.filesMissing');
        }
        if (!batchPreviewModelDefinition.supportsEditing) {
            return t('batch.error.editUnsupported');
        }
        if (batchPreviewImageEditPlan.sharedReferenceImageCount > 0 && editImageFiles.length === 0) {
            return t('batch.error.sourceImagesMissing');
        }

        const runtimeInputById = new Map(batchImageEditRuntime.inputs.map((input) => [input.id, input]));
        const imageReferenceConstraints = getImageReferenceConstraints(batchPreviewFormSnapshot.model, {
            customImageModels,
            outputCount: batchPreviewFormSnapshot.n
        });
        for (const task of batchPreviewImageEditPlan.tasks as BatchImageEditPlanItem[]) {
            if (!task.enabled || !task.prompt.trim()) continue;
            const runtimeInput = runtimeInputById.get(task.inputImageId);
            if (!runtimeInput) return t('batch.imageEdit.error.filesMissing');
            const validation = validateImageReferenceFiles(
                [runtimeInput.file, ...editImageFiles],
                imageReferenceConstraints
            );
            if (!validation.valid) return getImageReferenceNotice(validation.issue);
        }
        return null;
    }

    if (batchPreviewPlan.sourceImageCount <= 0) return null;
    if (editImageFiles.length === 0) return t('batch.error.sourceImagesMissing');
    return batchPreviewModelDefinition.supportsEditing ? null : t('batch.error.editUnsupported');
}
