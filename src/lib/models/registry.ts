import rawModelSpecsJson from '../../../shared/model-specs.json';
import {
    modelSpecsDocumentSchema,
    type DiscoveryModelFeatures,
    type DiscoveryRule,
    type GeminiImageSizeTier,
    type GeminiResolvedImageConfig,
    type ImageReferenceLimits,
    type ImageTokenUsageInput,
    type InferredModelCapabilities,
    type ModelEstimatedCost,
    type ModelPricing,
    type ModelProtocolId,
    type ModelSpec,
    type ModelSpecsDocument,
    type ModelSpecTaskCapability,
    type ModelVendorId
} from './types';

const MODEL_SPECS_DOCUMENT: ModelSpecsDocument = modelSpecsDocumentSchema.parse(rawModelSpecsJson);

const MODEL_LOOKUP_BY_KEY = new Map<string, ModelSpec>();
for (const model of MODEL_SPECS_DOCUMENT.models) {
    MODEL_LOOKUP_BY_KEY.set(model.id.toLowerCase(), model);
    for (const alias of model.aliases) {
        MODEL_LOOKUP_BY_KEY.set(alias.toLowerCase(), model);
    }
}

const GEMINI_SIZE_MAP = new Map<string, GeminiResolvedImageConfig>();
for (const row of MODEL_SPECS_DOCUMENT.geminiSizeMappings.rows) {
    for (const [tier, size] of Object.entries(row.sizes)) {
        if (!size) continue;
        GEMINI_SIZE_MAP.set(size.toLowerCase(), {
            aspectRatio: row.aspectRatio,
            imageSize: tier as GeminiImageSizeTier
        });
    }
}
for (const legacy of MODEL_SPECS_DOCUMENT.geminiSizeMappings.legacyMappings) {
    const key = legacy.size.toLowerCase();
    if (!GEMINI_SIZE_MAP.has(key)) {
        GEMINI_SIZE_MAP.set(key, {
            aspectRatio: legacy.aspectRatio,
            imageSize: legacy.imageSize
        });
    }
}

const COMPILED_DISCOVERY_RULES: ReadonlyArray<{
    rule: DiscoveryRule;
    regexes?: readonly RegExp[];
}> = MODEL_SPECS_DOCUMENT.discoveryRules.map((rule) => ({
    rule,
    ...(rule.matchType === 'regex'
        ? { regexes: rule.patterns.map((pattern) => new RegExp(pattern, 'iu')) }
        : {})
}));

const VENDOR_ALIAS_MAP: Record<string, ModelVendorId> = {
    openai: 'openai',
    'openai-compatible': 'openai',
    google: 'google',
    'google-gemini': 'google',
    gemini: 'google',
    volcengine: 'volcengine',
    'volcengine-ark': 'volcengine',
    seedream: 'volcengine',
    bytedance: 'volcengine',
    byteplus: 'volcengine',
    sensenova: 'sensenova',
    anthropic: 'anthropic',
    'anthropic-compatible': 'anthropic',
    aliyun: 'aliyun',
    'aliyun-dashscope': 'aliyun',
    dashscope: 'aliyun',
    alibaba: 'aliyun',
    xai: 'xai'
};

function stripVendorNamespace(rawModelId: string): string {
    const trimmed = rawModelId.trim();
    const slashIndex = trimmed.lastIndexOf('/');
    if (slashIndex <= 0 || slashIndex === trimmed.length - 1) {
        return trimmed;
    }
    return trimmed.slice(slashIndex + 1).trim();
}

export function normalizeModelVendorId(value: string | null | undefined): ModelVendorId | null {
    if (!value) return null;
    const normalized = value.trim().toLowerCase();
    return VENDOR_ALIAS_MAP[normalized] ?? null;
}

export function getModelSpecsDocument(): ModelSpecsDocument {
    return MODEL_SPECS_DOCUMENT;
}

export function getAllModelSpecs(): readonly ModelSpec[] {
    return MODEL_SPECS_DOCUMENT.models;
}

