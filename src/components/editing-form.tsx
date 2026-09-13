'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { ConfigurationRequiredActions } from '@/components/configuration-required-actions';
import { CustomSizeRecommendation } from '@/components/custom-size-recommendation';
import type {
    EditingFormData,
    EditingFormHandle,
    EditingFormProps,
    WorkbenchTaskMode
} from '@/components/editing-form/editing-form.types';
import {
    OpenAIResolutionSizeControls,
    ProviderResolutionSizeControls,
    SizePillButton,
    providerOptionTitle
} from '@/components/editing-form/size-controls';
import { GenerationHeaderAd } from '@/components/generation-header-ad';
import { LocalizedMessage } from '@/components/localized-message';
import { MemoTextarea } from '@/components/memoized-textarea';
import { useNotice } from '@/components/notice-provider';
import { PromptTemplatesDialog } from '@/components/prompt-templates-dialog';
import { ShareDialog } from '@/components/share-dialog';
import { Button } from '@/components/ui/button';
import { CardContent, CardFooter, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { WorkbenchCard } from '@/components/ui/workbench-card';
import { ZoomViewer } from '@/components/zoom-viewer';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { BatchPlanFormSnapshot } from '@/lib/batch-plan-draft';
import { isBelowBreakpoint } from '@/lib/breakpoints';
import { isImageFileLike } from '@/lib/clipboard-images';
import { normalizeHiddenPromptToolbarButtons } from '@/lib/config';
import type { PromptToolbarButtonId } from '@/lib/config';
import {
    CONFIGURATION_REQUIRED_ACTION_KEY,
    CONFIGURATION_REQUIRED_MESSAGE_KEY,
    isConfigurationRequiredMessage
} from '@/lib/configuration-guidance';
import type { GptImageModel } from '@/lib/cost-utils';
import { DEFAULT_PROMPT_TEMPLATE_CATEGORIES, DEFAULT_PROMPT_TEMPLATES } from '@/lib/default-prompt-templates';
import type { AppLanguage } from '@/lib/i18n/language';
import { translateMessage } from '@/lib/i18n/translator';
import {
    formatAllowedImageReferenceTypes,
    getImageReferenceAccept,
    getImageReferenceConstraints,
    getImageReferenceValidationIssueMessageDescriptor,
    selectValidImageReferenceFilesForAdd,
    validateImageReferenceFileDimensions
} from '@/lib/image-reference-limits';
import { getImageModel, getProviderLabel, isImageModelId } from '@/lib/model-registry';
import { clearPromptDraft, getMeaningfulPromptDraft, savePromptDraft } from '@/lib/prompt-draft';
import {
    addPromptHistory,
    clearPromptHistory,
    loadPromptHistory,
    normalizePromptHistoryLimit,
    removePromptHistory,
    type PromptHistoryEntry
} from '@/lib/prompt-history';
import { getPromptPolishErrorMessage, polishPrompt } from '@/lib/prompt-polish';
import { applyShowcasePrompt as applyShowcasePromptText, type ShowcasePromptApplyMode } from '@/lib/showcase-recipe';
import {
    PROMPT_POLISH_PRESETS,
    DEFAULT_POLISHING_PRESET_ID,
    POLISH_PICKER_TOKEN_DEFAULT,
    POLISH_PICKER_TOKEN_TEMPORARY,
    normalizePolishPickerOrder,
    getPolishPresetById,
    normalizePromptPolishPresetId
} from '@/lib/prompt-polish-core';
import { loadUserPromptTemplates } from '@/lib/prompt-template-storage';
import {
    DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
    GEMINI_SIZE_OPTIONS,
    SEEDREAM_RESPONSE_FORMAT_OPTIONS,
    SENSENOVA_SIZE_OPTIONS,
    buildSeedreamProviderOptions,
    getSeedreamCapabilityFlags,
    getSeedreamSizeOptions,
    type SeedreamOptimizePromptMode,
    type SeedreamOutputFormat,
    type SeedreamResponseFormat,
    type SeedreamSequentialImageGeneration
} from '@/lib/provider-advanced-options';
import {
    getProviderInstanceModelDefinitions,
    getSelectedProviderInstance,
    type ProviderInstance
} from '@/lib/provider-instances';
import { getProviderEndpointCompatibilityFamily } from '@/lib/provider-model-binding';
import {
    findModelCatalogEntry,
    getCatalogEntryId,
    getCatalogEntryLabel,
    getModelCatalogEntriesForTask,
    isPendingVideoPlaceholderEntry,
    resolveDefaultModelCatalogEntry,
    type ModelCatalogEntry
} from '@/lib/provider-model-catalog';
import { resolveVisionTextCatalogSelection } from '@/lib/provider-model-catalog';
import { mergeProviderOptions, parseProviderOptionsJson, type ProviderOptions } from '@/lib/provider-options';
import { isScenarioSizeSupportedValue } from '@/lib/scenario-image-sizes';
import { getPresetDimensions, getPresetTooltip, validateGptImage2Size } from '@/lib/size-utils';
import { moveSourceImageItem } from '@/lib/source-image-order';
import { cn } from '@/lib/utils';
import type { VisionTextDetail, VisionTextResponseFormat, VisionTextTaskType } from '@/lib/vision-text-types';
import {
    VISION_TEXT_DETAIL_LABELS,
    VISION_TEXT_TASK_TYPE_DESCRIPTIONS,
    VISION_TEXT_TASK_TYPE_LABELS
} from '@/lib/vision-text-types';
import type { PromptTemplateWithSource } from '@/types/prompt-template';
import {
    Eraser,
    Save,
    Sparkles,
    X,
    ScanEye,
    Film,
    UploadCloud,
    Lock,
    LockOpen,
    HelpCircle,
    Info,
    Maximize2,
    History,
    SlidersHorizontal,
    Search,
    Trash2,
    RotateCcw,
    CheckCircle2,
    AlertTriangle,
    Layers3,
    Settings
} from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

export type {
    EditingFormData,
    EditingFormHandle,
    EditingFormPromptOptions,
    WorkbenchTaskMode
} from '@/components/editing-form/editing-form.types';

type SlashCommandState = {
    triggerStart: number;
    query: string;
    activeIndex: number;
};

type SourceImageDragState = {
    pointerId: number;
    fromIndex: number;
    overIndex: number;
    startX: number;
    startY: number;
    moved: boolean;
    url: string;
    control: HTMLButtonElement;
};

const SUBMIT_COOLDOWN_MS = 1000;
const PROMPT_SIDE_EFFECT_DEBOUNCE_MS = 500;
const SOURCE_IMAGE_DRAG_ACTIVATION_PX = 4;
const SOURCE_IMAGE_CLICK_SUPPRESSION_MS = 350;
const PROVIDER_SIZE_DEFAULT_VALUE = '__model-default__';
const SLASH_COMMAND_PAGE_SIZE = 8;
const GEMINI_LEGACY_SIZE_PRESETS: Record<'square' | 'landscape' | 'portrait', string> = {
    square: '1024x1024',
    landscape: '1264x848',
    portrait: '848x1264'
};

function formatPromptHistoryTime(timestamp: number, language: AppLanguage): string {
    const diffMs = Date.now() - timestamp;
    const minuteMs = 60 * 1000;
    const hourMs = 60 * minuteMs;
    const dayMs = 24 * hourMs;
    const formatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });

    if (diffMs < minuteMs) return translateMessage(language, 'phase4b.justNow');
    if (diffMs < hourMs) return formatter.format(-Math.floor(diffMs / minuteMs), 'minute');
    if (diffMs < dayMs) return formatter.format(-Math.floor(diffMs / hourMs), 'hour');
    return formatter.format(-Math.floor(diffMs / dayMs), 'day');
}

