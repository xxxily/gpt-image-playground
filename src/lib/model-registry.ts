import {
    getDefaultModelId,
    getGeminiSizeOptionsForModel,
    getModelSpecsByTask,
    inferDiscoveredModelCapabilities,
    resolveModelSpec,
    type ModelSpec
} from '@/lib/models';
import { isProviderOptions, type ProviderOptions } from '@/lib/provider-options';

export type ImageProviderId = 'openai' | 'google' | 'sensenova' | 'seedream';
export const IMAGE_PROVIDER_ORDER: readonly ImageProviderId[] = ['openai', 'google', 'seedream', 'sensenova'];

export type OpenAIImageModel = 'gpt-image-2.6-sunburst' | 'gpt-image-2.6-flare' | 'gpt-image-2.5-sunburst';
export type GeminiImageModel = 'gemini-nano-banana-3' | 'gemini-3.1-flash-image-preview' | 'gemini-3-pro-image';
export type SenseNovaImageModel = 'sensenova-u1-fast';
export type SeedreamImageModel =
    | 'doubao-seedream-5-5-261028'
    | 'doubao-seedream-5-0-260128'
    | 'doubao-seedream-5.0-lite';
export type KnownImageModelId = OpenAIImageModel | GeminiImageModel | SenseNovaImageModel | SeedreamImageModel;
export type ImageModelId = KnownImageModelId | (string & {});

export type CustomImageModelCapabilities = {
    supportsStreaming?: boolean;
    supportsEditing?: boolean;
    supportsMask?: boolean;
    supportsCustomSize?: boolean;
    supportsQuality?: boolean;
    supportsOutputFormat?: boolean;
    supportsBackground?: boolean;
    supportsModeration?: boolean;
    supportsCompression?: boolean;
};

export type ImageModelSizePresets = {
    square?: string;
    landscape?: string;
    portrait?: string;
};

export type StoredCustomImageModel = {
    id: string;
    provider: ImageProviderId;
    instanceId?: string;
    label?: string;
    capabilities?: CustomImageModelCapabilities;
    sizePresets?: ImageModelSizePresets;
    defaultSize?: string;
    providerOptions?: ProviderOptions;
};

export type ImageModelDefinition = {
    id: string;
    label: string;
    provider: ImageProviderId;
    providerLabel: string;
    instanceId?: string;
    supportsStreaming: boolean;
    supportsEditing: boolean;
    supportsMask: boolean;
    supportsCustomSize: boolean;
    supportsQuality: boolean;
    supportsOutputFormat: boolean;
    supportsBackground: boolean;
    supportsModeration: boolean;
    supportsCompression: boolean;
    sizePresets?: ImageModelSizePresets;
    defaultSize?: string;
    providerOptions?: ProviderOptions;
    custom?: boolean;
};

export type ImageModelProviderGroup = {
    provider: ImageProviderId;
    providerLabel: string;
    models: readonly ImageModelDefinition[];
};

export const DEFAULT_IMAGE_MODEL: ImageModelId = getDefaultModelId('image.generate') ?? 'gpt-image-2.6-sunburst';
export const GEMINI_NANO_BANANA_3_MODEL: GeminiImageModel =
    (getDefaultModelId('image.generate', 'google') as GeminiImageModel | null) ?? 'gemini-nano-banana-3';
export const GEMINI_NANO_BANANA_2_MODEL: GeminiImageModel = 'gemini-3.1-flash-image-preview';
export const GEMINI_NANO_BANANA_PRO_MODEL: GeminiImageModel = 'gemini-3-pro-image';
export const SENSENOVA_U1_FAST_MODEL: SenseNovaImageModel =
    (getDefaultModelId('image.generate', 'sensenova') as SenseNovaImageModel | null) ?? 'sensenova-u1-fast';
export const SEEDREAM_5_5_MODEL: SeedreamImageModel =
    (getDefaultModelId('image.generate', 'volcengine') as SeedreamImageModel | null) ?? 'doubao-seedream-5-5-261028';