export function resolveModelSpec(modelId: string | null | undefined): ModelSpec | null {
    if (!modelId) return null;
    const trimmed = modelId.trim();
    if (!trimmed) return null;

    const exact = MODEL_LOOKUP_BY_KEY.get(trimmed.toLowerCase());
    if (exact) return exact;

    const stripped = stripVendorNamespace(trimmed);
    if (stripped !== trimmed) {
        return MODEL_LOOKUP_BY_KEY.get(stripped.toLowerCase()) ?? null;
    }

    return null;
}

export function getModelSpecsByTask(
    task: ModelSpecTaskCapability,
    options: { vendor?: ModelVendorId | string; protocol?: ModelProtocolId } = {}
): readonly ModelSpec[] {
    const vendorFilter = options.vendor ? normalizeModelVendorId(options.vendor) : null;
    return MODEL_SPECS_DOCUMENT.models.filter((model) => {
        if (!model.tasks.includes(task)) return false;
        if (vendorFilter && model.vendor !== vendorFilter) return false;
        if (options.protocol && model.nativeProtocol !== options.protocol) return false;
        return true;
    });
}

export function getModelSpecsByVendor(vendor: ModelVendorId | string): readonly ModelSpec[] {
    const normalized = normalizeModelVendorId(vendor);
    if (!normalized) return [];
    return MODEL_SPECS_DOCUMENT.models.filter((model) => model.vendor === normalized);
}

export function getDefaultModelId(
    task: ModelSpecTaskCapability,
    vendor?: ModelVendorId | string
): string | null {
    if (vendor) {
        const normalizedVendor = normalizeModelVendorId(vendor);
        if (normalizedVendor) {
            const vendorDefaults = MODEL_SPECS_DOCUMENT.providerDefaults[normalizedVendor];
            const candidate = vendorDefaults?.[task];
            if (candidate) return candidate;
        }
        return null;
    }
    return MODEL_SPECS_DOCUMENT.defaults[task] ?? null;
}

export function getDefaultModelSpec(
    task: ModelSpecTaskCapability,
    vendor?: ModelVendorId | string
): ModelSpec | null {
    const modelId = getDefaultModelId(task, vendor);
    return modelId ? resolveModelSpec(modelId) : null;
}

export function getEffectiveImageReferenceLimits(
    modelId: string,
    outputCount = 1
): (ImageReferenceLimits & { effectiveMaxCount: number }) | null {
    const spec = resolveModelSpec(modelId);
    if (!spec?.image) return null;

    const limits = spec.image.referenceLimits;
    const safeOutputCount = Number.isFinite(outputCount) ? Math.max(1, Math.trunc(outputCount)) : 1;
    const effectiveMaxCount =
        limits.combinedOutputLimit !== undefined
            ? Math.max(0, Math.min(limits.maxCount, limits.combinedOutputLimit - safeOutputCount))
            : limits.maxCount;

    return {
        ...limits,
        effectiveMaxCount
    };
}

export function getGeminiSizeMappings() {
    return MODEL_SPECS_DOCUMENT.geminiSizeMappings;
}

export function resolveGeminiImageConfigFromSize(
    size: string | null | undefined
): GeminiResolvedImageConfig | null {
    if (!size) return null;
    const trimmed = size.trim();
    if (!trimmed || trimmed.toLowerCase() === 'auto') return null;
    return GEMINI_SIZE_MAP.get(trimmed.toLowerCase()) ?? null;
}

