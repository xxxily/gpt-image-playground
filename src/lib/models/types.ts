import { z } from 'zod';

export const MODEL_VENDOR_IDS = [
    'openai',
    'google',
    'volcengine',
    'sensenova',
    'anthropic',
    'aliyun',
    'xai',
    'other'
] as const;

export const modelVendorIdSchema = z.enum(MODEL_VENDOR_IDS);
export type ModelVendorId = z.infer<typeof modelVendorIdSchema>;

export const MODEL_PROTOCOL_IDS = [
    'openai-responses',
    'openai-chat-completions',
    'anthropic-messages',
    'anthropic-compatible-messages',
    'openai-images',
    'gemini-generate-content',
    'ark-openai-compatible',
    'openai-videos',
    'dashscope-video-generation'
] as const;

export const modelProtocolIdSchema = z.enum(MODEL_PROTOCOL_IDS);
export type ModelProtocolId = z.infer<typeof modelProtocolIdSchema>;

export const MODEL_TASK_CAPABILITY_IDS = [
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
] as const;

export const modelTaskCapabilitySchema = z.enum(MODEL_TASK_CAPABILITY_IDS);
export type ModelSpecTaskCapability = z.infer<typeof modelTaskCapabilitySchema>;

export const MODEL_MODALITY_IDS = ['text', 'image', 'audio', 'video', 'embedding'] as const;
export const modelModalitySchema = z.enum(MODEL_MODALITY_IDS);
export type ModelSpecModality = z.infer<typeof modelModalitySchema>;

export const MODEL_TIER_IDS = ['flagship', 'balanced', 'fast'] as const;
export const modelTierSchema = z.enum(MODEL_TIER_IDS);
export type ModelTier = z.infer<typeof modelTierSchema>;

export const IMAGE_QUALITY_OPTIONS = ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export const imageQualityOptionSchema = z.enum(IMAGE_QUALITY_OPTIONS);
export type ImageQualityOption = z.infer<typeof imageQualityOptionSchema>;

export const IMAGE_COMPLEXITY_OPTIONS = ['low', 'medium', 'high'] as const;
export const imageComplexityOptionSchema = z.enum(IMAGE_COMPLEXITY_OPTIONS);
export type ImageComplexityOption = z.infer<typeof imageComplexityOptionSchema>;

export const IMAGE_OUTPUT_FORMAT_OPTIONS = ['png', 'jpeg', 'webp', 'svg', 'gif'] as const;
export const imageOutputFormatOptionSchema = z.enum(IMAGE_OUTPUT_FORMAT_OPTIONS);
export type ImageOutputFormatOption = z.infer<typeof imageOutputFormatOptionSchema>;

export const IMAGE_BACKGROUND_OPTIONS = ['auto', 'opaque', 'transparent'] as const;
export const imageBackgroundOptionSchema = z.enum(IMAGE_BACKGROUND_OPTIONS);
export type ImageBackgroundOption = z.infer<typeof imageBackgroundOptionSchema>;

export const IMAGE_MASK_MODES = ['none', 'binary-mask', 'markup-overlay', 'both'] as const;
export const imageMaskModeSchema = z.enum(IMAGE_MASK_MODES);
export type ImageMaskMode = z.infer<typeof imageMaskModeSchema>;

export const GEMINI_IMAGE_SIZE_TIERS = ['512', '1K', '2K', '4K', '8K'] as const;
export const geminiImageSizeTierSchema = z.enum(GEMINI_IMAGE_SIZE_TIERS);
export type GeminiImageSizeTier = z.infer<typeof geminiImageSizeTierSchema>;

export const imageSizePolicyCustomBoundsSchema = z.object({
    kind: z.literal('custom-bounds'),
    defaultSize: z.string().min(1),
    minPixels: z.number().int().positive(),
    maxPixels: z.number().int().positive(),
    maxEdge: z.number().int().positive(),
    multiple: z.number().int().positive(),
    maxAspect: z.number().positive(),
    tiers: z.array(z.enum(['1K', '2K', '3K', '4K'])).min(1),
    ratios: z.array(z.string().min(1)).min(1)
});