export const SEEDREAM_5_MODEL: SeedreamImageModel = 'doubao-seedream-5-0-260128';
export const SEEDREAM_5_LITE_MODEL: SeedreamImageModel = 'doubao-seedream-5.0-lite';

function mapSpecVendorToImageProvider(vendor: ModelSpec['vendor']): ImageProviderId | null {
    switch (vendor) {
        case 'openai':
            return 'openai';
        case 'google':
            return 'google';
        case 'volcengine':
            return 'seedream';
        case 'sensenova':
            return 'sensenova';
        default:
            return null;
    }
}

function getModelProviderShortLabel(provider: ImageProviderId): string {
    if (provider === 'google') return 'Google';
    if (provider === 'sensenova') return 'SenseNova';
    if (provider === 'seedream') return 'Seedream';
    return 'OpenAI';
}

function deriveSizePresetsFromSpec(spec: ModelSpec, provider: ImageProviderId): ImageModelSizePresets | undefined {
    const sizePolicy = spec.image?.sizePolicy;
    if (!sizePolicy) return undefined;

    if (provider === 'google' && sizePolicy.kind === 'aspect-and-tier') {
        const tier = sizePolicy.defaultTier;
        const options = getGeminiSizeOptionsForModel(spec.id).filter((opt) => opt.tier === tier);
        const byRatio = new Map(options.map((opt) => [opt.ratio, opt.value]));
        const square = byRatio.get('1:1');
        const landscape = byRatio.get('3:2');
        const portrait = byRatio.get('2:3');
        if (square || landscape || portrait) {
            return {
                ...(square ? { square } : {}),
                ...(landscape ? { landscape } : {}),
                ...(portrait ? { portrait } : {})
            };
        }
        return undefined;
    }

    if (provider === 'sensenova' && sizePolicy.kind === 'enumerated') {
        const byRatio = new Map(sizePolicy.options.map((opt) => [opt.ratio, opt.value]));
        return {
            square: byRatio.get('1:1') ?? '2048x2048',
            landscape: byRatio.get('16:9') ?? sizePolicy.defaultSize,
            portrait: byRatio.get('9:16') ?? '1536x2752'
        };
    }

    if (provider === 'seedream') {
        return {
            square: '2048x2048',
            landscape: '2560x1440',
            portrait: '1440x2560'
        };
    }

    return undefined;
}

function deriveDefaultSizeFromSpec(spec: ModelSpec, provider: ImageProviderId): string | undefined {
    const sizePolicy = spec.image?.sizePolicy;
    if (!sizePolicy) return undefined;
    if (provider === 'openai' && sizePolicy.defaultSize === 'auto') return undefined;
    if (provider === 'google') return undefined;
    return sizePolicy.defaultSize;
}

function deriveDefaultProviderOptionsFromSpec(spec: ModelSpec, provider: ImageProviderId): ProviderOptions | undefined {
    if (provider === 'seedream') {
        return {
            response_format: spec.image?.providerExtensions?.seedreamResponseFormats?.[0] ?? 'url',
            watermark: false
        };
    }
    return undefined;
}

