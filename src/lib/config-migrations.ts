import { z } from 'zod';
import {
    DEFAULT_BATCH_FEATURE_CONFIG,
    normalizeBatchFeatureConfig,
    type BatchFeatureConfig
} from '@/lib/batch-config';
import {
    normalizeDesktopPromoServiceMode,
    normalizeDesktopPromoServiceUrl,
    normalizeDesktopProxyMode,
    type DesktopPromoServiceMode,
    type DesktopProxyMode
} from '@/lib/desktop-config';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import {
    DEFAULT_APP_LANGUAGE,
    normalizeAppLanguage,
    type AppLanguage
} from '@/lib/i18n/language';
import { DEFAULT_PROMPT_HISTORY_LIMIT, normalizePromptHistoryLimit } from '@/lib/prompt-history';
import {
    DEFAULT_POLISHING_PRESET_ID,
    DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
    DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
    getDefaultPolishPickerOrder,
    normalizePolishPickerOrder,
    normalizePromptPolishPresetId,
    normalizePromptPolishThinkingEffort,
    normalizePromptPolishThinkingEffortFormat,
    normalizePromptPolishThinkingEnabled,
    normalizeStoredCustomPolishPrompts,
    type PolishPickerToken,
    type PromptPolishThinkingEffortFormat,
    type StoredCustomPolishPrompt
} from '@/lib/prompt-polish-core';
import {
    normalizeUnifiedProviderModelConfig,
    type ModelCatalogEntry,
    type ModelTaskDefaultsMap,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import {
    DEFAULT_VIDEO_SYNC_OPTIONS,
    DEFAULT_VIDEO_TASK_DEFAULTS,
    normalizeVideoSyncOptions,
    normalizeVideoTaskDefaults,
    type VideoSyncOptions,
    type VideoTaskDefaults
} from '@/lib/video-types';
import {
    normalizeVisionTextDetail,
    normalizeVisionTextMaxOutputTokens,
    normalizeVisionTextResponseFormat,
    normalizeVisionTextStreamingEnabled,
    normalizeVisionTextStructuredOutputEnabled,
    normalizeVisionTextSystemPrompt,
    normalizeVisionTextTaskType
} from '@/lib/vision-text-core';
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

export const CONFIG_SCHEMA_VERSION = 3 as const;

export const DEFAULT_SITE_URL = 'https://img-playground.anzz.site';

export const PROMPT_TOOLBAR_BUTTON_IDS = [
    'clear',
    'polish',
    'batch',
    'visionText',
    'video',
    'share',
    'templates',
    'history',
    'advanced'
] as const;

export type PromptToolbarButtonId = (typeof PROMPT_TOOLBAR_BUTTON_IDS)[number];

const PROMPT_TOOLBAR_BUTTON_ID_SET = new Set<string>(PROMPT_TOOLBAR_BUTTON_IDS);
export const DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS: PromptToolbarButtonId[] = ['video'];

export function normalizeHiddenPromptToolbarButtons(value: unknown): PromptToolbarButtonId[] {
    if (!Array.isArray(value)) return [...DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS];

    const normalized: PromptToolbarButtonId[] = [];
    value.forEach((item) => {
        if (typeof item !== 'string' || !PROMPT_TOOLBAR_BUTTON_ID_SET.has(item)) return;
        const buttonId = item as PromptToolbarButtonId;
        if (!normalized.includes(buttonId)) normalized.push(buttonId);
    });
    return normalized;
}

export interface VisionTextConfig {
    taskType: VisionTextTaskType;
    detail: VisionTextDetail;
    responseFormat: VisionTextResponseFormat;
    streamingEnabled: boolean;
    structuredOutputEnabled: boolean;
    maxOutputTokens: number;
    systemPrompt: string;
    historyEnabled: boolean;
}

export interface PromptPolishConfig {
    systemPrompt: string;
    presetId: string;
    thinkingEnabled: boolean;
    thinkingEffort: string;
    thinkingEffortFormat: PromptPolishThinkingEffortFormat;
    customPrompts: StoredCustomPolishPrompt[];
    pickerOrder: PolishPickerToken[];
}

export interface VideoConfig {
    taskDefaults: VideoTaskDefaults;
    syncOptions: VideoSyncOptions;
}

export interface RuntimeConfig {
    connectionMode: 'proxy' | 'direct';
    maxConcurrentTasks: number;
    promptHistoryLimit: number;
    hiddenPromptToolbarButtons: PromptToolbarButtonId[];
    desktopStorageMode: 'auto' | 'fs' | 'indexeddb';
    desktopStoragePath: string;
    desktopProxyMode: DesktopProxyMode;
    desktopProxyUrl: string;
    desktopPublicServiceMode: DesktopPromoServiceMode;
    desktopPublicServiceUrl: string;
    desktopDebugMode: boolean;
}

export interface AppConfigV3 {
    schemaVersion: typeof CONFIG_SCHEMA_VERSION;
    appLanguage: AppLanguage;
    providerEndpoints: ProviderEndpoint[];
    modelCatalog: ModelCatalogEntry[];
    taskDefaults: ModelTaskDefaultsMap;
    visionText: VisionTextConfig;
    promptPolish: PromptPolishConfig;
    video: VideoConfig;
    batch: BatchFeatureConfig;
    runtime: RuntimeConfig;
}

export type AppConfig = AppConfigV3;

export function isDesktopBuildOrRuntime(): boolean {
    if (isTauriDesktop()) return true;
    return process.env.NEXT_PUBLIC_DESKTOP_BUILD === '1';
}

export function getDefaultDesktopPublicServiceUrl(): string {
    return process.env.NEXT_PUBLIC_SITE_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_SITE_URL;
}

const DEFAULT_UNIFIED = normalizeUnifiedProviderModelConfig();

export function createDefaultConfig(options: { appLanguage?: AppLanguage; isDesktop?: boolean } = {}): AppConfigV3 {
    const isDesktop = options.isDesktop ?? isDesktopBuildOrRuntime();
    return {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        appLanguage: options.appLanguage ?? DEFAULT_APP_LANGUAGE,
        providerEndpoints: DEFAULT_UNIFIED.providerEndpoints.map((endpoint) => ({
            ...endpoint,
            ...(endpoint.modelIds ? { modelIds: [...endpoint.modelIds] } : {}),
            ...(endpoint.modelDiscovery ? { modelDiscovery: { ...endpoint.modelDiscovery } } : {})
        })),
        modelCatalog: DEFAULT_UNIFIED.modelCatalog.map((entry) => ({ ...entry })),
        taskDefaults: { ...DEFAULT_UNIFIED.taskDefaults },
        visionText: {
            taskType: DEFAULT_VISION_TEXT_TASK_TYPE,
            detail: DEFAULT_VISION_TEXT_DETAIL,
            responseFormat: DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
            streamingEnabled: DEFAULT_VISION_TEXT_STREAMING_ENABLED,
            structuredOutputEnabled: DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
            maxOutputTokens: DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
            systemPrompt: DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
            historyEnabled: true
        },
        promptPolish: {
            systemPrompt: DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
            presetId: DEFAULT_POLISHING_PRESET_ID,
            thinkingEnabled: DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
            thinkingEffort: DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
            thinkingEffortFormat: DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
            customPrompts: [],
            pickerOrder: getDefaultPolishPickerOrder()
        },
        video: {
            taskDefaults: { ...DEFAULT_VIDEO_TASK_DEFAULTS },
            syncOptions: { ...DEFAULT_VIDEO_SYNC_OPTIONS }
        },
        batch: normalizeBatchFeatureConfig(DEFAULT_BATCH_FEATURE_CONFIG),
        runtime: {
            connectionMode: 'proxy',
            maxConcurrentTasks: 3,
            promptHistoryLimit: DEFAULT_PROMPT_HISTORY_LIMIT,
            hiddenPromptToolbarButtons: [...DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS],
            desktopStorageMode: 'auto',
            desktopStoragePath: '',
            desktopProxyMode: 'disabled',
            desktopProxyUrl: '',
            desktopPublicServiceMode: isDesktop ? 'origin' : 'current',
            desktopPublicServiceUrl: isDesktop ? getDefaultDesktopPublicServiceUrl() : '',
            desktopDebugMode: false
        }
    };
}

export const DEFAULT_CONFIG: AppConfigV3 = createDefaultConfig({
    isDesktop: process.env.NEXT_PUBLIC_DESKTOP_BUILD === '1'
});

const rawObjectSchema = z.record(z.string(), z.unknown());

function asRecord(value: unknown): Record<string, unknown> {
    const parsed = rawObjectSchema.safeParse(value);
    return parsed.success ? parsed.data : {};
}

const connectionModeSchema = z.enum(['proxy', 'direct']);
const desktopStorageModeSchema = z.enum(['auto', 'fs', 'indexeddb']);

function normalizeMaxConcurrentTasks(value: unknown, fallback: number): number {
    const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (!Number.isFinite(num)) return fallback;
    return Math.min(10, Math.max(1, Math.floor(num)));
}

export function getConfigSchemaVersion(value: unknown): number {
    const record = asRecord(value);
    const version = record.schemaVersion;
    return typeof version === 'number' && Number.isInteger(version) && version > 0 ? version : 0;
}

export function isAppConfigV3Record(value: unknown): boolean {
    return getConfigSchemaVersion(value) === CONFIG_SCHEMA_VERSION;
}

export function parseAppConfigV3(
    raw: unknown,
    options: { defaultLanguage?: AppLanguage; isDesktop?: boolean } = {}
): AppConfigV3 {
    const defaults = createDefaultConfig({
        appLanguage: options.defaultLanguage ?? DEFAULT_APP_LANGUAGE,
        isDesktop: options.isDesktop
    });
    const source = asRecord(raw);
    if (Object.keys(source).length === 0) return defaults;
    if ('schemaVersion' in source && source.schemaVersion !== CONFIG_SCHEMA_VERSION) {
        return defaults;
    }

    const unified = normalizeUnifiedProviderModelConfig({
        providerEndpoints: Array.isArray(source.providerEndpoints)
            ? (source.providerEndpoints as ProviderEndpoint[])
            : undefined,
        modelCatalog: Array.isArray(source.modelCatalog) ? (source.modelCatalog as ModelCatalogEntry[]) : undefined,
        taskDefaults: asRecord(source.taskDefaults) as ModelTaskDefaultsMap
    });

    const rawVisionText = asRecord(source.visionText);
    const rawPromptPolish = asRecord(source.promptPolish);
    const rawVideo = asRecord(source.video);
    const rawRuntime = asRecord(source.runtime);

    const polishingSystemPrompt =
        typeof rawPromptPolish.systemPrompt === 'string' && rawPromptPolish.systemPrompt.trim()
            ? rawPromptPolish.systemPrompt
            : defaults.promptPolish.systemPrompt;
    const customPrompts = normalizeStoredCustomPolishPrompts(rawPromptPolish.customPrompts, polishingSystemPrompt);
    const pickerOrder = normalizePolishPickerOrder(
        rawPromptPolish.pickerOrder,
        new Set(customPrompts.map((prompt) => prompt.id))
    );

    const desktopPublicServiceMode =
        rawRuntime.desktopPublicServiceMode !== undefined
            ? normalizeDesktopPromoServiceMode(rawRuntime.desktopPublicServiceMode)
            : defaults.runtime.desktopPublicServiceMode;
    const desktopPublicServiceUrl =
        typeof rawRuntime.desktopPublicServiceUrl === 'string'
            ? normalizeDesktopPromoServiceUrl(rawRuntime.desktopPublicServiceUrl, desktopPublicServiceMode)
            : desktopPublicServiceMode === 'origin'
              ? defaults.runtime.desktopPublicServiceUrl
              : '';

    const connectionModeResult = connectionModeSchema.safeParse(rawRuntime.connectionMode);
    const storageModeResult = desktopStorageModeSchema.safeParse(rawRuntime.desktopStorageMode);

    return {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        appLanguage: normalizeAppLanguage(source.appLanguage) || defaults.appLanguage,
        providerEndpoints: unified.providerEndpoints,
        modelCatalog: unified.modelCatalog,
        taskDefaults: unified.taskDefaults,
        visionText: {
            taskType: normalizeVisionTextTaskType(rawVisionText.taskType),
            detail: normalizeVisionTextDetail(rawVisionText.detail),
            responseFormat: normalizeVisionTextResponseFormat(rawVisionText.responseFormat),
            streamingEnabled: normalizeVisionTextStreamingEnabled(rawVisionText.streamingEnabled),
            structuredOutputEnabled: normalizeVisionTextStructuredOutputEnabled(rawVisionText.structuredOutputEnabled),
            maxOutputTokens: normalizeVisionTextMaxOutputTokens(rawVisionText.maxOutputTokens),
            systemPrompt: normalizeVisionTextSystemPrompt(rawVisionText.systemPrompt),
            historyEnabled:
                typeof rawVisionText.historyEnabled === 'boolean'
                    ? rawVisionText.historyEnabled
                    : defaults.visionText.historyEnabled
        },
        promptPolish: {
            systemPrompt: polishingSystemPrompt,
            presetId: normalizePromptPolishPresetId(rawPromptPolish.presetId),
            thinkingEnabled: normalizePromptPolishThinkingEnabled(rawPromptPolish.thinkingEnabled),
            thinkingEffort: normalizePromptPolishThinkingEffort(rawPromptPolish.thinkingEffort),
            thinkingEffortFormat: normalizePromptPolishThinkingEffortFormat(rawPromptPolish.thinkingEffortFormat),
            customPrompts,
            pickerOrder
        },
        video: {
            taskDefaults: normalizeVideoTaskDefaults(rawVideo.taskDefaults),
            syncOptions: normalizeVideoSyncOptions(rawVideo.syncOptions)
        },
        batch: normalizeBatchFeatureConfig(source.batch),
        runtime: {
            connectionMode: connectionModeResult.success ? connectionModeResult.data : defaults.runtime.connectionMode,
            maxConcurrentTasks: normalizeMaxConcurrentTasks(
                rawRuntime.maxConcurrentTasks,
                defaults.runtime.maxConcurrentTasks
            ),
            promptHistoryLimit: normalizePromptHistoryLimit(rawRuntime.promptHistoryLimit),
            hiddenPromptToolbarButtons: normalizeHiddenPromptToolbarButtons(rawRuntime.hiddenPromptToolbarButtons),
            desktopStorageMode: storageModeResult.success ? storageModeResult.data : defaults.runtime.desktopStorageMode,
            desktopStoragePath:
                typeof rawRuntime.desktopStoragePath === 'string' ? rawRuntime.desktopStoragePath.trim() : '',
            desktopProxyMode: normalizeDesktopProxyMode(rawRuntime.desktopProxyMode),
            desktopProxyUrl: typeof rawRuntime.desktopProxyUrl === 'string' ? rawRuntime.desktopProxyUrl.trim() : '',
            desktopPublicServiceMode,
            desktopPublicServiceUrl,
            desktopDebugMode:
                typeof rawRuntime.desktopDebugMode === 'boolean' ? rawRuntime.desktopDebugMode : false
        }
    };
}

export function serializeConfigForStorage(config: Partial<AppConfigV3> | Record<string, unknown>): AppConfigV3 {
    return parseAppConfigV3(config);
}