export const imageSizePolicyAspectAndTierSchema = z.object({
    kind: z.literal('aspect-and-tier'),
    defaultSize: z.string().min(1),
    defaultTier: z.string().min(1),
    tiers: z.array(z.enum(['512', '1K', '1.5K', '2K', '3K', '4K', '8K'])).min(1),
    ratios: z.array(z.string().min(1)).min(1),
    allowCustomPixels: z
        .object({
            minPixels: z.number().int().positive(),
            maxPixels: z.number().int().positive(),
            maxAspect: z.number().positive()
        })
        .optional()
});

export const imageSizePolicyEnumeratedSchema = z.object({
    kind: z.literal('enumerated'),
    defaultSize: z.string().min(1),
    options: z
        .array(
            z.object({
                value: z.string().min(1),
                tier: z.string().min(1),
                ratio: z.string().min(1)
            })
        )
        .min(1)
});

export const imageSizePolicySchema = z.discriminatedUnion('kind', [
    imageSizePolicyCustomBoundsSchema,
    imageSizePolicyAspectAndTierSchema,
    imageSizePolicyEnumeratedSchema
]);
export type ImageSizePolicy = z.infer<typeof imageSizePolicySchema>;

export const imageReferenceLimitsSchema = z.object({
    maxCount: z.number().int().min(0),
    combinedOutputLimit: z.number().int().positive().optional(),
    maxFileBytes: z.number().int().positive(),
    maxTotalBytes: z.number().int().positive().optional(),
    allowedMimeTypes: z.array(z.string().min(1)).min(1),
    maxPixels: z.number().int().positive().optional(),
    minShortSideExclusive: z.number().int().nonnegative().optional(),
    maxAspectRatio: z.number().positive().optional()
});
export type ImageReferenceLimits = z.infer<typeof imageReferenceLimitsSchema>;

export const geminiThinkingLevelSchema = z.enum(['minimal', 'medium', 'high']);
export type GeminiThinkingLevelOption = z.infer<typeof geminiThinkingLevelSchema>;

export const imageProviderExtensionsSchema = z.object({
    geminiImageConfigField: z.literal('imageConfig').optional(),
    geminiThinkingLevels: z.array(geminiThinkingLevelSchema).optional(),
    geminiGoogleSearch: z.boolean().optional(),
    geminiTasks: z.array(z.enum(['UPSCALE', 'SVG_LAYERING'])).optional(),
    geminiRequireGlobalLocationOnVertex: z.boolean().optional(),
    forbiddenParams: z.array(z.string().min(1)).optional(),
    seedreamEditMode: z.literal('generations-json').optional(),
    seedreamResponseFormats: z.array(z.enum(['url', 'b64_json'])).optional(),
    seedreamWatermarkControl: z.boolean().optional(),
    seedreamLayerDecomposition: z.boolean().optional(),
    seedreamSequentialGeneration: z.boolean().optional(),
    seedreamWebSearch: z.boolean().optional(),
    seedreamOptimizePrompt: z.boolean().optional()
});
export type ImageProviderExtensions = z.infer<typeof imageProviderExtensionsSchema>;

export const imageModelSpecSchema = z.object({
    streaming: z.boolean(),
    partialImagesMax: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    editing: z.boolean(),
    maskMode: imageMaskModeSchema,
    qualityOptions: z.array(imageQualityOptionSchema).optional(),
    defaultQuality: imageQualityOptionSchema.optional(),
    complexityOptions: z.array(imageComplexityOptionSchema).optional(),
    defaultComplexity: imageComplexityOptionSchema.optional(),
    outputFormats: z.array(imageOutputFormatOptionSchema).min(1),
    uiOutputFormats: z.array(imageOutputFormatOptionSchema).min(1),
    defaultOutputFormat: z.enum(['png', 'jpeg', 'webp']),
    nonStreamingOutputFormats: z.array(z.enum(['svg', 'gif'])).optional(),
    supportsBackground: z.boolean(),
    backgroundOptions: z.array(imageBackgroundOptionSchema).optional(),
    transparentCompatibleFormats: z.array(z.enum(['png', 'webp'])).optional(),
    transparentRequiresFormat: z.enum(['png', 'webp']).optional(),
    compression: z.boolean(),
    moderation: z.boolean(),
    maxOutputCount: z.number().int().positive(),
    sizePolicy: imageSizePolicySchema,
    referenceLimits: imageReferenceLimitsSchema,
    providerExtensions: imageProviderExtensionsSchema.optional(),
    uiNoteKeys: z
        .object({
            generate: z.string().min(1).optional(),
            edit: z.string().min(1).optional()
        })
        .optional()
});
export type ImageModelSpec = z.infer<typeof imageModelSpecSchema>;