function modelSpecToImageModelDefinition(spec: ModelSpec, idOverride?: string): ImageModelDefinition | null {
    if (!spec.image) return null;
    const provider = mapSpecVendorToImageProvider(spec.vendor);
    if (!provider) return null;

    const image = spec.image;
    const sizePolicy = image.sizePolicy;
    const supportsCustomSize =
        sizePolicy.kind === 'custom-bounds' ||
        sizePolicy.kind === 'enumerated' ||
        (sizePolicy.kind === 'aspect-and-tier' && Boolean(sizePolicy.allowCustomPixels));
    const supportsOutputFormat = provider !== 'google' && image.uiOutputFormats.length > 1;
    const sizePresets = deriveSizePresetsFromSpec(spec, provider);
    const defaultSize = deriveDefaultSizeFromSpec(spec, provider);
    const providerOptions = deriveDefaultProviderOptionsFromSpec(spec, provider);

    return {
        id: idOverride ?? spec.id,
        label: spec.label,
        provider,
        providerLabel: getModelProviderShortLabel(provider),
        supportsStreaming: image.streaming,
        supportsEditing: image.editing,
        supportsMask: image.maskMode !== 'none',
        supportsCustomSize,
        supportsQuality: Boolean(image.qualityOptions && image.qualityOptions.length > 0),
        supportsOutputFormat,
        supportsBackground: image.supportsBackground,
        supportsModeration: image.moderation,
        supportsCompression: image.compression,
        ...(sizePresets ? { sizePresets } : {}),
        ...(defaultSize ? { defaultSize } : {}),
        ...(providerOptions ? { providerOptions } : {})
    };
}

export const IMAGE_MODELS: readonly ImageModelDefinition[] = getModelSpecsByTask('image.generate')
    .map((spec) => modelSpecToImageModelDefinition(spec))
    .filter((item): item is ImageModelDefinition => item !== null);

export const IMAGE_MODEL_IDS = IMAGE_MODELS.map((model) => model.id);

export function isImageModelId(value: unknown): value is ImageModelId {
    return typeof value === 'string' && value.trim().length > 0;
}

export function isImageProviderId(value: unknown): value is ImageProviderId {
    return value === 'openai' || value === 'google' || value === 'sensenova' || value === 'seedream';
}

export function getProviderLabel(provider: ImageProviderId): string {
    if (provider === 'google') return 'Google Gemini';
    if (provider === 'sensenova') return 'SenseNova';
    if (provider === 'seedream') return 'Seedream';
    return 'OpenAI Compatible';
}

function inferProviderFromModelId(model: string): ImageProviderId {
    const spec = resolveModelSpec(model);
    if (spec) {
        const mapped = mapSpecVendorToImageProvider(spec.vendor);
        if (mapped) return mapped;
    }
    const normalized = model.toLowerCase();
    if (normalized.startsWith('gemini-') || normalized.includes('nano-banana')) return 'google';
    if (normalized.startsWith('sensenova-')) return 'sensenova';
    if (
        normalized.startsWith('doubao-seedream-') ||
        normalized.startsWith('doubao-seededit-') ||
        normalized.startsWith('dola-seedream-')
    ) {
        return 'seedream';
    }
    return 'openai';
}

function normalizeProvider(value: unknown): ImageProviderId {
    if (value === 'google' || value === 'sensenova' || value === 'seedream') return value;
    return 'openai';
}

function optionalBoolean(value: unknown): boolean | undefined {
    return typeof value === 'boolean' ? value : undefined;
}

function normalizeCapabilities(value: unknown): CustomImageModelCapabilities | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;

    const record = value as Record<string, unknown>;
    const capabilities: CustomImageModelCapabilities = {};
    const supportsStreaming = optionalBoolean(record.supportsStreaming);
    const supportsEditing = optionalBoolean(record.supportsEditing);
    const supportsMask = optionalBoolean(record.supportsMask);
    const supportsCustomSize = optionalBoolean(record.supportsCustomSize);
    const supportsQuality = optionalBoolean(record.supportsQuality);
    const supportsOutputFormat = optionalBoolean(record.supportsOutputFormat);
    const supportsBackground = optionalBoolean(record.supportsBackground);
    const supportsModeration = optionalBoolean(record.supportsModeration);
    const supportsCompression = optionalBoolean(record.supportsCompression);

    if (supportsStreaming !== undefined) capabilities.supportsStreaming = supportsStreaming;
    if (supportsEditing !== undefined) capabilities.supportsEditing = supportsEditing;
    if (supportsMask !== undefined) capabilities.supportsMask = supportsMask;
    if (supportsCustomSize !== undefined) capabilities.supportsCustomSize = supportsCustomSize;
    if (supportsQuality !== undefined) capabilities.supportsQuality = supportsQuality;
    if (supportsOutputFormat !== undefined) capabilities.supportsOutputFormat = supportsOutputFormat;
    if (supportsBackground !== undefined) capabilities.supportsBackground = supportsBackground;
    if (supportsModeration !== undefined) capabilities.supportsModeration = supportsModeration;
    if (supportsCompression !== undefined) capabilities.supportsCompression = supportsCompression;

    return Object.values(capabilities).some((item) => item !== undefined) ? capabilities : undefined;
}