export function getGeminiSizeOptionsForModel(
    modelId: string
): ReadonlyArray<{ value: string; tier: GeminiImageSizeTier; ratio: string }> {
    const spec = resolveModelSpec(modelId);
    const sizePolicy = spec?.image?.sizePolicy;
    const allowedTiers =
        sizePolicy?.kind === 'aspect-and-tier'
            ? new Set<string>(sizePolicy.tiers)
            : new Set<string>(MODEL_SPECS_DOCUMENT.geminiSizeMappings.tiers);
    const allowedRatios =
        sizePolicy?.kind === 'aspect-and-tier' ? new Set<string>(sizePolicy.ratios) : null;

    const result: Array<{ value: string; tier: GeminiImageSizeTier; ratio: string }> = [];
    for (const tier of MODEL_SPECS_DOCUMENT.geminiSizeMappings.tiers) {
        if (!allowedTiers.has(tier)) continue;
        for (const row of MODEL_SPECS_DOCUMENT.geminiSizeMappings.rows) {
            if (allowedRatios && !allowedRatios.has(row.aspectRatio)) continue;
            const value = row.sizes[tier];
            if (value) {
                result.push({ value, tier, ratio: row.aspectRatio });
            }
        }
    }
    return result;
}

export function filterForbiddenGeminiParams<T extends Record<string, unknown>>(
    params: T,
    modelId: string
): Partial<T> {
    const spec = resolveModelSpec(modelId);
    const forbidden = new Set(spec?.image?.providerExtensions?.forbiddenParams ?? []);
    if (forbidden.size === 0) return { ...params };

    const filtered: Partial<T> = {};
    for (const [key, value] of Object.entries(params)) {
        if (!forbidden.has(key)) {
            filtered[key as keyof T] = value as T[keyof T];
        }
    }
    return filtered;
}

function buildFeaturesFromSpec(spec: ModelSpec): DiscoveryModelFeatures {
    const features: DiscoveryModelFeatures = {};
    if (spec.image) {
        features.streaming = spec.image.streaming;
        features.imageMask = spec.image.maskMode !== 'none';
        features.customImageSize = spec.image.sizePolicy.kind === 'custom-bounds' ||
            (spec.image.sizePolicy.kind === 'aspect-and-tier' && Boolean(spec.image.sizePolicy.allowCustomPixels));
        features.outputFormat = spec.image.outputFormats.length > 0;
        features.outputCompression = spec.image.compression;
        features.background = spec.image.supportsBackground;
        features.moderation = spec.image.moderation;
    }
    if (spec.text) {
        features.streaming = spec.text.streaming;
        features.structuredOutput = spec.text.structuredOutput;
        if (spec.tasks.includes('text.reasoning')) {
            features.reasoning = true;
        }
    }
    if (spec.video) {
        features.video = {
            asyncJob: spec.video.asyncJob,
            progressPolling: spec.video.progressPolling,
            cancel: spec.video.cancel,
            downloadContent: spec.video.downloadContent,
            resultUrlExpires: spec.video.resultUrlExpires,
            inputImageUpload: spec.video.inputImageUpload,
            referenceImages: spec.video.referenceImages,
            startFrame: spec.video.startFrame,
            endFrame: spec.video.endFrame,
            nativeAudio: spec.video.nativeAudio,
            promptEnhance: spec.video.promptEnhance
        };
    }
    return features;
}

function matchesDiscoveryRule(
    normalizedModelId: string,
    strippedLower: string,
    compiled: (typeof COMPILED_DISCOVERY_RULES)[number]
): boolean {
    const { rule, regexes } = compiled;
    if (rule.matchType === 'prefix') {
        return rule.patterns.some((pattern) => {
            const p = pattern.toLowerCase();
            return normalizedModelId.startsWith(p) || strippedLower.startsWith(p);
        });
    }
    if (rule.matchType === 'contains') {
        return rule.patterns.some((pattern) => {
            const p = pattern.toLowerCase();
            return normalizedModelId.includes(p) || strippedLower.includes(p);
        });
    }
    return (regexes ?? []).some((regex) => regex.test(normalizedModelId) || regex.test(strippedLower));
}