export const textModelSpecSchema = z.object({
    streaming: z.boolean(),
    structuredOutput: z.boolean(),
    visionDetailOptions: z.array(z.enum(['auto', 'low', 'high', 'original'])).optional(),
    defaultVisionDetail: z.enum(['auto', 'low', 'high', 'original']).optional(),
    maxInputImages: z.number().int().positive().optional(),
    maxImageBytes: z.number().int().positive().optional(),
    defaultMaxOutputTokens: z.number().int().positive(),
    reasoningEffortOptions: z.array(z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])).optional(),
    thinkingFormat: z.enum(['openai', 'anthropic', 'gemini']).optional()
});
export type TextModelSpec = z.infer<typeof textModelSpecSchema>;

export const videoModelSpecSchema = z.object({
    asyncJob: z.literal(true),
    progressPolling: z.boolean(),
    cancel: z.boolean(),
    downloadContent: z.boolean(),
    resultUrlExpires: z.boolean().optional(),
    inputImageUpload: z.enum(['multipart', 'base64', 'publicUrl', 'fileId']),
    resolutions: z.array(z.enum(['480P', '720P', '1080P', '4K'])).min(1),
    defaultResolution: z.enum(['480P', '720P', '1080P', '4K']),
    aspectRatios: z.array(z.string().min(1)).min(1),
    minDurationSeconds: z.number().int().positive(),
    maxDurationSeconds: z.number().int().positive(),
    defaultDurationSeconds: z.number().int().positive(),
    nativeAudio: z.boolean().optional(),
    promptEnhance: z.boolean().optional(),
    startFrame: z.boolean().optional(),
    endFrame: z.boolean().optional(),
    referenceImages: z.boolean().optional(),
    submitPath: z.string().min(1).optional()
});
export type VideoModelSpec = z.infer<typeof videoModelSpecSchema>;

export const modelPricingSchema = z.object({
    currency: z.literal('USD'),
    textInputPerMillion: z.number().nonnegative().optional(),
    cachedTextInputPerMillion: z.number().nonnegative().optional(),
    imageInputPerMillion: z.number().nonnegative().optional(),
    cachedImageInputPerMillion: z.number().nonnegative().optional(),
    imageOutputPerMillion: z.number().nonnegative().optional(),
    textOutputPerMillion: z.number().nonnegative().optional(),
    noteKey: z.string().min(1).optional()
});
export type ModelPricing = z.infer<typeof modelPricingSchema>;

export const modelSpecSchema = z.object({
    id: z.string().min(1),
    aliases: z.array(z.string().min(1)),
    family: z.string().min(1),
    vendor: modelVendorIdSchema,
    nativeProtocol: modelProtocolIdSchema,
    label: z.string().min(1),
    tier: modelTierSchema,
    tasks: z.array(modelTaskCapabilitySchema).min(1),
    inputModalities: z.array(modelModalitySchema).min(1),
    outputModalities: z.array(modelModalitySchema).min(1),
    image: imageModelSpecSchema.optional(),
    text: textModelSpecSchema.optional(),
    video: videoModelSpecSchema.optional(),
    pricing: modelPricingSchema
});
export type ModelSpec = z.infer<typeof modelSpecSchema>;

export const discoveryVideoFeaturesSchema = z.object({
    asyncJob: z.boolean(),
    progressPolling: z.boolean().optional(),
    webhooks: z.boolean().optional(),
    batch: z.boolean().optional(),
    cancel: z.boolean().optional(),
    downloadContent: z.boolean().optional(),
    resultUrlExpires: z.boolean().optional(),
    inputImageUpload: z.enum(['multipart', 'base64', 'publicUrl', 'fileId']).optional(),
    referenceImages: z.boolean().optional(),
    startFrame: z.boolean().optional(),
    endFrame: z.boolean().optional(),
    videoExtension: z.boolean().optional(),
    videoEdit: z.boolean().optional(),
    nativeAudio: z.boolean().optional(),
    promptEnhance: z.boolean().optional()
});