function normalizeSizePresets(value: unknown): ImageModelSizePresets | undefined {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;

    const record = value as Record<string, unknown>;
    const presets: ImageModelSizePresets = {};
    if (typeof record.square === 'string' && record.square.trim()) presets.square = record.square.trim();
    if (typeof record.landscape === 'string' && record.landscape.trim()) presets.landscape = record.landscape.trim();
    if (typeof record.portrait === 'string' && record.portrait.trim()) presets.portrait = record.portrait.trim();

    return Object.keys(presets).length > 0 ? presets : undefined;
}

export function normalizeCustomImageModels(value: unknown): StoredCustomImageModel[] {
    if (!Array.isArray(value)) return [];

    const seen = new Set<string>();
    const result: StoredCustomImageModel[] = [];

    value.forEach((item) => {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) return;

        const record = item as Record<string, unknown>;
        const id = typeof record.id === 'string' ? record.id.trim() : '';
        if (!id || seen.has(id) || IMAGE_MODEL_IDS.includes(id as KnownImageModelId)) return;

        const provider = normalizeProvider(record.provider);
        const instanceId =
            typeof record.instanceId === 'string' && record.instanceId.trim() ? record.instanceId.trim() : undefined;
        const label = typeof record.label === 'string' && record.label.trim() ? record.label.trim() : undefined;
        const capabilities = normalizeCapabilities(record.capabilities);
        const sizePresets = normalizeSizePresets(record.sizePresets);
        const defaultSize =
            typeof record.defaultSize === 'string' && record.defaultSize.trim() ? record.defaultSize.trim() : undefined;
        const providerOptions = isProviderOptions(record.providerOptions) ? record.providerOptions : undefined;
        seen.add(id);
        result.push({
            id,
            provider,
            ...(instanceId && { instanceId }),
            ...(label && { label }),
            ...(capabilities && { capabilities }),
            ...(sizePresets && { sizePresets }),
            ...(defaultSize && { defaultSize }),
            ...(providerOptions && { providerOptions })
        });
    });

    return result;
}

export function createCustomImageModelDefinition(customModel: StoredCustomImageModel): ImageModelDefinition {
    const provider = customModel.provider;
    const openAICompatible = provider === 'openai' || provider === 'sensenova' || provider === 'seedream';
    const capabilities = customModel.capabilities ?? {};

    return {
        id: customModel.id,
        label: customModel.label || customModel.id,
        provider,
        providerLabel: getProviderLabel(provider),
        ...(customModel.instanceId && { instanceId: customModel.instanceId }),
        supportsStreaming: capabilities.supportsStreaming ?? false,
        supportsEditing: capabilities.supportsEditing ?? openAICompatible,
        supportsMask: capabilities.supportsMask ?? provider === 'openai',
        supportsCustomSize: capabilities.supportsCustomSize ?? false,
        supportsQuality: capabilities.supportsQuality ?? provider === 'openai',
        supportsOutputFormat: capabilities.supportsOutputFormat ?? provider === 'openai',
        supportsBackground: capabilities.supportsBackground ?? provider === 'openai',
        supportsModeration: capabilities.supportsModeration ?? provider === 'openai',
        supportsCompression: capabilities.supportsCompression ?? provider === 'openai',
        sizePresets: customModel.sizePresets,
        defaultSize: customModel.defaultSize,
        providerOptions: customModel.providerOptions,
        custom: true
    };
}

