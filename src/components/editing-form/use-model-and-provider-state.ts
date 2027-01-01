'use client';

import type { EditingFormData, EditingFormProps, WorkbenchTaskMode } from '@/components/editing-form/editing-form.types';
import type { TranslateFn } from '@/components/editing-form/helpers';
import {
    buildEndpointCatalogEntries,
    buildModelConfigSummary,
    resolveModelUiCapabilities,
    resolveNextNormalizedEditSize,
    resolveSelectedImageEndpoint,
    resolveVideoModelSelection,
    resolveVisionTextModelInfo
} from '@/components/editing-form/model-state-helpers';
import { useProviderOptionsState } from '@/components/editing-form/use-provider-options-state';
import type { BatchPlanFormSnapshot } from '@/lib/batch-plan-draft';
import type { GptImageModel } from '@/lib/cost-utils';
import {
    formatAllowedImageReferenceTypes,
    getImageReferenceAccept,
    getImageReferenceConstraints
} from '@/lib/image-reference-limits';
import { getImageModel, isImageModelId } from '@/lib/model-registry';
import {
    findModelCatalogEntry,
    getCatalogEntryId,
    getImageEndpoints,
    getImageProviderForEndpoint,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import { isScenarioSizeSupportedValue } from '@/lib/scenario-image-sizes';
import { validateGptImage2Size } from '@/lib/size-utils';
import type { ImageComplexity } from '@/types/history';
import * as React from 'react';

type UseModelAndProviderStateParams = Pick<
    EditingFormProps,
    | 'appConfig'
    | 'customImageModels'
    | 'editModel'
    | 'setEditModel'
    | 'providerInstanceId'
    | 'setProviderInstanceId'
    | 'videoCatalogEntryId'
    | 'setVideoCatalogEntryId'
    | 'taskMode'
    | 'setTaskMode'
    | 'visionTextProviderInstanceId'
    | 'visionTextTaskType'
    | 'visionTextDetail'
    | 'imageFiles'
    | 'editN'
    | 'editSize'
    | 'setEditSize'
    | 'scenarioSelectedEditSize'
    | 'setScenarioSelectedEditSize'
    | 'editCustomWidth'
    | 'setEditCustomWidth'
    | 'editCustomHeight'
    | 'setEditCustomHeight'
    | 'editQuality'
    | 'setEditQuality'
    | 'editComplexity'
    | 'setEditComplexity'
    | 'outputFormat'
    | 'setOutputFormat'
    | 'compression'
    | 'setCompression'
    | 'background'
    | 'setBackground'
    | 'moderation'
    | 'setModeration'
    | 'enableStreaming'
    | 'setEnableStreaming'
    | 'setPartialImages'
> & {
    t: TranslateFn;
};

export function useModelAndProviderState(params: UseModelAndProviderStateParams) {
    const {
        appConfig,
        customImageModels = [],
        editModel,
        setEditModel,
        providerInstanceId,
        setProviderInstanceId,
        videoCatalogEntryId,
        setVideoCatalogEntryId,
        taskMode,
        setTaskMode,
        visionTextProviderInstanceId,
        visionTextTaskType,
        visionTextDetail,
        imageFiles,
        editN,
        editSize,
        setEditSize,
        scenarioSelectedEditSize,
        setScenarioSelectedEditSize,
        editCustomWidth,
        setEditCustomWidth,
        editCustomHeight,
        setEditCustomHeight,
        editQuality,
        setEditQuality,
        editComplexity: propEditComplexity,
        setEditComplexity: propSetEditComplexity,
        outputFormat,
        setOutputFormat,
        compression,
        setCompression,
        background,
        setBackground,
        moderation,
        setModeration,
        enableStreaming,
        setEnableStreaming,
        setPartialImages,
        t
    } = params;

    const [localComplexity, setLocalComplexity] = React.useState<ImageComplexity>('high');
    const editComplexity = propEditComplexity ?? localComplexity;
    const setEditComplexity = propSetEditComplexity ?? setLocalComplexity;

    const previousHasSourceImagesRef = React.useRef(false);
    const hasSourceImages = imageFiles.length > 0;
    const isVisionTextMode = taskMode === 'image-to-text';
    const isImageEditMode = taskMode === 'image-edit' && hasSourceImages;
    const isTextToVideoMode = taskMode === 'text-to-video';
    const isImageToVideoMode = taskMode === 'image-to-video';
    const isAnyVideoMode = isTextToVideoMode || isImageToVideoMode;

    const modelDefinition = getImageModel(editModel, customImageModels);
    const editImageCount = editN[0];

    const referenceImageConstraints = React.useMemo(
        () => getImageReferenceConstraints(editModel, { customImageModels, outputCount: editImageCount }),
        [customImageModels, editImageCount, editModel]
    );
    const referenceImageAccept = React.useMemo(
        () => getImageReferenceAccept(referenceImageConstraints),
        [referenceImageConstraints]
    );
    const referenceImageTypesLabel = React.useMemo(
        () => formatAllowedImageReferenceTypes(referenceImageConstraints),
        [referenceImageConstraints]
    );

    const imageEndpoints = React.useMemo(
        () => getImageEndpoints(appConfig.providerEndpoints),
        [appConfig.providerEndpoints]
    );
    const selectedImageEndpoint = React.useMemo<ProviderEndpoint>(
        () => resolveSelectedImageEndpoint(appConfig, imageEndpoints, modelDefinition.provider, providerInstanceId),
        [appConfig, imageEndpoints, modelDefinition.provider, providerInstanceId]
    );

    const selectedProvider = getImageProviderForEndpoint(selectedImageEndpoint) ?? modelDefinition.provider;
    const providerOptionsState = useProviderOptionsState(editModel, selectedProvider);

    const currentTaskModelCapability = isVisionTextMode
        ? 'vision.text'
        : isImageEditMode
          ? 'image.edit'
          : 'image.generate';

    const getProviderModelSelectItemsForEndpoint = React.useCallback(
        (endpoint: ProviderEndpoint): ModelCatalogEntry[] =>
            buildEndpointCatalogEntries(appConfig, currentTaskModelCapability, endpoint),
        [appConfig, currentTaskModelCapability]
    );

    const providerModelSelectItems = React.useMemo<ModelCatalogEntry[]>(
        () => getProviderModelSelectItemsForEndpoint(selectedImageEndpoint),
        [getProviderModelSelectItemsForEndpoint, selectedImageEndpoint]
    );
    const selectedEditCatalogEntryId = React.useMemo(
        () => getCatalogEntryId(selectedImageEndpoint.id, editModel),
        [editModel, selectedImageEndpoint.id]
    );

    const visionTextInfo = React.useMemo(
        () => resolveVisionTextModelInfo(appConfig, visionTextProviderInstanceId, t),
        [appConfig, t, visionTextProviderInstanceId]
    );

    const { videoModelSelectItems, selectedVideoCatalogEntry, selectedVideoEndpoint } = React.useMemo(
        () => resolveVideoModelSelection(appConfig, videoCatalogEntryId, isImageToVideoMode),
        [appConfig, isImageToVideoMode, videoCatalogEntryId]
    );

    const effectiveTaskMode: WorkbenchTaskMode = isVisionTextMode
        ? 'image-to-text'
        : isAnyVideoMode
          ? hasSourceImages
              ? 'image-to-video'
              : 'text-to-video'
          : isImageEditMode
            ? 'image-edit'
            : 'image-generate';

    const capabilities = React.useMemo(
        () =>
            resolveModelUiCapabilities({
                editModel,
                modelDefinition,
                selectedProvider,
                effectiveTaskMode,
                isImageEditMode,
                outputFormat
            }),
        [editModel, effectiveTaskMode, isImageEditMode, modelDefinition, outputFormat, selectedProvider]
    );

    const effectiveQuality =
        capabilities.qualityOptions.length > 0 && !capabilities.qualityOptions.includes(editQuality)
            ? 'auto'
            : editQuality;

    const customSizeValidation = React.useMemo(
        () =>
            editSize === 'custom' ? validateGptImage2Size(editCustomWidth, editCustomHeight) : { valid: true as const },
        [editSize, editCustomWidth, editCustomHeight]
    );
    const customSizeInvalid = editSize === 'custom' && !customSizeValidation.valid;

    const summary = buildModelConfigSummary({
        isVisionTextMode,
        isImageEditMode,
        hasVisionTextModelBinding: visionTextInfo.hasVisionTextModelBinding,
        selectedVisionTextEndpointName: visionTextInfo.selectedVisionTextEndpointName,
        selectedVisionTextModelLabel: visionTextInfo.selectedVisionTextModelLabel,
        visionTextTaskType,
        visionTextDetail,
        selectedImageEndpointName: selectedImageEndpoint.name,
        selectedProvider,
        modelDefinition,
        seedreamSize: providerOptionsState.seedreamSize,
        sensenovaSize: providerOptionsState.sensenovaSize,
        editSize,
        editCustomWidth,
        editCustomHeight,
        editQuality: effectiveQuality,
        editImageCount,
        customSizeInvalid,
        providerOptionsInvalid: providerOptionsState.providerOptionsInvalid,
        t
    });

    const buildBatchFormSnapshot = React.useCallback(
        (): BatchPlanFormSnapshot => ({
            taskMode: effectiveTaskMode === 'image-edit' ? 'image-edit' : 'image-generate',
            n: editImageCount,
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: effectiveQuality,
            ...(capabilities.showComplexityControls ? { complexity: editComplexity } : {}),
            output_format: outputFormat,
            ...(capabilities.showCompression ? { output_compression: compression[0] } : {}),
            background,
            moderation,
            model: editModel,
            providerInstanceId: selectedImageEndpoint.id,
            ...(Object.keys(providerOptionsState.effectiveProviderOptions).length > 0
                ? { providerOptions: providerOptionsState.effectiveProviderOptions }
                : {})
        }),
        [
            background,
            capabilities.showComplexityControls,
            capabilities.showCompression,
            compression,
            editComplexity,
            editCustomHeight,
            editCustomWidth,
            editImageCount,
            editModel,
            editSize,
            effectiveQuality,
            effectiveTaskMode,
            moderation,
            outputFormat,
            providerOptionsState.effectiveProviderOptions,
            selectedImageEndpoint.id
        ]
    );

    const handleSetEditModel = React.useCallback(
        (v: string) => {
            const catalogEntry =
                findModelCatalogEntry(appConfig, { catalogEntryId: v }) ||
                findModelCatalogEntry(appConfig, { providerEndpointId: selectedImageEndpoint.id, rawModelId: v });
            if (catalogEntry) {
                setScenarioSelectedEditSize(null);
                setEditModel(catalogEntry.rawModelId as GptImageModel);
                return;
            }
            if (isImageModelId(v)) {
                setScenarioSelectedEditSize(null);
                setEditModel(v);
            }
        },
        [appConfig, selectedImageEndpoint.id, setEditModel, setScenarioSelectedEditSize]
    );

    const handleSetProviderInstance = React.useCallback(
        (value: string) => {
            const endpoint = imageEndpoints.find((item) => item.id === value);
            if (!endpoint) return;
            setProviderInstanceId(endpoint.id);
            const models = getProviderModelSelectItemsForEndpoint(endpoint);
            if (models.length > 0 && !models.some((option) => option.rawModelId === editModel)) {
                setScenarioSelectedEditSize(null);
                setEditModel(models[0].rawModelId as GptImageModel);
            }
        },
        [
            editModel,
            getProviderModelSelectItemsForEndpoint,
            imageEndpoints,
            setEditModel,
            setProviderInstanceId,
            setScenarioSelectedEditSize
        ]
    );

    const handleSetVideoModel = React.useCallback(
        (value: string) => {
            const catalogEntry = findModelCatalogEntry(appConfig, { catalogEntryId: value });
            if (!catalogEntry) return;
            setVideoCatalogEntryId(catalogEntry.id);
            setProviderInstanceId(catalogEntry.providerEndpointId);
        },
        [appConfig, setProviderInstanceId, setVideoCatalogEntryId]
    );

    const handleToggleVisionTextMode = React.useCallback(() => {
        setTaskMode((current) =>
            current === 'image-to-text' ? (hasSourceImages ? 'image-edit' : 'image-generate') : 'image-to-text'
        );
    }, [hasSourceImages, setTaskMode]);

    const handleToggleVideoMode = React.useCallback(() => {
        setTaskMode((current) =>
            current === 'text-to-video' || current === 'image-to-video'
                ? hasSourceImages
                    ? 'image-edit'
                    : 'image-generate'
                : hasSourceImages
                  ? 'image-to-video'
                  : 'text-to-video'
        );
    }, [hasSourceImages, setTaskMode]);

    const handleSetEditSize = React.useCallback(
        (v: string) => setEditSize(v as EditingFormData['size']),
        [setEditSize]
    );
    const handleSetEditQuality = React.useCallback(
        (v: string) => setEditQuality(v as EditingFormData['quality']),
        [setEditQuality]
    );
    const handleSetEditComplexity = React.useCallback(
        (v: string) => {
            if (v === 'low' || v === 'medium' || v === 'high') setEditComplexity(v);
        },
        [setEditComplexity]
    );
    const handleSetOutputFormat = React.useCallback(
        (v: string) => setOutputFormat(v as EditingFormData['output_format']),
        [setOutputFormat]
    );
    const handleSetBackground = React.useCallback(
        (v: string) => {
            const nextBg = v as EditingFormData['background'];
            setBackground(nextBg);
            if (nextBg === 'transparent' && capabilities.transparentDisallowsJpeg && outputFormat === 'jpeg') {
                setOutputFormat('png');
            }
        },
        [capabilities.transparentDisallowsJpeg, outputFormat, setBackground, setOutputFormat]
    );
    const handleSetModeration = React.useCallback(
        (v: string) => setModeration(v as EditingFormData['moderation']),
        [setModeration]
    );
    const handleSetEditCustomWidth = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            setScenarioSelectedEditSize(null);
            setEditCustomWidth(parseInt(e.target.value, 10) || 0);
        },
        [setEditCustomWidth, setScenarioSelectedEditSize]
    );
    const handleSetEditCustomHeight = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            setScenarioSelectedEditSize(null);
            setEditCustomHeight(parseInt(e.target.value, 10) || 0);
        },
        [setEditCustomHeight, setScenarioSelectedEditSize]
    );
    const handleApplyEditCustomSize = React.useCallback(
        (width: number, height: number) => {
            setEditCustomWidth(width);
            setEditCustomHeight(height);
        },
        [setEditCustomWidth, setEditCustomHeight]
    );
    const handleSetEnableStreaming = React.useCallback(
        (checked: boolean | string) => setEnableStreaming(!!checked),
        [setEnableStreaming]
    );
    const handleSetPartialImages = React.useCallback(
        (v: string) => setPartialImages(Number(v) as 1 | 2 | 3),
        [setPartialImages]
    );
    const handleSetCompression = React.useCallback((v: number[]) => setCompression(v), [setCompression]);

    React.useEffect(() => {
        if (selectedImageEndpoint.id !== providerInstanceId) setProviderInstanceId(selectedImageEndpoint.id);
    }, [providerInstanceId, selectedImageEndpoint.id, setProviderInstanceId]);

    React.useEffect(() => {
        const hadSourceImages = previousHasSourceImagesRef.current;
        if (!hasSourceImages) {
            previousHasSourceImagesRef.current = false;
            if (taskMode === 'image-edit') setTaskMode('image-generate');
            return;
        }
        if (!hadSourceImages && taskMode === 'image-generate') setTaskMode('image-edit');
        previousHasSourceImagesRef.current = true;
    }, [hasSourceImages, setTaskMode, taskMode]);

    React.useEffect(() => {
        if (providerModelSelectItems.length === 0) return;
        if (providerModelSelectItems.some((option) => option.rawModelId === editModel)) return;
        setScenarioSelectedEditSize(null);
        setEditModel(providerModelSelectItems[0].rawModelId as GptImageModel);
    }, [editModel, providerModelSelectItems, setEditModel, setScenarioSelectedEditSize]);

    React.useEffect(() => {
        if (summary.streamingDisabled && enableStreaming) setEnableStreaming(false);
    }, [summary.streamingDisabled, enableStreaming, setEnableStreaming]);

    React.useEffect(() => {
        if (!capabilities.showCustomSizeInput && editSize === 'custom') {
            setScenarioSelectedEditSize(null);
            setEditSize('auto');
        }
    }, [capabilities.showCustomSizeInput, editSize, setEditSize, setScenarioSelectedEditSize]);

    React.useEffect(() => {
        const nextSize = resolveNextNormalizedEditSize({
            editModel,
            editSize,
            customImageModels,
            showOpenAIResolutionSizeControls: capabilities.showOpenAIResolutionSizeControls,
            showGeminiResolutionSizeControls: capabilities.showGeminiResolutionSizeControls
        });
        if (nextSize) {
            setScenarioSelectedEditSize(null);
            setEditSize(nextSize);
        }
    }, [
        capabilities.showGeminiResolutionSizeControls,
        capabilities.showOpenAIResolutionSizeControls,
        customImageModels,
        editModel,
        editSize,
        setEditSize,
        setScenarioSelectedEditSize
    ]);

    React.useEffect(() => {
        if (!scenarioSelectedEditSize) return;
        if (
            scenarioSelectedEditSize !== editSize ||
            !isScenarioSizeSupportedValue(editModel, scenarioSelectedEditSize, customImageModels)
        ) {
            setScenarioSelectedEditSize(null);
        }
    }, [customImageModels, editModel, editSize, scenarioSelectedEditSize, setScenarioSelectedEditSize]);

    React.useEffect(() => {
        if (!modelDefinition.supportsBackground && background === 'transparent') setBackground('auto');
    }, [modelDefinition.supportsBackground, background, setBackground]);

    React.useEffect(() => {
        if (background === 'transparent' && capabilities.transparentDisallowsJpeg && outputFormat === 'jpeg') {
            setOutputFormat('png');
        }
    }, [background, capabilities.transparentDisallowsJpeg, outputFormat, setOutputFormat]);

    React.useEffect(() => {
        if (effectiveQuality !== editQuality) setEditQuality(effectiveQuality);
    }, [editQuality, effectiveQuality, setEditQuality]);

    return {
        ...providerOptionsState,
        ...visionTextInfo,
        ...capabilities,
        ...summary,
        hasSourceImages,
        isVisionTextMode,
        isImageEditMode,
        isTextToVideoMode,
        isImageToVideoMode,
        isAnyVideoMode,
        effectiveTaskMode,
        modelDefinition,
        editImageCount,
        editComplexity,
        effectiveQuality,
        referenceImageConstraints,
        referenceImageAccept,
        referenceImageTypesLabel,
        imageEndpoints,
        selectedImageEndpoint,
        selectedProvider,
        getProviderModelSelectItemsForEndpoint,
        providerModelSelectItems,
        selectedEditCatalogEntryId,
        videoModelSelectItems,
        selectedVideoCatalogEntry,
        selectedVideoEndpoint,
        customSizeValidation,
        customSizeInvalid,
        buildBatchFormSnapshot,
        handleSetEditModel,
        handleSetProviderInstance,
        handleSetVideoModel,
        handleToggleVisionTextMode,
        handleToggleVideoMode,
        handleSetEditSize,
        handleSetEditQuality,
        handleSetEditComplexity,
        handleSetOutputFormat,
        handleSetBackground,
        handleSetModeration,
        handleSetEditCustomWidth,
        handleSetEditCustomHeight,
        handleApplyEditCustomSize,
        handleSetEnableStreaming,
        handleSetPartialImages,
        handleSetCompression
    };
}
