import { GEMINI_NANO_BANANA_3_MODEL, type ImageModelId } from '@/lib/model-registry';
import {
    getGeminiSizeMappings,
    getGeminiSizeOptionsForModel,
    resolveModelSpec
} from '@/lib/models';
import type { ProviderOptions } from '@/lib/provider-options';

export type ProviderSizeOption = {
    value: string;
    label: string;
    description: string;
    tier?: string;
    ratio?: string;
};

export type SeedreamResponseFormat = 'url' | 'b64_json';
export type SeedreamSequentialImageGeneration = 'disabled' | 'auto';
export type SeedreamOutputFormat = 'png' | 'jpeg';
export type SeedreamOptimizePromptMode = 'standard' | 'fast';
export type SeedreamBackground = 'auto' | 'opaque' | 'transparent';

export type SeedreamAdvancedOptionsInput = {
    size?: string | null;
    responseFormat: SeedreamResponseFormat;
    watermark: boolean;
    sequentialImageGeneration: SeedreamSequentialImageGeneration;
    maxImages: number;
    seed?: number | null;
    guidanceScale?: number | null;
    outputFormat?: SeedreamOutputFormat | null;
    optimizePromptMode?: SeedreamOptimizePromptMode | null;
    webSearch?: boolean;
    background?: SeedreamBackground | null;
};

export type SeedreamCapabilityFlags = {
    supportsResolutionAliases: boolean;
    supportsSequentialGeneration: boolean;
    supportsSeed: boolean;
    supportsGuidanceScale: boolean;
    supportsOutputFormat: boolean;
    supportsOptimizePrompt: boolean;
    supportsWebSearch: boolean;
    supportsBackground?: boolean;
    supportsLayerDecomposition?: boolean;
};

export const DEFAULT_SEEDREAM_ADVANCED_OPTIONS: SeedreamAdvancedOptionsInput = {
    size: null,
    responseFormat: 'url',
    watermark: false,
    sequentialImageGeneration: 'disabled',
    maxImages: 15,
    seed: null,
    guidanceScale: null,
    outputFormat: null,
    optimizePromptMode: 'standard',
    webSearch: false,
    background: null
};

export const SEEDREAM_RESPONSE_FORMAT_OPTIONS: readonly ProviderSizeOption[] = [
    { value: 'url', label: 'URL 链接', description: '返回 24 小时有效的图片下载链接，适合浏览器直连展示。' },
    {
        value: 'b64_json',
        label: 'Base64 JSON',
        description: '返回 Base64 图片数据，适合需要本地保存或避免外链失效的场景。'
    }
];

function providerSizeOption(value: string, tier: string, ratio: string, suffix = ''): ProviderSizeOption {
    const formattedSize = value.replace('x', '×');
    return {
        value,
        tier,
        ratio,
        label: `${tier} · ${ratio}`,
        description: suffix ? `${formattedSize} · ${suffix}` : formattedSize
    };
}

const SENSENOVA_RATIO_DESCRIPTIONS: Record<string, string> = {
    '1:1': '正方形',
    '16:9': '默认横向尺寸',
    '9:16': '竖版封面/短视频',
    '3:2': '摄影常用比例',
    '2:3': '海报/人像',
    '4:3': '通用横幅',
    '3:4': '通用竖图',
    '5:4': '轻横幅',
    '4:5': '社媒竖图',
    '21:9': '电影宽屏',
    '9:21': '长图/手机壁纸'
};

function buildSenseNovaSizeOptions(): readonly ProviderSizeOption[] {
    const spec = resolveModelSpec('sensenova-u1-fast');
    if (spec?.image?.sizePolicy.kind === 'enumerated') {
        return spec.image.sizePolicy.options.map((opt) =>
            providerSizeOption(opt.value, opt.tier, opt.ratio, SENSENOVA_RATIO_DESCRIPTIONS[opt.ratio] ?? '')
        );
    }
    return [providerSizeOption('2752x1536', '2K', '16:9', '默认横向尺寸')];
}

export const SENSENOVA_SIZE_OPTIONS: readonly ProviderSizeOption[] = buildSenseNovaSizeOptions();

export function getGeminiSizeOptions(model: ImageModelId = GEMINI_NANO_BANANA_3_MODEL): readonly ProviderSizeOption[] {
    const spec = resolveModelSpec(String(model));
    const label = spec?.label ?? 'Gemini Image';
    return getGeminiSizeOptionsForModel(String(model)).map((option) =>
        providerSizeOption(option.value, option.tier, option.ratio, label)
    );
}

function buildAllGeminiSizeOptions(): readonly ProviderSizeOption[] {
    const mappings = getGeminiSizeMappings();
    const result: ProviderSizeOption[] = [];
    for (const tier of mappings.tiers) {
        for (const row of mappings.rows) {
            const value = row.sizes[tier];
            if (value) {
                result.push(providerSizeOption(value, tier, row.aspectRatio, 'Gemini Image'));
            }
        }
    }
    return result;
}

export const GEMINI_SIZE_OPTIONS: readonly ProviderSizeOption[] = buildAllGeminiSizeOptions();

