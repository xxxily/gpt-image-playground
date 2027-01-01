import {
    DEFAULT_IMAGE_MODEL,
    getAllImageModels,
    getImageModel,
    getProviderLabel,
    IMAGE_PROVIDER_ORDER,
    type ImageModelDefinition,
    type ImageProviderId,
    type StoredCustomImageModel
} from '@/lib/model-registry';
import { inferDiscoveredModelCapabilities } from '@/lib/models';
import {
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
    DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
    type PromptPolishThinkingEffortFormat
} from '@/lib/prompt-polish-core';
import {
    DEFAULT_VISION_TEXT_API_COMPATIBILITY,
    type VisionTextApiCompatibility,
    type VisionTextDetail,
    type VisionTextProviderKind
} from '@/lib/vision-text-types';

export type ProviderKind =
    | 'openai'
    | 'openai-compatible'
    | 'anthropic'
    | 'anthropic-compatible'
    | 'google-gemini'
    | 'volcengine-ark'
    | 'sensenova'
    | 'aliyun-dashscope';

export type ProviderProtocol =
    | 'openai-responses'
    | 'openai-chat-completions'
    | 'anthropic-messages'
    | 'anthropic-compatible-messages'
    | 'openai-images'
    | 'gemini-generate-content'
    | 'ark-openai-compatible'
    | 'openai-videos'
    | 'dashscope-video-generation';

export const PROVIDER_KINDS = [
    'openai',
    'openai-compatible',
    'anthropic',
    'anthropic-compatible',
    'google-gemini',
    'volcengine-ark',
    'sensenova',
    'aliyun-dashscope'
] as const satisfies readonly ProviderKind[];

export const PROVIDER_PROTOCOLS = [
    'openai-responses',
    'openai-chat-completions',
    'anthropic-messages',
    'anthropic-compatible-messages',
    'openai-images',
    'gemini-generate-content',
    'ark-openai-compatible',
    'openai-videos',
    'dashscope-video-generation'
] as const satisfies readonly ProviderProtocol[];

export const VIDEO_PROVIDER_PROTOCOLS = [
    'openai-videos',
    'dashscope-video-generation'
] as const satisfies readonly ProviderProtocol[];

export const IMPLEMENTED_VIDEO_PROVIDER_PROTOCOLS = VIDEO_PROVIDER_PROTOCOLS;

const MODEL_DISCOVERY_PROVIDER_PROTOCOLS: readonly ProviderProtocol[] = [
    'openai-responses',
    'openai-chat-completions',
    'anthropic-messages',
    'anthropic-compatible-messages',
    'openai-images',
    'ark-openai-compatible',
    'openai-videos'
];

export type ModelDiscoverySettings = {
    enabled: boolean;
    lastRefreshedAt?: number;
    lastError?: string;
};

export type ProviderEndpointSource = 'external-local' | 'account-managed';

export type ProviderEndpoint = {
    id: string;
    provider: ProviderKind;
    name: string;
    apiKey: string;
    apiBaseUrl: string;
    protocol: ProviderProtocol;
    modelIds?: string[];
    isDefault?: boolean;
    enabled?: boolean;
    modelDiscovery?: ModelDiscoverySettings;
    source?: ProviderEndpointSource;
};

export function getProviderEndpointSource(endpoint: Pick<ProviderEndpoint, 'source'>): ProviderEndpointSource {
    return endpoint.source === 'account-managed' ? 'account-managed' : 'external-local';
}

export function isAccountManagedProviderEndpoint(
    endpoint: Pick<ProviderEndpoint, 'source'> | null | undefined
): boolean {
    return Boolean(endpoint && getProviderEndpointSource(endpoint) === 'account-managed');
}

export type ModelTaskCapability =
    | 'image.generate'
    | 'image.edit'
    | 'image.maskEdit'
    | 'vision.text'
    | 'text.generate'
    | 'text.reasoning'
    | 'prompt.polish'
    | 'prompt.batchPlan'
    | 'video.generate'
    | 'video.imageToVideo'
    | 'video.edit'
    | 'video.extend'
    | 'video.referenceToVideo'
    | 'video.audioToVideo'
    | 'video.character'
    | 'audio.speech'
    | 'audio.transcribe'
    | 'embedding.create';

const MODEL_TASK_CAPABILITIES = [
    'image.generate',
    'image.edit',
    'image.maskEdit',
    'vision.text',
    'text.generate',
    'text.reasoning',
    'prompt.polish',
    'prompt.batchPlan',
    'video.generate',
    'video.imageToVideo',
    'video.edit',
    'video.extend',
    'video.referenceToVideo',
    'video.audioToVideo',
    'video.character',
    'audio.speech',
    'audio.transcribe',
    'embedding.create'
] as const satisfies readonly ModelTaskCapability[];

const MODEL_TASK_CAPABILITY_SET = new Set<ModelTaskCapability>(MODEL_TASK_CAPABILITIES);
const MODEL_MODALITIES = ['text', 'image', 'audio', 'video', 'embedding'] as const;
const MODEL_MODALITY_SET = new Set<string>(MODEL_MODALITIES);
const EXPLICIT_TASK_DEFAULT_MODEL_ID_TASKS = new Set<ModelTaskCapability>([
    'vision.text',
    'prompt.polish',
    'prompt.batchPlan'
]);

export type ModelModality = (typeof MODEL_MODALITIES)[number];

export type VideoModelFeatures = {
    asyncJob: boolean;
    progressPolling?: boolean;
    webhooks?: boolean;
    batch?: boolean;
    cancel?: boolean;
    downloadContent?: boolean;
    resultUrlExpires?: boolean;
    inputImageUpload?: 'multipart' | 'base64' | 'publicUrl' | 'fileId';
    inputVideoUpload?: 'multipart' | 'base64' | 'publicUrl' | 'fileId';
    referenceImages?: boolean;
    startFrame?: boolean;
    endFrame?: boolean;
    videoExtension?: boolean;
    videoEdit?: boolean;
    nativeAudio?: boolean;
    externalAudio?: boolean;
    negativePrompt?: boolean;
    seed?: boolean;
    promptEnhance?: boolean;
    watermarkControl?: boolean;
    cameraControl?: boolean;
    multiShot?: boolean;
};

export type ModelCapabilities = {
    tasks: ModelTaskCapability[];
    inputModalities: ModelModality[];
    outputModalities: ModelModality[];
    features?: {
        streaming?: boolean;
        structuredOutput?: boolean;
        toolUse?: boolean;
        reasoning?: boolean;
        imageMask?: boolean;
        customImageSize?: boolean;
        quality?: boolean;
        outputFormat?: boolean;
        outputCompression?: boolean;
        background?: boolean;
        moderation?: boolean;
        video?: VideoModelFeatures;
    };
};

export type ModelCatalogSource = 'builtin' | 'remote' | 'custom';
export type CapabilityConfidence = 'high' | 'medium' | 'low';

export type VideoModelDefaults = {
    durationSeconds?: number;
    size?: string;
    aspectRatio?: string;
    resolutionTier?: '480p' | '720p' | '1080p' | '4k';
    frameRate?: number;
    count?: number;
    promptEnhanceEnabled?: boolean;
    nativeAudioEnabled?: boolean;
    watermarkEnabled?: boolean;
};

export type ModelTaskDefaults = {
    image?: {
        defaultSize?: string;
        sizePresets?: {
            square?: string;
            landscape?: string;
            portrait?: string;
        };
    };
    visionText?: {
        apiCompatibility?: VisionTextApiCompatibility;
        defaultDetail?: VisionTextDetail;
        maxImages?: number;
        maxImageBytes?: number;
        maxOutputTokens?: number;
    };
    promptPolish?: {
        thinkingEnabled?: boolean;
        thinkingEffort?: string;
        thinkingEffortFormat?: PromptPolishThinkingEffortFormat;
    };
    video?: VideoModelDefaults;
};

