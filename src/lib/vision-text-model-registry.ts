import {
    getDefaultModelId,
    getModelSpecsByTask,
    resolveModelSpec,
    type ModelSpec
} from '@/lib/models';
import type {
    VisionTextDetail,
    VisionTextProviderKind
} from '@/lib/vision-text-types';
import {
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS
} from '@/lib/vision-text-types';

export type VisionTextModelProviderKind = VisionTextProviderKind;

export type VisionTextModelDefinition = {
    id: string;
    label: string;
    providerKind: VisionTextModelProviderKind;
    supportsStreaming: boolean;
    supportsStructuredOutput: boolean;
    supportsVisionDetail: boolean;
    defaultDetail: VisionTextDetail;
    maxImages: number;
    maxImageBytes?: number;
    maxOutputTokens?: number;
};

function mapVendorToVisionTextProviderKind(vendor: ModelSpec['vendor']): VisionTextModelProviderKind {
    switch (vendor) {
        case 'openai':
            return 'openai';
        case 'anthropic':
            return 'anthropic';
        case 'google':
            return 'google-gemini';
        default:
            return 'openai-compatible';
    }
}

function modelSpecToVisionTextDefinition(spec: ModelSpec, idOverride?: string): VisionTextModelDefinition | null {
    if (!spec.text) return null;
    return {
        id: idOverride ?? spec.id,
        label: spec.label,
        providerKind: mapVendorToVisionTextProviderKind(spec.vendor),
        supportsStreaming: spec.text.streaming,
        supportsStructuredOutput: spec.text.structuredOutput,
        supportsVisionDetail: Boolean(spec.text.visionDetailOptions && spec.text.visionDetailOptions.length > 0),
        defaultDetail: spec.text.defaultVisionDetail ?? DEFAULT_VISION_TEXT_DETAIL,
        maxImages: spec.text.maxInputImages ?? 10,
        maxImageBytes: spec.text.maxImageBytes ?? 50 * 1024 * 1024,
        maxOutputTokens: spec.text.defaultMaxOutputTokens ?? DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS
    };
}

export const DEFAULT_VISION_TEXT_MODEL = getDefaultModelId('vision.text') ?? 'gpt-5.6-terra';

export const VISION_TEXT_MODELS: readonly VisionTextModelDefinition[] = getModelSpecsByTask('vision.text')
    .map((spec) => modelSpecToVisionTextDefinition(spec))
    .filter((item): item is VisionTextModelDefinition => item !== null);

export const VISION_TEXT_MODEL_IDS: readonly string[] = VISION_TEXT_MODELS.map((model) => model.id);

function asVisionTextModelId(value: string): string {
    return value.trim();
}

export function isVisionTextModelId(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

export function getVisionTextModelDefinition(
    modelId: string,
    providerKind: VisionTextModelProviderKind = 'openai'
): VisionTextModelDefinition {
    const normalizedId = asVisionTextModelId(modelId);
    const builtIn = VISION_TEXT_MODELS.find((model) => model.id === normalizedId);
    if (builtIn) {
        return builtIn;
    }

    const spec = resolveModelSpec(normalizedId);
    if (spec) {
        const fromAlias = modelSpecToVisionTextDefinition(spec, normalizedId || spec.id);
        if (fromAlias) return fromAlias;
    }

    return {
        id: normalizedId,
        label: normalizedId,
        providerKind,
        supportsStreaming: true,
        supportsStructuredOutput: true,
        supportsVisionDetail: providerKind === 'openai' || providerKind === 'openai-compatible',
        defaultDetail: DEFAULT_VISION_TEXT_DETAIL,
        maxImages: 10,
        maxImageBytes: 50 * 1024 * 1024,
        maxOutputTokens: DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS
    };
}

export function getVisionTextModelDefinitions(
    modelIds: readonly string[] = [],
    providerKind: VisionTextModelProviderKind = 'openai'
): readonly VisionTextModelDefinition[] {
    const ids = modelIds.length > 0 ? modelIds : [...VISION_TEXT_MODEL_IDS];
    return ids.map((modelId) => getVisionTextModelDefinition(modelId, providerKind));
}

export function normalizeVisionTextModelIds(value: unknown): string[] {
    if (!Array.isArray(value)) return [];

    const seen = new Set<string>();
    const result: string[] = [];
    value.forEach((item) => {
        if (typeof item !== 'string') return;
        const id = item.trim();
        if (!id || seen.has(id)) return;
        seen.add(id);
        result.push(id);
    });
    return result;
}
