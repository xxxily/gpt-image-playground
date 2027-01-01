import {
    DEFAULT_BATCH_FEATURE_CONFIG,
    type BatchFeatureConfig
} from '@/lib/batch-config';
import {
    DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS,
    type PromptToolbarButtonId
} from '@/lib/config';
import type { DesktopPromoServiceMode, DesktopProxyMode } from '@/lib/desktop-config';
import type { AppLanguage } from '@/lib/i18n/language';
import { DEFAULT_PROMPT_HISTORY_LIMIT } from '@/lib/prompt-history';
import {
    DEFAULT_POLISHING_PRESET_ID,
    DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
    DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
    getDefaultPolishPickerOrder,
    type PolishPickerToken,
    type PromptPolishThinkingEffortFormat,
    type StoredCustomPolishPrompt
} from '@/lib/prompt-polish-core';
import type {
    ModelCatalogEntry,
    ModelTaskDefaultCatalogEntryIds,
    ProviderEndpoint
} from '@/lib/provider-model-catalog';
import {
    DEFAULT_VIDEO_SYNC_OPTIONS,
    DEFAULT_VIDEO_TASK_DEFAULTS,
    type VideoSyncOptions,
    type VideoTaskDefaults
} from '@/lib/video-types';
import {
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE,
    type VisionTextDetail,
    type VisionTextResponseFormat,
    type VisionTextTaskType
} from '@/lib/vision-text-types';

export type InitialConfig = {
    appLanguage: AppLanguage;
    providerEndpoints: ProviderEndpoint[];
    modelCatalog: ModelCatalogEntry[];
    taskDefaults: ModelTaskDefaultCatalogEntryIds;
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
    storageMode: string;
    imageStoragePath: string;
    connectionMode: string;
    maxConcurrentTasks: number;
    promptHistoryLimit: number;
    hiddenPromptToolbarButtons: PromptToolbarButtonId[];
    desktopProxyMode: DesktopProxyMode;
    desktopProxyUrl: string;
    desktopPromoServiceMode: DesktopPromoServiceMode;
    desktopPromoServiceUrl: string;
    desktopDebugMode: boolean;
};

export function createInitialSettingsConfig(appLanguage: AppLanguage): InitialConfig {
    return {
        appLanguage,
        providerEndpoints: [],
        modelCatalog: [],
        taskDefaults: {},
        visionTextTaskType: DEFAULT_VISION_TEXT_TASK_TYPE,
        visionTextDetail: DEFAULT_VISION_TEXT_DETAIL,
        visionTextResponseFormat: DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
        visionTextStreamingEnabled: DEFAULT_VISION_TEXT_STREAMING_ENABLED,
        visionTextStructuredOutputEnabled: DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
        visionTextMaxOutputTokens: DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
        visionTextSystemPrompt: DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
        visionTextHistoryEnabled: true,
        videoTaskDefaults: DEFAULT_VIDEO_TASK_DEFAULTS,
        videoSyncOptions: DEFAULT_VIDEO_SYNC_OPTIONS,
        batchFeature: DEFAULT_BATCH_FEATURE_CONFIG,
        polishingPrompt: DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
        polishingPresetId: DEFAULT_POLISHING_PRESET_ID,
        polishingThinkingEnabled: DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
        polishingThinkingEffort: DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
        polishingThinkingEffortFormat: DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
        polishingCustomPrompts: [],
        polishPickerOrder: getDefaultPolishPickerOrder(),
        storageMode: 'auto',
        imageStoragePath: '',
        connectionMode: 'proxy',
        maxConcurrentTasks: 3,
        promptHistoryLimit: DEFAULT_PROMPT_HISTORY_LIMIT,
        hiddenPromptToolbarButtons: [...DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS],
        desktopProxyMode: 'disabled',
        desktopProxyUrl: '',
        desktopPromoServiceMode: 'current',
        desktopPromoServiceUrl: '',
        desktopDebugMode: false
    };
}