export function inferDiscoveredModelCapabilities(
    modelId: string,
    options: { provider?: string | null; protocol?: string | null } = {}
): InferredModelCapabilities {
    const trimmed = modelId.trim();
    const spec = resolveModelSpec(trimmed);
    if (spec) {
        return {
            matchedSpecId: spec.id,
            family: spec.family,
            vendor: spec.vendor,
            tasks: [...spec.tasks],
            inputModalities: [...spec.inputModalities],
            outputModalities: [...spec.outputModalities],
            features: buildFeaturesFromSpec(spec),
            confidence: 'high'
        };
    }

    const normalized = trimmed.toLowerCase();
    const strippedLower = stripVendorNamespace(trimmed).toLowerCase();
    for (const compiled of COMPILED_DISCOVERY_RULES) {
        if (matchesDiscoveryRule(normalized, strippedLower, compiled)) {
            const { rule } = compiled;
            return {
                matchedRuleId: rule.id,
                family: rule.family,
                vendor: rule.vendor,
                tasks: [...rule.tasks],
                inputModalities: [...rule.inputModalities],
                outputModalities: [...rule.outputModalities],
                ...(rule.features ? { features: rule.features } : {}),
                confidence: rule.confidence
            };
        }
    }

    const endpointVendor = normalizeModelVendorId(options.provider) ?? 'other';
    const protocol = options.protocol?.trim().toLowerCase() ?? '';
    if (protocol === 'openai-videos' || protocol === 'dashscope-video-generation') {
        return {
            vendor: endpointVendor,
            tasks: ['video.generate', 'video.imageToVideo'],
            inputModalities: ['text', 'image'],
            outputModalities: ['video'],
            features: {
                video: {
                    asyncJob: true,
                    progressPolling: true,
                    downloadContent: true
                }
            },
            confidence: 'medium'
        };
    }
    if (
        protocol === 'openai-chat-completions' ||
        protocol === 'openai-responses' ||
        protocol === 'anthropic-messages' ||
        protocol === 'anthropic-compatible-messages'
    ) {
        return {
            vendor: endpointVendor,
            tasks: ['prompt.polish', 'prompt.batchPlan', 'text.generate'],
            inputModalities: ['text'],
            outputModalities: ['text'],
            features: { streaming: true },
            confidence: 'medium'
        };
    }

    return {
        vendor: endpointVendor,
        tasks: [],
        inputModalities: [],
        outputModalities: [],
        confidence: 'low'
    };
}

export function getModelPricing(modelId: string): ModelPricing | null {
    return resolveModelSpec(modelId)?.pricing ?? null;
}

export function getModelsWithPricing(): readonly ModelSpec[] {
    return MODEL_SPECS_DOCUMENT.models.filter((model) => {
        const p = model.pricing;
        return Boolean(
            (p.textInputPerMillion ?? 0) > 0 ||
                (p.imageInputPerMillion ?? 0) > 0 ||
                (p.imageOutputPerMillion ?? 0) > 0 ||
                (p.textOutputPerMillion ?? 0) > 0 ||
                p.noteKey
        );
    });
}

export function estimateImageTokenCost(
    usage: ImageTokenUsageInput | undefined | null,
    modelId: string = MODEL_SPECS_DOCUMENT.defaults['image.generate'] ?? 'gpt-image-2.6-sunburst'
): ModelEstimatedCost | null {
    if (!usage || !usage.input_tokens_details || usage.output_tokens === undefined || usage.output_tokens === null) {
        return null;
    }

    const textInT = usage.input_tokens_details.text_tokens ?? 0;
    const imgInT = usage.input_tokens_details.image_tokens ?? 0;
    const imgOutT = usage.output_tokens ?? 0;

    if (typeof textInT !== 'number' || typeof imgInT !== 'number' || typeof imgOutT !== 'number') {
        return null;
    }

    const pricing = getModelPricing(modelId);
    const textInputRate = (pricing?.textInputPerMillion ?? 0) / 1_000_000;
    const imageInputRate = (pricing?.imageInputPerMillion ?? 0) / 1_000_000;
    const imageOutputRate = (pricing?.imageOutputPerMillion ?? 0) / 1_000_000;

    const costUsd = textInT * textInputRate + imgInT * imageInputRate + imgOutT * imageOutputRate;
    return {
        estimated_cost_usd: Math.round(costUsd * 10_000) / 10_000,
        text_input_tokens: textInT,
        image_input_tokens: imgInT,
        image_output_tokens: imgOutT
    };
}