export type ModelCatalogEntry = {
    id: string;
    rawModelId: string;
    providerEndpointId: string;
    provider: ProviderKind;
    protocol?: ProviderProtocol;
    label: string;
    displayLabel?: string;
    upstreamVendor?: string;
    modelFamily?: string;
    source: ModelCatalogSource;
    enabled: boolean;
    capabilities: ModelCapabilities;
    defaults?: ModelTaskDefaults;
    capabilityConfidence?: CapabilityConfidence;
    remoteMetadata?: Record<string, unknown>;
    updatedAt?: number;
};

export type ModelTaskDefaultsMap = Partial<Record<ModelTaskCapability, string>>;
export type ModelTaskDefaultCatalogEntryIds = ModelTaskDefaultsMap;

export type ModelCatalogConfig = {
    providerEndpoints?: ProviderEndpoint[];
    modelCatalog?: ModelCatalogEntry[];
    taskDefaults?: ModelTaskDefaultsMap;
};

export type PromptPolishCatalogSelection = {
    endpoint: ProviderEndpoint | null;
    catalogEntry: ModelCatalogEntry | null;
    apiKey: string;
    apiBaseUrl: string;
    modelId: string;
    thinkingEnabled: boolean;
    thinkingEffort: string;
    thinkingEffortFormat: PromptPolishThinkingEffortFormat;
};

export type PromptPolishCatalogSelectionTask = 'prompt.polish' | 'prompt.batchPlan';

export type VisionTextCatalogSelection = {
    endpoint: ProviderEndpoint | null;
    catalogEntry: ModelCatalogEntry | null;
    providerKind: VisionTextProviderKind;
    apiKey: string;
    apiBaseUrl: string;
    modelId: string;
    apiCompatibility: VisionTextApiCompatibility;
};

export type PromptPolishThinkingFallback = {
    thinkingEnabled?: boolean;
    thinkingEffort?: string;
    thinkingEffortFormat?: PromptPolishThinkingEffortFormat;
};

