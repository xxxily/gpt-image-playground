import type { EditingFormData, EditingFormProps, WorkbenchTaskMode } from '@/components/editing-form/editing-form.types';
import { GEMINI_LEGACY_SIZE_PRESETS, type TranslateFn } from '@/components/editing-form/helpers';
import type { AppConfig } from '@/lib/config';
import type { GptImageModel } from '@/lib/cost-utils';
import type { ImageModelDefinition, ImageProviderId, StoredCustomImageModel } from '@/lib/model-registry';
import {
    resolveModelSpec,
    type GeminiThinkingLevelOption,
    type ImageComplexityOption,
    type ImageOutputFormatOption,
    type ImageQualityOption,
    type ModelSpec,
    type ModelTier
} from '@/lib/models';
import { getGeminiSizeOptions, type ProviderSizeOption } from '@/lib/provider-advanced-options';
import { getProviderEndpointCompatibilityFamily } from '@/lib/provider-model-binding';
import {
    findImageEndpoint,
    findModelCatalogEntry,
    getCatalogEntryId,
    getDefaultEndpointNameForImageProvider,
    getDefaultImageEndpointId,
    getEndpointImageModels,
    getModelCatalogEntriesForTask,
    imageProviderToEndpointKind,
    imageProviderToEndpointProtocol,
    resolveDefaultModelCatalogEntry,
    resolveVisionTextCatalogSelection,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import { isScenarioSizeSupportedValue } from '@/lib/scenario-image-sizes';
import { getPresetDimensions } from '@/lib/size-utils';
import { VISION_TEXT_DETAIL_LABELS, VISION_TEXT_TASK_TYPE_LABELS } from '@/lib/vision-text-types';

export function resolveSelectedImageEndpoint(
    appConfig: AppConfig,
    imageEndpoints: ProviderEndpoint[],
    provider: ImageProviderId,
    providerInstanceId: string
): ProviderEndpoint {
    const matched = findImageEndpoint(appConfig.providerEndpoints, provider, providerInstanceId);
    if (matched) return matched;
    if (imageEndpoints[0]) return imageEndpoints[0];
    return {
        id: getDefaultImageEndpointId(provider),
        provider: imageProviderToEndpointKind(provider),
        name: getDefaultEndpointNameForImageProvider(provider, ''),
        apiKey: '',
        apiBaseUrl: '',
        protocol: imageProviderToEndpointProtocol(provider),
        enabled: true
    };
}

export function buildEndpointCatalogEntries(
    appConfig: AppConfig,
    capability: 'vision.text' | 'image.edit' | 'image.generate',
    endpoint: ProviderEndpoint
): ModelCatalogEntry[] {
    const catalogEntries = getModelCatalogEntriesForTask(appConfig, capability, {
        providerEndpointId: endpoint.id
    });
    if (catalogEntries.length > 0) return catalogEntries;

    return getEndpointImageModels(endpoint, appConfig.modelCatalog).map((option) => ({
        id: getCatalogEntryId(endpoint.id, option.id),
        rawModelId: option.id,
        label: option.label,
        providerEndpointId: endpoint.id,
        provider: endpoint.provider,
        source: option.custom ? ('custom' as const) : ('builtin' as const),
        enabled: true,
        capabilities: {
            tasks: option.supportsEditing ? ['image.generate', 'image.edit'] : ['image.generate'],
            inputModalities: option.supportsEditing ? ['text', 'image'] : ['text'],
            outputModalities: ['image'],
            features: {
                streaming: option.supportsStreaming,
                imageMask: option.supportsMask,
                customImageSize: option.supportsCustomSize,
                outputFormat: option.supportsOutputFormat,
                outputCompression: option.supportsCompression,
                background: option.supportsBackground,
                moderation: option.supportsModeration
            }
        },
        capabilityConfidence: option.custom ? 'medium' : 'high'
    }));
}

export function resolveVisionTextModelInfo(
    appConfig: AppConfig,
    visionTextProviderInstanceId: string,
    t: TranslateFn
) {
    const selectedVisionTextCatalogSelection = resolveVisionTextCatalogSelection(appConfig, {
        providerEndpointId: visionTextProviderInstanceId || undefined
    });
    const selectedVisionTextEndpoint = selectedVisionTextCatalogSelection.endpoint;
    const selectedVisionTextEntry = selectedVisionTextCatalogSelection.catalogEntry;
    const selectedVisionTextEndpointName =
        selectedVisionTextEndpoint?.name ||
        selectedVisionTextEndpoint?.id ||
        t('workbench.visionText.model.noEndpoint');
    const selectedVisionTextModelLabel =
        selectedVisionTextEntry?.displayLabel ||
        selectedVisionTextEntry?.label ||
        selectedVisionTextCatalogSelection.modelId ||
        t('workbench.visionText.model.noModel');
    const selectedVisionTextFamily = selectedVisionTextEndpoint
        ? getProviderEndpointCompatibilityFamily(selectedVisionTextEndpoint)
        : null;
    const selectedVisionTextFamilyLabel =
        selectedVisionTextFamily === 'anthropic-compatible'
            ? t('settings.modelBinding.familyAnthropic')
            : selectedVisionTextFamily === 'openai-compatible'
              ? t('settings.modelBinding.familyOpenAI')
              : t('workbench.visionText.model.noEndpoint');
    const hasVisionTextModelBinding = Boolean(
        selectedVisionTextEndpoint &&
        selectedVisionTextEntry &&
        selectedVisionTextCatalogSelection.modelId &&
        selectedVisionTextEntry.providerEndpointId === selectedVisionTextEndpoint.id
    );

    return {
        selectedVisionTextCatalogSelection,
        selectedVisionTextEndpoint,
        selectedVisionTextEndpointName,
        selectedVisionTextModelLabel,
        selectedVisionTextFamilyLabel,
        hasVisionTextModelBinding
    };
}

export function resolveVideoModelSelection(
    appConfig: AppConfig,
    videoCatalogEntryId: string,
    isImageToVideoMode: boolean
) {
    const videoTaskCapability = isImageToVideoMode ? 'video.imageToVideo' : 'video.generate';
    const videoModelSelectItems = getModelCatalogEntriesForTask(appConfig, videoTaskCapability);
    const explicitEntry = videoCatalogEntryId
        ? findModelCatalogEntry(appConfig, { catalogEntryId: videoCatalogEntryId })
        : null;
    const selectedVideoCatalogEntry =
        explicitEntry &&
        explicitEntry.enabled !== false &&
        explicitEntry.capabilities.tasks.includes(videoTaskCapability)
            ? explicitEntry
            : resolveDefaultModelCatalogEntry(appConfig, videoTaskCapability) || videoModelSelectItems[0] || null;
    const selectedVideoEndpoint = selectedVideoCatalogEntry
        ? appConfig.providerEndpoints.find(
              (endpoint) => endpoint.id === selectedVideoCatalogEntry.providerEndpointId
          )
        : undefined;

    return {
        videoModelSelectItems,
        selectedVideoCatalogEntry,
        selectedVideoEndpoint
    };
}

export function resolveNextNormalizedEditSize(params: {
    editModel: GptImageModel;
    editSize: EditingFormData['size'];
    customImageModels: readonly StoredCustomImageModel[];
    showOpenAIResolutionSizeControls: boolean;
    showGeminiResolutionSizeControls: boolean;
}): EditingFormData['size'] | null {
    const {
        editModel,
        editSize,
        customImageModels,
        showOpenAIResolutionSizeControls,
        showGeminiResolutionSizeControls
    } = params;

    if (
        showGeminiResolutionSizeControls &&
        (editSize === 'square' || editSize === 'landscape' || editSize === 'portrait')
    ) {
        return GEMINI_LEGACY_SIZE_PRESETS[editSize as keyof typeof GEMINI_LEGACY_SIZE_PRESETS];
    }
    if (
        showGeminiResolutionSizeControls &&
        editSize !== 'auto' &&
        !isScenarioSizeSupportedValue(editModel, editSize, customImageModels)
    ) {
        return 'auto';
    }
    if (
        showOpenAIResolutionSizeControls &&
        (editSize === 'square' || editSize === 'landscape' || editSize === 'portrait')
    ) {
        return (getPresetDimensions(editSize, editModel, customImageModels) as EditingFormData['size']) || 'auto';
    }
    if (
        !showOpenAIResolutionSizeControls &&
        !showGeminiResolutionSizeControls &&
        !isScenarioSizeSupportedValue(editModel, editSize, customImageModels)
    ) {
        return 'auto';
    }
    return null;
}

export type ModelUiCapabilities = {
    modelSpec: ModelSpec | null;
    modelTier: ModelTier | null;
    modelUiNoteKey: string | null;
    qualityOptions: readonly ImageQualityOption[];
    complexityOptions: readonly ImageComplexityOption[];
    uiOutputFormats: readonly EditingFormData['output_format'][];
    geminiSizeOptions: readonly ProviderSizeOption[];
    geminiThinkingLevels: readonly GeminiThinkingLevelOption[];
    supportsGeminiGoogleSearch: boolean;
    showGenerationOptions: boolean;
    showCustomSizeInput: boolean;
    showQualityControls: boolean;
    showComplexityControls: boolean;
    showOutputFormatControls: boolean;
    showBackgroundControls: boolean;
    showModerationControls: boolean;
    showOpenAIResolutionSizeControls: boolean;
    showGeminiResolutionSizeControls: boolean;
    showLegacySizeControls: boolean;
    showCompression: boolean;
    transparentDisallowsJpeg: boolean;
};

const DEFAULT_UI_OUTPUT_FORMATS: readonly EditingFormData['output_format'][] = ['png', 'jpeg', 'webp'];
const DEFAULT_QUALITY_OPTIONS: readonly ImageQualityOption[] = ['auto', 'low', 'medium', 'high'];

export function resolveModelUiCapabilities(params: {
    editModel: GptImageModel;
    modelDefinition: ImageModelDefinition;
    selectedProvider: ImageProviderId;
    effectiveTaskMode: WorkbenchTaskMode;
    isImageEditMode: boolean;
    outputFormat: EditingFormData['output_format'];
}): ModelUiCapabilities {
    const { editModel, modelDefinition, selectedProvider, effectiveTaskMode, isImageEditMode, outputFormat } = params;
    const modelSpec = resolveModelSpec(String(editModel));
    const imageSpec = modelSpec?.image;
    const showGenerationOptions = effectiveTaskMode === 'image-generate';

    const qualityOptions: readonly ImageQualityOption[] =
        imageSpec?.qualityOptions && imageSpec.qualityOptions.length > 0
            ? imageSpec.qualityOptions
            : modelDefinition.supportsQuality
              ? DEFAULT_QUALITY_OPTIONS
              : [];

    const complexityOptions: readonly ImageComplexityOption[] = imageSpec?.complexityOptions ?? [];

    const rawUiFormats = imageSpec?.uiOutputFormats ?? DEFAULT_UI_OUTPUT_FORMATS;
    const uiOutputFormats = rawUiFormats.filter(
        (fmt): fmt is EditingFormData['output_format'] => fmt === 'png' || fmt === 'jpeg' || fmt === 'webp'
    );
    const resolvedUiOutputFormats = uiOutputFormats.length > 0 ? uiOutputFormats : DEFAULT_UI_OUTPUT_FORMATS;

    const geminiSizeOptions = selectedProvider === 'google' ? getGeminiSizeOptions(editModel) : [];
    const geminiThinkingLevels: readonly GeminiThinkingLevelOption[] =
        imageSpec?.providerExtensions?.geminiThinkingLevels ?? [];
    const supportsGeminiGoogleSearch = imageSpec?.providerExtensions?.geminiGoogleSearch === true;

    const uiNoteKeys = imageSpec?.uiNoteKeys;
    const modelUiNoteKey =
        (isImageEditMode ? uiNoteKeys?.edit ?? uiNoteKeys?.generate : uiNoteKeys?.generate) ??
        (modelSpec?.id === 'gemini-nano-banana-3'
            ? 'models.note.nanoBanana3'
            : modelSpec?.id === 'doubao-seedream-5-5-261028'
              ? 'models.note.seedream55'
              : null);

    const showCustomSizeInput = modelDefinition.supportsCustomSize && selectedProvider === 'openai';
    const showQualityControls = qualityOptions.length > 0;
    const showComplexityControls = complexityOptions.length > 0;
    const showOutputFormatControls =
        (showGenerationOptions || (isImageEditMode && selectedProvider === 'openai' && modelDefinition.supportsBackground)) &&
        modelDefinition.supportsOutputFormat &&
        selectedProvider !== 'seedream' &&
        resolvedUiOutputFormats.length > 1;
    const showBackgroundControls = modelDefinition.supportsBackground && selectedProvider !== 'seedream';
    const showModerationControls = showGenerationOptions && modelDefinition.supportsModeration;
    const showOpenAIResolutionSizeControls = selectedProvider === 'openai' && modelDefinition.supportsCustomSize;
    const showGeminiResolutionSizeControls = selectedProvider === 'google';
    const showLegacySizeControls = selectedProvider === 'openai' && !showOpenAIResolutionSizeControls;
    const showCompression =
        showGenerationOptions &&
        modelDefinition.supportsCompression &&
        (outputFormat === 'jpeg' || outputFormat === 'webp');

    const transparentCompatibleFormats: readonly ImageOutputFormatOption[] | undefined =
        imageSpec?.transparentCompatibleFormats;
    const transparentDisallowsJpeg = Boolean(
        selectedProvider === 'openai' &&
            modelDefinition.supportsBackground &&
            (!transparentCompatibleFormats || !transparentCompatibleFormats.includes('jpeg'))
    );

    return {
        modelSpec,
        modelTier: modelSpec?.tier ?? null,
        modelUiNoteKey,
        qualityOptions,
        complexityOptions,
        uiOutputFormats: resolvedUiOutputFormats,
        geminiSizeOptions,
        geminiThinkingLevels,
        supportsGeminiGoogleSearch,
        showGenerationOptions,
        showCustomSizeInput,
        showQualityControls,
        showComplexityControls,
        showOutputFormatControls,
        showBackgroundControls,
        showModerationControls,
        showOpenAIResolutionSizeControls,
        showGeminiResolutionSizeControls,
        showLegacySizeControls,
        showCompression,
        transparentDisallowsJpeg
    };
}

export function buildModelConfigSummary(params: {
    isVisionTextMode: boolean;
    isImageEditMode: boolean;
    hasVisionTextModelBinding: boolean;
    selectedVisionTextEndpointName: string;
    selectedVisionTextModelLabel: string;
    visionTextTaskType: EditingFormProps['visionTextTaskType'];
    visionTextDetail: EditingFormProps['visionTextDetail'];
    selectedImageEndpointName: string;
    selectedProvider: ImageProviderId;
    modelDefinition: ImageModelDefinition;
    seedreamSize: string;
    sensenovaSize: string;
    editSize: EditingFormData['size'];
    editCustomWidth: number;
    editCustomHeight: number;
    editQuality: EditingFormData['quality'];
    editImageCount: number;
    customSizeInvalid: boolean;
    providerOptionsInvalid: boolean;
    t: TranslateFn;
}) {
    const {
        isVisionTextMode,
        isImageEditMode,
        hasVisionTextModelBinding,
        selectedVisionTextEndpointName,
        selectedVisionTextModelLabel,
        visionTextTaskType,
        visionTextDetail,
        selectedImageEndpointName,
        selectedProvider,
        modelDefinition,
        seedreamSize,
        sensenovaSize,
        editSize,
        editCustomWidth,
        editCustomHeight,
        editQuality,
        editImageCount,
        customSizeInvalid,
        providerOptionsInvalid,
        t
    } = params;

    const advancedSizeSummary =
        selectedProvider === 'seedream'
            ? seedreamSize || modelDefinition.defaultSize || t('editingForm.modelDefault')
            : selectedProvider === 'sensenova'
              ? sensenovaSize || modelDefinition.defaultSize || t('editingForm.modelDefault')
              : editSize === 'custom'
                ? editCustomWidth > 0 && editCustomHeight > 0
                    ? `${editCustomWidth}×${editCustomHeight}`
                    : t('editingForm.customSizePending')
                : editSize;

    const modeUnsupportedMessage =
        isImageEditMode && !modelDefinition.supportsEditing
            ? t('editingForm.modelDoesNotSupportEditing', { model: modelDefinition.label })
            : null;
    const maskUnsupportedMessage =
        isImageEditMode && modelDefinition.supportsEditing && !modelDefinition.supportsMask
            ? t('editingForm.modelSupportsReferenceButNotMask', { model: modelDefinition.label })
            : null;

    const configSummaryNeedsAttention = !isVisionTextMode && (customSizeInvalid || providerOptionsInvalid);
    const configSummaryText = isVisionTextMode
        ? `${hasVisionTextModelBinding ? `${selectedVisionTextEndpointName} / ${selectedVisionTextModelLabel}` : t('workbench.visionText.model.unconfigured')} · ${VISION_TEXT_TASK_TYPE_LABELS[visionTextTaskType]} · ${VISION_TEXT_DETAIL_LABELS[visionTextDetail]}`
        : t('editingForm.imageConfigSummary', {
              provider: selectedImageEndpointName,
              model: modelDefinition.label,
              size: advancedSizeSummary,
              quality: editQuality,
              count: editImageCount
          });
    const configSummaryFullText = configSummaryNeedsAttention
        ? t('editingForm.configSummaryNeedsFixes', { summary: configSummaryText })
        : configSummaryText;

    const streamingDisabled = editImageCount > 1 || !modelDefinition.supportsStreaming;
    const streamingHint = !modelDefinition.supportsStreaming
        ? t('editingForm.streaming.unsupportedProvider', { provider: modelDefinition.providerLabel })
        : editImageCount > 1
          ? t('editingForm.streamingOnlySingleImage')
          : t('editingForm.streamingPreviewDescription');

    return {
        modeUnsupportedMessage,
        maskUnsupportedMessage,
        configSummaryNeedsAttention,
        configSummaryText,
        configSummaryFullText,
        streamingDisabled,
        streamingHint
    };
}