function EditingFormBase(
    {
        onSubmit,
        isPasswordRequiredByBackend,
        clientPasswordHash,
        onOpenPasswordDialog,
        workspaceStatusSlot,
        editModel,
        setEditModel,
        taskMode,
        setTaskMode,
        visionTextProviderInstanceId,
        visionTextTaskType,
        setVisionTextTaskType,
        visionTextDetail,
        setVisionTextDetail,
        visionTextResponseFormat,
        setVisionTextResponseFormat,
        visionTextStreamingEnabled,
        setVisionTextStreamingEnabled,
        visionTextStructuredOutputEnabled,
        setVisionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens,
        setVisionTextMaxOutputTokens,
        visionTextSystemPrompt,
        setVisionTextSystemPrompt,
        imageFiles,
        sourceImagePreviewUrls,
        setImageFiles,
        setSourceImagePreviewUrls,
        maxImages,
        editN,
        setEditN,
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
        outputFormat,
        setOutputFormat,
        compression,
        setCompression,
        background,
        setBackground,
        moderation,
        setModeration,
        editBrushSize,
        setEditBrushSize,
        editShowMaskEditor,
        setEditShowMaskEditor,
        editGeneratedMaskFile,
        setEditGeneratedMaskFile,
        editIsMaskSaved,
        setEditIsMaskSaved,
        editOriginalImageSize,
        setEditOriginalImageSize,
        editDrawnPoints,
        setEditDrawnPoints,
        editMaskPreviewUrl,
        setEditMaskPreviewUrl,
        enableStreaming,
        setEnableStreaming,
        partialImages,
        setPartialImages,
        promptHistoryLimit,
        customImageModels = [],
        appConfig,
        providerInstanceId,
        setProviderInstanceId,
        videoCatalogEntryId,
        setVideoCatalogEntryId,
        clientDirectLinkPriority,
        shareApiKey,
        shareApiBaseUrl,
        shareProviderInstanceId,
        shareProviderLabel,
        promoProfileId,
        batchDisabledByShare = false,
        onOpenBatchPlanner,
        onOpenVisionTextSettings,
        onOpenPromptPolishSettings,
        onPromptSettled
    }: EditingFormProps,
    ref: React.ForwardedRef<EditingFormHandle>
) {
    const { language, t } = useAppLanguage();
    const { addNotice } = useNotice();
    const [editPromptState, setEditPromptState] = React.useState('');
    const editPromptRef = React.useRef('');
    const setEditPrompt = React.useCallback<React.Dispatch<React.SetStateAction<string>>>((nextValue) => {
        const resolvedValue =
            typeof nextValue === 'function'
                ? (nextValue as (current: string) => string)(editPromptRef.current)
                : nextValue;
        editPromptRef.current = resolvedValue;
        setEditPromptState(resolvedValue);
    }, []);
    const editPrompt = editPromptState;
    const deferredEditPrompt = React.useDeferredValue(editPrompt);
    const debouncedEditPrompt = useDebouncedValue(editPrompt, PROMPT_SIDE_EFFECT_DEBOUNCE_MS);
    const [recoverableDraft, setRecoverableDraft] = React.useState<string | null>(null);
    const [firstImagePreviewUrl, setFirstImagePreviewUrl] = React.useState<string | null>(null);
    const [zoomOpen, setZoomOpen] = React.useState(false);
    const [zoomSrc, setZoomSrc] = React.useState<string | null>(null);
    const [zoomIndex, setZoomIndex] = React.useState(0);
    const [advancedOptionsOpen, setAdvancedOptionsOpen] = React.useState(false);
    const [providerOptionsJson, setProviderOptionsJson] = React.useState('');
    const [seedreamSize, setSeedreamSize] = React.useState<string>('');
    const [sensenovaSize, setSensenovaSize] = React.useState<string>('');
    const [seedreamResponseFormat, setSeedreamResponseFormat] = React.useState<SeedreamResponseFormat>(
        DEFAULT_SEEDREAM_ADVANCED_OPTIONS.responseFormat
    );
    const [seedreamWatermark, setSeedreamWatermark] = React.useState(DEFAULT_SEEDREAM_ADVANCED_OPTIONS.watermark);
    const [seedreamSequentialGeneration, setSeedreamSequentialGeneration] =
        React.useState<SeedreamSequentialImageGeneration>(DEFAULT_SEEDREAM_ADVANCED_OPTIONS.sequentialImageGeneration);
    const [seedreamMaxImages, setSeedreamMaxImages] = React.useState(DEFAULT_SEEDREAM_ADVANCED_OPTIONS.maxImages);
    const [seedreamSeed, setSeedreamSeed] = React.useState('');
    const [seedreamGuidanceScale, setSeedreamGuidanceScale] = React.useState('');
    const [seedreamOutputFormat, setSeedreamOutputFormat] = React.useState<SeedreamOutputFormat>('jpeg');
    const [seedreamOptimizePromptMode, setSeedreamOptimizePromptMode] =
        React.useState<SeedreamOptimizePromptMode>('standard');
    const [seedreamWebSearch, setSeedreamWebSearch] = React.useState(false);
    const [slashCommand, setSlashCommand] = React.useState<SlashCommandState | null>(null);
    const [slashCommandVisibleCount, setSlashCommandVisibleCount] = React.useState(SLASH_COMMAND_PAGE_SIZE);
    const [historyPickerOpen, setHistoryPickerOpen] = React.useState(false);
    const [historySearchQuery, setHistorySearchQuery] = React.useState('');
    const [promptHistory, setPromptHistory] = React.useState<PromptHistoryEntry[]>([]);
    const [isPolishingPrompt, setIsPolishingPrompt] = React.useState(false);
    const [promptPolishError, setPromptPolishError] = React.useState<string | null>(null);
    const [polishPickerOpen, setPolishPickerOpen] = React.useState(false);
    const [polishSearchQuery, setPolishSearchQuery] = React.useState('');
    const [polishCustomMode, setPolishCustomMode] = React.useState(false);
    const [polishCustomPrompt, setPolishCustomPrompt] = React.useState('');
    const [isSubmitCoolingDown, setIsSubmitCoolingDown] = React.useState(false);
    const [configSummaryFits, setConfigSummaryFits] = React.useState(false);
    const [promptToolbarReady, setPromptToolbarReady] = React.useState(false);
    const [sourceImageDraggingIndex, setSourceImageDraggingIndex] = React.useState<number | null>(null);
    const [sourceImageDragOverIndex, setSourceImageDragOverIndex] = React.useState<number | null>(null);
    const [quickUserTemplates, setQuickUserTemplates] = React.useState<PromptTemplateWithSource[]>([]);
    const promptTextareaRef = React.useRef<HTMLTextAreaElement>(null);
    const promptControlsRef = React.useRef<HTMLDivElement>(null);
    const promptToolbarRef = React.useRef<HTMLDivElement>(null);
    const configSummaryMeasureRef = React.useRef<HTMLSpanElement>(null);
    const submitCooldownRef = React.useRef(false);
    const submitCooldownTimerRef = React.useRef<number | null>(null);
    const promptPolishAbortRef = React.useRef<AbortController | null>(null);
    const slashCommandListId = React.useId();
    const promptHistoryListId = React.useId();
    const promptHistoryPickerRef = React.useRef<HTMLDivElement>(null);
    const slashCommandListRef = React.useRef<HTMLDivElement>(null);
    const slashCommandScrollRef = React.useRef<HTMLDivElement>(null);
    const polishPickerRef = React.useRef<HTMLDivElement>(null);
    const imageFilesInputRef = React.useRef<HTMLInputElement>(null);
    const maskInputRef = React.useRef<HTMLInputElement>(null);
    const sourceImageSelectionVersionRef = React.useRef(0);
    const sourceImageDragStateRef = React.useRef<SourceImageDragState | null>(null);
    const sourceImageDragSuppressClickRef = React.useRef(false);
    const previousHasSourceImagesRef = React.useRef(false);

    React.useEffect(() => {
        editPromptRef.current = editPrompt;
    }, [editPrompt]);

    React.useEffect(() => {
        onPromptSettled?.(debouncedEditPrompt);
    }, [debouncedEditPrompt, onPromptSettled]);

    const openZoom = React.useCallback((src: string, index?: number) => {
        setZoomSrc(src);
        setZoomIndex(index ?? 0);
        setZoomOpen(true);
    }, []);

    const zoomImageList = React.useMemo(
        () =>
            sourceImagePreviewUrls.map((url, i) => ({
                src: url,
                filename: imageFiles[i]?.name,
                sizeBytes: imageFiles[i]?.size
            })),
        [sourceImagePreviewUrls, imageFiles]
    );

    const hasSourceImages = imageFiles.length > 0;
    const isVisionTextMode = taskMode === 'image-to-text';
    const isImageEditMode = taskMode === 'image-edit' && hasSourceImages;
    const isTextToVideoMode = taskMode === 'text-to-video';
    const isImageToVideoMode = taskMode === 'image-to-video';
    const isAnyVideoMode = isTextToVideoMode || isImageToVideoMode;
    const hiddenPromptToolbarButtonSet = React.useMemo(
        () => new Set<PromptToolbarButtonId>(normalizeHiddenPromptToolbarButtons(appConfig.hiddenPromptToolbarButtons)),
        [appConfig.hiddenPromptToolbarButtons]
    );
    const showPromptToolbarButton = React.useCallback(
        (buttonId: PromptToolbarButtonId) => !hiddenPromptToolbarButtonSet.has(buttonId),
        [hiddenPromptToolbarButtonSet]
    );

    React.useLayoutEffect(() => {
        const toolbar = promptToolbarRef.current;
        if (!toolbar) {
            setPromptToolbarReady(true);
            return;
        }
        const scrollToEnd = () => {
            toolbar.scrollLeft = toolbar.scrollWidth;
        };
        scrollToEnd();
        setPromptToolbarReady(true);
        const frame = window.requestAnimationFrame(scrollToEnd);
        return () => window.cancelAnimationFrame(frame);
    }, [appConfig.hiddenPromptToolbarButtons, batchDisabledByShare, taskMode]);

    const modelDefinition = getImageModel(editModel, customImageModels);
    const referenceImageConstraints = React.useMemo(
        () =>
            getImageReferenceConstraints(editModel, {
                customImageModels,
                outputCount: editN[0]
            }),
        [customImageModels, editModel, editN]
    );
    const referenceImageAccept = React.useMemo(
        () => getImageReferenceAccept(referenceImageConstraints),
        [referenceImageConstraints]
    );
    const referenceImageTypesLabel = React.useMemo(
        () => formatAllowedImageReferenceTypes(referenceImageConstraints),
        [referenceImageConstraints]
    );
    const getImageReferenceNotice = React.useCallback(
        (issue: Parameters<typeof getImageReferenceValidationIssueMessageDescriptor>[0]) => {
            const descriptor = getImageReferenceValidationIssueMessageDescriptor(issue);
            return t(descriptor.key, descriptor.params);
        },
        [t]
    );
    const selectedProviderInstanceId = providerInstanceId || appConfig.selectedProviderInstanceId;
    const selectedProviderInstance = React.useMemo(
        () =>
            getSelectedProviderInstance(
                appConfig.providerInstances,
                modelDefinition.provider,
                selectedProviderInstanceId
            ),
        [appConfig.providerInstances, modelDefinition.provider, selectedProviderInstanceId]
    );
    const selectedProvider = selectedProviderInstance.type;
    const currentTaskModelCapability = isVisionTextMode
        ? 'vision.text'
        : isImageEditMode
          ? 'image.edit'
          : 'image.generate';
    const getProviderModelSelectItemsForInstance = React.useCallback(
        (instance: ProviderInstance): ModelCatalogEntry[] => {
            const catalogEntries = getModelCatalogEntriesForTask(appConfig, currentTaskModelCapability, {
                providerEndpointId: instance.id
            });
            if (catalogEntries.length > 0) return catalogEntries;

            return getProviderInstanceModelDefinitions(instance, customImageModels).map((option) => ({
                id: getCatalogEntryId(instance.id, option.id),
                rawModelId: option.id,
                label: option.label,
                providerEndpointId: instance.id,
                provider:
                    instance.type === 'google'
                        ? 'google-gemini'
                        : instance.type === 'seedream'
                          ? 'volcengine-ark'
                          : instance.type === 'sensenova'
                            ? 'sensenova'
                            : 'openai-compatible',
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
        },
        [appConfig, currentTaskModelCapability, customImageModels]
    );
    const providerModelSelectItems = React.useMemo<ModelCatalogEntry[]>(
        () => getProviderModelSelectItemsForInstance(selectedProviderInstance),
        [getProviderModelSelectItemsForInstance, selectedProviderInstance]
    );
    const selectedEditCatalogEntryId = React.useMemo(
        () => getCatalogEntryId(selectedProviderInstance.id, editModel),
        [editModel, selectedProviderInstance.id]
    );
    const selectedVisionTextCatalogSelection = React.useMemo(
        () =>
            resolveVisionTextCatalogSelection(appConfig, {
                providerEndpointId: visionTextProviderInstanceId || appConfig.selectedVisionTextProviderInstanceId
            }),
        [appConfig, visionTextProviderInstanceId]
    );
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
    const videoTaskCapability = isImageToVideoMode ? 'video.imageToVideo' : 'video.generate';
    const videoModelSelectItems = React.useMemo(
        () => getModelCatalogEntriesForTask(appConfig, videoTaskCapability),
        [appConfig, videoTaskCapability]
    );
    const selectedVideoCatalogEntry = React.useMemo(() => {
        const explicitEntry = videoCatalogEntryId
            ? findModelCatalogEntry(appConfig, { catalogEntryId: videoCatalogEntryId })
            : null;
        if (
            explicitEntry &&
            explicitEntry.enabled !== false &&
            explicitEntry.capabilities.tasks.includes(videoTaskCapability)
        ) {
            return explicitEntry;
        }

        return (
            resolveDefaultModelCatalogEntry(appConfig, videoTaskCapability) ||
            videoModelSelectItems.find((entry) => !isPendingVideoPlaceholderEntry(entry)) ||
            videoModelSelectItems[0] ||
            null
        );
    }, [appConfig, videoCatalogEntryId, videoModelSelectItems, videoTaskCapability]);
    const selectedVideoEndpoint = React.useMemo(
        () =>
            selectedVideoCatalogEntry
                ? appConfig.providerEndpoints.find(
                      (endpoint) => endpoint.id === selectedVideoCatalogEntry.providerEndpointId
                  )
                : undefined,
        [appConfig.providerEndpoints, selectedVideoCatalogEntry]
    );
    const selectedVideoFeatures = selectedVideoCatalogEntry?.capabilities.features?.video;
    const selectedVideoDefaultDuration =
        selectedVideoCatalogEntry?.defaults?.video?.durationSeconds ??
        appConfig.videoTaskDefaults.defaultDurationSeconds;
    const selectedVideoDefaultAspectRatio =
        selectedVideoCatalogEntry?.defaults?.video?.aspectRatio ?? appConfig.videoTaskDefaults.defaultAspectRatio;
    const selectedVideoDefaultResolution =
        selectedVideoCatalogEntry?.defaults?.video?.resolutionTier ??
        selectedVideoCatalogEntry?.defaults?.video?.size ??
        appConfig.videoTaskDefaults.defaultResolutionTier;
    const seedreamCapabilities = React.useMemo(() => getSeedreamCapabilityFlags(editModel), [editModel]);
    const seedreamSizeOptions = React.useMemo(() => getSeedreamSizeOptions(editModel), [editModel]);
    const normalizedPromptHistoryLimit = React.useMemo(
        () => normalizePromptHistoryLimit(promptHistoryLimit),
        [promptHistoryLimit]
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
    const trimmedEditPrompt = React.useMemo(() => editPrompt.trim(), [editPrompt]);
    const canClearPromptAndSourceImages =
        trimmedEditPrompt.length > 0 || imageFiles.length > 0 || sourceImagePreviewUrls.length > 0;
    const canReorderSourceImages = imageFiles.length > 1 && sourceImagePreviewUrls.length === imageFiles.length;
    const showGenerationOptions = effectiveTaskMode === 'image-generate';
    const showCustomSizeInput = modelDefinition.supportsCustomSize && selectedProvider === 'openai';
    const showQualityControls = modelDefinition.supportsQuality;
    const showOutputFormatControls =
        showGenerationOptions && modelDefinition.supportsOutputFormat && selectedProvider !== 'seedream';
    const showBackgroundControls = showGenerationOptions && modelDefinition.supportsBackground;
    const showModerationControls = showGenerationOptions && modelDefinition.supportsModeration;
    const showOpenAIResolutionSizeControls = selectedProvider === 'openai' && modelDefinition.supportsCustomSize;
    const showGeminiResolutionSizeControls = selectedProvider === 'google';
    const showLegacySizeControls = selectedProvider === 'openai' && !showOpenAIResolutionSizeControls;
    const showCompression =
        showGenerationOptions &&
        modelDefinition.supportsCompression &&
        (outputFormat === 'jpeg' || outputFormat === 'webp');
    const advancedSizeSummary =
        selectedProvider === 'seedream'
            ? seedreamSize || modelDefinition.defaultSize || t('phase4b.modelDefault')
            : selectedProvider === 'sensenova'
              ? sensenovaSize || modelDefinition.defaultSize || t('phase4b.modelDefault')
              : editSize === 'custom'
                ? editCustomWidth > 0 && editCustomHeight > 0
                    ? `${editCustomWidth}×${editCustomHeight}`
                    : t('phase4b.customSizePending')
                : editSize;
    const modeUnsupportedMessage =
        isImageEditMode && !modelDefinition.supportsEditing
            ? t('phase4b.modelDoesNotSupportEditing', { model: modelDefinition.label })
            : null;
    const maskUnsupportedMessage =
        isImageEditMode && modelDefinition.supportsEditing && !modelDefinition.supportsMask
            ? t('phase4b.modelSupportsReferenceButNotMask', { model: modelDefinition.label })
            : null;
    const title = isVisionTextMode
        ? t('phase4b.imageToText')
        : isAnyVideoMode
          ? t('phase4b.generateVideo')
          : isImageEditMode
            ? t('phase4b.editImage')
            : t('phase4b.generateImage');
    const submitLabel = isVisionTextMode
        ? t('phase4b.generateText')
        : isAnyVideoMode
          ? t('phase4b.generateVideo')
          : isImageEditMode
            ? t('phase4b.startEditing')
            : t('phase4b.generate');
    const quickTemplates = React.useMemo<PromptTemplateWithSource[]>(
        () => [
            ...DEFAULT_PROMPT_TEMPLATES.map((template) => ({ ...template, source: 'default' as const })),
            ...quickUserTemplates
        ],
        [quickUserTemplates]
    );
    const templateCategoryNameById = React.useMemo(() => {
        const map = new Map<string, string>();
        DEFAULT_PROMPT_TEMPLATE_CATEGORIES.forEach((category) => map.set(category.id, category.name));
        map.set('custom', t('phase4b.myTemplates'));
        return map;
    }, [t]);
    const slashCommandAllMatches = React.useMemo(() => {
        if (!slashCommand) return [];

        const query = slashCommand.query.trim().toLocaleLowerCase();
        return quickTemplates.filter((template) => {
            const categoryName = templateCategoryNameById.get(template.categoryId) || template.categoryId;
            const searchableText =
                `${template.name} ${template.description || ''} ${template.prompt} ${categoryName}`.toLocaleLowerCase();
            return searchableText.includes(query);
        });
    }, [quickTemplates, slashCommand, templateCategoryNameById]);
    const slashCommandMatches = React.useMemo(
        () => slashCommandAllMatches.slice(0, slashCommandVisibleCount),
        [slashCommandAllMatches, slashCommandVisibleCount]
    );
    const slashCommandCanLoadMore = slashCommandMatches.length < slashCommandAllMatches.length;
    const promptHistoryMatches = React.useMemo(() => {
        const query = historySearchQuery.trim().toLocaleLowerCase();
        const source = query
            ? promptHistory.filter((entry) => entry.prompt.toLocaleLowerCase().includes(query))
            : promptHistory;

        return source.slice(0, normalizedPromptHistoryLimit);
    }, [historySearchQuery, normalizedPromptHistoryLimit, promptHistory]);
    const configuredPolishPresetId = React.useMemo(
        () => normalizePromptPolishPresetId(appConfig.polishingPresetId),
        [appConfig.polishingPresetId]
    );
    const configuredPolishPreset = React.useMemo(
        () => getPolishPresetById(configuredPolishPresetId),
        [configuredPolishPresetId]
    );
    const activeSlashTemplate = slashCommandMatches[slashCommand?.activeIndex ?? 0];
    const customSizeValidation = React.useMemo(
        () =>
            editSize === 'custom' ? validateGptImage2Size(editCustomWidth, editCustomHeight) : { valid: true as const },
        [editSize, editCustomWidth, editCustomHeight]
    );
    const customSizeInvalid = editSize === 'custom' && !customSizeValidation.valid;
    const providerOptionsValidation = React.useMemo(
        () => parseProviderOptionsJson(providerOptionsJson),
        [providerOptionsJson]
    );
    const providerOptionsInvalid = providerOptionsValidation.valid === false;
    const configSummaryNeedsAttention = !isVisionTextMode && (customSizeInvalid || providerOptionsInvalid);
    const configSummaryText = isVisionTextMode
        ? `${hasVisionTextModelBinding ? `${selectedVisionTextEndpointName} / ${selectedVisionTextModelLabel}` : t('workbench.visionText.model.unconfigured')} · ${VISION_TEXT_TASK_TYPE_LABELS[visionTextTaskType]} · ${VISION_TEXT_DETAIL_LABELS[visionTextDetail]}`
        : t('phase4b.imageConfigSummary', {
              provider: selectedProviderInstance.name,
              model: modelDefinition.label,
              size: advancedSizeSummary,
              quality: editQuality,
              count: editN[0]
          });
    const configSummaryFullText = configSummaryNeedsAttention
        ? t('phase4b.configSummaryNeedsFixes', { summary: configSummaryText })
        : configSummaryText;
    const structuredProviderOptions = React.useMemo<ProviderOptions>(() => {
        if (selectedProvider === 'seedream') {
            const parsedSeed = seedreamSeed.trim() ? Number(seedreamSeed) : null;
            const parsedGuidanceScale = seedreamGuidanceScale.trim() ? Number(seedreamGuidanceScale) : null;
            return buildSeedreamProviderOptions(editModel, {
                size: seedreamSize || null,
                responseFormat: seedreamResponseFormat,
                watermark: seedreamWatermark,
                sequentialImageGeneration: seedreamSequentialGeneration,
                maxImages: seedreamMaxImages,
                seed: Number.isFinite(parsedSeed) ? parsedSeed : null,
                guidanceScale: Number.isFinite(parsedGuidanceScale) ? parsedGuidanceScale : null,
                outputFormat: seedreamOutputFormat,
                optimizePromptMode: seedreamOptimizePromptMode,
                webSearch: seedreamWebSearch
            });
        }
        if (selectedProvider === 'sensenova' && sensenovaSize) {
            return { size: sensenovaSize };
        }
        return {};
    }, [
        editModel,
        selectedProvider,
        seedreamGuidanceScale,
        seedreamMaxImages,
        seedreamOptimizePromptMode,
        seedreamOutputFormat,
        seedreamResponseFormat,
        seedreamSeed,
        seedreamSequentialGeneration,
        seedreamSize,
        seedreamWatermark,
        seedreamWebSearch,
        sensenovaSize
    ]);
    const effectiveProviderOptions = React.useMemo<ProviderOptions>(
        () =>
            providerOptionsValidation.valid
                ? mergeProviderOptions(structuredProviderOptions, providerOptionsValidation.value)
                : structuredProviderOptions,
        [providerOptionsValidation, structuredProviderOptions]
    );
    const buildBatchFormSnapshot = React.useCallback(
        (): BatchPlanFormSnapshot => ({
            taskMode: effectiveTaskMode === 'image-edit' ? 'image-edit' : 'image-generate',
            n: editN[0],
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: editQuality,
            output_format: outputFormat,
            ...(showCompression ? { output_compression: compression[0] } : {}),
            background,
            moderation,
            model: editModel,
            providerInstanceId: selectedProviderInstance.id,
            ...(Object.keys(effectiveProviderOptions).length > 0 ? { providerOptions: effectiveProviderOptions } : {})
        }),
        [
            background,
            compression,
            editCustomHeight,
            editCustomWidth,
            editN,
            editModel,
            editQuality,
            editSize,
            effectiveProviderOptions,
            effectiveTaskMode,
            moderation,
            outputFormat,
            selectedProviderInstance.id,
            showCompression
        ]
    );

    const handleSetEditModel = React.useCallback(
        (v: string) => {
            const catalogEntry =
                findModelCatalogEntry(appConfig, { catalogEntryId: v }) ||
                findModelCatalogEntry(appConfig, {
                    providerEndpointId: selectedProviderInstance.id,
                    rawModelId: v
                });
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
        [appConfig, selectedProviderInstance.id, setEditModel, setScenarioSelectedEditSize]
    );
    React.useEffect(() => {
        if (selectedProviderInstance.id !== providerInstanceId) {
            setProviderInstanceId(selectedProviderInstance.id);
        }
    }, [providerInstanceId, selectedProviderInstance.id, setProviderInstanceId]);

    React.useEffect(() => {
        const hadSourceImages = previousHasSourceImagesRef.current;
        if (!hasSourceImages) {
            previousHasSourceImagesRef.current = false;
            if (taskMode === 'image-edit') {
                setTaskMode('image-generate');
            }
            return;
        }

        if (!hadSourceImages && taskMode === 'image-generate') {
            setTaskMode('image-edit');
        }
        previousHasSourceImagesRef.current = true;
    }, [hasSourceImages, setTaskMode, taskMode]);

    React.useEffect(() => {
        if (providerModelSelectItems.length === 0) return;
        if (providerModelSelectItems.some((option) => option.rawModelId === editModel)) return;
        setScenarioSelectedEditSize(null);
        setEditModel(providerModelSelectItems[0].rawModelId as GptImageModel);
    }, [editModel, providerModelSelectItems, setEditModel, setScenarioSelectedEditSize]);

    const handleSetProviderInstance = React.useCallback(
        (value: string) => {
            const instance = appConfig.providerInstances.find((item): item is ProviderInstance => item.id === value);
            if (!instance) return;
            setProviderInstanceId(instance.id);
            const models = getProviderModelSelectItemsForInstance(instance);
            if (models.length > 0 && !models.some((option) => option.rawModelId === editModel)) {
                setScenarioSelectedEditSize(null);
                setEditModel(models[0].rawModelId as GptImageModel);
            }
        },
        [
            appConfig.providerInstances,
            editModel,
            getProviderModelSelectItemsForInstance,
            setEditModel,
            setScenarioSelectedEditSize,
            setProviderInstanceId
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
    const handleSetSeedreamSize = React.useCallback((value: string) => {
        setSeedreamSize(value === PROVIDER_SIZE_DEFAULT_VALUE ? '' : value);
    }, []);
    const handleSetSensenovaSize = React.useCallback((value: string) => {
        setSensenovaSize(value === PROVIDER_SIZE_DEFAULT_VALUE ? '' : value);
    }, []);
    const handleSetSeedreamResponseFormat = React.useCallback((value: string) => {
        if (value === 'url' || value === 'b64_json') setSeedreamResponseFormat(value);
    }, []);
    const handleSetSeedreamSequentialGeneration = React.useCallback((value: string) => {
        if (value === 'disabled' || value === 'auto') setSeedreamSequentialGeneration(value);
    }, []);
    const handleSetSeedreamOutputFormat = React.useCallback((value: string) => {
        if (value === 'png' || value === 'jpeg') setSeedreamOutputFormat(value);
    }, []);
    const handleSetSeedreamOptimizePromptMode = React.useCallback((value: string) => {
        if (value === 'standard' || value === 'fast') setSeedreamOptimizePromptMode(value);
    }, []);
    const handleSetEditSize = React.useCallback(
        (v: string) => setEditSize(v as EditingFormData['size']),
        [setEditSize]
    );
    const handleSetEditQuality = React.useCallback(
        (v: string) => setEditQuality(v as EditingFormData['quality']),
        [setEditQuality]
    );
    const handleSetOutputFormat = React.useCallback(
        (v: string) => setOutputFormat(v as EditingFormData['output_format']),
        [setOutputFormat]
    );
    const handleSetBackground = React.useCallback(
        (v: string) => setBackground(v as EditingFormData['background']),
        [setBackground]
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
    const handleSetVisionTextTaskType = React.useCallback(
        (value: string) => setVisionTextTaskType(value as VisionTextTaskType),
        [setVisionTextTaskType]
    );
    const handleSetVisionTextDetail = React.useCallback(
        (value: string) => setVisionTextDetail(value as VisionTextDetail),
        [setVisionTextDetail]
    );
    const handleSetVisionTextResponseFormat = React.useCallback(
        (value: string) => setVisionTextResponseFormat(value as VisionTextResponseFormat),
        [setVisionTextResponseFormat]
    );
    const handleSetVisionTextStreamingEnabled = React.useCallback(
        (checked: boolean | string) => setVisionTextStreamingEnabled(!!checked),
        [setVisionTextStreamingEnabled]
    );
    const handleSetVisionTextStructuredOutputEnabled = React.useCallback(
        (checked: boolean | string) => setVisionTextStructuredOutputEnabled(!!checked),
        [setVisionTextStructuredOutputEnabled]
    );
    const handleSetVisionTextMaxOutputTokens = React.useCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            const value = Number(event.target.value);
            setVisionTextMaxOutputTokens(
                Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), 32768) : 4096
            );
        },
        [setVisionTextMaxOutputTokens]
    );
    const handleSetCompression = React.useCallback((v: number[]) => setCompression(v), [setCompression]);
    const refreshQuickUserTemplates = React.useCallback(() => {
        setQuickUserTemplates(loadUserPromptTemplates());
    }, []);
    const refreshPromptHistory = React.useCallback(() => {
        setPromptHistory(loadPromptHistory().slice(0, normalizedPromptHistoryLimit));
    }, [normalizedPromptHistoryLimit]);

    const startSubmitCooldown = React.useCallback(() => {
        submitCooldownRef.current = true;
        setIsSubmitCoolingDown(true);

        if (submitCooldownTimerRef.current !== null) {
            window.clearTimeout(submitCooldownTimerRef.current);
        }

        submitCooldownTimerRef.current = window.setTimeout(() => {
            submitCooldownRef.current = false;
            setIsSubmitCoolingDown(false);
            submitCooldownTimerRef.current = null;
        }, SUBMIT_COOLDOWN_MS);
    }, []);

    const stopSubmitCooldown = React.useCallback(() => {
        submitCooldownRef.current = false;
        setIsSubmitCoolingDown(false);

        if (submitCooldownTimerRef.current !== null) {
            window.clearTimeout(submitCooldownTimerRef.current);
            submitCooldownTimerRef.current = null;
        }
    }, []);

    const focusPromptAt = React.useCallback((cursorPosition?: number) => {
        const textarea = promptTextareaRef.current;
        if (!textarea) return;

        requestAnimationFrame(() => {
            textarea.focus();
            if (typeof cursorPosition === 'number') {
                textarea.setSelectionRange(cursorPosition, cursorPosition);
            }
        });
    }, []);

    const closePromptOverlays = React.useCallback(() => {
        setSlashCommand(null);
        setHistoryPickerOpen(false);
        setPolishPickerOpen(false);
        setPolishCustomMode(false);
    }, []);

    React.useImperativeHandle(
        ref,
        () => ({
            appendPrompt: (prompt, options = {}) => {
                const currentPrompt = editPromptRef.current.trim();
                const nextPrompt = currentPrompt ? `${currentPrompt}\n\n${prompt}` : prompt;
                setEditPrompt(nextPrompt);
                closePromptOverlays();
                if (options.focus !== false) {
                    focusPromptAt(options.cursorPosition ?? nextPrompt.length);
                }
            },
            getBatchFormSnapshot: buildBatchFormSnapshot,
            getPrompt: () => editPromptRef.current,
            applyShowcasePrompt: (prompt: string, mode: ShowcasePromptApplyMode, options = {}) => {
                const nextPrompt = applyShowcasePromptText(editPromptRef.current, prompt, mode);
                setEditPrompt(nextPrompt);
                closePromptOverlays();
                if (options.focus !== false) {
                    focusPromptAt(options.cursorPosition ?? nextPrompt.length);
                }
            },
            setPrompt: (prompt, options = {}) => {
                setEditPrompt(prompt);
                closePromptOverlays();
                if (options.focus !== false) {
                    focusPromptAt(options.cursorPosition ?? prompt.length);
                }
            }
        }),
        [buildBatchFormSnapshot, closePromptOverlays, focusPromptAt, setEditPrompt]
    );

    const clearSourceImageSelection = React.useCallback(() => {
        sourceImageSelectionVersionRef.current += 1;
        sourceImageDragStateRef.current = null;
        setSourceImageDraggingIndex(null);
        setSourceImageDragOverIndex(null);
        setImageFiles([]);
        setSourceImagePreviewUrls([]);
        setEditGeneratedMaskFile(null);
        setEditIsMaskSaved(false);
        setEditOriginalImageSize(null);
        setEditDrawnPoints([]);
        setEditMaskPreviewUrl(null);
        setEditShowMaskEditor(false);
        setFirstImagePreviewUrl(null);
        setZoomOpen(false);
        setZoomSrc(null);
        setZoomIndex(0);
        if (imageFilesInputRef.current) {
            imageFilesInputRef.current.value = '';
        }
        if (maskInputRef.current) {
            maskInputRef.current.value = '';
        }
    }, [
        setEditDrawnPoints,
        setEditGeneratedMaskFile,
        setEditIsMaskSaved,
        setEditMaskPreviewUrl,
        setEditOriginalImageSize,
        setEditShowMaskEditor,
        setImageFiles,
        setSourceImagePreviewUrls
    ]);

    const handleClearPrompt = React.useCallback(() => {
        if (!canClearPromptAndSourceImages) return;

        setEditPrompt('');
        clearSourceImageSelection();
        setSlashCommand(null);
        setHistoryPickerOpen(false);
        setPolishPickerOpen(false);
        setPolishCustomMode(false);
        setPromptPolishError(null);
        focusPromptAt(0);
    }, [canClearPromptAndSourceImages, clearSourceImageSelection, focusPromptAt, setEditPrompt]);

    const handlePolishPrompt = React.useCallback(
        async (systemPrompt?: string) => {
            const trimmedPrompt = trimmedEditPrompt;
            if (!trimmedPrompt || isPolishingPrompt) return;

            promptPolishAbortRef.current?.abort();
            const abortController = new AbortController();
            promptPolishAbortRef.current = abortController;

            setIsPolishingPrompt(true);
            setPromptPolishError(null);
            setPolishPickerOpen(false);
            setSlashCommand(null);
            setHistoryPickerOpen(false);

            try {
                const result = await polishPrompt({
                    prompt: trimmedPrompt,
                    systemPrompt,
                    config: appConfig,
                    clientDirectLinkPriority,
                    passwordHash: clientPasswordHash,
                    signal: abortController.signal
                });
                setEditPrompt(result.polishedPrompt);
                focusPromptAt(result.polishedPrompt.length);
            } catch (error) {
                if (abortController.signal.aborted) return;
                setPromptPolishError(getPromptPolishErrorMessage(error));
            } finally {
                if (promptPolishAbortRef.current === abortController) {
                    promptPolishAbortRef.current = null;
                }
                if (!abortController.signal.aborted) {
                    setIsPolishingPrompt(false);
                }
            }
        },
        [
            appConfig,
            clientDirectLinkPriority,
            clientPasswordHash,
            focusPromptAt,
            isPolishingPrompt,
            setEditPrompt,
            trimmedEditPrompt
        ]
    );

    const handleOpenPromptHistory = React.useCallback(() => {
        refreshPromptHistory();
        setHistorySearchQuery('');
        setSlashCommand(null);
        setPolishPickerOpen(false);
        setAdvancedOptionsOpen(false);
        setHistoryPickerOpen((value) => !value);
    }, [refreshPromptHistory]);

    const handleOpenAdvancedOptions = React.useCallback(() => {
        setHistoryPickerOpen(false);
        setPolishPickerOpen(false);
        setPolishCustomMode(false);
        setSlashCommand(null);
        setAdvancedOptionsOpen(true);
    }, []);

    const handleApplyPromptHistory = React.useCallback(
        (entry: PromptHistoryEntry) => {
            setEditPrompt(entry.prompt);
            setHistoryPickerOpen(false);
            setSlashCommand(null);
            focusPromptAt(entry.prompt.length);
        },
        [focusPromptAt, setEditPrompt]
    );

    const handleRemovePromptHistory = React.useCallback(
        (prompt: string) => {
            setPromptHistory(removePromptHistory(prompt).slice(0, normalizedPromptHistoryLimit));
        },
        [normalizedPromptHistoryLimit]
    );

    const handleClearPromptHistory = React.useCallback(() => {
        clearPromptHistory();
        setPromptHistory([]);
        setHistorySearchQuery('');
    }, []);

    const handleOpenPolishPicker = React.useCallback(() => {
        setPolishSearchQuery('');
        setPolishCustomMode(false);
        setPolishCustomPrompt('');
        setHistoryPickerOpen(false);
        setAdvancedOptionsOpen(false);
        setSlashCommand(null);
        setPolishPickerOpen((v) => !v);
    }, []);

    const polishPickerItems = React.useMemo(() => {
        const order = normalizePolishPickerOrder(
            appConfig.polishPickerOrder,
            new Set(appConfig.polishingCustomPrompts.map((prompt) => prompt.id))
        );
        const query = polishSearchQuery.trim().toLocaleLowerCase();

        const matches = (text: string) => {
            if (!query) return true;
            return text.toLocaleLowerCase().includes(query);
        };

        const items: Array<{
            token: string;
            type: 'default' | 'custom' | 'preset' | 'temporary';
            label: string;
            description: string;
            id: string;
        }> = [];

        for (const token of order) {
            if (token === POLISH_PICKER_TOKEN_DEFAULT) {
                const preset =
                    getPolishPresetById(configuredPolishPresetId) ||
                    getPolishPresetById(DEFAULT_POLISHING_PRESET_ID) ||
                    PROMPT_POLISH_PRESETS[0];
                const text = t('phase4b.useDefaultBuiltInSearchText', {
                    label: preset.label,
                    description: preset.description
                });
                if (matches(text)) {
                    items.push({
                        token,
                        type: 'default',
                        label: t('phase4b.useDefaultBuiltInLabel', { label: preset.label }),
                        description: preset.description,
                        id: token
                    });
                }
            } else if (token === POLISH_PICKER_TOKEN_TEMPORARY) {
                if (matches(t('phase4b.temporaryCustom'))) {
                    items.push({
                        token,
                        type: 'temporary',
                        label: t('phase4b.temporaryCustomPolishSystemPrompt'),
                        description: t('phase4b.onlyThisPolishRunNoSave'),
                        id: token
                    });
                }
            } else {
                const savedPrompt = appConfig.polishingCustomPrompts.find((p) => p.id === token);
                const builtInPreset = PROMPT_POLISH_PRESETS.find((p) => p.id === token);
                if (savedPrompt) {
                    const text = `${savedPrompt.name} ${savedPrompt.systemPrompt}`;
                    if (matches(text)) {
                        items.push({
                            token,
                            type: 'custom',
                            label: savedPrompt.name,
                            description: savedPrompt.systemPrompt.slice(0, 80),
                            id: token
                        });
                    }
                } else if (builtInPreset) {
                    const text = `${builtInPreset.label} ${builtInPreset.description} ${builtInPreset.category}`;
                    if (matches(text)) {
                        items.push({
                            token,
                            type: 'preset',
                            label: builtInPreset.label,
                            description: builtInPreset.description,
                            id: token
                        });
                    }
                }
            }
        }

        return items;
    }, [appConfig.polishPickerOrder, appConfig.polishingCustomPrompts, configuredPolishPresetId, polishSearchQuery, t]);

    const handleUsePolishDefault = React.useCallback(() => {
        setPolishPickerOpen(false);
        if (configuredPolishPreset) {
            handlePolishPrompt(configuredPolishPreset.systemPrompt);
            return;
        }
        handlePolishPrompt();
    }, [configuredPolishPreset, handlePolishPrompt]);

    const handleSelectSavedCustomPolishPrompt = React.useCallback(
        (token: string) => {
            const savedPrompt = appConfig.polishingCustomPrompts.find((p) => p.id === token);
            if (!savedPrompt) return;
            setPolishPickerOpen(false);
            handlePolishPrompt(savedPrompt.systemPrompt);
        },
        [appConfig.polishingCustomPrompts, handlePolishPrompt]
    );

    const handleSelectPolishPreset = React.useCallback(
        (presetId: string) => {
            const preset = getPolishPresetById(presetId);
            if (!preset) return;
            setPolishPickerOpen(false);
            handlePolishPrompt(preset.systemPrompt);
        },
        [handlePolishPrompt]
    );

    const handleEnterPolishCustomMode = React.useCallback(() => {
        setPolishCustomMode(true);
        setPolishCustomPrompt('');
    }, []);

    const handleApplyPolishCustom = React.useCallback(() => {
        if (!polishCustomPrompt.trim()) {
            setPolishCustomMode(false);
            return;
        }
        const systemPrompt = polishCustomPrompt.trim();
        setPolishPickerOpen(false);
        handlePolishPrompt(systemPrompt);
    }, [polishCustomPrompt, handlePolishPrompt]);

    const detectSlashCommand = React.useCallback((value: string, cursorPosition: number): SlashCommandState | null => {
        const beforeCursor = value.slice(0, cursorPosition);
        const tokenStart =
            Math.max(beforeCursor.lastIndexOf(' '), beforeCursor.lastIndexOf('\n'), beforeCursor.lastIndexOf('\t')) + 1;
        const token = beforeCursor.slice(tokenStart);

        if (!token.startsWith('/') || token.includes('\n')) return null;

        return {
            triggerStart: tokenStart,
            query: token.slice(1),
            activeIndex: 0
        };
    }, []);

    const syncSlashCommand = React.useCallback(
        (textarea: HTMLTextAreaElement) => {
            const nextCommand = detectSlashCommand(textarea.value, textarea.selectionStart);
            if (nextCommand) {
                if (quickUserTemplates.length === 0) {
                    refreshQuickUserTemplates();
                }
            }
            setSlashCommand(nextCommand);
        },
        [detectSlashCommand, quickUserTemplates.length, refreshQuickUserTemplates]
    );

    const loadMoreSlashCommandMatches = React.useCallback(() => {
        setSlashCommandVisibleCount((current) =>
            Math.min(current + SLASH_COMMAND_PAGE_SIZE, slashCommandAllMatches.length)
        );
    }, [slashCommandAllMatches.length]);

    const insertTextAtPromptCursor = React.useCallback(
        (text: string) => {
            const textarea = promptTextareaRef.current;
            if (!textarea) return;

            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const nextPrompt = `${editPrompt.slice(0, start)}${text}${editPrompt.slice(end)}`;
            const nextCursorPosition = start + text.length;

            setEditPrompt(nextPrompt);
            setSlashCommand({ triggerStart: start, query: '', activeIndex: 0 });
            refreshQuickUserTemplates();

            requestAnimationFrame(() => {
                textarea.focus();
                textarea.setSelectionRange(nextCursorPosition, nextCursorPosition);
            });
        },
        [editPrompt, refreshQuickUserTemplates, setEditPrompt]
    );

    const handleOpenPromptSearch = React.useCallback(() => {
        setHistoryPickerOpen(false);
        setPolishPickerOpen(false);
        if (slashCommand) {
            focusPromptAt();
            return;
        }
        insertTextAtPromptCursor('/');
    }, [focusPromptAt, insertTextAtPromptCursor, slashCommand]);

    const applySlashTemplate = React.useCallback(
        (template: PromptTemplateWithSource) => {
            const textarea = promptTextareaRef.current;
            if (!textarea || !slashCommand) return;

            const selectionEnd = textarea.selectionStart;
            const nextPrompt = `${editPrompt.slice(0, slashCommand.triggerStart)}${template.prompt}${editPrompt.slice(selectionEnd)}`;
            const nextCursorPosition = slashCommand.triggerStart + template.prompt.length;

            setEditPrompt(nextPrompt);
            setSlashCommand(null);

            requestAnimationFrame(() => {
                textarea.focus();
                textarea.setSelectionRange(nextCursorPosition, nextCursorPosition);
            });
        },
        [editPrompt, setEditPrompt, slashCommand]
    );

    const handlePromptChange = React.useCallback(
        (event: React.ChangeEvent<HTMLTextAreaElement>) => {
            if (promptPolishError) setPromptPolishError(null);
            syncSlashCommand(event.currentTarget);
        },
        [promptPolishError, syncSlashCommand]
    );

    const handlePromptSelect = React.useCallback(
        (event: React.SyntheticEvent<HTMLTextAreaElement>) => {
            setHistoryPickerOpen(false);
            setPolishPickerOpen(false);
            setPolishCustomMode(false);
            if (historyPickerOpen || polishPickerOpen) {
                setSlashCommand(null);
                return;
            }
            syncSlashCommand(event.currentTarget);
        },
        [historyPickerOpen, polishPickerOpen, syncSlashCommand]
    );

    const handlePromptKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.nativeEvent.isComposing) return;
            if ((event.ctrlKey || event.metaKey) && event.key === '/') {
                event.preventDefault();
                insertTextAtPromptCursor('/');
                return;
            }

            if (slashCommand) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    setSlashCommand(null);
                    return;
                }

                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    if (slashCommandMatches.length > 0) {
                        const nextIndex = slashCommand.activeIndex + 1;
                        if (nextIndex >= slashCommandMatches.length && slashCommandCanLoadMore) {
                            setSlashCommandVisibleCount((current) =>
                                Math.min(
                                    Math.max(current + SLASH_COMMAND_PAGE_SIZE, nextIndex + 1),
                                    slashCommandAllMatches.length
                                )
                            );
                            setSlashCommand((current) =>
                                current
                                    ? {
                                          ...current,
                                          activeIndex: nextIndex
                                      }
                                    : null
                            );
                            return;
                        }

                        setSlashCommand((current) =>
                            current
                                ? {
                                      ...current,
                                      activeIndex: nextIndex % slashCommandMatches.length
                                  }
                                : null
                        );
                    }
                    return;
                }

                if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (slashCommandMatches.length > 0) {
                        setSlashCommand((current) =>
                            current
                                ? {
                                      ...current,
                                      activeIndex:
                                          (current.activeIndex - 1 + slashCommandMatches.length) %
                                          slashCommandMatches.length
                                  }
                                : null
                        );
                    }
                    return;
                }

                if (event.key === 'Enter') {
                    if (activeSlashTemplate) {
                        event.preventDefault();
                        applySlashTemplate(activeSlashTemplate);
                    }
                    return;
                }
            }

            if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey)) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
        },
        [
            activeSlashTemplate,
            applySlashTemplate,
            insertTextAtPromptCursor,
            slashCommand,
            slashCommandAllMatches.length,
            slashCommandCanLoadMore,
            slashCommandMatches.length
        ]
    );

    const handleSlashCommandScroll = React.useCallback(
        (event: React.UIEvent<HTMLDivElement>) => {
            if (!slashCommandCanLoadMore) return;

            const target = event.currentTarget;
            const distanceToBottom = target.scrollHeight - target.scrollTop - target.clientHeight;
            if (distanceToBottom <= 48) {
                loadMoreSlashCommandMatches();
            }
        },
        [loadMoreSlashCommandMatches, slashCommandCanLoadMore]
    );
    const editImageCount = editN[0];

    const streamingDisabled = React.useMemo(
        () => editImageCount > 1 || !modelDefinition.supportsStreaming,
        [editImageCount, modelDefinition.supportsStreaming]
    );
    const streamingHint = React.useMemo(
        () =>
            !modelDefinition.supportsStreaming
                ? t('phase4b.providerModelDoesNotSupportStreaming', { provider: modelDefinition.providerLabel })
                : editImageCount > 1
                  ? t('phase4b.streamingOnlySingleImage')
                  : t('phase4b.streamingPreviewDescription'),
        [editImageCount, modelDefinition.providerLabel, modelDefinition.supportsStreaming, t]
    );
    const streamLabel = React.useMemo(
        () => (streamingDisabled ? 'cursor-not-allowed text-muted-foreground/60' : 'cursor-pointer text-foreground/80'),
        [streamingDisabled]
    );
    const promptToolbarIconOnlyButton =
        'h-9 w-9 min-w-0 cursor-pointer rounded-md p-0 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-violet-400/50 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent active:scale-[0.98] sm:h-8 sm:w-auto sm:px-2.5 sm:text-xs disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-45';
    const promptToolbarNeutralButton = `${promptToolbarIconOnlyButton} text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70`;
    const canOpenBatchPlanner =
        !batchDisabledByShare &&
        !isVisionTextMode &&
        !isAnyVideoMode &&
        !isPolishingPrompt &&
        !configSummaryNeedsAttention;
    const batchToolbarTitle = batchDisabledByShare
        ? t('batch.disabled.shareTitle')
        : isVisionTextMode || isAnyVideoMode
          ? t('batch.disabled.modeTitle')
          : trimmedEditPrompt
            ? t('batch.openTitle')
            : t('batch.openEmptyTitle');

    React.useEffect(() => {
        const container = promptControlsRef.current;
        const measure = configSummaryMeasureRef.current;
        if (!container || !measure) {
            setConfigSummaryFits(false);
            return;
        }

        const updateFit = () => {
            if (isBelowBreakpoint('sm')) {
                setConfigSummaryFits(false);
                return;
            }

            setConfigSummaryFits(measure.scrollWidth <= container.clientWidth);
        };

        updateFit();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateFit);
            return () => window.removeEventListener('resize', updateFit);
        }

        const resizeObserver = new ResizeObserver(updateFit);
        resizeObserver.observe(container);
        return () => resizeObserver.disconnect();
    }, [configSummaryFullText]);

    React.useEffect(() => {
        refreshQuickUserTemplates();
    }, [refreshQuickUserTemplates]);

    React.useEffect(() => {
        refreshPromptHistory();
    }, [refreshPromptHistory]);

    React.useEffect(() => {
        return () => {
            if (submitCooldownTimerRef.current !== null) {
                window.clearTimeout(submitCooldownTimerRef.current);
            }
            promptPolishAbortRef.current?.abort();
        };
    }, []);

    React.useEffect(() => {
        if (editPrompt === '') {
            setRecoverableDraft(getMeaningfulPromptDraft('edit'));
        }
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    React.useEffect(() => {
        if (editPrompt.length > 0) setRecoverableDraft(null);
    }, [editPrompt]);

    const draftSaveReadyRef = React.useRef(false);
    React.useEffect(() => {
        if (!draftSaveReadyRef.current) {
            draftSaveReadyRef.current = true;
            return;
        }

        savePromptDraft('edit', debouncedEditPrompt);
    }, [debouncedEditPrompt]);

    React.useEffect(() => {
        if (!historyPickerOpen) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (promptHistoryPickerRef.current?.contains(target)) return;
            if (promptToolbarRef.current?.contains(target)) return;
            setHistoryPickerOpen(false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setHistoryPickerOpen(false);
            }
        };

        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [historyPickerOpen]);

    React.useEffect(() => {
        if (!polishPickerOpen) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (polishPickerRef.current?.contains(target)) return;
            if (promptToolbarRef.current?.contains(target)) return;
            setPolishPickerOpen(false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setPolishPickerOpen(false);
            }
        };

        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [polishPickerOpen]);

    React.useEffect(() => {
        if (!slashCommand) return;

        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (slashCommandListRef.current?.contains(target)) return;
            if (promptToolbarRef.current?.contains(target)) return;
            setSlashCommand(null);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setSlashCommand(null);
            }
        };

        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [slashCommand]);

    React.useEffect(() => {
        setSlashCommandVisibleCount(SLASH_COMMAND_PAGE_SIZE);
    }, [slashCommand?.triggerStart, slashCommand?.query]);

    React.useEffect(() => {
        if (!slashCommand || slashCommandMatches.length === 0 || slashCommand.activeIndex < slashCommandMatches.length)
            return;
        setSlashCommand((current) => (current ? { ...current, activeIndex: 0 } : null));
    }, [slashCommand, slashCommandMatches.length]);

    // Auto-scroll active template option into view when navigating with arrow keys
    React.useEffect(() => {
        if (!slashCommand) return;
        const activeOption = document.getElementById(`${slashCommandListId}-option-${slashCommand.activeIndex}`);
        activeOption?.scrollIntoView({ block: 'nearest' });
    }, [slashCommand, slashCommandListId]);

    // Disable streaming when editN > 1 (OpenAI limitation)
    React.useEffect(() => {
        if (streamingDisabled && enableStreaming) {
            setEnableStreaming(false);
        }
    }, [streamingDisabled, enableStreaming, setEnableStreaming]);

    // 'custom' is only valid for models that expose custom WxH input in this form.
    React.useEffect(() => {
        if (!showCustomSizeInput && editSize === 'custom') {
            setScenarioSelectedEditSize(null);
            setEditSize('auto');
        }
    }, [showCustomSizeInput, editSize, setEditSize, setScenarioSelectedEditSize]);

    React.useEffect(() => {
        if (
            showGeminiResolutionSizeControls &&
            (editSize === 'square' || editSize === 'landscape' || editSize === 'portrait')
        ) {
            setScenarioSelectedEditSize(null);
            setEditSize(GEMINI_LEGACY_SIZE_PRESETS[editSize as keyof typeof GEMINI_LEGACY_SIZE_PRESETS]);
            return;
        }
        if (
            showGeminiResolutionSizeControls &&
            editSize !== 'auto' &&
            !isScenarioSizeSupportedValue(editModel, editSize, customImageModels)
        ) {
            setScenarioSelectedEditSize(null);
            setEditSize('auto');
            return;
        }
        if (
            showOpenAIResolutionSizeControls &&
            (editSize === 'square' || editSize === 'landscape' || editSize === 'portrait')
        ) {
            setScenarioSelectedEditSize(null);
            setEditSize(getPresetDimensions(editSize, editModel, customImageModels) || 'auto');
            return;
        }
        if (
            !showOpenAIResolutionSizeControls &&
            !showGeminiResolutionSizeControls &&
            !isScenarioSizeSupportedValue(editModel, editSize, customImageModels)
        ) {
            setScenarioSelectedEditSize(null);
            setEditSize('auto');
        }
    }, [
        customImageModels,
        editModel,
        editSize,
        setEditSize,
        setScenarioSelectedEditSize,
        showGeminiResolutionSizeControls,
        showOpenAIResolutionSizeControls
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
        if (!modelDefinition.supportsBackground && background === 'transparent') {
            setBackground('auto');
        }
    }, [modelDefinition.supportsBackground, background, setBackground]);

    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const visualFeedbackCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const isDrawing = React.useRef(false);
    const lastPos = React.useRef<{ x: number; y: number } | null>(null);

    React.useEffect(() => {
        if (editOriginalImageSize) {
            if (!visualFeedbackCanvasRef.current) {
                visualFeedbackCanvasRef.current = document.createElement('canvas');
            }
            visualFeedbackCanvasRef.current.width = editOriginalImageSize.width;
            visualFeedbackCanvasRef.current.height = editOriginalImageSize.height;
        }
    }, [editOriginalImageSize]);

    React.useEffect(() => {
        setEditGeneratedMaskFile(null);
        setEditIsMaskSaved(false);
        setEditOriginalImageSize(null);
        setFirstImagePreviewUrl(null);
        setEditDrawnPoints([]);
        setEditMaskPreviewUrl(null);

        if (imageFiles.length > 0 && sourceImagePreviewUrls.length > 0) {
            const img = new window.Image();
            img.onload = () => {
                setEditOriginalImageSize({ width: img.width, height: img.height });
            };
            img.src = sourceImagePreviewUrls[0];
            setFirstImagePreviewUrl(sourceImagePreviewUrls[0]);
        } else {
            setEditShowMaskEditor(false);
        }
    }, [
        imageFiles,
        sourceImagePreviewUrls,
        setEditGeneratedMaskFile,
        setEditIsMaskSaved,
        setEditOriginalImageSize,
        setEditDrawnPoints,
        setEditMaskPreviewUrl,
        setEditShowMaskEditor
    ]);

    React.useEffect(() => {
        const displayCtx = canvasRef.current?.getContext('2d');
        const displayCanvas = canvasRef.current;
        const feedbackCanvas = visualFeedbackCanvasRef.current;

        if (!displayCtx || !displayCanvas || !feedbackCanvas || !editOriginalImageSize) return;

        const feedbackCtx = feedbackCanvas.getContext('2d');
        if (!feedbackCtx) return;

        feedbackCtx.clearRect(0, 0, feedbackCanvas.width, feedbackCanvas.height);
        feedbackCtx.fillStyle = 'red';
        editDrawnPoints.forEach((point) => {
            feedbackCtx.beginPath();
            feedbackCtx.arc(point.x, point.y, point.size, 0, Math.PI * 2);
            feedbackCtx.fill();
        });

        displayCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
        displayCtx.save();
        displayCtx.globalAlpha = 0.5;
        displayCtx.drawImage(feedbackCanvas, 0, 0, displayCanvas.width, displayCanvas.height);
        displayCtx.restore();
    }, [editDrawnPoints, editOriginalImageSize]);

    const getMousePos = (e: React.MouseEvent | React.TouchEvent) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY
        };
    };

    const addPoint = (x: number, y: number) => {
        setEditDrawnPoints((prevPoints) => [...prevPoints, { x, y, size: editBrushSize[0] }]);
        setEditIsMaskSaved(false);
        setEditMaskPreviewUrl(null);
    };

    const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
        e.preventDefault();
        isDrawing.current = true;
        const currentPos = getMousePos(e);
        if (!currentPos) return;
        lastPos.current = currentPos;
        addPoint(currentPos.x, currentPos.y);
    };

    const drawLine = (e: React.MouseEvent | React.TouchEvent) => {
        if (!isDrawing.current) return;
        e.preventDefault();
        const currentPos = getMousePos(e);
        if (!currentPos || !lastPos.current) return;

        const dist = Math.hypot(currentPos.x - lastPos.current.x, currentPos.y - lastPos.current.y);
        const angle = Math.atan2(currentPos.y - lastPos.current.y, currentPos.x - lastPos.current.x);
        const step = Math.max(1, editBrushSize[0] / 4);

        for (let i = step; i < dist; i += step) {
            const x = lastPos.current.x + Math.cos(angle) * i;
            const y = lastPos.current.y + Math.sin(angle) * i;
            addPoint(x, y);
        }
        addPoint(currentPos.x, currentPos.y);

        lastPos.current = currentPos;
    };

    const drawMaskStroke = (ctx: CanvasRenderingContext2D, x: number, y: number, size: number) => {
        ctx.fillStyle = 'black';
        ctx.beginPath();
        ctx.arc(x, y, size, 0, Math.PI * 2);
        ctx.fill();
    };

    const stopDrawing = () => {
        isDrawing.current = false;
        lastPos.current = null;
    };

    const handleClearMask = () => {
        setEditDrawnPoints([]);
        setEditGeneratedMaskFile(null);
        setEditIsMaskSaved(false);
        setEditMaskPreviewUrl(null);
    };

    const generateAndSaveMask = () => {
        if (!editOriginalImageSize || editDrawnPoints.length === 0) {
            setEditGeneratedMaskFile(null);
            setEditIsMaskSaved(false);
            setEditMaskPreviewUrl(null);
            return;
        }

        const offscreenCanvas = document.createElement('canvas');
        offscreenCanvas.width = editOriginalImageSize.width;
        offscreenCanvas.height = editOriginalImageSize.height;
        const offscreenCtx = offscreenCanvas.getContext('2d');

        if (!offscreenCtx) return;

        offscreenCtx.fillStyle = '#000000';
        offscreenCtx.fillRect(0, 0, offscreenCanvas.width, offscreenCanvas.height);
        offscreenCtx.globalCompositeOperation = 'destination-out';
        editDrawnPoints.forEach((point) => {
            drawMaskStroke(offscreenCtx, point.x, point.y, point.size);
        });

        try {
            const dataUrl = offscreenCanvas.toDataURL('image/png');
            setEditMaskPreviewUrl(dataUrl);
        } catch (e) {
            console.error('Error generating mask preview data URL:', e);
            setEditMaskPreviewUrl(null);
        }

        offscreenCanvas.toBlob((blob) => {
            if (blob) {
                const maskFile = new File([blob], 'generated-mask.png', { type: 'image/png' });
                setEditGeneratedMaskFile(maskFile);
                setEditIsMaskSaved(true);
            } else {
                console.error('Failed to generate mask blob.');
                setEditIsMaskSaved(false);
                setEditMaskPreviewUrl(null);
            }
        }, 'image/png');
    };

    const processImageFiles = async (files: File[]) => {
        const imageCandidates = files.filter((f) => isImageFileLike(f));
        if (imageCandidates.length === 0) return;
        const imageSelectionVersion = sourceImageSelectionVersionRef.current;

        const selection = selectValidImageReferenceFilesForAdd(imageCandidates, imageFiles, referenceImageConstraints);
        const validFiles: File[] = [];
        const issues = [...selection.issues];
        for (const file of selection.acceptedFiles) {
            const issue = await validateImageReferenceFileDimensions(file, referenceImageConstraints);
            if (issue) {
                issues.push(issue);
            } else {
                validFiles.push(file);
            }
        }

        if (issues.length > 0) {
            addNotice(getImageReferenceNotice(issues[0]), 'warning');
        }
        if (validFiles.length === 0) return;
        if (sourceImageSelectionVersionRef.current !== imageSelectionVersion) return;

        setImageFiles((prev) => [...prev, ...validFiles]);
        Promise.all(
            validFiles.map(
                (file) =>
                    new Promise<string>((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onloadend = () => resolve(reader.result as string);
                        reader.onerror = reject;
                        reader.readAsDataURL(file);
                    })
            )
        ).then((urls) => {
            if (sourceImageSelectionVersionRef.current !== imageSelectionVersion) return;
            setSourceImagePreviewUrls((prev) => [...prev, ...urls]);
        });
    };

    const handleImageFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        if (event.target.files) {
            processImageFiles(Array.from(event.target.files));
            event.target.value = '';
        }
    };

    const handleRemoveImage = (indexToRemove: number) => {
        sourceImageDragStateRef.current = null;
        setSourceImageDraggingIndex(null);
        setSourceImageDragOverIndex(null);
        setImageFiles((prevFiles) => prevFiles.filter((_, index) => index !== indexToRemove));
        setSourceImagePreviewUrls((prevUrls) => prevUrls.filter((_, index) => index !== indexToRemove));
    };

    const handleSourceImageReorder = React.useCallback(
        (fromIndex: number, toIndex: number) => {
            if (fromIndex === toIndex) return;
            setImageFiles((prevFiles) => moveSourceImageItem(prevFiles, fromIndex, toIndex));
            setSourceImagePreviewUrls((prevUrls) => moveSourceImageItem(prevUrls, fromIndex, toIndex));
            setZoomIndex((currentIndex) => {
                if (currentIndex === fromIndex) return toIndex;
                if (fromIndex < toIndex && currentIndex > fromIndex && currentIndex <= toIndex) {
                    return currentIndex - 1;
                }
                if (fromIndex > toIndex && currentIndex >= toIndex && currentIndex < fromIndex) {
                    return currentIndex + 1;
                }
                return currentIndex;
            });
        },
        [setImageFiles, setSourceImagePreviewUrls]
    );

    const resetSourceImageDragState = React.useCallback((control?: HTMLButtonElement) => {
        if (control) {
            control.style.removeProperty('transform');
            control.style.removeProperty('pointer-events');
        }
        sourceImageDragStateRef.current = null;
        setSourceImageDraggingIndex(null);
        setSourceImageDragOverIndex(null);
    }, []);

    const suppressNextSourceImageClick = React.useCallback(() => {
        sourceImageDragSuppressClickRef.current = true;
        window.setTimeout(() => {
            sourceImageDragSuppressClickRef.current = false;
        }, SOURCE_IMAGE_CLICK_SUPPRESSION_MS);
    }, []);

    const handleSourceImageDragPointerDown = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>, index: number, url: string) => {
            if (event.button !== 0 || !canReorderSourceImages) return;
            event.stopPropagation();

            const control = event.currentTarget;
            control.setPointerCapture(event.pointerId);
            sourceImageDragSuppressClickRef.current = false;
            sourceImageDragStateRef.current = {
                pointerId: event.pointerId,
                fromIndex: index,
                overIndex: index,
                startX: event.clientX,
                startY: event.clientY,
                moved: false,
                url,
                control
            };
            setSourceImageDraggingIndex(index);
            setSourceImageDragOverIndex(index);
        },
        [canReorderSourceImages]
    );

    const handleSourceImageDragPointerMove = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const dragState = sourceImageDragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            event.preventDefault();
            event.stopPropagation();

            const deltaX = event.clientX - dragState.startX;
            const deltaY = event.clientY - dragState.startY;
            const movedEnough =
                Math.abs(deltaX) > SOURCE_IMAGE_DRAG_ACTIVATION_PX ||
                Math.abs(deltaY) > SOURCE_IMAGE_DRAG_ACTIVATION_PX;

            if (movedEnough) {
                dragState.moved = true;
                dragState.control.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
            }

            let target: Element | null = null;
            dragState.control.style.pointerEvents = 'none';
            try {
                target = document.elementFromPoint(event.clientX, event.clientY);
            } finally {
                dragState.control.style.removeProperty('pointer-events');
            }
            const sourceItem = target?.closest<HTMLElement>('[data-source-image-index]');
            const rawIndex = sourceItem?.dataset.sourceImageIndex;
            const overIndex = rawIndex ? Number(rawIndex) : Number.NaN;
            if (!Number.isInteger(overIndex) || overIndex < 0 || overIndex >= imageFiles.length) return;
            if (overIndex === dragState.overIndex) return;

            dragState.overIndex = overIndex;
            setSourceImageDragOverIndex(overIndex);
        },
        [imageFiles.length]
    );

    const handleSourceImageDragPointerEnd = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const dragState = sourceImageDragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            event.preventDefault();
            event.stopPropagation();

            if (dragState.control.hasPointerCapture(event.pointerId)) {
                dragState.control.releasePointerCapture(event.pointerId);
            }
            suppressNextSourceImageClick();
            if (dragState.moved) {
                if (dragState.fromIndex !== dragState.overIndex) {
                    handleSourceImageReorder(dragState.fromIndex, dragState.overIndex);
                }
            } else {
                openZoom(dragState.url, dragState.fromIndex);
            }
            resetSourceImageDragState(dragState.control);
        },
        [handleSourceImageReorder, openZoom, resetSourceImageDragState, suppressNextSourceImageClick]
    );

    const handleSourceImageDragPointerCancel = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const dragState = sourceImageDragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            if (dragState.control.hasPointerCapture(event.pointerId)) {
                dragState.control.releasePointerCapture(event.pointerId);
            }
            resetSourceImageDragState(dragState.control);
        },
        [resetSourceImageDragState]
    );

    const handleSourceImagePreviewClick = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>, url: string, index: number) => {
            if (sourceImageDragSuppressClickRef.current) {
                sourceImageDragSuppressClickRef.current = false;
                event.preventDefault();
                event.stopPropagation();
                return;
            }

            openZoom(url, index);
        },
        [openZoom]
    );

    const handleSourceImageOrderKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
            if (!canReorderSourceImages) return;

            const lastIndex = imageFiles.length - 1;
            const nextIndex =
                event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                    ? Math.max(0, index - 1)
                    : event.key === 'ArrowRight' || event.key === 'ArrowDown'
                      ? Math.min(lastIndex, index + 1)
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? lastIndex
                          : index;

            if (nextIndex === index) return;
            event.preventDefault();
            event.stopPropagation();
            handleSourceImageReorder(index, nextIndex);
        },
        [canReorderSourceImages, handleSourceImageReorder, imageFiles.length]
    );

    const handleMaskFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file || !editOriginalImageSize) {
            event.target.value = '';
            return;
        }

        if (file.type !== 'image/png') {
            addNotice(t('phase4b.invalidMaskFileType'), 'warning');
            event.target.value = '';
            return;
        }

        const reader = new FileReader();
        const img = new window.Image();
        const objectUrl = URL.createObjectURL(file);

        img.onload = () => {
            if (img.width !== editOriginalImageSize.width || img.height !== editOriginalImageSize.height) {
                addNotice(
                    t('phase4b.maskSizeMismatch', {
                        maskWidth: img.width,
                        maskHeight: img.height,
                        sourceWidth: editOriginalImageSize.width,
                        sourceHeight: editOriginalImageSize.height
                    }),
                    'warning'
                );
                URL.revokeObjectURL(objectUrl);
                event.target.value = '';
                return;
            }

            setEditGeneratedMaskFile(file);
            setEditIsMaskSaved(true);
            setEditDrawnPoints([]);

            reader.onloadend = () => {
                setEditMaskPreviewUrl(reader.result as string);
                URL.revokeObjectURL(objectUrl);
            };
            reader.onerror = () => {
                console.error('Error reading mask file for preview.');
                setEditMaskPreviewUrl(null);
                URL.revokeObjectURL(objectUrl);
            };
            reader.readAsDataURL(file);

            event.target.value = '';
        };

        img.onerror = () => {
            addNotice(t('phase4b.cannotReadMaskDimensions'), 'error');
            URL.revokeObjectURL(objectUrl);
            event.target.value = '';
        };

        img.src = objectUrl;
    };

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (submitCooldownRef.current) {
            return;
        }
        const trimmedPrompt = trimmedEditPrompt;
        if (!trimmedPrompt && !isVisionTextMode) {
            return;
        }
        if (isVisionTextMode && !hasSourceImages) {
            return;
        }
        if (isVisionTextMode && !hasVisionTextModelBinding) {
            addNotice(t(CONFIGURATION_REQUIRED_MESSAGE_KEY), {
                tone: 'warning',
                durationMs: 8000,
                action: onOpenVisionTextSettings
                    ? {
                          label: t(CONFIGURATION_REQUIRED_ACTION_KEY),
                          onClick: onOpenVisionTextSettings
                      }
                    : undefined
            });
            return;
        }
        if (modeUnsupportedMessage) {
            return;
        }
        if (
            isImageEditMode &&
            modelDefinition.supportsMask &&
            editDrawnPoints.length > 0 &&
            !editGeneratedMaskFile &&
            !editIsMaskSaved
        ) {
            addNotice(t('phase4b.saveDrawnMaskBeforeSubmit'), 'warning');
            return;
        }
        if (!isVisionTextMode && customSizeInvalid) {
            return;
        }
        if (!isVisionTextMode && providerOptionsValidation.valid === false) {
            return;
        }

        startSubmitCooldown();

        const formData: EditingFormData = {
            taskMode: effectiveTaskMode,
            prompt: isVisionTextMode ? trimmedEditPrompt : trimmedPrompt,
            n: editImageCount,
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: editQuality,
            output_format: outputFormat,
            background,
            moderation,
            imageFiles: isImageEditMode || isVisionTextMode || isAnyVideoMode ? imageFiles : [],
            maskFile: isImageEditMode && modelDefinition.supportsMask ? editGeneratedMaskFile : null,
            model: editModel,
            providerInstanceId: selectedProviderInstance.id,
            providerOptions: Object.keys(effectiveProviderOptions).length > 0 ? effectiveProviderOptions : undefined,
            videoCatalogEntryId: selectedVideoCatalogEntry?.id ?? '',
            visionTextProviderInstanceId: selectedVisionTextEndpoint?.id ?? '',
            visionTextModelId: selectedVisionTextCatalogSelection.modelId,
            visionTextTaskType,
            visionTextDetail,
            visionTextResponseFormat,
            visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled,
            visionTextMaxOutputTokens,
            visionTextSystemPrompt,
            visionTextApiCompatibility: selectedVisionTextCatalogSelection.apiCompatibility
        };
        if (showCompression) {
            formData.output_compression = compression[0];
        }

        try {
            onSubmit(formData);
            clearPromptDraft('edit');
            setRecoverableDraft(null);
            if (trimmedPrompt) {
                setPromptHistory(addPromptHistory(trimmedPrompt, normalizedPromptHistoryLimit));
            }
            setHistoryPickerOpen(false);
        } catch (error) {
            stopSubmitCooldown();
            throw error;
        }
    };

    const displayFileNames = (files: File[]) => {
        if (files.length === 0) return null;
        if (files.length === 1) return files[0].name;
        return t('phase4b.selectedSourceImages', { count: files.length });
    };

    return (
        <WorkbenchCard>
            <div className='border-panel-divider flex h-14 shrink-0 flex-row items-stretch justify-between gap-0 border-b sm:h-[72px]'>
                <div className='flex h-full min-w-max shrink-0 items-center px-4 sm:px-5'>
                    <div className='flex h-full items-center'>
                        <CardTitle className='text-foreground text-lg leading-none font-medium whitespace-nowrap'>
                            {title}
                        </CardTitle>
                        {isPasswordRequiredByBackend && (
                            <Button
                                variant='ghost'
                                size='icon'
                                onClick={onOpenPasswordDialog}
                                className='text-on-panel-muted hover:text-foreground ml-2'
                                aria-label='Configure Password'>
                                {clientPasswordHash ? <Lock className='h-4 w-4' /> : <LockOpen className='h-4 w-4' />}
                            </Button>
                        )}
                    </div>
                </div>
                <div className='ml-auto flex h-full min-w-0 flex-1 justify-end self-stretch'>
                    <GenerationHeaderAd
                        className='!h-full !min-h-0 !w-auto !max-w-[min(288px,48vw)] !rounded-none sm:!max-w-[224px] md:!max-w-[240px] lg:!max-w-[224px] xl:!max-w-[248px]'
                        promoProfileId={promoProfileId}
                    />
                </div>
            </div>
            <form onSubmit={handleSubmit} className='flex min-h-0 flex-1 flex-col lg:h-full lg:overflow-hidden'>
                <CardContent className='space-y-2 p-3 sm:space-y-5 sm:p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto'>
                    <div className='space-y-2'>
                        <div className='flex flex-wrap items-center justify-between gap-2'>
                            <Label htmlFor='edit-prompt' className='text-foreground'>
                                <LocalizedMessage id='video.history.prompt' />
                            </Label>
                            <div className='flex items-center gap-2'>
                                <span className='text-on-panel-faint text-xs'>
                                    <LocalizedMessage id='phase4b.ctrlEnterToSubmit' />
                                </span>
                                <PromptTemplatesDialog
                                    currentPrompt={deferredEditPrompt}
                                    onApplyTemplate={setEditPrompt}
                                    triggerClassName={promptToolbarNeutralButton}
                                />
                            </div>
                        </div>
                        {recoverableDraft && (
                            <DraftBanner
                                draft={recoverableDraft}
                                onRecover={(draft) => {
                                    setEditPrompt(draft);
                                    setRecoverableDraft(null);
                                }}
                                onDiscard={() => {
                                    clearPromptDraft('edit');
                                    setRecoverableDraft(null);
                                }}
                                t={t}
                            />
                        )}
                        <div ref={promptControlsRef} className='relative'>
                            <MemoTextarea
                                ref={promptTextareaRef}
                                id='edit-prompt'
                                placeholder={
                                    isVisionTextMode
                                        ? t('phase4b.visionTextPromptPlaceholder')
                                        : isImageEditMode
                                          ? t('phase4b.editPromptPlaceholder')
                                          : t('phase4b.generatePromptWithTemplatePlaceholder')
                                }
                                value={editPrompt}
                                valueSetter={setEditPrompt}
                                required={!isVisionTextMode}
                                role='combobox'
                                aria-autocomplete='list'
                                aria-expanded={slashCommand ? true : undefined}
                                aria-controls={slashCommand ? slashCommandListId : undefined}
                                aria-activedescendant={
                                    slashCommand && activeSlashTemplate
                                        ? `${slashCommandListId}-option-${slashCommand.activeIndex}`
                                        : undefined
                                }
                                onChange={handlePromptChange}
                                onSelect={handlePromptSelect}
                                onClick={handlePromptSelect}
                                onKeyDown={handlePromptKeyDown}
                                className='border-panel-divider bg-panel-ghost focus:bg-panel-subtle dark:text-foreground dark:placeholder:text-on-panel-faint min-h-[208px] rounded-xl border text-slate-900 transition-[background-color,border-color,box-shadow] duration-200 placeholder:text-slate-400 focus:border-violet-500/50 focus:ring-violet-500/30'
                            />
                            <div
                                ref={promptToolbarRef}
                                role='toolbar'
                                aria-label={t('phase4b.promptQuickActions')}
                                className={cn(
                                    'mt-2 min-w-0 [scrollbar-width:none] overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden',
                                    !promptToolbarReady && 'opacity-0'
                                )}>
                                <div className='ml-auto flex w-max min-w-full flex-nowrap items-center justify-end gap-1'>
                                    {showPromptToolbarButton('clear') && (
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='sm'
                                            onClick={handleClearPrompt}
                                            disabled={!canClearPromptAndSourceImages}
                                            className={cn(
                                                promptToolbarIconOnlyButton,
                                                canClearPromptAndSourceImages
                                                    ? 'dark:hover:text-foreground border border-violet-200/80 bg-violet-50 text-violet-700 shadow-sm shadow-violet-500/10 hover:bg-violet-100 hover:text-violet-800 active:bg-violet-200 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-100 dark:shadow-none dark:hover:bg-violet-500/20 dark:active:bg-violet-500/30'
                                                    : 'dark:text-on-panel-faint dark:hover:text-on-panel-faint cursor-not-allowed text-slate-400 hover:bg-transparent hover:text-slate-400'
                                            )}
                                            aria-label={t('phase4b.clearPromptAndSourceImages')}
                                            title={t('phase4b.clearPromptAndSourceImages')}>
                                            <X className='h-3 w-3' aria-hidden='true' />
                                            <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                <LocalizedMessage id='tasks.clearFailed' />
                                            </span>
                                        </Button>
                                    )}
                                    {showPromptToolbarButton('polish') && (
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='sm'
                                            onClick={handleOpenPolishPicker}
                                            disabled={!trimmedEditPrompt || isPolishingPrompt}
                                            className={cn(
                                                promptToolbarIconOnlyButton,
                                                trimmedEditPrompt && !isPolishingPrompt
                                                    ? 'dark:hover:text-foreground border border-sky-200/70 bg-sky-50 text-sky-700 shadow-sm shadow-sky-500/10 hover:bg-sky-100 hover:text-sky-800 active:bg-sky-200 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-100 dark:shadow-none dark:hover:bg-sky-500/20 dark:active:bg-sky-500/30'
                                                    : 'dark:text-on-panel-faint dark:hover:text-on-panel-faint cursor-not-allowed text-slate-400 hover:bg-transparent hover:text-slate-400'
                                            )}
                                            aria-busy={isPolishingPrompt}
                                            aria-label={
                                                isPolishingPrompt
                                                    ? t('phase4b.polishingPrompt')
                                                    : t('phase4b.openPolishPresetPicker')
                                            }
                                            title={
                                                isPolishingPrompt
                                                    ? t('phase4b.polishingPrompt')
                                                    : t('phase4b.polishPrompt')
                                            }>
                                            <Sparkles className='h-3 w-3' aria-hidden='true' />
                                            <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                {isPolishingPrompt ? t('phase4b.polishing') : t('phase4b.polish')}
                                            </span>
                                        </Button>
                                    )}
                                    {showPromptToolbarButton('batch') && (
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='sm'
                                            onClick={() =>
                                                onOpenBatchPlanner(
                                                    {
                                                        taskMode:
                                                            effectiveTaskMode === 'image-edit'
                                                                ? 'image-edit'
                                                                : 'image-generate',
                                                        n: editImageCount,
                                                        size: editSize,
                                                        customWidth: editCustomWidth,
                                                        customHeight: editCustomHeight,
                                                        quality: editQuality,
                                                        output_format: outputFormat,
                                                        ...(showCompression
                                                            ? { output_compression: compression[0] }
                                                            : {}),
                                                        background,
                                                        moderation,
                                                        model: editModel,
                                                        providerInstanceId: selectedProviderInstance.id,
                                                        ...(Object.keys(effectiveProviderOptions).length > 0
                                                            ? { providerOptions: effectiveProviderOptions }
                                                            : {})
                                                    },
                                                    editPromptRef.current
                                                )
                                            }
                                            disabled={!canOpenBatchPlanner}
                                            className={cn(
                                                promptToolbarIconOnlyButton,
                                                canOpenBatchPlanner && trimmedEditPrompt
                                                    ? 'dark:hover:text-foreground border border-amber-200/80 bg-amber-50 text-amber-700 shadow-sm shadow-amber-500/10 hover:bg-amber-100 hover:text-amber-800 active:bg-amber-200 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100 dark:shadow-none dark:hover:bg-amber-500/20 dark:active:bg-amber-500/30'
                                                    : canOpenBatchPlanner
                                                      ? promptToolbarNeutralButton
                                                      : 'dark:text-on-panel-faint dark:hover:text-on-panel-faint cursor-not-allowed text-slate-400 hover:bg-transparent hover:text-slate-400'
                                            )}
                                            aria-label={batchToolbarTitle}
                                            title={batchToolbarTitle}>
                                            <Layers3 className='h-3 w-3' aria-hidden='true' />
                                            <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                {t('batch.open')}
                                            </span>
                                        </Button>
                                    )}
                                    {showPromptToolbarButton('visionText') && (
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <span className='inline-flex'>
                                                    <Button
                                                        type='button'
                                                        variant='ghost'
                                                        size='sm'
                                                        onClick={handleToggleVisionTextMode}
                                                        aria-pressed={isVisionTextMode}
                                                        className={cn(
                                                            promptToolbarIconOnlyButton,
                                                            isVisionTextMode
                                                                ? 'dark:hover:text-foreground border border-emerald-300/70 bg-emerald-500/15 text-emerald-700 shadow-sm shadow-emerald-500/10 hover:bg-emerald-500/20 hover:text-emerald-800 dark:border-emerald-300/25 dark:text-emerald-100'
                                                                : 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                                        )}
                                                        aria-label={
                                                            isVisionTextMode
                                                                ? t('phase4b.exitVisionTextMode')
                                                                : t('phase4b.switchToVisionTextMode')
                                                        }
                                                        title={t('settings.promptToolbar.visionText')}>
                                                        <ScanEye className='h-3 w-3' aria-hidden='true' />
                                                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                            <LocalizedMessage id='settings.promptToolbar.visionText' />
                                                        </span>
                                                    </Button>
                                                </span>
                                            </TooltipTrigger>
                                            <TooltipContent>
                                                <LocalizedMessage id='phase4b.generateTextDescriptionsOrPromptsFromSourceImages' />
                                            </TooltipContent>
                                        </Tooltip>
                                    )}
                                    {showPromptToolbarButton('video') && (
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <span className='inline-flex'>
                                                    <Button
                                                        type='button'
                                                        variant='ghost'
                                                        size='sm'
                                                        onClick={handleToggleVideoMode}
                                                        aria-pressed={isAnyVideoMode}
                                                        className={cn(
                                                            promptToolbarIconOnlyButton,
                                                            isAnyVideoMode
                                                                ? 'border border-violet-300/70 bg-violet-500/15 text-violet-700 shadow-sm shadow-violet-500/10 hover:bg-violet-500/20 hover:text-violet-800 dark:border-violet-300/25 dark:text-violet-100 dark:hover:text-white'
                                                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200 dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white dark:active:bg-white/15'
                                                        )}
                                                        aria-label={t(
                                                            isImageToVideoMode
                                                                ? 'video.toolbar.unified.activeImageToVideo'
                                                                : isTextToVideoMode
                                                                  ? 'video.toolbar.unified.activeTextToVideo'
                                                                  : 'video.toolbar.unified.label'
                                                        )}
                                                        title={t(
                                                            isImageToVideoMode
                                                                ? 'video.toolbar.unified.activeImageToVideo'
                                                                : isTextToVideoMode
                                                                  ? 'video.toolbar.unified.activeTextToVideo'
                                                                  : 'video.toolbar.unified.label'
                                                        )}>
                                                        <Film className='h-3 w-3' aria-hidden='true' />
                                                        <span
                                                            className='sr-only sm:not-sr-only sm:ml-1 sm:inline'
                                                            data-i18n-skip='true'>
                                                            {t('video.toolbar.unified.label')}
                                                        </span>
                                                    </Button>
                                                </span>
                                            </TooltipTrigger>
                                            <TooltipContent>{t('video.toolbar.unified.tooltip')}</TooltipContent>
                                        </Tooltip>
                                    )}
                                    {showPromptToolbarButton('share') && (
                                        <ShareDialog
                                            currentPrompt={deferredEditPrompt}
                                            currentModel={editModel}
                                            currentVideoTaskMode={isAnyVideoMode ? effectiveTaskMode : undefined}
                                            currentVideoCatalogEntryId={selectedVideoCatalogEntry?.id ?? undefined}
                                            currentVideoRawModelId={selectedVideoCatalogEntry?.rawModelId ?? undefined}
                                            apiKey={shareApiKey}
                                            apiBaseUrl={shareApiBaseUrl}
                                            providerInstanceId={shareProviderInstanceId}
                                            providerLabel={shareProviderLabel}
                                            promoProfileId={promoProfileId}
                                            triggerClassName={cn(
                                                promptToolbarIconOnlyButton,
                                                'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                            )}
                                        />
                                    )}
                                    {showPromptToolbarButton('templates') && (
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='sm'
                                            onClick={handleOpenPromptSearch}
                                            className={cn(
                                                promptToolbarIconOnlyButton,
                                                'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70 max-[640px]:hidden lg:inline-flex'
                                            )}
                                            aria-label={t('phase4b.searchPromptTemplates')}
                                            title={t('phase4b.searchPromptTemplates')}>
                                            <Search className='h-3 w-3' aria-hidden='true' />
                                            <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                <LocalizedMessage id='settings.promptToolbar.templates' />
                                            </span>
                                        </Button>
                                    )}
                                    {showPromptToolbarButton('history') && (
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='sm'
                                            onClick={handleOpenPromptHistory}
                                            className={cn(
                                                promptToolbarIconOnlyButton,
                                                historyPickerOpen
                                                    ? 'dark:text-foreground bg-violet-500/10 text-violet-700 hover:bg-violet-500/15 active:bg-violet-500/20 dark:bg-violet-500/20 dark:hover:bg-violet-500/25 dark:active:bg-violet-500/30'
                                                    : promptHistory.length > 0
                                                      ? 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                                      : 'text-on-panel-faint hover:bg-accent hover:text-on-panel-muted active:bg-accent/70'
                                            )}
                                            aria-expanded={historyPickerOpen}
                                            aria-haspopup='dialog'
                                            aria-controls={historyPickerOpen ? promptHistoryListId : undefined}
                                            aria-label={t('phase4b.openPromptHistory')}
                                            title={t('phase4b.promptHistory')}>
                                            <History className='h-3 w-3' aria-hidden='true' />
                                            <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                <LocalizedMessage id='settings.promptToolbar.history' />
                                            </span>
                                        </Button>
                                    )}
                                    {showPromptToolbarButton('advanced') && (
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='sm'
                                            onClick={handleOpenAdvancedOptions}
                                            className={cn(
                                                promptToolbarIconOnlyButton,
                                                advancedOptionsOpen
                                                    ? 'dark:text-foreground bg-violet-500/10 text-violet-700 hover:bg-violet-500/15 active:bg-violet-500/20 dark:bg-violet-500/20 dark:hover:bg-violet-500/25 dark:active:bg-violet-500/30'
                                                    : 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                            )}
                                            aria-expanded={advancedOptionsOpen}
                                            aria-haspopup='dialog'
                                            aria-controls={advancedOptionsOpen ? 'advanced-image-options' : undefined}
                                            aria-label={t('phase4b.openAdvancedOptions')}
                                            title={t('phase4b.advancedOptions')}>
                                            <SlidersHorizontal className='h-3 w-3' aria-hidden='true' />
                                            <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                                <LocalizedMessage id='settings.promptToolbar.advanced' />
                                            </span>
                                        </Button>
                                    )}
                                </div>
                            </div>
                            <span
                                ref={configSummaryMeasureRef}
                                className='pointer-events-none invisible absolute max-w-none text-[11px] font-medium whitespace-nowrap'
                                aria-hidden='true'>
                                {configSummaryFullText}
                            </span>
                            {configSummaryFits && (
                                <button
                                    type='button'
                                    onClick={handleOpenAdvancedOptions}
                                    className='text-on-panel-faint hover:text-on-panel-muted mt-2 hidden max-w-full items-center gap-1.5 px-1.5 text-right text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-violet-400/45 focus-visible:outline-none sm:ml-auto sm:flex'
                                    aria-label={t('phase4b.currentConfigOpenAdvanced', {
                                        summary: configSummaryFullText
                                    })}
                                    title={t('phase4b.openAdvancedOptions')}>
                                    <span className='text-right'>{configSummaryText}</span>
                                    {configSummaryNeedsAttention && (
                                        <span className='inline-flex items-center gap-1 text-red-300'>
                                            <AlertTriangle className='h-3 w-3' aria-hidden='true' />
                                            <LocalizedMessage id='phase4b.needsFixes' />
                                        </span>
                                    )}
                                </button>
                            )}
                            <button
                                type='button'
                                onClick={handleOpenAdvancedOptions}
                                className='text-on-panel-faint hover:text-on-panel-muted mt-1 flex w-full max-w-full items-center justify-end gap-1.5 px-1.5 text-right text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-violet-400/45 focus-visible:outline-none sm:hidden'
                                aria-label={t('phase4b.currentConfigOpenAdvanced', { summary: configSummaryFullText })}
                                title={t('phase4b.openAdvancedOptions')}>
                                <span className='min-w-0 truncate text-right'>{configSummaryText}</span>
                                {configSummaryNeedsAttention && (
                                    <span className='inline-flex shrink-0 items-center gap-1 text-red-300'>
                                        <AlertTriangle className='h-3 w-3' aria-hidden='true' />
                                        <LocalizedMessage id='phase4b.needsFixes' />
                                    </span>
                                )}
                            </button>
                            {configSummaryNeedsAttention && !advancedOptionsOpen && (
                                <p
                                    className='mt-2 rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2 text-xs text-red-100/90'
                                    role='alert'>
                                    <LocalizedMessage id='phase4b.customParametersAreInvalidOpenAdvancedOptionsAnd' />
                                </p>
                            )}
                            {promptPolishError && (
                                <p
                                    role='alert'
                                    className='mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 break-words text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-100/90'>
                                    {isConfigurationRequiredMessage(promptPolishError) ? (
                                        <ConfigurationRequiredActions
                                            onConfigure={onOpenPromptPolishSettings}
                                            actionClassName='hover:text-red-900 dark:hover:text-red-100'
                                        />
                                    ) : (
                                        <span>{promptPolishError}</span>
                                    )}
                                </p>
                            )}
                            {historyPickerOpen && (
                                <div
                                    ref={promptHistoryPickerRef}
                                    id={promptHistoryListId}
                                    role='dialog'
                                    aria-label={t('phase4b.promptHistory')}
                                    className='border-border bg-popover shadow-foreground/10 absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl dark:border-violet-400/20'>
                                    <div className='border-border border-b p-2.5'>
                                        <div className='relative'>
                                            <Search
                                                className='pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-violet-500 dark:text-violet-200/60'
                                                aria-hidden='true'
                                            />
                                            <Input
                                                value={historySearchQuery}
                                                onChange={(event) => setHistorySearchQuery(event.target.value)}
                                                placeholder={t('phase4b.searchRecentlyUsedPrompts')}
                                                aria-label={t('phase4b.searchPromptHistory')}
                                                autoComplete='off'
                                                className='border-border bg-card text-foreground placeholder:text-on-panel-faint h-8 rounded-lg pl-8 text-sm focus-visible:border-violet-500/50 focus-visible:ring-violet-500/20'
                                            />
                                        </div>
                                    </div>
                                    {promptHistoryMatches.length > 0 ? (
                                        <div className='max-h-72 overflow-y-auto p-1.5'>
                                            {promptHistoryMatches.map((entry) => (
                                                <div
                                                    key={`${entry.timestamp}-${entry.prompt}`}
                                                    className='group dark:text-on-panel-muted dark:hover:border-panel-divider dark:hover:bg-panel-subtle dark:hover:text-foreground flex items-start gap-2 rounded-xl border border-transparent px-2 py-1.5 text-slate-700 transition hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950'>
                                                    <button
                                                        type='button'
                                                        onMouseDown={(event) => {
                                                            event.preventDefault();
                                                            handleApplyPromptHistory(entry);
                                                        }}
                                                        className='flex min-w-0 flex-1 items-start gap-3 rounded-lg px-1 py-0.5 text-left focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none'>
                                                        <History
                                                            className='mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-violet-200/65'
                                                            aria-hidden='true'
                                                        />
                                                        <span className='min-w-0 flex-1'>
                                                            <span className='line-clamp-2 text-sm leading-5'>
                                                                {entry.prompt}
                                                            </span>
                                                            <span className='dark:text-on-panel-faint mt-1 block text-[11px] text-slate-500'>
                                                                {formatPromptHistoryTime(entry.timestamp, language)}
                                                            </span>
                                                        </span>
                                                    </button>
                                                    <Button
                                                        type='button'
                                                        variant='ghost'
                                                        size='icon'
                                                        onMouseDown={(event) => {
                                                            event.preventDefault();
                                                            event.stopPropagation();
                                                            handleRemovePromptHistory(entry.prompt);
                                                        }}
                                                        className='dark:text-on-panel-faint h-7 w-7 shrink-0 rounded-md text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 dark:hover:bg-red-500/10 dark:hover:text-red-200'
                                                        aria-label={t('phase4b.deleteThisPromptHistoryItem')}
                                                        title={t('phase4b.deleteThisHistoryItem')}>
                                                        <Trash2 className='h-3.5 w-3.5' aria-hidden='true' />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className='dark:text-on-panel-faint px-4 py-5 text-center text-sm text-slate-500'>
                                            <LocalizedMessage id='phase4b.recentlyUsedPromptsAppearHereAfterYouSubmit' />
                                        </div>
                                    )}
                                    {promptHistory.length > 0 && (
                                        <div className='dark:border-panel-divider flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-2'>
                                            <p className='dark:text-on-panel-faint text-xs text-slate-500'>
                                                <LocalizedMessage id='phase4b.keepUpTo' />{' '}
                                                {normalizedPromptHistoryLimit}{' '}
                                                <LocalizedMessage id='phase4b.itemsYouCanChangeThisInSystemSettings' />
                                            </p>
                                            <Button
                                                type='button'
                                                variant='ghost'
                                                size='sm'
                                                onClick={handleClearPromptHistory}
                                                className='dark:text-on-panel-faint h-7 rounded-md px-2 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-200'>
                                                <LocalizedMessage id='phase4b.clearHistory' />
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            )}
                            {slashCommand && (
                                <div
                                    ref={slashCommandListRef}
                                    id={slashCommandListId}
                                    role='listbox'
                                    aria-label={t('phase4b.promptTemplateQuickCommand')}
                                    className='border-border bg-popover shadow-foreground/10 absolute top-full right-0 left-0 z-40 mt-2 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl dark:border-violet-400/20'>
                                    <div className='dark:border-panel-divider dark:text-on-panel-faint flex items-center gap-2 border-b border-slate-200 px-3 py-2 text-xs text-slate-500'>
                                        <Search className='h-3.5 w-3.5 text-violet-500 dark:text-violet-200/70' />
                                        <span>
                                            <LocalizedMessage id='phase4b.typeToSearchTemplatesUseUpDownTo' />
                                        </span>
                                    </div>
                                    {slashCommandMatches.length > 0 ? (
                                        <div
                                            ref={slashCommandScrollRef}
                                            onScroll={handleSlashCommandScroll}
                                            className='max-h-72 overflow-y-auto p-1.5'>
                                            {slashCommandMatches.map((template, index) => {
                                                const selected = index === slashCommand.activeIndex;
                                                const categoryName =
                                                    templateCategoryNameById.get(template.categoryId) ||
                                                    template.categoryId;
                                                return (
                                                    <button
                                                        key={`${template.source}:${template.id}`}
                                                        id={`${slashCommandListId}-option-${index}`}
                                                        type='button'
                                                        role='option'
                                                        aria-selected={selected}
                                                        onMouseDown={(event) => {
                                                            event.preventDefault();
                                                            applySlashTemplate(template);
                                                        }}
                                                        className={`w-full rounded-xl border px-3 py-2 text-left transition ${selected ? 'dark:text-foreground border-violet-300 bg-violet-50 text-violet-950 dark:border-violet-400/40 dark:bg-violet-500/18' : 'dark:text-on-panel-muted dark:hover:border-panel-divider dark:hover:bg-panel-subtle dark:hover:text-foreground border-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950'}`}>
                                                        <div className='flex items-start justify-between gap-3'>
                                                            <div className='min-w-0'>
                                                                <p
                                                                    className='truncate text-sm font-medium'
                                                                    data-i18n-skip='true'>
                                                                    {template.name}
                                                                </p>
                                                                <p
                                                                    className='dark:text-on-panel-faint mt-0.5 truncate text-xs text-slate-500'
                                                                    data-i18n-skip='true'>
                                                                    {categoryName}
                                                                </p>
                                                            </div>
                                                            <span
                                                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${template.source === 'default' ? 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/20 dark:text-violet-100 dark:ring-violet-300/25' : 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-100 dark:ring-emerald-300/25'}`}>
                                                                {template.source === 'default'
                                                                    ? t('phase4b.preconfigured')
                                                                    : t('phase4b.custom')}
                                                            </span>
                                                        </div>
                                                        <p
                                                            className='dark:text-on-panel-faint mt-1 line-clamp-1 text-xs leading-5 text-slate-500'
                                                            data-i18n-skip='true'>
                                                            {template.prompt}
                                                        </p>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className='dark:text-on-panel-faint px-4 py-5 text-center text-sm text-slate-500'>
                                            <LocalizedMessage id='phase4b.noMatchingTemplatesContinueTypingToUseIt' />
                                        </div>
                                    )}
                                </div>
                            )}
                            {polishPickerOpen && (
                                <div
                                    ref={polishPickerRef}
                                    role='dialog'
                                    aria-label={t('phase4b.polishPresetSelection')}
                                    className='border-border bg-popover shadow-foreground/10 absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl dark:border-violet-400/20'>
                                    <div className='border-border border-b p-2.5'>
                                        <div className='relative'>
                                            <Search
                                                className='pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-violet-500 dark:text-violet-200/60'
                                                aria-hidden='true'
                                            />
                                            <Input
                                                value={polishSearchQuery}
                                                onChange={(event) => setPolishSearchQuery(event.target.value)}
                                                placeholder={t('phase4b.searchPolishPresets')}
                                                aria-label={t('phase4b.searchPolishPresets.3f45d0')}
                                                autoComplete='off'
                                                className='border-border bg-card text-foreground placeholder:text-on-panel-faint h-8 rounded-lg pl-8 text-sm focus-visible:border-violet-500/50 focus-visible:ring-violet-500/20'
                                            />
                                        </div>
                                    </div>
                                    {!polishCustomMode && polishPickerItems.length === 0 && (
                                        <div className='dark:text-on-panel-faint px-4 py-5 text-center text-sm text-slate-500'>
                                            <LocalizedMessage id='phase4b.noMatchingPolishPresets' />
                                        </div>
                                    )}
                                    {!polishCustomMode && polishPickerItems.length > 0 && (
                                        <div className='max-h-72 overflow-y-auto p-1.5'>
                                            {polishPickerItems.map((item) => (
                                                <button
                                                    key={item.id}
                                                    type='button'
                                                    onMouseDown={(event) => {
                                                        event.preventDefault();
                                                        if (item.type === 'default') {
                                                            handleUsePolishDefault();
                                                        } else if (item.type === 'custom') {
                                                            handleSelectSavedCustomPolishPrompt(item.token);
                                                        } else if (item.type === 'preset') {
                                                            handleSelectPolishPreset(item.token);
                                                        } else if (item.type === 'temporary') {
                                                            handleEnterPolishCustomMode();
                                                        }
                                                    }}
                                                    className='group dark:hover:border-panel-divider dark:hover:bg-panel-subtle flex w-full flex-col rounded-xl border border-transparent px-3 py-2 text-left transition hover:border-slate-200 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none'>
                                                    <div className='flex items-start justify-between gap-2'>
                                                        <div className='min-w-0'>
                                                            <p
                                                                className='dark:text-foreground/85 dark:group-hover:text-foreground text-sm font-medium text-slate-800 group-hover:text-slate-950'
                                                                data-i18n-skip={
                                                                    item.type === 'custom' ? 'true' : undefined
                                                                }>
                                                                {item.label}
                                                            </p>
                                                            <p
                                                                className='dark:text-on-panel-faint mt-0.5 text-xs text-slate-500'
                                                                data-i18n-skip={
                                                                    item.type === 'custom' ? 'true' : undefined
                                                                }>
                                                                {item.description}
                                                            </p>
                                                        </div>
                                                        <span
                                                            className={cn(
                                                                'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1',
                                                                item.type === 'default' &&
                                                                    'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/20 dark:text-violet-100 dark:ring-violet-300/25',
                                                                item.type === 'custom' &&
                                                                    'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-100 dark:ring-emerald-300/25',
                                                                item.type === 'preset' &&
                                                                    'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/20 dark:text-sky-100 dark:ring-sky-300/25',
                                                                item.type === 'temporary' &&
                                                                    'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/20 dark:text-amber-100 dark:ring-amber-300/25'
                                                            )}>
                                                            {item.type === 'default' ? t('phase4b.default') : ''}
                                                            {item.type === 'custom' ? t('phase4b.custom') : ''}
                                                            {item.type === 'preset' ? t('phase4b.builtIn') : ''}
                                                            {item.type === 'temporary' ? t('phase4b.temporary') : ''}
                                                        </span>
                                                    </div>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    {polishCustomMode && (
                                        <div className='p-3'>
                                            <div className='flex items-center justify-between gap-2'>
                                                <div>
                                                    <p className='dark:text-on-panel-muted text-sm font-medium text-slate-700'>
                                                        <LocalizedMessage id='phase4b.temporaryCustomPolishSystemPrompt' />
                                                    </p>
                                                    <p className='dark:text-on-panel-faint mt-0.5 text-xs text-slate-500'>
                                                        <LocalizedMessage id='phase4b.usedOnlyForThisPolishRunItWill' />
                                                    </p>
                                                </div>
                                                <button
                                                    type='button'
                                                    onClick={() => {
                                                        setPolishCustomMode(false);
                                                        setPolishCustomPrompt('');
                                                    }}
                                                    className='dark:text-on-panel-faint dark:hover:bg-panel-subtle dark:hover:text-on-panel-muted rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-800'>
                                                    <LocalizedMessage id='phase4b.backToPresets' />
                                                </button>
                                            </div>
                                            <textarea
                                                value={polishCustomPrompt}
                                                onChange={(event) => setPolishCustomPrompt(event.target.value)}
                                                placeholder={t('phase4b.enterTheSystemPromptForThisPolishRun')}
                                                aria-label={t('phase4b.customPolishSystemPrompt')}
                                                className='border-border bg-card dark:border-panel-divider dark:bg-panel-ghost dark:text-foreground dark:placeholder:text-on-panel-faint mt-2 min-h-[120px] w-full rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus-visible:border-violet-500/50 focus-visible:ring-1 focus-visible:ring-violet-500/20'
                                            />
                                            <div className='mt-2 flex gap-2'>
                                                <button
                                                    type='button'
                                                    onClick={handleApplyPolishCustom}
                                                    disabled={!polishCustomPrompt.trim()}
                                                    aria-label={t('phase4b.polishWithATemporaryCustomPromptForThis')}
                                                    className='h-8 rounded-lg border border-violet-300 bg-violet-600 px-3 text-sm font-medium text-white transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/40 dark:bg-violet-500/20 dark:text-violet-200 dark:hover:bg-violet-500/30'>
                                                    <LocalizedMessage id='settings.promptToolbar.polish' />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {workspaceStatusSlot && <div className='sm:-mt-3'>{workspaceStatusSlot}</div>}

                    <div className='space-y-3'>
                        <div className='flex items-center gap-2'>
                            <Label className='text-foreground'>
                                {t('imageReference.label.sourceImages', { maxImages })}
                            </Label>
                        </div>
                        <input
                            ref={imageFilesInputRef}
                            id='image-files-input'
                            type='file'
                            accept={referenceImageAccept}
                            multiple
                            onChange={handleImageFileChange}
                            disabled={imageFiles.length >= maxImages}
                            tabIndex={-1}
                            aria-hidden='true'
                            hidden
                            className='hidden'
                        />
                        <div className='flex gap-3 overflow-x-auto py-1.5'>
                            {sourceImagePreviewUrls.map((url, index) => (
                                <div
                                    key={`${url}-${index}`}
                                    className={cn(
                                        'relative h-24 w-24 shrink-0 rounded-xl transition-[opacity,transform] duration-150 sm:h-28 sm:w-28',
                                        sourceImageDraggingIndex === index && 'scale-[0.98] opacity-65',
                                        sourceImageDragOverIndex === index &&
                                            sourceImageDraggingIndex !== null &&
                                            sourceImageDraggingIndex !== index &&
                                            'ring-primary/70 ring-offset-background ring-2 ring-offset-2'
                                    )}
                                    data-source-image-index={index}>
                                    <button
                                        type='button'
                                        className={cn(
                                            'group border-panel-divider bg-panel-ghost hover:border-panel-divider relative h-full w-full cursor-pointer overflow-hidden rounded-xl border transition-all duration-200 hover:shadow-lg hover:shadow-violet-500/5 focus:ring-2 focus:ring-violet-500/50 focus:outline-none',
                                            canReorderSourceImages && 'cursor-grab touch-none active:cursor-grabbing'
                                        )}
                                        onPointerDown={(event) => handleSourceImageDragPointerDown(event, index, url)}
                                        onPointerMove={handleSourceImageDragPointerMove}
                                        onPointerUp={handleSourceImageDragPointerEnd}
                                        onPointerCancel={handleSourceImageDragPointerCancel}
                                        onKeyDown={(event) => handleSourceImageOrderKeyDown(event, index)}
                                        onClick={(event) => handleSourceImagePreviewClick(event, url, index)}
                                        title={
                                            canReorderSourceImages
                                                ? t('phase4b.viewSourceImageDragToReorder', { index: index + 1 })
                                                : t('phase4b.viewSourceImage', { index: index + 1 })
                                        }
                                        aria-label={t('phase4b.viewSourceImage', { index: index + 1 })}>
                                        <Image
                                            src={url}
                                            alt={t('phase4b.sourceImagePreviewAlt', { index: index + 1 })}
                                            fill
                                            sizes='112px'
                                            className='object-cover transition-transform duration-200 group-hover:scale-[1.02]'
                                            unoptimized
                                        />
                                        <div className='bg-foreground/0 group-hover:bg-foreground/30 absolute inset-0 flex items-center justify-center opacity-0 transition-all duration-200 group-hover:opacity-100'>
                                            <Maximize2 className='text-foreground/85 h-6 w-6' />
                                        </div>
                                    </button>
                                    <Button
                                        type='button'
                                        variant='destructive'
                                        size='icon'
                                        className='absolute top-1.5 right-1.5 z-10 h-6 w-6 rounded-full bg-red-600/90 p-0 text-white shadow-lg shadow-black/30 hover:bg-red-600'
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            handleRemoveImage(index);
                                        }}
                                        aria-label={t('phase4b.removeSourceImage', { index: index + 1 })}>
                                        <X className='h-3.5 w-3.5' />
                                    </Button>
                                </div>
                            ))}
                            {imageFiles.length < maxImages ? (
                                <button
                                    type='button'
                                    onClick={() => imageFilesInputRef.current?.click()}
                                    className='group border-panel-divider bg-panel-ghost flex h-24 w-24 shrink-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-3 text-center transition-all duration-200 hover:border-violet-400/45 hover:bg-violet-500/10 focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none sm:h-28 sm:w-28'>
                                    <span className='bg-accent text-on-panel-muted group-hover:text-foreground flex h-10 w-10 items-center justify-center rounded-full transition-colors duration-200 group-hover:bg-violet-500/25'>
                                        <UploadCloud className='h-5 w-5' />
                                    </span>
                                    <span className='text-on-panel-muted text-xs font-medium'>
                                        {imageFiles.length > 0
                                            ? t('imageReference.action.addMore')
                                            : t('imageReference.action.add')}
                                    </span>
                                    <span className='text-on-panel-faint text-[11px] leading-4'>
                                        {t('imageReference.status.countAndTypes', {
                                            count: imageFiles.length,
                                            maxImages,
                                            types: referenceImageTypesLabel
                                        })}
                                    </span>
                                </button>
                            ) : (
                                <div
                                    aria-disabled='true'
                                    className='border-panel-divider bg-panel-ghost flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center opacity-60 sm:h-28 sm:w-28'>
                                    <span className='bg-accent text-on-panel-muted flex h-10 w-10 items-center justify-center rounded-full'>
                                        <UploadCloud className='h-5 w-5' />
                                    </span>
                                    <span className='text-on-panel-muted text-xs font-medium'>
                                        {t('imageReference.status.limitReached')}
                                    </span>
                                    <span className='text-on-panel-faint text-[11px] leading-4'>
                                        {imageFiles.length}/{maxImages}
                                    </span>
                                </div>
                            )}
                        </div>
                        {displayFileNames(imageFiles) && (
                            <p className='text-on-panel-faint text-xs'>{displayFileNames(imageFiles)}</p>
                        )}
                    </div>

                    <Dialog open={advancedOptionsOpen} onOpenChange={setAdvancedOptionsOpen}>
                        <DialogContent className='border-border bg-background text-foreground top-0 left-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden overscroll-contain rounded-none p-0 shadow-xl sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[min(760px,calc(100vw-2rem))] sm:max-w-[760px] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl'>
                            <DialogHeader className='border-border bg-card/70 border-b px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] pr-12 sm:px-6 sm:pt-4'>
                                <DialogTitle className='text-foreground text-left text-xl font-semibold'>
                                    <LocalizedMessage id='phase4b.advancedOptions' />
                                </DialogTitle>
                                <DialogDescription className='sr-only'>
                                    <LocalizedMessage id='phase4b.configureProviderModelAndImageGenerationParameters' />
                                </DialogDescription>
                            </DialogHeader>
                            <div
                                id='advanced-image-options'
                                className='min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6'>
                                {isVisionTextMode ? (
                                    <div className='space-y-5'>
                                        <div className='border-border bg-card/40 space-y-3 rounded-xl border p-3'>
                                            <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
                                                <div className='min-w-0 space-y-1'>
                                                    <p className='text-foreground text-sm font-medium'>
                                                        {t('workbench.visionText.model.title')}
                                                    </p>
                                                    <p className='text-muted-foreground text-xs leading-5'>
                                                        {t('workbench.visionText.model.description')}
                                                    </p>
                                                </div>
                                                <Button
                                                    type='button'
                                                    variant='outline'
                                                    onClick={onOpenVisionTextSettings}
                                                    className='border-border bg-background text-foreground hover:bg-accent min-h-[40px] shrink-0 rounded-xl'>
                                                    <Settings className='h-4 w-4' aria-hidden='true' />
                                                    {t('workbench.visionText.model.openSettings')}
                                                </Button>
                                            </div>
                                            {hasVisionTextModelBinding ? (
                                                <div className='border-border bg-background/70 grid gap-2 rounded-xl border p-3 sm:grid-cols-2'>
                                                    <div className='min-w-0 space-y-1'>
                                                        <p className='text-muted-foreground text-[11px]'>
                                                            {t('workbench.visionText.model.endpoint')}
                                                        </p>
                                                        <p className='text-foreground truncate text-sm font-medium'>
                                                            {selectedVisionTextEndpointName}
                                                        </p>
                                                        <p className='text-muted-foreground text-xs'>
                                                            {selectedVisionTextFamilyLabel}
                                                        </p>
                                                    </div>
                                                    <div className='min-w-0 space-y-1'>
                                                        <p className='text-muted-foreground text-[11px]'>
                                                            {t('workbench.visionText.model.model')}
                                                        </p>
                                                        <p className='text-foreground truncate text-sm font-medium'>
                                                            {selectedVisionTextModelLabel}
                                                        </p>
                                                        <p
                                                            className='text-muted-foreground truncate text-xs'
                                                            data-i18n-skip>
                                                            {selectedVisionTextCatalogSelection.modelId}
                                                        </p>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div
                                                    className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-950 dark:text-amber-100'
                                                    role='status'>
                                                    {t('workbench.visionText.model.missing')}
                                                </div>
                                            )}
                                        </div>

                                        <div className='rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-950/85 dark:text-emerald-100/85'>
                                            {t('workbench.visionText.options.sourceNote')}
                                        </div>

                                        <div className='grid gap-3 sm:grid-cols-2'>
                                            <div className='space-y-1.5'>
                                                <Label htmlFor='vision-text-task-type' className='text-foreground'>
                                                    {t('workbench.visionText.options.taskType')}
                                                </Label>
                                                <Select
                                                    value={visionTextTaskType}
                                                    onValueChange={handleSetVisionTextTaskType}>
                                                    <SelectTrigger
                                                        id='vision-text-task-type'
                                                        className='bg-background text-foreground h-10 rounded-xl'>
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {Object.entries(VISION_TEXT_TASK_TYPE_LABELS).map(
                                                            ([value, label]) => (
                                                                <SelectItem key={value} value={value}>
                                                                    {label}
                                                                </SelectItem>
                                                            )
                                                        )}
                                                    </SelectContent>
                                                </Select>
                                                <p className='text-muted-foreground text-xs'>
                                                    {VISION_TEXT_TASK_TYPE_DESCRIPTIONS[visionTextTaskType]}
                                                </p>
                                            </div>
                                            <div className='space-y-1.5'>
                                                <Label htmlFor='vision-text-detail' className='text-foreground'>
                                                    {t('workbench.visionText.options.detail')}
                                                </Label>
                                                <Select
                                                    value={visionTextDetail}
                                                    onValueChange={handleSetVisionTextDetail}>
                                                    <SelectTrigger
                                                        id='vision-text-detail'
                                                        className='bg-background text-foreground h-10 rounded-xl'>
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {Object.entries(VISION_TEXT_DETAIL_LABELS).map(
                                                            ([value, label]) => (
                                                                <SelectItem key={value} value={value}>
                                                                    {label}
                                                                </SelectItem>
                                                            )
                                                        )}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className='space-y-1.5'>
                                                <Label
                                                    htmlFor='vision-text-response-format'
                                                    className='text-foreground'>
                                                    {t('workbench.visionText.options.outputFormat')}
                                                </Label>
                                                <Select
                                                    value={visionTextResponseFormat}
                                                    onValueChange={handleSetVisionTextResponseFormat}>
                                                    <SelectTrigger
                                                        id='vision-text-response-format'
                                                        className='bg-background text-foreground h-10 rounded-xl'>
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value='text'>
                                                            {t('workbench.visionText.options.outputText')}
                                                        </SelectItem>
                                                        <SelectItem value='json_schema'>
                                                            {t('workbench.visionText.options.outputStructured')}
                                                        </SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>

                                        <div className='flex flex-wrap items-center gap-5'>
                                            <div className='flex items-center gap-2'>
                                                <Checkbox
                                                    id='vision-text-streaming-enabled'
                                                    checked={visionTextStreamingEnabled}
                                                    onCheckedChange={handleSetVisionTextStreamingEnabled}
                                                    className='border-border data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
                                                />
                                                <Label
                                                    htmlFor='vision-text-streaming-enabled'
                                                    className='text-foreground text-sm'>
                                                    {t('workbench.visionText.options.streaming')}
                                                </Label>
                                            </div>
                                            <div className='flex items-center gap-2'>
                                                <Checkbox
                                                    id='vision-text-structured-enabled'
                                                    checked={visionTextStructuredOutputEnabled}
                                                    onCheckedChange={handleSetVisionTextStructuredOutputEnabled}
                                                    className='border-border data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
                                                />
                                                <Label
                                                    htmlFor='vision-text-structured-enabled'
                                                    className='text-foreground text-sm'>
                                                    {t('workbench.visionText.options.structuredParsing')}
                                                </Label>
                                            </div>
                                        </div>

                                        <div className='space-y-1.5'>
                                            <Label htmlFor='vision-text-max-output-tokens' className='text-foreground'>
                                                {t('workbench.visionText.options.maxOutputTokens')}
                                            </Label>
                                            <Input
                                                id='vision-text-max-output-tokens'
                                                type='number'
                                                min={256}
                                                max={32768}
                                                step={256}
                                                value={visionTextMaxOutputTokens}
                                                onChange={handleSetVisionTextMaxOutputTokens}
                                                className='bg-background text-foreground h-10 rounded-xl'
                                            />
                                        </div>

                                        <div className='space-y-1.5'>
                                            <Label htmlFor='vision-text-system-prompt' className='text-foreground'>
                                                {t('workbench.visionText.options.systemPrompt')}
                                            </Label>
                                            <textarea
                                                id='vision-text-system-prompt'
                                                value={visionTextSystemPrompt}
                                                onChange={(event) => setVisionTextSystemPrompt(event.target.value)}
                                                className='border-border bg-background text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:ring-ring/30 min-h-32 w-full rounded-xl border px-3 py-2 text-sm transition-[color,box-shadow,border-color] duration-200 focus:ring-2 focus:outline-none'
                                            />
                                        </div>
                                    </div>
                                ) : isAnyVideoMode ? (
                                    <div className='space-y-5'>
                                        <div className='grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]'>
                                            <div className='space-y-1.5'>
                                                <Label htmlFor='video-task-mode-select' className='text-foreground'>
                                                    {t('video.form.mode.label')}
                                                </Label>
                                                <Select
                                                    value={effectiveTaskMode}
                                                    onValueChange={(value) => {
                                                        if (value === 'text-to-video' || value === 'image-to-video') {
                                                            setTaskMode(value);
                                                        }
                                                    }}>
                                                    <SelectTrigger
                                                        id='video-task-mode-select'
                                                        className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                                                        <SelectItem value='text-to-video'>
                                                            {t('video.mode.textToVideo.title')}
                                                        </SelectItem>
                                                        <SelectItem value='image-to-video' disabled={!hasSourceImages}>
                                                            {t('video.mode.imageToVideo.title')}
                                                        </SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className='space-y-1.5'>
                                                <Label htmlFor='video-model-select' className='text-foreground'>
                                                    {t('video.form.model.label')}
                                                </Label>
                                                <Select
                                                    value={selectedVideoCatalogEntry?.id ?? ''}
                                                    onValueChange={handleSetVideoModel}>
                                                    <SelectTrigger
                                                        id='video-model-select'
                                                        className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                                                        <SelectValue placeholder={t('video.form.modelNotSelected')} />
                                                    </SelectTrigger>
                                                    <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                                                        {videoModelSelectItems.map((entry) => (
                                                            <SelectItem
                                                                key={entry.id}
                                                                value={entry.id}
                                                                disabled={isPendingVideoPlaceholderEntry(entry)}>
                                                                {getCatalogEntryLabel(
                                                                    entry,
                                                                    appConfig.providerEndpoints.find(
                                                                        (endpoint) =>
                                                                            endpoint.id === entry.providerEndpointId
                                                                    )
                                                                )}
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>

                                        {videoModelSelectItems.length === 0 ? (
                                            <div className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-100'>
                                                {t('video.form.providerNotConfigured')}
                                            </div>
                                        ) : selectedVideoCatalogEntry &&
                                          isPendingVideoPlaceholderEntry(selectedVideoCatalogEntry) ? (
                                            <div className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-100'>
                                                {t('video.form.placeholderAdapter')}
                                            </div>
                                        ) : (
                                            <div className='rounded-xl border border-sky-500/20 bg-sky-500/10 p-3 text-xs leading-5 text-sky-950/85 dark:text-sky-100/85'>
                                                {t('video.form.catalogInfo', {
                                                    endpoint:
                                                        selectedVideoEndpoint?.name ??
                                                        t('video.form.endpointNotSelected'),
                                                    model:
                                                        selectedVideoCatalogEntry?.label ??
                                                        t('video.form.modelNotSelected')
                                                })}
                                            </div>
                                        )}

                                        <div className='grid gap-3 sm:grid-cols-2'>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3'>
                                                <p className='text-muted-foreground text-xs'>
                                                    {t('video.form.defaultDuration')}
                                                </p>
                                                <p className='text-foreground mt-1 text-sm font-medium'>
                                                    {selectedVideoDefaultDuration
                                                        ? `${selectedVideoDefaultDuration}s`
                                                        : t('video.form.modelDefault')}
                                                </p>
                                            </div>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3'>
                                                <p className='text-muted-foreground text-xs'>
                                                    {t('video.form.defaultAspectRatio')}
                                                </p>
                                                <p className='text-foreground mt-1 text-sm font-medium'>
                                                    {selectedVideoDefaultAspectRatio ?? t('video.form.modelDefault')}
                                                </p>
                                            </div>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3'>
                                                <p className='text-muted-foreground text-xs'>
                                                    {t('video.form.defaultResolution')}
                                                </p>
                                                <p className='text-foreground mt-1 text-sm font-medium'>
                                                    {selectedVideoDefaultResolution ?? t('video.form.modelDefault')}
                                                </p>
                                            </div>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3'>
                                                <p className='text-muted-foreground text-xs'>
                                                    {t('video.form.sourceImages')}
                                                </p>
                                                <p className='text-foreground mt-1 text-sm font-medium'>
                                                    {effectiveTaskMode === 'image-to-video'
                                                        ? t('video.history.metadata.sourceCount', {
                                                              count: imageFiles.length
                                                          })
                                                        : t('video.form.noSourceImages')}
                                                </p>
                                            </div>
                                        </div>

                                        <div className='grid gap-2 sm:grid-cols-2'>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                                                <span className='text-foreground block font-medium'>
                                                    {t('video.params.promptEnhance.label')}
                                                </span>
                                                <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                                                    {(selectedVideoCatalogEntry?.defaults?.video
                                                        ?.promptEnhanceEnabled ??
                                                    appConfig.videoTaskDefaults.defaultPromptEnhanceEnabled)
                                                        ? t('video.form.defaultEnabled')
                                                        : selectedVideoFeatures?.promptEnhance
                                                          ? t('video.form.modelSupported')
                                                          : t('video.form.modelNotDeclared')}
                                                </span>
                                            </div>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                                                <span className='text-foreground block font-medium'>
                                                    {t('video.params.nativeAudio.label')}
                                                </span>
                                                <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                                                    {(selectedVideoCatalogEntry?.defaults?.video?.nativeAudioEnabled ??
                                                    appConfig.videoTaskDefaults.defaultNativeAudioEnabled)
                                                        ? t('video.form.defaultEnabled')
                                                        : selectedVideoFeatures?.nativeAudio
                                                          ? t('video.form.modelSupported')
                                                          : t('video.form.modelNotDeclared')}
                                                </span>
                                            </div>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                                                <span className='text-foreground block font-medium'>
                                                    {t('video.form.polling')}
                                                </span>
                                                <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                                                    {t('video.form.pollingSummary', {
                                                        seconds: appConfig.videoTaskDefaults.pollingIntervalSeconds,
                                                        minutes: appConfig.videoTaskDefaults.pollingTimeoutMinutes
                                                    })}
                                                </span>
                                            </div>
                                            <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                                                <span className='text-foreground block font-medium'>
                                                    {t('video.form.localAssets')}
                                                </span>
                                                <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                                                    {appConfig.videoTaskDefaults.autoDownloadEnabled
                                                        ? t('video.form.autoDownloadEnabled')
                                                        : t('video.form.remoteUrlOnly')}
                                                </span>
                                            </div>
                                        </div>

                                        <p className='text-muted-foreground text-xs leading-5'>
                                            {t('video.form.imageParamsExcluded')}
                                        </p>
                                    </div>
                                ) : (
                                    <>
                                        <div className='space-y-2'>
                                            <div className='grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]'>
                                                <div className='space-y-1.5'>
                                                    <Label htmlFor='edit-provider-select' className='text-foreground'>
                                                        <LocalizedMessage id='video.history.detail.provider' />
                                                    </Label>
                                                    <Select
                                                        value={selectedProviderInstance.id}
                                                        onValueChange={handleSetProviderInstance}>
                                                        <SelectTrigger
                                                            id='edit-provider-select'
                                                            className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                                                            <SelectValue placeholder={t('phase4b.selectProvider')} />
                                                        </SelectTrigger>
                                                        <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                                                            {appConfig.providerInstances.map((instance, index) => {
                                                                const models =
                                                                    getProviderModelSelectItemsForInstance(instance);
                                                                return (
                                                                    <React.Fragment key={instance.id}>
                                                                        {index > 0 && <SelectSeparator />}
                                                                        <SelectGroup>
                                                                            <SelectLabel>
                                                                                {instance.source ===
                                                                                'account-managed'
                                                                                    ? t(
                                                                                          'account.workbench.accountProvider'
                                                                                      )
                                                                                    : instance.isDefault
                                                                                    ? t(
                                                                                          'phase4b.defaultProviderLabel',
                                                                                          {
                                                                                              provider:
                                                                                                  getProviderLabel(
                                                                                                      instance.type
                                                                                                  )
                                                                                          }
                                                                                      )
                                                                                    : getProviderLabel(instance.type)}
                                                                            </SelectLabel>
                                                                            <SelectItem value={instance.id}>
                                                                                <span data-i18n-skip>
                                                                                    {instance.name}
                                                                                </span>
                                                                                {instance.source ===
                                                                                    'account-managed' && (
                                                                                    <span className='ml-2 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300'>
                                                                                        {t(
                                                                                            'account.workbench.managedBadge'
                                                                                        )}
                                                                                    </span>
                                                                                )}
                                                                                <span className='text-muted-foreground ml-2 text-xs'>
                                                                                    {models.length}{' '}
                                                                                    <LocalizedMessage id='phase4b.models' />
                                                                                </span>
                                                                            </SelectItem>
                                                                        </SelectGroup>
                                                                    </React.Fragment>
                                                                );
                                                            })}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className='space-y-1.5'>
                                                    <Label htmlFor='edit-model-select' className='text-foreground'>
                                                        <LocalizedMessage id='video.history.detail.model' />
                                                    </Label>
                                                    <Select
                                                        value={selectedEditCatalogEntryId}
                                                        onValueChange={handleSetEditModel}>
                                                        <SelectTrigger
                                                            id='edit-model-select'
                                                            className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                                                            <SelectValue
                                                                placeholder={t(
                                                                    'settings.modelBinding.modelPlaceholder'
                                                                )}
                                                            />
                                                        </SelectTrigger>
                                                        <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                                                            {providerModelSelectItems.map((option) => (
                                                                <SelectItem key={option.id} value={option.id}>
                                                                    {getCatalogEntryLabel(
                                                                        option,
                                                                        appConfig.providerEndpoints.find(
                                                                            (endpoint) =>
                                                                                endpoint.id ===
                                                                                option.providerEndpointId
                                                                        )
                                                                    )}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                            </div>
                                            {selectedProviderInstance.source === 'account-managed' ? (
                                                <div className='rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-950/85 dark:text-emerald-100/85'>
                                                    {t('account.workbench.managedEndpointDescription')}
                                                </div>
                                            ) : (
                                                <div className='rounded-xl border border-violet-500/20 bg-violet-500/10 p-3 text-xs text-violet-950/85 dark:text-violet-100/85'>
                                                    <LocalizedMessage id='phase4b.currentlyUsing' />{' '}
                                                    <span
                                                        className='dark:text-foreground font-medium text-violet-950'
                                                        data-i18n-skip>
                                                        {selectedProviderInstance.name}
                                                    </span>{' '}
                                                    <LocalizedMessage id='phase4b.apiKeyBaseUrlAdvancedParametersAreStill' />{' '}
                                                    <span className='dark:text-foreground font-medium text-violet-950'>
                                                        {modelDefinition.providerLabel}
                                                    </span>{' '}
                                                    <LocalizedMessage id='phase4b.capabilities' />
                                                </div>
                                            )}
                                            {modeUnsupportedMessage && (
                                                <div className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-100'>
                                                    {modeUnsupportedMessage}
                                                </div>
                                            )}
                                            {maskUnsupportedMessage && (
                                                <div className='rounded-xl border border-sky-500/25 bg-sky-500/10 p-3 text-xs leading-5 text-sky-900 dark:text-sky-100'>
                                                    {maskUnsupportedMessage}
                                                </div>
                                            )}
                                            <div className='flex flex-wrap items-center gap-4'>
                                                {(modelDefinition.id === 'gpt-image-2' ||
                                                    modelDefinition.id === 'gpt-image-2.5-flare' ||
                                                    modelDefinition.id === 'gpt-image-2.5-sunburst') && (
                                                    <Tooltip>
                                                        <TooltipTrigger asChild>
                                                            <Info className='text-muted-foreground hover:text-foreground/70 h-4 w-4 cursor-help' />
                                                        </TooltipTrigger>
                                                        <TooltipContent className='max-w-[280px]'>
                                                            {isImageEditMode
                                                                ? t('phase4b.gptImage2HighFidelityReferenceNote')
                                                                : t('phase4b.gptImage2FlexibleSizeQualityNote')}
                                                        </TooltipContent>
                                                    </Tooltip>
                                                )}
                                                <Tooltip>
                                                    <TooltipTrigger asChild>
                                                        <div className='flex items-center gap-2'>
                                                            <Checkbox
                                                                id='edit-enable-streaming'
                                                                checked={enableStreaming}
                                                                onCheckedChange={handleSetEnableStreaming}
                                                                disabled={streamingDisabled}
                                                                className='border-border data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50'
                                                            />
                                                            <Label
                                                                htmlFor='edit-enable-streaming'
                                                                className={`text-sm ${streamLabel}`}>
                                                                <LocalizedMessage id='phase4b.enableStreamingPreview' />
                                                            </Label>
                                                        </div>
                                                    </TooltipTrigger>
                                                    <TooltipContent className='max-w-[250px]'>
                                                        {streamingHint}
                                                    </TooltipContent>
                                                </Tooltip>
                                            </div>
                                        </div>

                                        {enableStreaming && (
                                            <div className='space-y-3'>
                                                <div className='flex items-center gap-2'>
                                                    <Label className='text-foreground'>
                                                        <LocalizedMessage id='phase4b.previewImages' />
                                                    </Label>
                                                    <Tooltip>
                                                        <TooltipTrigger asChild>
                                                            <HelpCircle className='text-muted-foreground hover:text-foreground/70 h-4 w-4 cursor-help' />
                                                        </TooltipTrigger>
                                                        <TooltipContent className='max-w-[250px]'>
                                                            <LocalizedMessage id='phase4b.previewImageCostHint' />
                                                        </TooltipContent>
                                                    </Tooltip>
                                                </div>
                                                <RadioGroup
                                                    value={String(partialImages)}
                                                    onValueChange={handleSetPartialImages}
                                                    className='flex gap-x-5'>
                                                    {[1, 2, 3].map((value) => (
                                                        <div key={value} className='flex items-center space-x-2'>
                                                            <RadioGroupItem
                                                                value={String(value)}
                                                                id={`edit-partial-${value}`}
                                                                className='border-border text-primary data-[state=checked]:border-primary data-[state=checked]:text-primary'
                                                            />
                                                            <Label
                                                                htmlFor={`edit-partial-${value}`}
                                                                className='text-foreground/80 cursor-pointer'>
                                                                {value}
                                                            </Label>
                                                        </div>
                                                    ))}
                                                </RadioGroup>
                                            </div>
                                        )}

                                        {isImageEditMode && modelDefinition.supportsMask && (
                                            <div className='space-y-3'>
                                                <Label className='text-foreground block'>
                                                    <LocalizedMessage id='phase4b.mask' />
                                                </Label>
                                                <Button
                                                    type='button'
                                                    variant='outline'
                                                    size='sm'
                                                    onClick={() => setEditShowMaskEditor(!editShowMaskEditor)}
                                                    disabled={!editOriginalImageSize}
                                                    className='border-border text-foreground/80 hover:bg-accent hover:text-foreground w-full justify-start px-3'>
                                                    {editShowMaskEditor
                                                        ? t('phase4b.closeMaskEditor')
                                                        : editGeneratedMaskFile
                                                          ? t('phase4b.editSavedMask')
                                                          : t('phase4b.createMask')}
                                                    {editIsMaskSaved && !editShowMaskEditor && (
                                                        <span className='ml-auto inline-flex items-center gap-1 text-xs text-green-400'>
                                                            <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                                                            <LocalizedMessage id='phase4b.saved' />
                                                        </span>
                                                    )}
                                                    <ScanEye className='mt-0.5' />
                                                </Button>

                                                {editShowMaskEditor &&
                                                    firstImagePreviewUrl &&
                                                    editOriginalImageSize && (
                                                        <div className='border-border bg-muted/30 space-y-3 rounded-xl border p-3'>
                                                            <p className='text-muted-foreground text-xs'>
                                                                <LocalizedMessage id='phase4b.drawOnTheImageBelowToMarkThe' />
                                                            </p>
                                                            <div
                                                                className='border-border relative mx-auto w-full overflow-hidden rounded border'
                                                                style={{
                                                                    maxWidth: `min(100%, ${editOriginalImageSize.width}px)`,
                                                                    aspectRatio: `${editOriginalImageSize.width} / ${editOriginalImageSize.height}`
                                                                }}>
                                                                <Image
                                                                    src={firstImagePreviewUrl}
                                                                    alt='Image preview for masking'
                                                                    width={editOriginalImageSize.width}
                                                                    height={editOriginalImageSize.height}
                                                                    className='block h-auto w-full'
                                                                    unoptimized
                                                                />
                                                                <canvas
                                                                    ref={canvasRef}
                                                                    width={editOriginalImageSize.width}
                                                                    height={editOriginalImageSize.height}
                                                                    className='absolute top-0 left-0 h-full w-full cursor-crosshair'
                                                                    onMouseDown={startDrawing}
                                                                    onMouseMove={drawLine}
                                                                    onMouseUp={stopDrawing}
                                                                    onMouseLeave={stopDrawing}
                                                                    onTouchStart={startDrawing}
                                                                    onTouchMove={drawLine}
                                                                    onTouchEnd={stopDrawing}
                                                                />
                                                            </div>
                                                            <div className='space-y-2 pt-2'>
                                                                <Label
                                                                    htmlFor='brush-size-slider'
                                                                    className='text-foreground text-sm'>
                                                                    <LocalizedMessage id='phase4b.brushSize' />{' '}
                                                                    {editBrushSize[0]}px
                                                                </Label>
                                                                <Slider
                                                                    id='brush-size-slider'
                                                                    min={5}
                                                                    max={100}
                                                                    step={1}
                                                                    value={editBrushSize}
                                                                    onValueChange={setEditBrushSize}
                                                                    className='mt-1'
                                                                />
                                                            </div>
                                                            <div className='flex items-center justify-between gap-2 pt-3'>
                                                                <Button
                                                                    type='button'
                                                                    variant='outline'
                                                                    size='sm'
                                                                    onClick={() => maskInputRef.current?.click()}
                                                                    disabled={!editOriginalImageSize}
                                                                    className='border-border text-foreground/80 hover:bg-accent hover:text-foreground mr-auto'>
                                                                    <UploadCloud className='mr-1.5 h-4 w-4' />{' '}
                                                                    <LocalizedMessage id='phase4b.uploadMask' />
                                                                </Button>
                                                                <Input
                                                                    ref={maskInputRef}
                                                                    id='mask-file-input'
                                                                    type='file'
                                                                    accept='image/png'
                                                                    onChange={handleMaskFileChange}
                                                                    className='sr-only'
                                                                />
                                                                <div className='flex gap-2'>
                                                                    <Button
                                                                        type='button'
                                                                        variant='outline'
                                                                        size='sm'
                                                                        onClick={handleClearMask}
                                                                        className='border-border text-foreground/80 hover:bg-accent hover:text-foreground'>
                                                                        <Eraser className='mr-1.5 h-4 w-4' />{' '}
                                                                        <LocalizedMessage id='phase4b.clear' />
                                                                    </Button>
                                                                    <Button
                                                                        type='button'
                                                                        variant='default'
                                                                        size='sm'
                                                                        onClick={generateAndSaveMask}
                                                                        disabled={editDrawnPoints.length === 0}
                                                                        className='bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50'>
                                                                        <Save className='mr-1.5 h-4 w-4' />{' '}
                                                                        <LocalizedMessage id='phase4b.saveMask' />
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                            {editMaskPreviewUrl && (
                                                                <div className='border-border mt-3 border-t pt-3 text-center'>
                                                                    <Label className='text-foreground mb-1.5 block text-sm'>
                                                                        <LocalizedMessage id='phase4b.maskPreview' />
                                                                    </Label>
                                                                    <div className='border-border bg-card inline-block rounded border p-1'>
                                                                        <Image
                                                                            src={editMaskPreviewUrl}
                                                                            alt='Generated mask preview'
                                                                            width={0}
                                                                            height={134}
                                                                            className='block max-w-full'
                                                                            style={{ width: 'auto', height: '134px' }}
                                                                            unoptimized
                                                                        />
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {editIsMaskSaved && !editMaskPreviewUrl && (
                                                                <p className='inline-flex items-center justify-center gap-1 pt-1 text-center text-xs text-yellow-400'>
                                                                    <AlertTriangle
                                                                        className='h-3 w-3'
                                                                        aria-hidden='true'
                                                                    />
                                                                    <LocalizedMessage id='phase4b.generatingMask' />
                                                                </p>
                                                            )}
                                                            {editIsMaskSaved && editMaskPreviewUrl && (
                                                                <p className='inline-flex items-center justify-center gap-1 pt-1 text-center text-xs text-green-400'>
                                                                    <CheckCircle2
                                                                        className='h-3 w-3'
                                                                        aria-hidden='true'
                                                                    />
                                                                    <LocalizedMessage id='phase4b.maskSavedSuccessfully' />
                                                                </p>
                                                            )}
                                                        </div>
                                                    )}
                                                {!editShowMaskEditor && editGeneratedMaskFile && (
                                                    <p className='inline-flex items-center gap-1 pt-1 text-xs text-green-400'>
                                                        <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                                                        <LocalizedMessage id='phase4b.appliedMask' />{' '}
                                                        {editGeneratedMaskFile.name}
                                                    </p>
                                                )}
                                            </div>
                                        )}

                                        {showOpenAIResolutionSizeControls && (
                                            <OpenAIResolutionSizeControls
                                                size={editSize}
                                                onSizeChange={handleSetEditSize}
                                                editModel={editModel}
                                                customImageModels={customImageModels}
                                                scenarioSelectedSize={scenarioSelectedEditSize}
                                                onScenarioSelectedSizeChange={setScenarioSelectedEditSize}
                                                customWidth={editCustomWidth}
                                                onCustomWidthChange={handleSetEditCustomWidth}
                                                customHeight={editCustomHeight}
                                                onCustomHeightChange={handleSetEditCustomHeight}
                                                onCustomSizeApply={handleApplyEditCustomSize}
                                                customSizeValidation={customSizeValidation}
                                            />
                                        )}

                                        {showGeminiResolutionSizeControls && (
                                            <ProviderResolutionSizeControls
                                                size={editSize}
                                                onSizeChange={handleSetEditSize}
                                                model={editModel}
                                                customImageModels={customImageModels}
                                                options={GEMINI_SIZE_OPTIONS}
                                                autoValue='auto'
                                                autoTitle={t('phase4b.geminiAutoSizeTitle')}
                                                note={t('phase4b.geminiSizeNote')}
                                            />
                                        )}

                                        {showLegacySizeControls && (
                                            <div className='space-y-3'>
                                                <Label className='text-foreground block'>
                                                    <LocalizedMessage id='zoomViewer.info.dimensions' />
                                                </Label>
                                                <div className='flex flex-wrap gap-2'>
                                                    <SizePillButton
                                                        active={editSize === 'auto'}
                                                        onClick={() => handleSetEditSize('auto')}>
                                                        <LocalizedMessage id='phase4b.auto' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={editSize === 'portrait'}
                                                        title={
                                                            getPresetTooltip(
                                                                'portrait',
                                                                editModel,
                                                                customImageModels
                                                            ) || undefined
                                                        }
                                                        onClick={() => handleSetEditSize('portrait')}>
                                                        <LocalizedMessage id='phase4b.portrait' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={editSize === 'landscape'}
                                                        title={
                                                            getPresetTooltip(
                                                                'landscape',
                                                                editModel,
                                                                customImageModels
                                                            ) || undefined
                                                        }
                                                        onClick={() => handleSetEditSize('landscape')}>
                                                        <LocalizedMessage id='phase4b.landscape' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={editSize === 'square'}
                                                        title={
                                                            getPresetTooltip('square', editModel, customImageModels) ||
                                                            undefined
                                                        }
                                                        onClick={() => handleSetEditSize('square')}>
                                                        <LocalizedMessage id='phase4b.square' />
                                                    </SizePillButton>
                                                    {showCustomSizeInput && (
                                                        <SizePillButton
                                                            active={editSize === 'custom'}
                                                            onClick={() => handleSetEditSize('custom')}>
                                                            <LocalizedMessage id='scenarioSize.current.custom' />
                                                        </SizePillButton>
                                                    )}
                                                </div>
                                                {showCustomSizeInput && editSize === 'custom' && (
                                                    <div className='border-border bg-muted/30 space-y-2 rounded-xl border p-3'>
                                                        <div className='flex items-center gap-3'>
                                                            <div className='flex-1 space-y-1'>
                                                                <Label
                                                                    htmlFor='edit-custom-width'
                                                                    className='text-muted-foreground text-xs'>
                                                                    <LocalizedMessage id='phase4b.widthPx' />
                                                                </Label>
                                                                <Input
                                                                    id='edit-custom-width'
                                                                    type='number'
                                                                    min={16}
                                                                    max={3840}
                                                                    step={16}
                                                                    value={editCustomWidth > 0 ? editCustomWidth : ''}
                                                                    onChange={handleSetEditCustomWidth}
                                                                    className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                                                                />
                                                            </div>
                                                            <span className='text-muted-foreground pt-5'>×</span>
                                                            <div className='flex-1 space-y-1'>
                                                                <Label
                                                                    htmlFor='edit-custom-height'
                                                                    className='text-muted-foreground text-xs'>
                                                                    <LocalizedMessage id='phase4b.heightPx' />
                                                                </Label>
                                                                <Input
                                                                    id='edit-custom-height'
                                                                    type='number'
                                                                    min={16}
                                                                    max={3840}
                                                                    step={16}
                                                                    value={editCustomHeight > 0 ? editCustomHeight : ''}
                                                                    onChange={handleSetEditCustomHeight}
                                                                    className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                                                                />
                                                            </div>
                                                        </div>
                                                        <p className='text-muted-foreground text-xs'>
                                                            {editCustomWidth > 0 && editCustomHeight > 0
                                                                ? t('phase4b.pixelRatioSummary', {
                                                                      pixels: (
                                                                          editCustomWidth * editCustomHeight
                                                                      ).toLocaleString(),
                                                                      percent: (
                                                                          ((editCustomWidth * editCustomHeight) /
                                                                              8_294_400) *
                                                                          100
                                                                      ).toFixed(1),
                                                                      ratio: (
                                                                          Math.max(editCustomWidth, editCustomHeight) /
                                                                          Math.min(editCustomWidth, editCustomHeight)
                                                                      ).toFixed(2)
                                                                  })
                                                                : t('phase4b.customSizeSummaryPlaceholder')}
                                                        </p>
                                                        <CustomSizeRecommendation
                                                            width={editCustomWidth}
                                                            height={editCustomHeight}
                                                            onApply={handleApplyEditCustomSize}
                                                        />
                                                        {!customSizeValidation.valid && (
                                                            <p className='inline-flex items-start gap-1 text-xs text-red-700 dark:text-red-300'>
                                                                <AlertTriangle
                                                                    className='mt-0.5 h-3 w-3 shrink-0'
                                                                    aria-hidden='true'
                                                                />
                                                                <span>{customSizeValidation.reason}</span>
                                                            </p>
                                                        )}
                                                        <p className='text-muted-foreground/80 text-xs'>
                                                            <LocalizedMessage id='phase4b.limitsMultiplesOf16MaxSide3840pxAspect' />
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {showQualityControls && (
                                            <div className='space-y-3'>
                                                <Label className='text-foreground block'>
                                                    <LocalizedMessage id='phase4b.quality' />
                                                </Label>
                                                <div className='flex flex-wrap gap-2'>
                                                    <SizePillButton
                                                        active={editQuality === 'auto'}
                                                        onClick={() => handleSetEditQuality('auto')}>
                                                        <LocalizedMessage id='phase4b.auto' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={editQuality === 'low'}
                                                        onClick={() => handleSetEditQuality('low')}>
                                                        <LocalizedMessage id='phase4b.low' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={editQuality === 'medium'}
                                                        onClick={() => handleSetEditQuality('medium')}>
                                                        <LocalizedMessage id='phase4b.medium' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={editQuality === 'high'}
                                                        onClick={() => handleSetEditQuality('high')}>
                                                        <LocalizedMessage id='phase4b.high' />
                                                    </SizePillButton>
                                                </div>
                                            </div>
                                        )}

                                        {showBackgroundControls && (
                                            <div className='space-y-3'>
                                                <Label className='text-foreground block'>
                                                    <LocalizedMessage id='phase4b.background' />
                                                </Label>
                                                <div className='flex flex-wrap gap-2'>
                                                    <SizePillButton
                                                        active={background === 'auto'}
                                                        onClick={() => handleSetBackground('auto')}>
                                                        <LocalizedMessage id='phase4b.auto' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={background === 'opaque'}
                                                        onClick={() => handleSetBackground('opaque')}>
                                                        <LocalizedMessage id='phase4b.opaque' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={background === 'transparent'}
                                                        onClick={() => handleSetBackground('transparent')}>
                                                        <LocalizedMessage id='phase4b.transparent' />
                                                    </SizePillButton>
                                                </div>
                                            </div>
                                        )}

                                        {showOutputFormatControls && (
                                            <div className='space-y-3'>
                                                <Label className='text-foreground block'>
                                                    <LocalizedMessage id='workbench.visionText.options.outputFormat' />
                                                </Label>
                                                <div className='flex flex-wrap gap-2'>
                                                    <SizePillButton
                                                        active={outputFormat === 'png'}
                                                        onClick={() => handleSetOutputFormat('png')}>
                                                        PNG
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={outputFormat === 'jpeg'}
                                                        onClick={() => handleSetOutputFormat('jpeg')}>
                                                        JPEG
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={outputFormat === 'webp'}
                                                        onClick={() => handleSetOutputFormat('webp')}>
                                                        WebP
                                                    </SizePillButton>
                                                </div>
                                            </div>
                                        )}

                                        {showCompression && (
                                            <div className='space-y-2 pt-2 transition-opacity duration-300'>
                                                <Label htmlFor='unified-compression-slider' className='text-foreground'>
                                                    <LocalizedMessage id='phase4b.compression' /> {compression[0]}%
                                                </Label>
                                                <Slider
                                                    id='unified-compression-slider'
                                                    min={0}
                                                    max={100}
                                                    step={1}
                                                    value={compression}
                                                    onValueChange={handleSetCompression}
                                                    className='mt-3'
                                                />
                                            </div>
                                        )}

                                        {showModerationControls && (
                                            <div className='space-y-3'>
                                                <Label className='text-foreground block'>
                                                    <LocalizedMessage id='phase4b.moderation' />
                                                </Label>
                                                <div className='flex flex-wrap gap-2'>
                                                    <SizePillButton
                                                        active={moderation === 'auto'}
                                                        onClick={() => handleSetModeration('auto')}>
                                                        <LocalizedMessage id='phase4b.auto' />
                                                    </SizePillButton>
                                                    <SizePillButton
                                                        active={moderation === 'low'}
                                                        onClick={() => handleSetModeration('low')}>
                                                        <LocalizedMessage id='phase4b.low' />
                                                    </SizePillButton>
                                                </div>
                                            </div>
                                        )}

                                        {selectedProvider === 'sensenova' && (
                                            <ProviderResolutionSizeControls
                                                size={sensenovaSize}
                                                onSizeChange={handleSetSensenovaSize}
                                                model={editModel}
                                                customImageModels={customImageModels}
                                                options={SENSENOVA_SIZE_OPTIONS}
                                                autoValue={PROVIDER_SIZE_DEFAULT_VALUE}
                                                autoTitle={t('phase4b.modelDefaultWithValue', {
                                                    value: modelDefinition.defaultSize || '2752x1536'
                                                })}
                                                note={t('phase4b.sensenovaSizeNote')}
                                            />
                                        )}

                                        {selectedProvider === 'seedream' && (
                                            <div className='space-y-4'>
                                                <ProviderResolutionSizeControls
                                                    size={seedreamSize}
                                                    onSizeChange={handleSetSeedreamSize}
                                                    model={editModel}
                                                    customImageModels={customImageModels}
                                                    options={seedreamSizeOptions}
                                                    autoValue={PROVIDER_SIZE_DEFAULT_VALUE}
                                                    autoTitle={t('phase4b.modelDefaultWithValue', {
                                                        value: modelDefinition.defaultSize || '2K'
                                                    })}
                                                    note={t('phase4b.seedreamSizeNote')}
                                                />
                                                <div className='space-y-2'>
                                                    <Label className='text-foreground block'>
                                                        <LocalizedMessage id='phase4b.responseFormat' />
                                                    </Label>
                                                    <div className='flex flex-wrap gap-2'>
                                                        {SEEDREAM_RESPONSE_FORMAT_OPTIONS.map((option) => (
                                                            <SizePillButton
                                                                key={option.value}
                                                                active={seedreamResponseFormat === option.value}
                                                                title={providerOptionTitle(option)}
                                                                onClick={() =>
                                                                    handleSetSeedreamResponseFormat(option.value)
                                                                }>
                                                                {option.value === 'b64_json' ? 'Base64' : 'URL'}
                                                            </SizePillButton>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className='space-y-2'>
                                                    <Label className='text-foreground block'>
                                                        <LocalizedMessage id='video.params.watermark.label' />
                                                    </Label>
                                                    <div className='flex flex-wrap gap-2'>
                                                        <SizePillButton
                                                            active={!seedreamWatermark}
                                                            onClick={() => setSeedreamWatermark(false)}>
                                                            <LocalizedMessage id='tasks.dismiss' />
                                                        </SizePillButton>
                                                        <SizePillButton
                                                            active={seedreamWatermark}
                                                            onClick={() => setSeedreamWatermark(true)}>
                                                            <LocalizedMessage id='phase4b.on' />
                                                        </SizePillButton>
                                                    </div>
                                                </div>
                                                {seedreamCapabilities.supportsSequentialGeneration && (
                                                    <div className='space-y-2'>
                                                        <Label className='text-foreground block'>
                                                            <LocalizedMessage id='phase4b.sequentialGeneration' />
                                                        </Label>
                                                        <div className='flex flex-wrap gap-2'>
                                                            <SizePillButton
                                                                active={seedreamSequentialGeneration === 'disabled'}
                                                                onClick={() =>
                                                                    handleSetSeedreamSequentialGeneration('disabled')
                                                                }>
                                                                <LocalizedMessage id='tasks.dismiss' />
                                                            </SizePillButton>
                                                            <SizePillButton
                                                                active={seedreamSequentialGeneration === 'auto'}
                                                                onClick={() =>
                                                                    handleSetSeedreamSequentialGeneration('auto')
                                                                }>
                                                                <LocalizedMessage id='phase4b.autoImageSet' />
                                                            </SizePillButton>
                                                        </div>
                                                        {seedreamSequentialGeneration === 'auto' && (
                                                            <div className='space-y-1 pt-1'>
                                                                <Label className='text-muted-foreground text-xs'>
                                                                    <LocalizedMessage id='phase4b.maxImages' />{' '}
                                                                    {seedreamMaxImages}
                                                                </Label>
                                                                <Slider
                                                                    value={[seedreamMaxImages]}
                                                                    onValueChange={(v) => setSeedreamMaxImages(v[0])}
                                                                    min={1}
                                                                    max={15}
                                                                    step={1}
                                                                    className='mt-2'
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                                {seedreamCapabilities.supportsSeed && (
                                                    <div className='space-y-1.5'>
                                                        <Label htmlFor='seedream-seed' className='text-foreground'>
                                                            <LocalizedMessage id='video.params.seed.label' />
                                                        </Label>
                                                        <Input
                                                            id='seedream-seed'
                                                            type='number'
                                                            value={seedreamSeed}
                                                            onChange={(e) => setSeedreamSeed(e.target.value)}
                                                            className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                                                            placeholder={t('video.params.seed.random')}
                                                        />
                                                    </div>
                                                )}
                                                {seedreamCapabilities.supportsGuidanceScale && (
                                                    <div className='space-y-1.5'>
                                                        <Label htmlFor='seedream-guidance' className='text-foreground'>
                                                            <LocalizedMessage id='phase4b.guidanceScaleRange' />
                                                        </Label>
                                                        <Input
                                                            id='seedream-guidance'
                                                            type='number'
                                                            min={1}
                                                            max={10}
                                                            step={0.5}
                                                            value={seedreamGuidanceScale}
                                                            onChange={(e) => setSeedreamGuidanceScale(e.target.value)}
                                                            className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                                                            placeholder='7.5'
                                                        />
                                                    </div>
                                                )}
                                                {seedreamCapabilities.supportsOutputFormat && (
                                                    <div className='space-y-2'>
                                                        <Label className='text-foreground block'>
                                                            <LocalizedMessage id='workbench.visionText.options.outputFormat' />
                                                        </Label>
                                                        <div className='flex flex-wrap gap-2'>
                                                            <SizePillButton
                                                                active={seedreamOutputFormat === 'png'}
                                                                onClick={() => handleSetSeedreamOutputFormat('png')}>
                                                                PNG
                                                            </SizePillButton>
                                                            <SizePillButton
                                                                active={seedreamOutputFormat === 'jpeg'}
                                                                onClick={() => handleSetSeedreamOutputFormat('jpeg')}>
                                                                JPEG
                                                            </SizePillButton>
                                                        </div>
                                                    </div>
                                                )}
                                                {seedreamCapabilities.supportsOptimizePrompt && (
                                                    <div className='space-y-2'>
                                                        <Label className='text-foreground block'>
                                                            <LocalizedMessage id='phase4b.promptOptimization' />
                                                        </Label>
                                                        <div className='flex flex-wrap gap-2'>
                                                            <SizePillButton
                                                                active={seedreamOptimizePromptMode === 'standard'}
                                                                onClick={() =>
                                                                    handleSetSeedreamOptimizePromptMode('standard')
                                                                }>
                                                                <LocalizedMessage id='settings.batch.parameterPolish.standard' />
                                                            </SizePillButton>
                                                            <SizePillButton
                                                                active={seedreamOptimizePromptMode === 'fast'}
                                                                onClick={() =>
                                                                    handleSetSeedreamOptimizePromptMode('fast')
                                                                }>
                                                                <LocalizedMessage id='phase4b.fast' />
                                                            </SizePillButton>
                                                        </div>
                                                    </div>
                                                )}
                                                {seedreamCapabilities.supportsWebSearch && (
                                                    <div className='space-y-2'>
                                                        <Label className='text-foreground block'>
                                                            <LocalizedMessage id='phase4b.webSearch' />
                                                        </Label>
                                                        <div className='flex flex-wrap gap-2'>
                                                            <SizePillButton
                                                                active={!seedreamWebSearch}
                                                                onClick={() => setSeedreamWebSearch(false)}>
                                                                <LocalizedMessage id='tasks.dismiss' />
                                                            </SizePillButton>
                                                            <SizePillButton
                                                                active={seedreamWebSearch}
                                                                onClick={() => setSeedreamWebSearch(true)}>
                                                                <LocalizedMessage id='phase4b.on' />
                                                            </SizePillButton>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        <div className='border-border bg-muted/30 space-y-2 rounded-xl border p-3'>
                                            <Label htmlFor='provider-options-json' className='text-foreground block'>
                                                <LocalizedMessage id='phase4b.customParametersJson' />
                                            </Label>
                                            <textarea
                                                id='provider-options-json'
                                                value={providerOptionsJson}
                                                onChange={(event) => setProviderOptionsJson(event.target.value)}
                                                spellCheck={false}
                                                placeholder={t(
                                                    'phase4b.exampleVendorExperimentalFlagTrueNewParameterFrom'
                                                )}
                                                className='border-border bg-background text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:ring-ring/30 min-h-28 w-full rounded-xl border px-3 py-2 font-mono text-sm transition-[color,box-shadow,border-color] duration-200 focus:ring-2 focus:outline-none'
                                            />
                                            <p className='text-muted-foreground text-xs leading-5'>
                                                <LocalizedMessage id='phase4b.useOnlyForNewRareOrNotYet' />
                                            </p>
                                            {providerOptionsValidation.valid === false && (
                                                <p className='inline-flex items-start gap-1 text-xs text-red-700 dark:text-red-300'>
                                                    <AlertTriangle
                                                        className='mt-0.5 h-3 w-3 shrink-0'
                                                        aria-hidden='true'
                                                    />
                                                    <span>{providerOptionsValidation.error}</span>
                                                </p>
                                            )}
                                        </div>

                                        <div className='space-y-4 py-2'>
                                            <Label htmlFor='edit-n-slider' className='text-foreground'>
                                                <LocalizedMessage id='phase4b.imageCount' /> {editN[0]}
                                            </Label>
                                            <Slider
                                                id='edit-n-slider'
                                                min={1}
                                                max={10}
                                                step={1}
                                                value={editN}
                                                onValueChange={setEditN}
                                                className='my-3'
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        </DialogContent>
                    </Dialog>
                </CardContent>
                <CardFooter className='border-panel-divider border-t p-4'>
                    <Button
                        type='submit'
                        disabled={
                            (!trimmedEditPrompt && !isVisionTextMode) ||
                            (isVisionTextMode && !hasSourceImages) ||
                            (isVisionTextMode && !hasVisionTextModelBinding) ||
                            (!isVisionTextMode && customSizeInvalid) ||
                            (!isVisionTextMode && providerOptionsInvalid) ||
                            Boolean(modeUnsupportedMessage) ||
                            isSubmitCoolingDown
                        }
                        aria-busy={isSubmitCoolingDown}
                        className='group dark:disabled:text-on-panel-faint relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 font-medium text-white shadow-lg shadow-violet-600/20 transition-[box-shadow,filter,background-image,color] duration-200 hover:shadow-violet-600/40 hover:brightness-110 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none dark:disabled:from-white/10 dark:disabled:to-white/10'>
                        {isSubmitCoolingDown ? t('phase4b.pleaseWait') : submitLabel}
                    </Button>
                </CardFooter>
            </form>

            <ZoomViewer
                src={zoomSrc}
                open={zoomOpen}
                onClose={() => {
                    setZoomOpen(false);
                    setZoomSrc(null);
                }}
                images={zoomImageList}
                currentIndex={zoomIndex}
                onNavigate={(nextIndex) => {
                    setZoomIndex(nextIndex);
                    if (zoomImageList[nextIndex]) {
                        setZoomSrc(zoomImageList[nextIndex].src);
                    }
                }}
            />
        </WorkbenchCard>
    );
}

type DraftBannerProps = {
    draft: string;
    onRecover: (draft: string) => void;
    onDiscard: () => void;
    t: (key: string, params?: Record<string, string | number | boolean | null | undefined>) => string;
};

const DraftBanner = React.memo(function DraftBanner({ draft, onRecover, onDiscard, t }: DraftBannerProps) {
    const count = draft.length;
    return (
        <div className='border-border bg-card flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm'>
            <span className='text-muted-foreground flex items-center gap-2'>
                <RotateCcw className='h-4 w-4 shrink-0' />
                {t('prompt.draft.banner', { count })}
            </span>
            <div className='flex items-center gap-2'>
                <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={() => onRecover(draft)}
                    className='text-foreground hover:bg-accent h-7 px-2 text-xs'>
                    {t('prompt.draft.recover')}
                </Button>
                <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={onDiscard}
                    className='text-foreground hover:bg-accent h-7 px-2 text-xs'>
                    {t('prompt.draft.discard')}
                </Button>
            </div>
        </div>
    );
});

export const EditingForm = React.memo(React.forwardRef<EditingFormHandle, EditingFormProps>(EditingFormBase));