export function getAllImageModels(
    customModels: readonly StoredCustomImageModel[] = []
): readonly ImageModelDefinition[] {
    const knownIds = new Set(IMAGE_MODEL_IDS);
    const normalizedCustomModels = normalizeCustomImageModels(customModels)
        .filter((model) => !knownIds.has(model.id as KnownImageModelId))
        .map(createCustomImageModelDefinition);

    return [...IMAGE_MODELS, ...normalizedCustomModels];
}

export function getImageModelProviderGroups(
    customModels: readonly StoredCustomImageModel[] = []
): readonly ImageModelProviderGroup[] {
    const groups = new Map<ImageProviderId, ImageModelDefinition[]>();

    getAllImageModels(customModels).forEach((model) => {
        const providerModels = groups.get(model.provider) ?? [];
        providerModels.push(model);
        groups.set(model.provider, providerModels);
    });

    return IMAGE_PROVIDER_ORDER.map((provider) => {
        const models = groups.get(provider) ?? [];
        return {
            provider,
            providerLabel: getProviderLabel(provider),
            models
        };
    }).filter((group) => group.models.length > 0);
}

export function getFirstImageModelForProvider(
    provider: ImageProviderId,
    customModels: readonly StoredCustomImageModel[] = []
): ImageModelDefinition | null {
    return getAllImageModels(customModels).find((model) => model.provider === provider) ?? null;
}

export function getImageModel(
    model: ImageModelId,
    customModels: readonly StoredCustomImageModel[] = []
): ImageModelDefinition {
    const trimmed = String(model).trim();
    const builtin = IMAGE_MODELS.find((item) => item.id === trimmed);
    if (builtin) return builtin;

    const custom = normalizeCustomImageModels(customModels).find((item) => item.id === trimmed);
    if (custom) return createCustomImageModelDefinition(custom);

    const spec = resolveModelSpec(trimmed);
    if (spec) {
        const fromAlias = modelSpecToImageModelDefinition(spec, trimmed || spec.id);
        if (fromAlias) return fromAlias;
    }

    const id = trimmed || DEFAULT_IMAGE_MODEL;
    const inferred = inferDiscoveredModelCapabilities(id);
    const inferredCapabilities: CustomImageModelCapabilities | undefined =
        inferred.matchedRuleId && inferred.tasks.includes('image.generate')
            ? {
                  ...(inferred.features?.streaming !== undefined
                      ? { supportsStreaming: inferred.features.streaming }
                      : {}),
                  supportsEditing: inferred.tasks.includes('image.edit'),
                  ...(inferred.features?.imageMask !== undefined
                      ? { supportsMask: inferred.features.imageMask }
                      : {}),
                  ...(inferred.features?.customImageSize !== undefined
                      ? { supportsCustomSize: inferred.features.customImageSize }
                      : {}),
                  ...(inferred.features?.outputFormat !== undefined
                      ? { supportsOutputFormat: inferred.features.outputFormat }
                      : {}),
                  ...(inferred.features?.background !== undefined
                      ? { supportsBackground: inferred.features.background }
                      : {}),
                  ...(inferred.features?.moderation !== undefined
                      ? { supportsModeration: inferred.features.moderation }
                      : {}),
                  ...(inferred.features?.outputCompression !== undefined
                      ? { supportsCompression: inferred.features.outputCompression }
                      : {})
              }
            : undefined;
    return createCustomImageModelDefinition({
        id,
        provider: inferProviderFromModelId(id),
        ...(inferredCapabilities ? { capabilities: inferredCapabilities } : {})
    });
}

export function getModelProvider(
    model: ImageModelId,
    customModels: readonly StoredCustomImageModel[] = []
): ImageProviderId {
    return getImageModel(model, customModels).provider;
}

export function isOpenAIImageModel(
    value: unknown,
    customModels: readonly StoredCustomImageModel[] = []
): value is ImageModelId {
    return isImageModelId(value) && getImageModel(value, customModels).provider === 'openai';
}
