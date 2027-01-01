import {
    GEMINI_NANO_BANANA_2_MODEL,
    GEMINI_NANO_BANANA_3_MODEL,
    SEEDREAM_5_5_MODEL,
    SEEDREAM_5_LITE_MODEL,
    SEEDREAM_5_MODEL
} from './model-registry';
import {
    DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
    GEMINI_SIZE_OPTIONS,
    SENSENOVA_SIZE_OPTIONS,
    buildSeedreamProviderOptions,
    getGeminiSizeOptions,
    getSeedreamCapabilityFlags,
    getSeedreamSizeOptions
} from './provider-advanced-options';
import { describe, expect, it } from 'vitest';

describe('provider advanced option metadata', () => {
    it('exposes documented SenseNova 2K sizes as first-class choices', () => {
        expect(SENSENOVA_SIZE_OPTIONS.map((option) => option.value)).toContain('2752x1536');
        expect(SENSENOVA_SIZE_OPTIONS.map((option) => option.value)).toContain('3072x1376');
        expect(SENSENOVA_SIZE_OPTIONS.find((option) => option.value === '2752x1536')).toMatchObject({
            tier: '2K',
            ratio: '16:9'
        });
    });

    it('exposes Gemini documented size tiers including 8K for Nano Banana 3 and 512 for Nano Banana 2', () => {
        expect(GEMINI_SIZE_OPTIONS).toHaveLength(70);
        expect(GEMINI_SIZE_OPTIONS.map((option) => option.value)).toEqual(
            expect.arrayContaining(['512x512', '1024x1024', '1536x12288', '3392x5056', '6336x2688', '8192x8192'])
        );
        expect(GEMINI_SIZE_OPTIONS.find((option) => option.value === '8192x8192')).toMatchObject({
            tier: '8K',
            ratio: '1:1'
        });

        const nb3Options = getGeminiSizeOptions(GEMINI_NANO_BANANA_3_MODEL);
        expect(nb3Options.some((opt) => opt.tier === '8K')).toBe(true);
        expect(nb3Options.some((opt) => opt.tier === '512')).toBe(false);

        const nb2Options = getGeminiSizeOptions(GEMINI_NANO_BANANA_2_MODEL);
        expect(nb2Options).toHaveLength(56);
        expect(nb2Options.some((opt) => opt.tier === '512')).toBe(true);
        expect(nb2Options.some((opt) => opt.tier === '8K')).toBe(false);
    });

    it('returns Seedream size choices matched to model spec tiers', () => {
        const s55Sizes = getSeedreamSizeOptions(SEEDREAM_5_5_MODEL).map((option) => option.value);
        expect(s55Sizes).toEqual(expect.arrayContaining(['1024x1024', '1536x1536', '2048x2048', '4096x4096']));
        expect(s55Sizes).not.toContain('3072x3072');

        const s50LiteSizes = getSeedreamSizeOptions(SEEDREAM_5_LITE_MODEL).map((option) => option.value);
        expect(s50LiteSizes).toEqual(expect.arrayContaining(['2048x2048', '3072x3072', '4096x4096', '4096x2304']));
        expect(getSeedreamSizeOptions(SEEDREAM_5_MODEL).map((option) => option.value)).toEqual(s50LiteSizes);
    });

    it('models Seedream feature availability accurately from shared/model-specs.json', () => {
        expect(getSeedreamCapabilityFlags(SEEDREAM_5_5_MODEL)).toMatchObject({
            supportsResolutionAliases: true,
            supportsSequentialGeneration: false,
            supportsOutputFormat: true,
            supportsBackground: true,
            supportsLayerDecomposition: true,
            supportsWebSearch: false,
            supportsOptimizePrompt: false,
            supportsSeed: false,
            supportsGuidanceScale: false
        });
        expect(getSeedreamCapabilityFlags(SEEDREAM_5_MODEL)).toMatchObject({
            supportsSequentialGeneration: false,
            supportsOutputFormat: true,
            supportsWebSearch: true,
            supportsOptimizePrompt: true,
            supportsSeed: false
        });
        expect(getSeedreamCapabilityFlags(SEEDREAM_5_LITE_MODEL)).toMatchObject({
            supportsSequentialGeneration: true,
            supportsOutputFormat: true,
            supportsWebSearch: true,
            supportsOptimizePrompt: true,
            supportsSeed: false
        });
    });

    it('omits sequential_image_generation* on Seedream 5.5 and forces output_format=png for transparent background', () => {
        const built = buildSeedreamProviderOptions(SEEDREAM_5_5_MODEL, {
            ...DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
            size: '2K',
            responseFormat: 'url',
            watermark: false,
            sequentialImageGeneration: 'auto',
            maxImages: 4,
            outputFormat: 'jpeg',
            background: 'transparent',
            seed: 42,
            guidanceScale: 7.5
        });

        expect(built).toEqual({
            size: '2K',
            response_format: 'url',
            watermark: false,
            background: 'transparent',
            output_format: 'png'
        });
        expect(built).not.toHaveProperty('sequential_image_generation');
        expect(built).not.toHaveProperty('sequential_image_generation_options');
        expect(built).not.toHaveProperty('seed');
        expect(built).not.toHaveProperty('guidance_scale');
    });

    it('builds sequential generation, web search, and optimize prompt params for Seedream 5.0 Lite', () => {
        expect(
            buildSeedreamProviderOptions(SEEDREAM_5_LITE_MODEL, {
                ...DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
                size: '3K',
                responseFormat: 'b64_json',
                watermark: true,
                sequentialImageGeneration: 'auto',
                maxImages: 99,
                outputFormat: 'png',
                optimizePromptMode: 'standard',
                webSearch: true
            })
        ).toEqual({
            size: '3K',
            response_format: 'b64_json',
            watermark: true,
            sequential_image_generation: 'auto',
            sequential_image_generation_options: { max_images: 15 },
            output_format: 'png',
            optimize_prompt_options: { mode: 'standard' },
            tools: [{ type: 'web_search' }]
        });
    });
});