const EMPTY_CAPABILITIES: ModelCapabilities = {
    tasks: [],
    inputModalities: [],
    outputModalities: []
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function uniqueStrings<T extends string>(values: readonly T[]): T[] {
    const seen = new Set<T>();
    const result: T[] = [];
    values.forEach((value) => {
        if (seen.has(value)) return;
        seen.add(value);
        result.push(value);
    });
    return result;
}

function isModelTaskCapability(value: string): value is ModelTaskCapability {
    return MODEL_TASK_CAPABILITY_SET.has(value as ModelTaskCapability);
}

function isModelModality(value: string): value is ModelModality {
    return MODEL_MODALITY_SET.has(value);
}

export function normalizeProviderKind(value: unknown, fallback: ProviderKind = 'openai-compatible'): ProviderKind {
    if (typeof value === 'string' && (PROVIDER_KINDS as readonly string[]).includes(value)) {
        return value as ProviderKind;
    }
    return fallback;
}

export function normalizeProviderProtocol(value: unknown, fallback: ProviderProtocol): ProviderProtocol {
    if (typeof value === 'string' && (PROVIDER_PROTOCOLS as readonly string[]).includes(value)) {
        return value as ProviderProtocol;
    }
    return fallback;
}

function defaultProtocolForProvider(provider: ProviderKind): ProviderProtocol {
    switch (provider) {
        case 'anthropic':
            return 'anthropic-messages';
        case 'anthropic-compatible':
            return 'anthropic-compatible-messages';
        case 'google-gemini':
            return 'gemini-generate-content';
        case 'volcengine-ark':
            return 'ark-openai-compatible';
        case 'aliyun-dashscope':
            return 'dashscope-video-generation';
        case 'openai':
        case 'openai-compatible':
        case 'sensenova':
        default:
            return 'openai-images';
    }
}

export function getEndpointHostname(apiBaseUrl: string): string | null {
    const trimmed = apiBaseUrl.trim();
    if (!trimmed) return null;
    try {
        return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname;
    } catch {
        return null;
    }
}

export function getDefaultImageEndpointId(provider: ImageProviderId): string {
    return `${provider}:default`;
}

export function getDefaultEndpointNameForImageProvider(provider: ImageProviderId, apiBaseUrl: string): string {
    return getEndpointHostname(apiBaseUrl) || getProviderLabel(provider);
}

export function imageProviderToEndpointKind(provider: ImageProviderId): ProviderKind {
    if (provider === 'google') return 'google-gemini';
    if (provider === 'seedream') return 'volcengine-ark';
    if (provider === 'sensenova') return 'sensenova';
    return 'openai-compatible';
}

export function imageProviderToEndpointProtocol(provider: ImageProviderId): ProviderProtocol {
    if (provider === 'google') return 'gemini-generate-content';
    if (provider === 'seedream') return 'ark-openai-compatible';
    return 'openai-images';
}

export function getImageProviderForEndpoint(
    endpoint: Pick<ProviderEndpoint, 'provider' | 'protocol'>
): ImageProviderId | null {
    if (endpoint.protocol === 'gemini-generate-content' || endpoint.provider === 'google-gemini') {
        return 'google';
    }
    if (endpoint.protocol === 'ark-openai-compatible' || endpoint.provider === 'volcengine-ark') {
        return 'seedream';
    }
    if (endpoint.provider === 'sensenova') {
        return 'sensenova';
    }
    if (
        endpoint.protocol === 'openai-images' &&
        (endpoint.provider === 'openai' || endpoint.provider === 'openai-compatible')
    ) {
        return 'openai';
    }
    return null;
}

export function isImageProviderEndpoint(endpoint: Pick<ProviderEndpoint, 'provider' | 'protocol'>): boolean {
    return getImageProviderForEndpoint(endpoint) !== null;
}

export function getImageEndpoints(
    endpoints: readonly ProviderEndpoint[],
    provider?: ImageProviderId
): ProviderEndpoint[] {
    return endpoints.filter((endpoint) => {
        if (endpoint.enabled === false) return false;
        const imageProvider = getImageProviderForEndpoint(endpoint);
        if (!imageProvider) return false;
        return provider === undefined || imageProvider === provider;
    });
}

export function findImageEndpoint(
    endpoints: readonly ProviderEndpoint[],
    provider: ImageProviderId,
    endpointId?: string
): ProviderEndpoint | undefined {
    const exact = endpointId ? endpoints.find((endpoint) => endpoint.id === endpointId) : undefined;
    if (exact && getImageProviderForEndpoint(exact) === provider) return exact;

    const matching = getImageEndpoints(endpoints, provider);
    return matching.find((endpoint) => endpoint.isDefault) || matching[0];
}

export function getVisionTextProviderKindForEndpoint(
    endpoint: Pick<ProviderEndpoint, 'provider' | 'protocol'>
): VisionTextProviderKind {
    if (endpoint.provider === 'google-gemini' || endpoint.protocol === 'gemini-generate-content') {
        return 'google-gemini';
    }
    if (endpoint.provider === 'anthropic' || endpoint.protocol === 'anthropic-messages') {
        return 'anthropic';
    }
    if (endpoint.provider === 'anthropic-compatible' || endpoint.protocol === 'anthropic-compatible-messages') {
        return 'anthropic-compatible';
    }
    if (endpoint.provider === 'openai') {
        return 'openai';
    }
    return 'openai-compatible';
}

export function getVisionTextApiCompatibilityForEndpoint(
    endpoint: Pick<ProviderEndpoint, 'provider' | 'protocol'>
): VisionTextApiCompatibility {
    const kind = getVisionTextProviderKindForEndpoint(endpoint);
    if (kind === 'anthropic' || kind === 'anthropic-compatible' || kind === 'google-gemini') return 'chat-completions';
    return endpoint.protocol === 'openai-responses' ? 'responses' : 'chat-completions';
}

export function isPromptPolishProviderEndpoint(endpoint: Pick<ProviderEndpoint, 'provider' | 'protocol'>): boolean {
    return (
        endpoint.provider === 'openai' ||
        endpoint.provider === 'openai-compatible' ||
        endpoint.provider === 'anthropic' ||
        endpoint.provider === 'anthropic-compatible' ||
        endpoint.provider === 'google-gemini' ||
        endpoint.protocol === 'openai-chat-completions' ||
        endpoint.protocol === 'openai-responses' ||
        endpoint.protocol === 'openai-images' ||
        endpoint.protocol === 'ark-openai-compatible' ||
        endpoint.protocol === 'openai-videos' ||
        endpoint.protocol === 'anthropic-messages' ||
        endpoint.protocol === 'anthropic-compatible-messages' ||
        endpoint.protocol === 'gemini-generate-content'
    );
}

export function isVideoProviderProtocol(protocol: ProviderProtocol): boolean {
    return (VIDEO_PROVIDER_PROTOCOLS as readonly string[]).includes(protocol);
}

export function isImplementedVideoProviderProtocol(protocol: ProviderProtocol): boolean {
    return (IMPLEMENTED_VIDEO_PROVIDER_PROTOCOLS as readonly string[]).includes(protocol);
}

export function supportsProviderModelDiscovery(protocol: unknown): protocol is ProviderProtocol {
    return typeof protocol === 'string' && MODEL_DISCOVERY_PROVIDER_PROTOCOLS.includes(protocol as ProviderProtocol);
}

export function getCatalogEntryId(providerEndpointId: string, rawModelId: string): string {
    return `${providerEndpointId}::${encodeURIComponent(rawModelId.trim())}`;
}

export function parseCatalogEntryId(value: string): { providerEndpointId: string; rawModelId: string } | null {
    const separator = value.indexOf('::');
    if (separator <= 0) return null;
    const providerEndpointId = value.slice(0, separator);
    const encodedModel = value.slice(separator + 2);
    if (!providerEndpointId || !encodedModel) return null;
    try {
        return { providerEndpointId, rawModelId: decodeURIComponent(encodedModel) };
    } catch {
        return null;
    }
}

export function createDefaultProviderEndpoints(): ProviderEndpoint[] {
    return IMAGE_PROVIDER_ORDER.map((provider) => ({
        id: getDefaultImageEndpointId(provider),
        source: 'external-local',
        provider: imageProviderToEndpointKind(provider),
        name: getProviderLabel(provider),
        apiKey: '',
        apiBaseUrl: '',
        protocol: imageProviderToEndpointProtocol(provider),
        isDefault: true,
        enabled: true,
        modelDiscovery: {
            enabled: provider === 'openai' || provider === 'seedream' || provider === 'sensenova'
        }
    }));
}

function imageModelCapabilities(model: ImageModelDefinition): ModelCapabilities {
    const tasks: ModelTaskCapability[] = ['image.generate'];
    if (model.supportsEditing) tasks.push('image.edit');
    if (model.supportsMask) tasks.push('image.maskEdit');
    return {
        tasks,
        inputModalities: model.supportsEditing ? ['text', 'image'] : ['text'],
        outputModalities: ['image'],
        features: {
            streaming: model.supportsStreaming,
            imageMask: model.supportsMask,
            customImageSize: model.supportsCustomSize,
            outputFormat: model.supportsOutputFormat,
            outputCompression: model.supportsCompression,
            background: model.supportsBackground,
            moderation: model.supportsModeration
        }
    };
}

function textCapabilities(source: ModelCatalogSource = 'builtin'): ModelCapabilities {
    return {
        tasks: ['prompt.polish', 'prompt.batchPlan', 'text.generate'],
        inputModalities: ['text'],
        outputModalities: ['text'],
        features: {
            streaming: source !== 'custom'
        }
    };
}

function videoProtocolCapabilities(protocol: ProviderProtocol): ModelCapabilities {
    if (protocol === 'dashscope-video-generation') {
        return {
            tasks: ['video.generate', 'video.imageToVideo', 'video.referenceToVideo'],
            inputModalities: ['text', 'image'],
            outputModalities: ['video'],
            features: {
                video: {
                    asyncJob: true,
                    progressPolling: true,
                    webhooks: true,
                    downloadContent: true,
                    inputImageUpload: 'publicUrl',
                    startFrame: true,
                    endFrame: true,
                    videoExtension: true,
                    promptEnhance: true,
                    negativePrompt: true,
                    seed: true
                }
            }
        };
    }

    return {
        tasks: ['video.generate', 'video.imageToVideo'],
        inputModalities: ['text', 'image'],
        outputModalities: ['video'],
        features: {
            video: {
                asyncJob: true,
                progressPolling: true,
                downloadContent: true,
                resultUrlExpires: true,
                inputImageUpload: 'base64',
                referenceImages: true,
                startFrame: true,
                videoExtension: true,
                videoEdit: true,
                nativeAudio: true,
                batch: true,
                cancel: true
            }
        }
    };
}

function inferRemoteCapabilities(
    modelId: string,
    provider: ProviderKind,
    protocol?: ProviderProtocol
): { capabilities: ModelCapabilities; confidence: CapabilityConfidence } {
    const normalized = modelId.toLowerCase();

    // Enrich Sora and DashScope Wan families with full protocol-specific video capabilities
    // while keeping task/modality/confidence aligned with `shared/model-specs.json`.
    if (normalized.includes('sora')) {
        const baseVideo = videoProtocolCapabilities('openai-videos');
        return {
            capabilities: {
                ...baseVideo,
                features: {
                    ...baseVideo.features,
                    video: {
                        ...baseVideo.features?.video,
                        asyncJob: true,
                        negativePrompt: false,
                        seed: false
                    }
                }
            },
            confidence: 'high'
        };
    }

    const inferred = inferDiscoveredModelCapabilities(modelId, { provider, protocol });
    if (inferred.tasks.length > 0) {
        const isDashscopeWan =
            normalized.includes('wan3.') ||
            normalized.includes('wan2.') ||
            normalized.startsWith('wan-') ||
            provider === 'aliyun-dashscope';
        const dashscopeBase = isDashscopeWan ? videoProtocolCapabilities('dashscope-video-generation') : null;
        const mergedFeatures = inferred.features
            ? {
                  ...inferred.features,
                  ...(dashscopeBase?.features?.video && inferred.features.video
                      ? {
                            video: {
                                ...dashscopeBase.features.video,
                                ...inferred.features.video
                            }
                        }
                      : {})
              }
            : dashscopeBase?.features;
        return {
            capabilities: {
                tasks: inferred.tasks as ModelTaskCapability[],
                inputModalities: inferred.inputModalities as ModelModality[],
                outputModalities: inferred.outputModalities as ModelModality[],
                ...(mergedFeatures ? { features: mergedFeatures as ModelCapabilities['features'] } : {})
            },
            confidence: inferred.confidence
        };
    }

    if (provider === 'anthropic' || provider === 'anthropic-compatible') {
        return {
            capabilities: textCapabilities('remote'),
            confidence: provider === 'anthropic' ? 'high' : 'medium'
        };
    }
    if (provider === 'aliyun-dashscope') {
        return {
            capabilities: videoProtocolCapabilities('dashscope-video-generation'),
            confidence: 'medium'
        };
    }
    if (provider === 'google-gemini') {
        return {
            capabilities: {
                tasks: ['vision.text', 'text.generate', 'prompt.polish', 'prompt.batchPlan'],
                inputModalities: ['text', 'image'],
                outputModalities: ['text'],
                features: { streaming: true, structuredOutput: true }
            },
            confidence: 'medium'
        };
    }
    return { capabilities: EMPTY_CAPABILITIES, confidence: 'low' };
}

export function inferModelCatalogCapabilities(
    modelId: string,
    provider: ProviderKind
): { capabilities: ModelCapabilities; confidence: CapabilityConfidence } {
    return inferRemoteCapabilities(modelId, provider);
}

export function inferModelCatalogCapabilitiesForEndpoint(
    modelId: string,
    endpoint: Pick<ProviderEndpoint, 'provider' | 'protocol'>
): { capabilities: ModelCapabilities; confidence: CapabilityConfidence } {
    const inferred = inferRemoteCapabilities(modelId, endpoint.provider, endpoint.protocol);
    if (!isVideoProviderProtocol(endpoint.protocol)) {
        if (
            (endpoint.protocol === 'openai-chat-completions' ||
                endpoint.protocol === 'openai-responses' ||
                endpoint.protocol === 'anthropic-messages' ||
                endpoint.protocol === 'anthropic-compatible-messages') &&
            (inferred.confidence === 'low' || inferred.capabilities.tasks.length === 0)
        ) {
            return {
                capabilities: textCapabilities('remote'),
                confidence: 'medium'
            };
        }
        return inferred;
    }

    const hasVideoTask = inferred.capabilities.tasks.some((task) => task.startsWith('video.'));
    if (hasVideoTask && inferred.confidence !== 'low') return inferred;
    return {
        capabilities: videoProtocolCapabilities(endpoint.protocol),
        confidence: 'medium'
    };
}

function makeCatalogEntry(input: {
    endpoint: ProviderEndpoint;
    rawModelId: string;
    label?: string;
    source: ModelCatalogSource;
    capabilities: ModelCapabilities;
    defaults?: ModelTaskDefaults;
    capabilityConfidence?: CapabilityConfidence;
    displayLabel?: string;
    upstreamVendor?: string;
    remoteMetadata?: Record<string, unknown>;
    updatedAt?: number;
}): ModelCatalogEntry {
    const rawModelId = input.rawModelId.trim();
    return {
        id: getCatalogEntryId(input.endpoint.id, rawModelId),
        rawModelId,
        providerEndpointId: input.endpoint.id,
        provider: input.endpoint.provider,
        protocol: input.endpoint.protocol,
        label: input.label || rawModelId,
        ...(input.displayLabel ? { displayLabel: input.displayLabel } : {}),
        ...(input.upstreamVendor ? { upstreamVendor: input.upstreamVendor } : {}),
        source: input.source,
        enabled: true,
        capabilities: {
            tasks: uniqueStrings(input.capabilities.tasks),
            inputModalities: uniqueStrings(input.capabilities.inputModalities),
            outputModalities: uniqueStrings(input.capabilities.outputModalities),
            ...(input.capabilities.features ? { features: input.capabilities.features } : {})
        },
        ...(input.defaults ? { defaults: input.defaults } : {}),
        capabilityConfidence: input.capabilityConfidence || (input.source === 'remote' ? 'medium' : 'high'),
        ...(input.remoteMetadata ? { remoteMetadata: input.remoteMetadata } : {}),
        ...(input.updatedAt ? { updatedAt: input.updatedAt } : {})
    };
}

export function createCustomModelCatalogEntry(
    endpoint: ProviderEndpoint,
    rawModelId: string,
    options: {
        displayLabel?: string;
        capabilities?: ModelCapabilities;
        capabilityConfidence?: CapabilityConfidence;
        upstreamVendor?: string;
    } = {}
): ModelCatalogEntry | null {
    const modelId = rawModelId.trim();
    if (!modelId) return null;
    const inferred = inferModelCatalogCapabilitiesForEndpoint(modelId, endpoint);
    return makeCatalogEntry({
        endpoint,
        rawModelId: modelId,
        label: options.displayLabel || modelId,
        displayLabel: options.displayLabel,
        upstreamVendor: options.upstreamVendor,
        source: 'custom',
        capabilities: options.capabilities ?? inferred.capabilities,
        capabilityConfidence: options.capabilityConfidence ?? inferred.confidence
    });
}

function createBuiltinImageEntriesForEndpoint(endpoint: ProviderEndpoint): ModelCatalogEntry[] {
    const imageProvider = getImageProviderForEndpoint(endpoint);
    if (!imageProvider) return [];

    const models =
        endpoint.modelIds && endpoint.modelIds.length > 0
            ? endpoint.modelIds.map((modelId) => getImageModel(modelId))
            : getAllImageModels().filter((model) => model.provider === imageProvider);

    return models.map((model) =>
        makeCatalogEntry({
            endpoint,
            rawModelId: model.id,
            label: model.label,
            source: model.custom ? 'custom' : 'builtin',
            capabilities: imageModelCapabilities(model),
            defaults: model.defaultSize ? { image: { defaultSize: model.defaultSize } } : undefined,
            capabilityConfidence: model.custom ? 'medium' : 'high'
        })
    );
}

function normalizeEndpointRecord(value: unknown): ProviderEndpoint | null {
    if (!isRecord(value)) return null;
    const id = trimString(value.id);
    if (!id) return null;
    const provider = normalizeProviderKind(value.provider);
    const protocol = normalizeProviderProtocol(value.protocol, defaultProtocolForProvider(provider));
    const name = trimString(value.name) || id;
    const apiKey = trimString(value.apiKey);
    const apiBaseUrl = trimString(value.apiBaseUrl);
    const modelDiscovery = isRecord(value.modelDiscovery)
        ? {
              enabled: value.modelDiscovery.enabled !== false,
              ...(typeof value.modelDiscovery.lastRefreshedAt === 'number'
                  ? { lastRefreshedAt: value.modelDiscovery.lastRefreshedAt }
                  : {}),
              ...(typeof value.modelDiscovery.lastError === 'string' && value.modelDiscovery.lastError.trim()
                  ? { lastError: value.modelDiscovery.lastError.trim() }
                  : {})
          }
        : undefined;
    return {
        id,
        source: 'external-local',
        provider,
        name,
        apiKey,
        apiBaseUrl,
        protocol,
        ...(Array.isArray(value.modelIds)
            ? {
                  modelIds: uniqueStrings(
                      value.modelIds
                          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
                          .map((item) => item.trim())
                  )
              }
            : {}),
        ...(value.isDefault === true ? { isDefault: true } : {}),
        enabled: value.enabled !== false,
        ...(modelDiscovery ? { modelDiscovery } : {})
    };
}

export function normalizeProviderEndpoints(value: unknown): ProviderEndpoint[] {
    const endpoints = new Map<string, ProviderEndpoint>();

    if (Array.isArray(value)) {
        value.forEach((item) => {
            const endpoint = normalizeEndpointRecord(item);
            if (!endpoint || endpoints.has(endpoint.id)) return;
            endpoints.set(endpoint.id, endpoint);
        });
    }

    // Ensure every built-in image provider family has at least one default endpoint.
    const existingList = Array.from(endpoints.values());
    IMAGE_PROVIDER_ORDER.forEach((provider) => {
        const hasProvider = existingList.some((endpoint) => getImageProviderForEndpoint(endpoint) === provider);
        if (!hasProvider) {
            const defaultEndpoint: ProviderEndpoint = {
                id: getDefaultImageEndpointId(provider),
                source: 'external-local',
                provider: imageProviderToEndpointKind(provider),
                name: getProviderLabel(provider),
                apiKey: '',
                apiBaseUrl: '',
                protocol: imageProviderToEndpointProtocol(provider),
                isDefault: true,
                enabled: true,
                modelDiscovery: {
                    enabled: provider === 'openai' || provider === 'seedream' || provider === 'sensenova'
                }
            };
            if (!endpoints.has(defaultEndpoint.id)) {
                endpoints.set(defaultEndpoint.id, defaultEndpoint);
                existingList.push(defaultEndpoint);
            }
        }
    });

    // Guarantee exactly one isDefault per image provider family.
    IMAGE_PROVIDER_ORDER.forEach((provider) => {
        const family = Array.from(endpoints.values()).filter(
            (endpoint) => getImageProviderForEndpoint(endpoint) === provider
        );
        const defaultId = family.find((endpoint) => endpoint.isDefault)?.id ?? family[0]?.id;
        family.forEach((endpoint) => {
            if (endpoint.id === defaultId) {
                endpoint.isDefault = true;
            } else {
                delete endpoint.isDefault;
            }
        });
    });

    return Array.from(endpoints.values());
}

function normalizeVideoFeatures(featuresRecord: Record<string, unknown> | undefined): VideoModelFeatures | undefined {
    if (!featuresRecord || !isRecord(featuresRecord.video)) return undefined;
    const raw = featuresRecord.video;
    const uploadModes = new Set(['multipart', 'base64', 'publicUrl', 'fileId']);
    const result: VideoModelFeatures = { asyncJob: raw.asyncJob !== false };
    const booleanKeys = [
        'progressPolling',
        'webhooks',
        'batch',
        'cancel',
        'downloadContent',
        'resultUrlExpires',
        'referenceImages',
        'startFrame',
        'endFrame',
        'videoExtension',
        'videoEdit',
        'nativeAudio',
        'externalAudio',
        'negativePrompt',
        'seed',
        'promptEnhance',
        'watermarkControl',
        'cameraControl',
        'multiShot'
    ] as const;
    booleanKeys.forEach((key) => {
        if (typeof raw[key] === 'boolean') result[key] = raw[key];
    });
    if (typeof raw.inputImageUpload === 'string' && uploadModes.has(raw.inputImageUpload)) {
        result.inputImageUpload = raw.inputImageUpload as VideoModelFeatures['inputImageUpload'];
    }
    if (typeof raw.inputVideoUpload === 'string' && uploadModes.has(raw.inputVideoUpload)) {
        result.inputVideoUpload = raw.inputVideoUpload as VideoModelFeatures['inputVideoUpload'];
    }
    return result;
}

function normalizeCapabilities(value: unknown): ModelCapabilities {
    if (!isRecord(value)) return EMPTY_CAPABILITIES;
    const tasks = Array.isArray(value.tasks)
        ? value.tasks.filter(
              (item): item is ModelTaskCapability => typeof item === 'string' && isModelTaskCapability(item)
          )
        : [];
    const inputModalities = Array.isArray(value.inputModalities)
        ? value.inputModalities.filter(
              (item): item is ModelModality => typeof item === 'string' && isModelModality(item)
          )
        : [];
    const outputModalities = Array.isArray(value.outputModalities)
        ? value.outputModalities.filter(
              (item): item is ModelModality => typeof item === 'string' && isModelModality(item)
          )
        : [];
    const features = isRecord(value.features)
        ? Object.fromEntries(
              Object.entries(value.features).filter(([, featureValue]) => typeof featureValue === 'boolean')
          )
        : undefined;
    const videoFeatures = normalizeVideoFeatures(isRecord(value.features) ? value.features : undefined);
    return {
        tasks: uniqueStrings(tasks),
        inputModalities: uniqueStrings(inputModalities),
        outputModalities: uniqueStrings(outputModalities),
        ...(features && Object.keys(features).length > 0
            ? { features: { ...features, ...(videoFeatures ? { video: videoFeatures } : {}) } }
            : videoFeatures
              ? { features: { video: videoFeatures } }
              : {})
    };
}

function normalizeModelTaskDefaults(value: unknown): ModelTaskDefaults | undefined {
    if (!isRecord(value)) return undefined;
    const result: ModelTaskDefaults = {};
    const resolutionTiers = ['480p', '720p', '1080p', '4k'] as const;
    if (isRecord(value.image)) {
        const imageDefaults: NonNullable<ModelTaskDefaults['image']> = {};
        if (typeof value.image.defaultSize === 'string' && value.image.defaultSize.trim()) {
            imageDefaults.defaultSize = value.image.defaultSize.trim();
        }
        if (isRecord(value.image.sizePresets)) {
            const presets: NonNullable<NonNullable<ModelTaskDefaults['image']>['sizePresets']> = {};
            if (typeof value.image.sizePresets.square === 'string' && value.image.sizePresets.square.trim()) {
                presets.square = value.image.sizePresets.square.trim();
            }
            if (typeof value.image.sizePresets.landscape === 'string' && value.image.sizePresets.landscape.trim()) {
                presets.landscape = value.image.sizePresets.landscape.trim();
            }
            if (typeof value.image.sizePresets.portrait === 'string' && value.image.sizePresets.portrait.trim()) {
                presets.portrait = value.image.sizePresets.portrait.trim();
            }
            if (Object.keys(presets).length > 0) imageDefaults.sizePresets = presets;
        }
        if (Object.keys(imageDefaults).length > 0) result.image = imageDefaults;
    }
    if (isRecord(value.visionText)) {
        const vt: NonNullable<ModelTaskDefaults['visionText']> = {};
        if (value.visionText.apiCompatibility === 'responses' || value.visionText.apiCompatibility === 'chat-completions') {
            vt.apiCompatibility = value.visionText.apiCompatibility;
        }
        if (
            value.visionText.defaultDetail === 'auto' ||
            value.visionText.defaultDetail === 'low' ||
            value.visionText.defaultDetail === 'high'
        ) {
            vt.defaultDetail = value.visionText.defaultDetail;
        }
        if (typeof value.visionText.maxImages === 'number') vt.maxImages = value.visionText.maxImages;
        if (typeof value.visionText.maxImageBytes === 'number') vt.maxImageBytes = value.visionText.maxImageBytes;
        if (typeof value.visionText.maxOutputTokens === 'number') vt.maxOutputTokens = value.visionText.maxOutputTokens;
        if (Object.keys(vt).length > 0) result.visionText = vt;
    }
    if (isRecord(value.promptPolish)) {
        const pp: NonNullable<ModelTaskDefaults['promptPolish']> = {};
        if (typeof value.promptPolish.thinkingEnabled === 'boolean') pp.thinkingEnabled = value.promptPolish.thinkingEnabled;
        if (typeof value.promptPolish.thinkingEffort === 'string') pp.thinkingEffort = value.promptPolish.thinkingEffort;
        if (
            value.promptPolish.thinkingEffortFormat === 'openai' ||
            value.promptPolish.thinkingEffortFormat === 'anthropic' ||
            value.promptPolish.thinkingEffortFormat === 'both'
        ) {
            pp.thinkingEffortFormat = value.promptPolish.thinkingEffortFormat;
        }
        if (Object.keys(pp).length > 0) result.promptPolish = pp;
    }
    if (isRecord(value.video)) {
        const vid: VideoModelDefaults = {};
        if (typeof value.video.durationSeconds === 'number') vid.durationSeconds = value.video.durationSeconds;
        if (typeof value.video.size === 'string') vid.size = value.video.size;
        if (typeof value.video.aspectRatio === 'string') vid.aspectRatio = value.video.aspectRatio;
        if (
            typeof value.video.resolutionTier === 'string' &&
            (resolutionTiers as readonly string[]).includes(value.video.resolutionTier)
        ) {
            vid.resolutionTier = value.video.resolutionTier as VideoModelDefaults['resolutionTier'];
        }
        if (typeof value.video.frameRate === 'number') vid.frameRate = value.video.frameRate;
        if (typeof value.video.count === 'number') vid.count = value.video.count;
        if (typeof value.video.promptEnhanceEnabled === 'boolean') vid.promptEnhanceEnabled = value.video.promptEnhanceEnabled;
        if (typeof value.video.nativeAudioEnabled === 'boolean') vid.nativeAudioEnabled = value.video.nativeAudioEnabled;
        if (typeof value.video.watermarkEnabled === 'boolean') vid.watermarkEnabled = value.video.watermarkEnabled;
        if (Object.keys(vid).length > 0) result.video = vid;
    }
    return Object.keys(result).length > 0 ? result : undefined;
}

function normalizeCatalogEntryRecord(
    value: unknown,
    endpointsById: ReadonlyMap<string, ProviderEndpoint>
): ModelCatalogEntry | null {
    if (!isRecord(value)) return null;
    const providerEndpointId = trimString(value.providerEndpointId);
    const rawModelId = trimString(value.rawModelId);
    if (!providerEndpointId || !rawModelId) return null;
    const endpoint = endpointsById.get(providerEndpointId);
    if (!endpoint) return null;

    const source: ModelCatalogSource =
        value.source === 'builtin' || value.source === 'remote' || value.source === 'custom'
            ? value.source
            : 'custom';
    const capabilityConfidence: CapabilityConfidence =
        value.capabilityConfidence === 'high' ||
        value.capabilityConfidence === 'medium' ||
        value.capabilityConfidence === 'low'
            ? value.capabilityConfidence
            : source === 'remote'
              ? 'medium'
              : 'high';
    const defaults = normalizeModelTaskDefaults(value.defaults);
    const label = trimString(value.label) || rawModelId;
    const displayLabel = trimString(value.displayLabel) || undefined;
    const upstreamVendor = trimString(value.upstreamVendor) || undefined;
    const modelFamily = trimString(value.modelFamily) || undefined;

    return {
        id: getCatalogEntryId(providerEndpointId, rawModelId),
        rawModelId,
        providerEndpointId,
        provider: endpoint.provider,
        protocol: endpoint.protocol,
        label,
        ...(displayLabel ? { displayLabel } : {}),
        ...(upstreamVendor ? { upstreamVendor } : {}),
        ...(modelFamily ? { modelFamily } : {}),
        source,
        enabled: value.enabled !== false,
        capabilities: normalizeCapabilities(value.capabilities),
        ...(defaults ? { defaults } : {}),
        capabilityConfidence,
        ...(isRecord(value.remoteMetadata) ? { remoteMetadata: value.remoteMetadata } : {}),
        ...(typeof value.updatedAt === 'number' ? { updatedAt: value.updatedAt } : {})
    };
}

function collectExplicitTaskDefaultEntries(source: unknown): Array<{ task: ModelTaskCapability; entryId: string }> {
    if (!isRecord(source)) return [];
    const entries: Array<{ task: ModelTaskCapability; entryId: string }> = [];
    Object.entries(source).forEach(([task, entryId]) => {
        if (
            !isModelTaskCapability(task) ||
            !EXPLICIT_TASK_DEFAULT_MODEL_ID_TASKS.has(task) ||
            typeof entryId !== 'string' ||
            !entryId.trim()
        ) {
            return;
        }
        entries.push({ task, entryId });
    });
    return entries;
}

function withExplicitDefaultModelIds(
    endpoints: ProviderEndpoint[],
    entries: readonly ModelCatalogEntry[],
    taskDefaults: unknown
): ProviderEndpoint[] {
    const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
    const requiredByEndpoint = new Map<string, Set<string>>();
    collectExplicitTaskDefaultEntries(taskDefaults).forEach(({ task, entryId }) => {
        const entry = entriesById.get(entryId);
        if (!entry) return;
        const endpoint = endpoints.find((item) => item.id === entry.providerEndpointId);
        if (!endpoint || endpoint.enabled === false) return;
        if (
            (task === 'vision.text' || task === 'prompt.polish' || task === 'prompt.batchPlan') &&
            !isPromptPolishProviderEndpoint(endpoint)
        ) {
            return;
        }
        const modelIds = requiredByEndpoint.get(entry.providerEndpointId) ?? new Set<string>();
        modelIds.add(entry.rawModelId);
        requiredByEndpoint.set(entry.providerEndpointId, modelIds);
    });
    if (requiredByEndpoint.size === 0) return endpoints;

    return endpoints.map((endpoint) => {
        const required = requiredByEndpoint.get(endpoint.id);
        if (!required || !Array.isArray(endpoint.modelIds) || endpoint.modelIds.length === 0) return endpoint;
        const nextModelIds = [...endpoint.modelIds];
        required.forEach((modelId) => {
            if (!nextModelIds.includes(modelId)) nextModelIds.push(modelId);
        });
        return nextModelIds.length === endpoint.modelIds.length ? endpoint : { ...endpoint, modelIds: nextModelIds };
    });
}

export function normalizeModelCatalogEntries(
    value: unknown,
    endpoints: readonly ProviderEndpoint[],
    taskDefaults?: unknown
): ModelCatalogEntry[] {
    const endpointsById = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const generated = new Map<string, ModelCatalogEntry>();

    endpoints.forEach((endpoint) => {
        createBuiltinImageEntriesForEndpoint(endpoint).forEach((entry) => generated.set(entry.id, entry));
    });

    if (Array.isArray(value)) {
        value.forEach((item) => {
            const entry = normalizeCatalogEntryRecord(item, endpointsById);
            if (!entry) return;
            const endpoint = endpointsById.get(entry.providerEndpointId);
            const inferred =
                entry.source === 'remote' &&
                entry.capabilities.tasks.length === 0 &&
                entry.capabilityConfidence !== 'high' &&
                endpoint
                    ? inferModelCatalogCapabilitiesForEndpoint(entry.rawModelId, endpoint)
                    : null;
            generated.set(entry.id, {
                ...generated.get(entry.id),
                ...entry,
                capabilities:
                    entry.capabilities.tasks.length > 0
                        ? entry.capabilities
                        : (inferred?.capabilities ?? entry.capabilities),
                capabilityConfidence:
                    entry.capabilities.tasks.length > 0
                        ? entry.capabilityConfidence
                        : (inferred?.confidence ?? entry.capabilityConfidence)
            });
        });
    }

    const entries = Array.from(generated.values());
    const explicitDefaultTasks = new Map<string, Set<ModelTaskCapability>>();
    collectExplicitTaskDefaultEntries(taskDefaults).forEach(({ task, entryId }) => {
        const tasks = explicitDefaultTasks.get(entryId) ?? new Set<ModelTaskCapability>();
        tasks.add(task);
        explicitDefaultTasks.set(entryId, tasks);
    });

    return entries.map((entry) => {
        const explicitTasks = explicitDefaultTasks.get(entry.id);
        if (!explicitTasks) return entry;
        const endpoint = endpointsById.get(entry.providerEndpointId);
        const missingTasks = Array.from(explicitTasks).filter((task) => {
            if (entry.capabilities.tasks.includes(task)) return false;
            if (!endpoint || endpoint.enabled === false) return false;
            return task === 'vision.text' || task === 'prompt.polish' || task === 'prompt.batchPlan'
                ? isPromptPolishProviderEndpoint(endpoint)
                : true;
        });
        if (missingTasks.length === 0) return entry;
        return {
            ...entry,
            capabilities: {
                ...entry.capabilities,
                tasks: [...entry.capabilities.tasks, ...missingTasks]
            },
            capabilityConfidence: entry.capabilityConfidence === 'high' ? 'high' : 'medium'
        };
    });
}

function isExplicitTaskDefaultEntryEligible(
    entry: ModelCatalogEntry,
    task: ModelTaskCapability,
    endpoints: readonly ProviderEndpoint[]
): boolean {
    if (!EXPLICIT_TASK_DEFAULT_MODEL_ID_TASKS.has(task)) return false;
    if (entry.enabled === false) return false;
    if (!entry.capabilities.tasks.includes(task)) return false;
    const endpoint = endpoints.find((item) => item.id === entry.providerEndpointId);
    if (!endpoint || endpoint.enabled === false) return false;
    if ((task === 'prompt.polish' || task === 'prompt.batchPlan') && !isPromptPolishProviderEndpoint(endpoint)) {
        return false;
    }
    if (Array.isArray(endpoint.modelIds) && endpoint.modelIds.length > 0) {
        return endpoint.modelIds.includes(entry.rawModelId);
    }
    return true;
}

function resolveExplicitTaskDefaultEntry(
    config: ModelCatalogConfig,
    task: ModelTaskCapability
): ModelCatalogEntry | null {
    const defaultId = config.taskDefaults?.[task];
    if (!defaultId) return null;
    const entry = (config.modelCatalog ?? []).find((item) => item.id === defaultId) ?? null;
    if (!entry) return null;
    return isExplicitTaskDefaultEntryEligible(entry, task, config.providerEndpoints ?? []) ? entry : null;
}

export function normalizeTaskDefaults(
    value: unknown,
    entries: readonly ModelCatalogEntry[],
    endpoints: readonly ProviderEndpoint[] = []
): ModelTaskDefaultsMap {
    const configForTask: ModelCatalogConfig = { providerEndpoints: [...endpoints], modelCatalog: [...entries] };
    const promptEndpointIds = new Set(
        endpoints
            .filter((endpoint) => endpoint.enabled !== false && isPromptPolishProviderEndpoint(endpoint))
            .map((endpoint) => endpoint.id)
    );
    const entriesForTask = (task: ModelTaskCapability) => {
        if (endpoints.length > 0) {
            const taskEntries = getModelCatalogEntriesForTask(configForTask, task);
            if (task === 'prompt.polish' || task === 'prompt.batchPlan') {
                return taskEntries.filter((entry) => promptEndpointIds.has(entry.providerEndpointId));
            }
            return taskEntries;
        }
        return entries.filter(
            (entry) =>
                entry.enabled !== false &&
                (entry.capabilities.tasks.includes(task) ||
                    ((task === 'prompt.polish' || task === 'prompt.batchPlan') &&
                        entry.capabilities.tasks.includes('text.generate')))
        );
    };

    const defaults: ModelTaskDefaultsMap = {};
    if (isRecord(value)) {
        Object.entries(value).forEach(([task, entryId]) => {
            if (!isModelTaskCapability(task) || typeof entryId !== 'string') return;
            const explicitEntry = entries.find((entry) => entry.id === entryId);
            if (explicitEntry && isExplicitTaskDefaultEntryEligible(explicitEntry, task, endpoints)) {
                defaults[task] = entryId;
                return;
            }
            if (!entriesForTask(task).some((entry) => entry.id === entryId)) return;
            defaults[task] = entryId;
        });
    }

    const imageEntries = entriesForTask('image.generate');
    const editEntries = entriesForTask('image.edit');
    const videoGenerateEntries = entriesForTask('video.generate');
    const videoImageToVideoEntries = entriesForTask('video.imageToVideo');

    const imageDefaultEntry =
        imageEntries.find((entry) => entry.rawModelId === DEFAULT_IMAGE_MODEL) || imageEntries[0];
    const editDefaultEntry =
        editEntries.find((entry) => entry.rawModelId === DEFAULT_IMAGE_MODEL) || editEntries[0];
    const videoGenerateDefaultEntry = videoGenerateEntries[0] || null;
    const videoImageToVideoDefaultEntry = videoImageToVideoEntries[0] || null;

    if (!defaults['image.generate'] && imageDefaultEntry) defaults['image.generate'] = imageDefaultEntry.id;
    if (!defaults['image.edit'] && editDefaultEntry) defaults['image.edit'] = editDefaultEntry.id;
    if (!defaults['video.generate'] && videoGenerateDefaultEntry) {
        defaults['video.generate'] = videoGenerateDefaultEntry.id;
    }
    if (!defaults['video.imageToVideo'] && videoImageToVideoDefaultEntry) {
        defaults['video.imageToVideo'] = videoImageToVideoDefaultEntry.id;
    }

    return defaults;
}

export function normalizeUnifiedProviderModelConfig(
    value?: ModelCatalogConfig
): Required<ModelCatalogConfig> {
    const providerEndpoints = normalizeProviderEndpoints(value?.providerEndpoints);
    const modelCatalog = normalizeModelCatalogEntries(value?.modelCatalog, providerEndpoints, value?.taskDefaults);
    const providerEndpointsWithExplicitDefaults = withExplicitDefaultModelIds(
        providerEndpoints,
        modelCatalog,
        value?.taskDefaults
    );
    const taskDefaults = normalizeTaskDefaults(
        value?.taskDefaults,
        modelCatalog,
        providerEndpointsWithExplicitDefaults
    );
    return {
        providerEndpoints: providerEndpointsWithExplicitDefaults,
        modelCatalog,
        taskDefaults
    };
}

export function getModelCatalogEntriesForTask(
    config: ModelCatalogConfig,
    task: ModelTaskCapability,
    options: { includeUnclassified?: boolean; providerEndpointId?: string } = {}
): ModelCatalogEntry[] {
    const endpoints = config.providerEndpoints ?? [];
    const endpointsById = new Map(
        endpoints.filter((endpoint) => endpoint.enabled !== false).map((endpoint) => [endpoint.id, endpoint])
    );
    return (config.modelCatalog ?? []).filter((entry) => {
        if (entry.enabled === false) return false;
        const endpoint = endpointsById.get(entry.providerEndpointId);
        if (!endpoint) return false;
        if (options.providerEndpointId && entry.providerEndpointId !== options.providerEndpointId) return false;
        const isImageTask = task === 'image.generate' || task === 'image.edit' || task === 'image.maskEdit';
        const isUnrestrictedImageEndpoint = isImageTask && getImageProviderForEndpoint(endpoint) !== null;
        if (!isUnrestrictedImageEndpoint && Array.isArray(endpoint.modelIds) && endpoint.modelIds.length === 0) {
            return false;
        }
        if (endpoint.modelIds && endpoint.modelIds.length > 0 && !endpoint.modelIds.includes(entry.rawModelId)) {
            return false;
        }
        if (entry.capabilities.tasks.includes(task)) return true;
        return options.includeUnclassified === true && entry.capabilityConfidence === 'low';
    });
}

export function getPromptPolishModelCatalogEntriesForTask(
    config: ModelCatalogConfig,
    task: PromptPolishCatalogSelectionTask = 'prompt.polish'
): ModelCatalogEntry[] {
    const endpoints = config.providerEndpoints ?? [];
    const promptEndpointIds = new Set(
        endpoints
            .filter((endpoint) => endpoint.enabled !== false && isPromptPolishProviderEndpoint(endpoint))
            .map((endpoint) => endpoint.id)
    );
    return getModelCatalogEntriesForTask(config, task).filter((entry) =>
        promptEndpointIds.has(entry.providerEndpointId)
    );
}

export function findModelCatalogEntry(
    config: ModelCatalogConfig,
    selector: { catalogEntryId?: string; providerEndpointId?: string; rawModelId?: string }
): ModelCatalogEntry | null {
    const entries = config.modelCatalog ?? [];
    if (selector.catalogEntryId) {
        const entry = entries.find((item) => item.id === selector.catalogEntryId);
        if (entry) return entry;
    }
    if (selector.providerEndpointId && selector.rawModelId) {
        const id = getCatalogEntryId(selector.providerEndpointId, selector.rawModelId);
        const entry = entries.find((item) => item.id === id);
        if (entry) return entry;
    }
    if (selector.rawModelId) {
        return entries.find((item) => item.rawModelId === selector.rawModelId) ?? null;
    }
    return null;
}

export function resolveDefaultModelCatalogEntry(
    config: ModelCatalogConfig,
    task: ModelTaskCapability
): ModelCatalogEntry | null {
    const defaultId = config.taskDefaults?.[task];
    if (task === 'prompt.polish' || task === 'prompt.batchPlan') {
        if (!defaultId) return null;
        return (
            resolveExplicitTaskDefaultEntry(config, task) ??
            getPromptPolishModelCatalogEntriesForTask(config, task).find((entry) => entry.id === defaultId) ??
            null
        );
    }
    if (task === 'vision.text') {
        if (!defaultId) return null;
        const explicitEntry = resolveExplicitTaskDefaultEntry(config, task);
        if (explicitEntry) return explicitEntry;
        return getModelCatalogEntriesForTask(config, task).find((entry) => entry.id === defaultId) ?? null;
    }
    const taskEntries = getModelCatalogEntriesForTask(config, task);
    const defaultEntry = defaultId ? (taskEntries.find((entry) => entry.id === defaultId) ?? null) : null;
    if (defaultEntry && defaultEntry.enabled !== false && defaultEntry.capabilities.tasks.includes(task)) {
        return defaultEntry;
    }
    return taskEntries[0] ?? null;
}

export function upsertDiscoveredModelCatalogEntries(
    currentEntries: readonly ModelCatalogEntry[],
    endpoint: ProviderEndpoint,
    discoveredModels: ReadonlyArray<{
        id: string;
        label?: string;
        displayLabel?: string;
        upstreamVendor?: string;
        remoteMetadata?: Record<string, unknown>;
    }>,
    updatedAt: number = Date.now()
): ModelCatalogEntry[] {
    const entriesById = new Map(currentEntries.map((entry) => [entry.id, entry]));
    discoveredModels.forEach((model) => {
        const rawModelId = model.id.trim();
        if (!rawModelId) return;
        const id = getCatalogEntryId(endpoint.id, rawModelId);
        const existing = entriesById.get(id);
        const inferred = inferModelCatalogCapabilitiesForEndpoint(rawModelId, endpoint);
        entriesById.set(id, {
            ...(existing ??
                makeCatalogEntry({
                    endpoint,
                    rawModelId,
                    label: model.label || model.displayLabel || rawModelId,
                    source: 'remote',
                    capabilities: inferred.capabilities,
                    capabilityConfidence: inferred.confidence
                })),
            source: existing?.source ?? 'remote',
            label: existing?.label || model.label || model.displayLabel || rawModelId,
            ...(model.displayLabel ? { displayLabel: model.displayLabel } : {}),
            ...(model.upstreamVendor ? { upstreamVendor: model.upstreamVendor } : {}),
            ...(model.remoteMetadata ? { remoteMetadata: model.remoteMetadata } : {}),
            provider: endpoint.provider,
            protocol: endpoint.protocol,
            capabilities:
                existing && (existing.capabilities.tasks.length > 0 || existing.capabilityConfidence === 'high')
                    ? existing.capabilities
                    : inferred.capabilities,
            capabilityConfidence:
                existing && (existing.capabilities.tasks.length > 0 || existing.capabilityConfidence === 'high')
                    ? existing.capabilityConfidence
                    : inferred.confidence,
            updatedAt
        });
    });
    return Array.from(entriesById.values());
}

export function resolvePromptPolishCatalogSelection(
    config: ModelCatalogConfig & { promptPolish?: PromptPolishThinkingFallback },
    task: PromptPolishCatalogSelectionTask = 'prompt.polish'
): PromptPolishCatalogSelection {
    const defaultId = config.taskDefaults?.[task];
    const entry = defaultId
        ? (resolveExplicitTaskDefaultEntry(config, task) ??
          getPromptPolishModelCatalogEntriesForTask(config, task).find((item) => item.id === defaultId) ??
          null)
        : null;
    const endpoint = entry
        ? ((config.providerEndpoints ?? []).find((item) => item.id === entry.providerEndpointId) ?? null)
        : null;

    return {
        endpoint,
        catalogEntry: entry,
        apiKey: endpoint?.apiKey || '',
        apiBaseUrl: endpoint?.apiBaseUrl || '',
        modelId: entry?.rawModelId || '',
        thinkingEnabled:
            entry?.defaults?.promptPolish?.thinkingEnabled ??
            config.promptPolish?.thinkingEnabled ??
            DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
        thinkingEffort:
            entry?.defaults?.promptPolish?.thinkingEffort ||
            config.promptPolish?.thinkingEffort?.trim() ||
            DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
        thinkingEffortFormat:
            entry?.defaults?.promptPolish?.thinkingEffortFormat ||
            config.promptPolish?.thinkingEffortFormat ||
            DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT
    };
}

export function resolveVisionTextCatalogSelection(
    config: ModelCatalogConfig,
    options: { providerEndpointId?: string } = {}
): VisionTextCatalogSelection {
    const defaultEntry = resolveDefaultModelCatalogEntry(config, 'vision.text');
    const preferredEndpoint = options.providerEndpointId
        ? ((config.providerEndpoints ?? []).find((item) => item.id === options.providerEndpointId) ?? null)
        : null;
    const catalogEntry =
        preferredEndpoint && defaultEntry?.providerEndpointId !== preferredEndpoint.id ? null : defaultEntry;
    const endpoint =
        (catalogEntry
            ? ((config.providerEndpoints ?? []).find((item) => item.id === catalogEntry.providerEndpointId) ?? null)
            : null) || preferredEndpoint;

    const providerKind: VisionTextProviderKind = endpoint
        ? getVisionTextProviderKindForEndpoint(endpoint)
        : 'openai-compatible';
    const apiCompatibility: VisionTextApiCompatibility =
        catalogEntry?.defaults?.visionText?.apiCompatibility ||
        (endpoint ? getVisionTextApiCompatibilityForEndpoint(endpoint) : DEFAULT_VISION_TEXT_API_COMPATIBILITY);

    if (endpoint && catalogEntry) {
        return {
            endpoint,
            catalogEntry,
            providerKind,
            apiKey: endpoint.apiKey,
            apiBaseUrl: endpoint.apiBaseUrl,
            modelId: catalogEntry.rawModelId,
            apiCompatibility
        };
    }

    return {
        endpoint,
        catalogEntry: null,
        providerKind,
        apiKey: endpoint?.apiKey || '',
        apiBaseUrl: endpoint?.apiBaseUrl || '',
        modelId: '',
        apiCompatibility
    };
}

export function getEndpointImageModels(
    endpoint: ProviderEndpoint,
    modelCatalog: readonly ModelCatalogEntry[] = []
): ImageModelDefinition[] {
    const imageProvider = getImageProviderForEndpoint(endpoint);
    if (!imageProvider) return [];

    const customModels = extractCustomImageModelsFromCatalog([endpoint], modelCatalog);
    if (endpoint.modelIds && endpoint.modelIds.length > 0) {
        return endpoint.modelIds
            .map((modelId) => getImageModel(modelId, customModels))
            .filter((model) => model.provider === imageProvider || model.instanceId === endpoint.id);
    }

    const catalogImageEntries = modelCatalog.filter(
        (entry) =>
            entry.enabled !== false &&
            entry.providerEndpointId === endpoint.id &&
            entry.capabilities.tasks.includes('image.generate')
    );
    if (catalogImageEntries.length > 0) {
        const seen = new Set<string>();
        const definitions: ImageModelDefinition[] = [];
        catalogImageEntries.forEach((entry) => {
            if (seen.has(entry.rawModelId)) return;
            seen.add(entry.rawModelId);
            definitions.push(getImageModel(entry.rawModelId, customModels));
        });
        return definitions;
    }

    return getAllImageModels(customModels).filter((model) => {
        if (model.provider !== imageProvider) return false;
        if (!model.custom || !model.instanceId) return true;
        return model.instanceId === endpoint.id;
    });
}

export function extractCustomImageModelsFromCatalog(
    endpoints: readonly ProviderEndpoint[],
    modelCatalog: readonly ModelCatalogEntry[]
): StoredCustomImageModel[] {
    const endpointsById = new Map(endpoints.map((endpoint) => [endpoint.id, endpoint]));
    const customModels: StoredCustomImageModel[] = [];
    const seen = new Set<string>();

    modelCatalog.forEach((entry) => {
        if (entry.enabled === false) return;
        if (!entry.capabilities.tasks.includes('image.generate')) return;
        const endpoint = endpointsById.get(entry.providerEndpointId);
        if (!endpoint) return;
        const imageProvider = getImageProviderForEndpoint(endpoint);
        if (!imageProvider) return;
        if (entry.source === 'builtin') return;
        const dedupeKey = `${entry.providerEndpointId}::${entry.rawModelId}`;
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);
        const features = entry.capabilities.features;
        customModels.push({
            id: entry.rawModelId,
            provider: imageProvider,
            instanceId: endpoint.id,
            label: entry.displayLabel || entry.label,
            ...(entry.defaults?.image?.defaultSize ? { defaultSize: entry.defaults.image.defaultSize } : {}),
            ...(entry.defaults?.image?.sizePresets ? { sizePresets: entry.defaults.image.sizePresets } : {}),
            capabilities: {
                supportsStreaming: features?.streaming === true,
                supportsEditing: entry.capabilities.tasks.includes('image.edit'),
                supportsMask: features?.imageMask === true || entry.capabilities.tasks.includes('image.maskEdit'),
                supportsCustomSize: features?.customImageSize === true,
                supportsQuality: features?.quality !== undefined ? features.quality : imageProvider === 'openai',
                supportsOutputFormat: features?.outputFormat !== false,
                supportsBackground: features?.background === true,
                supportsModeration: features?.moderation === true,
                supportsCompression: features?.outputCompression === true
            }
        });
    });

    return customModels;
}

export function getCatalogEntryLabel(entry: ModelCatalogEntry, endpoint?: ProviderEndpoint): string {
    const label = entry.displayLabel || entry.label || entry.rawModelId;
    const source = entry.source === 'remote' ? '发现' : entry.source === 'custom' ? '自定义' : '预置';
    return endpoint ? `${endpoint.name} / ${label} · ${source}` : `${label} · ${source}`;
}