export const discoveryFeaturesSchema = z.object({
    streaming: z.boolean().optional(),
    structuredOutput: z.boolean().optional(),
    toolUse: z.boolean().optional(),
    reasoning: z.boolean().optional(),
    imageMask: z.boolean().optional(),
    customImageSize: z.boolean().optional(),
    outputFormat: z.boolean().optional(),
    outputCompression: z.boolean().optional(),
    background: z.boolean().optional(),
    moderation: z.boolean().optional(),
    video: discoveryVideoFeaturesSchema.optional()
});
export type DiscoveryModelFeatures = z.infer<typeof discoveryFeaturesSchema>;

export const discoveryRuleSchema = z.object({
    id: z.string().min(1),
    matchType: z.enum(['prefix', 'contains', 'regex']),
    patterns: z.array(z.string().min(1)).min(1),
    family: z.string().min(1),
    vendor: modelVendorIdSchema,
    tasks: z.array(modelTaskCapabilitySchema).min(1),
    inputModalities: z.array(modelModalitySchema).min(1),
    outputModalities: z.array(modelModalitySchema).min(1),
    features: discoveryFeaturesSchema.optional(),
    confidence: z.enum(['high', 'medium', 'low'])
});
export type DiscoveryRule = z.infer<typeof discoveryRuleSchema>;

export const geminiSizeRowSchema = z.object({
    aspectRatio: z.string().min(1),
    sizes: z.record(geminiImageSizeTierSchema, z.string().regex(/^\d+x\d+$/u))
});
export type GeminiSizeRow = z.infer<typeof geminiSizeRowSchema>;

export const geminiLegacySizeMappingSchema = z.object({
    size: z.string().regex(/^\d+x\d+$/u),
    aspectRatio: z.string().min(1),
    imageSize: geminiImageSizeTierSchema
});
export type GeminiLegacySizeMapping = z.infer<typeof geminiLegacySizeMappingSchema>;

export const geminiSizeMappingsSchema = z.object({
    tiers: z.array(geminiImageSizeTierSchema).min(1),
    rows: z.array(geminiSizeRowSchema).min(1),
    legacyMappings: z.array(geminiLegacySizeMappingSchema)
});
export type GeminiSizeMappings = z.infer<typeof geminiSizeMappingsSchema>;

export const modelSpecsDocumentSchema = z.object({
    schemaVersion: z.literal(1),
    updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    defaults: z.partialRecord(modelTaskCapabilitySchema, z.string().min(1)),
    providerDefaults: z.partialRecord(
        modelVendorIdSchema,
        z.partialRecord(modelTaskCapabilitySchema, z.string().min(1))
    ),
    geminiSizeMappings: geminiSizeMappingsSchema,
    models: z.array(modelSpecSchema).min(1),
    discoveryRules: z.array(discoveryRuleSchema).min(1)
});
export type ModelSpecsDocument = z.infer<typeof modelSpecsDocumentSchema>;

export type ModelCapabilityConfidence = 'high' | 'medium' | 'low';

export type InferredModelCapabilities = {
    matchedSpecId?: string;
    matchedRuleId?: string;
    family?: string;
    vendor: ModelVendorId;
    tasks: ModelSpecTaskCapability[];
    inputModalities: ModelSpecModality[];
    outputModalities: ModelSpecModality[];
    features?: DiscoveryModelFeatures;
    confidence: ModelCapabilityConfidence;
};

export type ImageTokenUsageInput = {
    input_tokens_details?: {
        text_tokens?: number;
        image_tokens?: number;
    };
    output_tokens?: number;
};

export type ModelEstimatedCost = {
    estimated_cost_usd: number;
    text_input_tokens: number;
    image_input_tokens: number;
    image_output_tokens: number;
};

export type GeminiResolvedImageConfig = {
    aspectRatio: string;
    imageSize: GeminiImageSizeTier;
};