const SEEDREAM_SIZE_OPTIONS_BY_TIER: Record<string, readonly ProviderSizeOption[]> = {
    '1K': [
        providerSizeOption('1024x1024', '1K', '1:1'),
        providerSizeOption('1280x720', '1K', '16:9'),
        providerSizeOption('720x1280', '1K', '9:16'),
        providerSizeOption('1152x864', '1K', '4:3'),
        providerSizeOption('864x1152', '1K', '3:4')
    ],
    '1.5K': [
        providerSizeOption('1536x1536', '1.5K', '1:1'),
        providerSizeOption('2048x1152', '1.5K', '16:9'),
        providerSizeOption('1152x2048', '1.5K', '9:16'),
        providerSizeOption('1728x1296', '1.5K', '4:3'),
        providerSizeOption('1296x1728', '1.5K', '3:4')
    ],
    '2K': [
        providerSizeOption('2048x2048', '2K', '1:1'),
        providerSizeOption('2848x1600', '2K', '16:9'),
        providerSizeOption('1600x2848', '2K', '9:16'),
        providerSizeOption('2304x1728', '2K', '4:3'),
        providerSizeOption('1728x2304', '2K', '3:4'),
        providerSizeOption('2496x1664', '2K', '3:2'),
        providerSizeOption('1664x2496', '2K', '2:3'),
        providerSizeOption('3136x1344', '2K', '21:9')
    ],
    '3K': [
        providerSizeOption('3072x3072', '3K', '1:1'),
        providerSizeOption('4096x2304', '3K', '16:9'),
        providerSizeOption('2304x4096', '3K', '9:16'),
        providerSizeOption('3456x2592', '3K', '4:3'),
        providerSizeOption('2592x3456', '3K', '3:4')
    ],
    '4K': [
        providerSizeOption('4096x4096', '4K', '1:1'),
        providerSizeOption('5504x3040', '4K', '16:9'),
        providerSizeOption('3040x5504', '4K', '9:16'),
        providerSizeOption('4704x3520', '4K', '4:3'),
        providerSizeOption('3520x4704', '4K', '3:4')
    ]
};

export function getSeedreamCapabilityFlags(model: ImageModelId): SeedreamCapabilityFlags {
    const spec = resolveModelSpec(String(model));
    const ext = spec?.image?.providerExtensions;
    const isBuiltInSeedream = spec?.vendor === 'volcengine' && Boolean(spec.image);

    if (isBuiltInSeedream && spec?.image) {
        return {
            supportsResolutionAliases: spec.image.sizePolicy.kind === 'aspect-and-tier',
            supportsSequentialGeneration: ext?.seedreamSequentialGeneration === true,
            supportsSeed: false,
            supportsGuidanceScale: false,
            supportsOutputFormat: spec.image.outputFormats.length > 1,
            supportsOptimizePrompt: ext?.seedreamOptimizePrompt === true,
            supportsWebSearch: ext?.seedreamWebSearch === true,
            supportsBackground: spec.image.supportsBackground,
            supportsLayerDecomposition: ext?.seedreamLayerDecomposition === true
        };
    }

    // Unknown/custom Seedream-compatible model: conservative defaults (never send forbidden sequential param).
    return {
        supportsResolutionAliases: true,
        supportsSequentialGeneration: false,
        supportsSeed: false,
        supportsGuidanceScale: false,
        supportsOutputFormat: true,
        supportsOptimizePrompt: false,
        supportsWebSearch: false,
        supportsBackground: false,
        supportsLayerDecomposition: false
    };
}

export function getSeedreamSizeOptions(model: ImageModelId): readonly ProviderSizeOption[] {
    const spec = resolveModelSpec(String(model));
    const sizePolicy = spec?.image?.sizePolicy;
    const tiers =
        sizePolicy?.kind === 'aspect-and-tier'
            ? sizePolicy.tiers
            : (['1K', '1.5K', '2K', '4K'] as const);

    return tiers.flatMap((tier) => SEEDREAM_SIZE_OPTIONS_BY_TIER[tier] ?? []);
}

function clampInteger(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(Math.trunc(value), max));
}

export function buildSeedreamProviderOptions(
    model: ImageModelId,
    input: SeedreamAdvancedOptionsInput
): ProviderOptions {
    const spec = resolveModelSpec(String(model));
    const capabilities = getSeedreamCapabilityFlags(model);
    const options: ProviderOptions = {
        response_format: input.responseFormat,
        watermark: input.watermark
    };

    if (input.size) {
        options.size = input.size;
    }

    if (capabilities.supportsSequentialGeneration) {
        const maxCombined = spec?.image?.referenceLimits.combinedOutputLimit ?? spec?.image?.maxOutputCount ?? 15;
        options.sequential_image_generation = input.sequentialImageGeneration;
        if (input.sequentialImageGeneration === 'auto') {
            options.sequential_image_generation_options = {
                max_images: clampInteger(input.maxImages, 1, maxCombined)
            };
        }
    }

    if (capabilities.supportsOutputFormat && input.outputFormat) {
        options.output_format = input.outputFormat;
    }

    if (capabilities.supportsBackground && input.background) {
        options.background = input.background;
        if (input.background === 'transparent') {
            options.output_format = spec?.image?.transparentRequiresFormat ?? 'png';
        }
    }

    if (capabilities.supportsOptimizePrompt && input.optimizePromptMode) {
        options.optimize_prompt_options = { mode: input.optimizePromptMode };
    }

    if (capabilities.supportsWebSearch && input.webSearch) {
        options.tools = [{ type: 'web_search' }];
    }

    return options;
}
