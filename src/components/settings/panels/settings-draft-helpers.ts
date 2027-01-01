import type { InitialConfig } from '@/components/settings/settings-config-state';
import {
    getBatchPlanningSystemPrompt,
    normalizeBatchFeatureConfig,
    type BatchFeatureConfig
} from '@/lib/batch-config';
import { loadConfig, normalizeHiddenPromptToolbarButtons, type AppConfig, type PromptToolbarButtonId } from '@/lib/config';
import type { ClientDirectLinkRestriction } from '@/lib/connection-policy';
import {
    normalizeDesktopPromoServiceMode,
    normalizeDesktopPromoServiceUrl,
    normalizeDesktopProxyMode,
    type DesktopPromoServiceMode,
    type DesktopProxyMode
} from '@/lib/desktop-config';
import type { AppLanguage } from '@/lib/i18n/language';
import { normalizePromptHistoryLimit } from '@/lib/prompt-history';
import {
    DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    normalizePolishPickerOrder,
    normalizePromptPolishPresetId,
    normalizePromptPolishThinkingEffortFormat,
    normalizeStoredCustomPolishPrompts,
    type PolishPickerToken,
    type PromptPolishThinkingEffortFormat,
    type StoredCustomPolishPrompt
} from '@/lib/prompt-polish-core';
import {
    normalizeUnifiedProviderModelConfig,
    resolveVisionTextCatalogSelection,
    type ModelCatalogEntry,
    type ModelTaskDefaultCatalogEntryIds,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import {
    DEFAULT_SYNC_CONFIG,
    loadSyncConfig,
    type S3SyncRequestMode,
    type SyncProviderConfig
} from '@/lib/sync';
import {
    normalizeVideoSyncOptions,
    normalizeVideoTaskDefaults,
    type VideoSyncOptions,
    type VideoTaskDefaults
} from '@/lib/video-types';
import {
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE,
    type VisionTextDetail,
    type VisionTextResponseFormat,
    type VisionTextTaskType
} from '@/lib/vision-text-types';

export type HydratedSettingsPayload = {
    initialConfig: InitialConfig;
    visionEndpointId: string;
    batchPromptDraft: string;
    syncConfig: SyncProviderConfig;
    normalizedSyncS3: SyncProviderConfig['s3'];
};

export function readHydratedSettingsFromStorage(isDesktopRuntime: boolean): HydratedSettingsPayload {
    const config: AppConfig = loadConfig();
    const normalizedUnified = normalizeUnifiedProviderModelConfig({
        providerEndpoints: config.providerEndpoints,
        modelCatalog: config.modelCatalog,
        taskDefaults: config.taskDefaults
    });
    const normalizedCustomPolishPrompts = normalizeStoredCustomPolishPrompts(
        config.promptPolish.customPrompts,
        config.promptPolish.systemPrompt
    );
    const normalizedPolishPickerOrder = normalizePolishPickerOrder(
        config.promptPolish.pickerOrder,
        new Set(normalizedCustomPolishPrompts.map((prompt) => prompt.id))
    );
    const normalizedBatchFeature = normalizeBatchFeatureConfig(config.batch);
    const visionSelection = resolveVisionTextCatalogSelection(config);
    const normalizedPromoMode = normalizeDesktopPromoServiceMode(config.runtime.desktopPublicServiceMode);
    const normalizedPromoUrl = normalizeDesktopPromoServiceUrl(
        config.runtime.desktopPublicServiceUrl || '',
        normalizedPromoMode
    );
    const syncConfig = loadSyncConfig() || DEFAULT_SYNC_CONFIG;
    const effectiveSyncMode: S3SyncRequestMode = isDesktopRuntime ? 'direct' : syncConfig.s3.requestMode;
    const normalizedSyncS3 = { ...syncConfig.s3, requestMode: effectiveSyncMode };

    const initialConfig: InitialConfig = {
        appLanguage: config.appLanguage,
        providerEndpoints: normalizedUnified.providerEndpoints,
        modelCatalog: normalizedUnified.modelCatalog,
        taskDefaults: normalizedUnified.taskDefaults,
        visionTextTaskType: config.visionText.taskType || DEFAULT_VISION_TEXT_TASK_TYPE,
        visionTextDetail: config.visionText.detail || DEFAULT_VISION_TEXT_DETAIL,
        visionTextResponseFormat: config.visionText.responseFormat || DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
        visionTextStreamingEnabled: config.visionText.streamingEnabled,
        visionTextStructuredOutputEnabled: config.visionText.structuredOutputEnabled,
        visionTextMaxOutputTokens: config.visionText.maxOutputTokens || DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
        visionTextSystemPrompt: config.visionText.systemPrompt || DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
        visionTextHistoryEnabled: config.visionText.historyEnabled !== false,
        videoTaskDefaults: normalizeVideoTaskDefaults(config.video.taskDefaults),
        videoSyncOptions: normalizeVideoSyncOptions(config.video.syncOptions),
        batchFeature: normalizedBatchFeature,
        polishingPrompt: config.promptPolish.systemPrompt || DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
        polishingPresetId: normalizePromptPolishPresetId(config.promptPolish.presetId),
        polishingThinkingEnabled: config.promptPolish.thinkingEnabled,
        polishingThinkingEffort: config.promptPolish.thinkingEffort || DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
        polishingThinkingEffortFormat: normalizePromptPolishThinkingEffortFormat(
            config.promptPolish.thinkingEffortFormat
        ),
        polishingCustomPrompts: normalizedCustomPolishPrompts,
        polishPickerOrder: normalizedPolishPickerOrder,
        storageMode: config.runtime.desktopStorageMode || 'auto',
        imageStoragePath: config.runtime.desktopStoragePath || '',
        connectionMode: config.runtime.connectionMode || 'proxy',
        maxConcurrentTasks: config.runtime.maxConcurrentTasks || 3,
        promptHistoryLimit: normalizePromptHistoryLimit(config.runtime.promptHistoryLimit),
        hiddenPromptToolbarButtons: normalizeHiddenPromptToolbarButtons(config.runtime.hiddenPromptToolbarButtons),
        desktopProxyMode: normalizeDesktopProxyMode(config.runtime.desktopProxyMode),
        desktopProxyUrl: config.runtime.desktopProxyUrl || '',
        desktopPromoServiceMode: normalizedPromoMode,
        desktopPromoServiceUrl: normalizedPromoUrl,
        desktopDebugMode: config.runtime.desktopDebugMode || false
    };

    return {
        initialConfig,
        visionEndpointId: visionSelection.endpoint?.id || '',
        batchPromptDraft: getBatchPlanningSystemPrompt(
            normalizedBatchFeature,
            normalizedBatchFeature.defaultStrategyId
        ),
        syncConfig,
        normalizedSyncS3
    };
}

export type UnsavedChangesCheckInput = {
    initialConfig: InitialConfig;
    appLanguage: AppLanguage;
    providerEndpoints: ProviderEndpoint[];
    modelCatalog: ModelCatalogEntry[];
    modelTaskDefaultCatalogEntryIds: ModelTaskDefaultCatalogEntryIds;
    visionTextTaskType: VisionTextTaskType;
    visionTextDetail: VisionTextDetail;
    visionTextResponseFormat: VisionTextResponseFormat;
    visionTextStreamingEnabled: boolean;
    visionTextStructuredOutputEnabled: boolean;
    visionTextMaxOutputTokens: number;
    visionTextSystemPrompt: string;
    visionTextHistoryEnabled: boolean;
    videoTaskDefaults: VideoTaskDefaults;
    videoSyncOptions: VideoSyncOptions;
    batchFeature: BatchFeatureConfig;
    polishingPrompt: string;
    polishingPresetId: string;
    polishingThinkingEnabled: boolean;
    polishingThinkingEffort: string;
    polishingThinkingEffortFormat: PromptPolishThinkingEffortFormat;
    polishingCustomPrompts: StoredCustomPolishPrompt[];
    polishPickerOrder: PolishPickerToken[];
    storageMode: 'fs' | 'indexeddb' | 'auto';
    imageStoragePath: string;
    effectiveConnectionMode: 'proxy' | 'direct';
    directLinkRestriction: ClientDirectLinkRestriction | null;
    maxConcurrentTasks: number;
    promptHistoryLimit: number;
    hiddenPromptToolbarButtons: PromptToolbarButtonId[];
    desktopProxyMode: DesktopProxyMode;
    desktopProxyUrl: string;
    desktopPromoServiceMode: DesktopPromoServiceMode;
    desktopPromoServiceUrl: string;
    desktopDebugMode: boolean;
    currentSyncConfigSnapshot: string;
    initialSyncConfigSnapshot: string;
};

export function computeSettingsUnsavedChanges(input: UnsavedChangesCheckInput): boolean {
    const { initialConfig } = input;
    const normalizedCustomPolishPrompts = normalizeStoredCustomPolishPrompts(
        input.polishingCustomPrompts,
        input.polishingPrompt
    );
    const normalizedBatchFeature = normalizeBatchFeatureConfig(input.batchFeature);
    const normalizedPolishPickerOrder = normalizePolishPickerOrder(
        input.polishPickerOrder,
        new Set(normalizedCustomPolishPrompts.map((prompt) => prompt.id))
    );
    const normalizedUnified = normalizeUnifiedProviderModelConfig({
        providerEndpoints: input.providerEndpoints,
        modelCatalog: input.modelCatalog,
        taskDefaults: input.modelTaskDefaultCatalogEntryIds
    });
    const comparableConnectionMode = input.directLinkRestriction ? 'direct' : initialConfig.connectionMode;
    return (
        input.appLanguage !== initialConfig.appLanguage ||
        JSON.stringify(normalizedUnified.providerEndpoints) !== JSON.stringify(initialConfig.providerEndpoints) ||
        JSON.stringify(normalizedUnified.modelCatalog) !== JSON.stringify(initialConfig.modelCatalog) ||
        JSON.stringify(normalizedUnified.taskDefaults) !== JSON.stringify(initialConfig.taskDefaults) ||
        input.visionTextTaskType !== initialConfig.visionTextTaskType ||
        input.visionTextDetail !== initialConfig.visionTextDetail ||
        input.visionTextResponseFormat !== initialConfig.visionTextResponseFormat ||
        input.visionTextStreamingEnabled !== initialConfig.visionTextStreamingEnabled ||
        input.visionTextStructuredOutputEnabled !== initialConfig.visionTextStructuredOutputEnabled ||
        input.visionTextMaxOutputTokens !== initialConfig.visionTextMaxOutputTokens ||
        input.visionTextSystemPrompt !== initialConfig.visionTextSystemPrompt ||
        input.visionTextHistoryEnabled !== initialConfig.visionTextHistoryEnabled ||
        JSON.stringify(normalizeVideoTaskDefaults(input.videoTaskDefaults)) !==
            JSON.stringify(initialConfig.videoTaskDefaults) ||
        JSON.stringify(normalizeVideoSyncOptions(input.videoSyncOptions)) !==
            JSON.stringify(initialConfig.videoSyncOptions) ||
        JSON.stringify(normalizedBatchFeature) !== JSON.stringify(initialConfig.batchFeature) ||
        input.polishingPrompt !== initialConfig.polishingPrompt ||
        input.polishingPresetId !== initialConfig.polishingPresetId ||
        input.polishingThinkingEnabled !== initialConfig.polishingThinkingEnabled ||
        input.polishingThinkingEffort !== initialConfig.polishingThinkingEffort ||
        input.polishingThinkingEffortFormat !== initialConfig.polishingThinkingEffortFormat ||
        JSON.stringify(normalizedCustomPolishPrompts) !== JSON.stringify(initialConfig.polishingCustomPrompts) ||
        JSON.stringify(normalizedPolishPickerOrder) !== JSON.stringify(initialConfig.polishPickerOrder) ||
        input.storageMode !== initialConfig.storageMode ||
        input.imageStoragePath !== initialConfig.imageStoragePath ||
        input.effectiveConnectionMode !== comparableConnectionMode ||
        input.maxConcurrentTasks !== initialConfig.maxConcurrentTasks ||
        input.promptHistoryLimit !== initialConfig.promptHistoryLimit ||
        JSON.stringify(normalizeHiddenPromptToolbarButtons(input.hiddenPromptToolbarButtons)) !==
            JSON.stringify(initialConfig.hiddenPromptToolbarButtons) ||
        input.desktopProxyMode !== initialConfig.desktopProxyMode ||
        input.desktopProxyUrl !== initialConfig.desktopProxyUrl ||
        input.desktopPromoServiceMode !== initialConfig.desktopPromoServiceMode ||
        input.desktopPromoServiceUrl !== initialConfig.desktopPromoServiceUrl ||
        input.desktopDebugMode !== initialConfig.desktopDebugMode ||
        input.currentSyncConfigSnapshot !== input.initialSyncConfigSnapshot
    );
}
