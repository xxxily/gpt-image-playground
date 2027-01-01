import {
    DEFAULT_IMAGE_MODEL,
    GEMINI_NANO_BANANA_2_MODEL,
    GEMINI_NANO_BANANA_3_MODEL,
    GEMINI_NANO_BANANA_PRO_MODEL,
    SEEDREAM_5_5_MODEL,
    SEEDREAM_5_LITE_MODEL,
    SEEDREAM_5_MODEL,
    SENSENOVA_U1_FAST_MODEL,
    getFirstImageModelForProvider,
    getImageModel,
    getImageModelProviderGroups,
    getModelProvider,
    normalizeCustomImageModels
} from './model-registry';
import { describe, expect, it } from 'vitest';

describe('model registry provider metadata (v3 single source of truth)', () => {
    it('sets 2026-12 flagship models as provider defaults', () => {
        expect(DEFAULT_IMAGE_MODEL).toBe('gpt-image-2.6-sunburst');
        expect(GEMINI_NANO_BANANA_3_MODEL).toBe('gemini-nano-banana-3');
        expect(SEEDREAM_5_5_MODEL).toBe('doubao-seedream-5-5-261028');
        expect(SENSENOVA_U1_FAST_MODEL).toBe('sensenova-u1-fast');
    });

    it('registers gpt-image-2.6-sunburst, gpt-image-2.6-flare, and gpt-image-2.5-sunburst with background support', () => {
        for (const modelId of ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst'] as const) {
            const model = getImageModel(modelId);
            expect(model.provider).toBe('openai');
            expect(model.providerLabel).toBe('OpenAI');
            expect(model.supportsStreaming).toBe(true);
            expect(model.supportsEditing).toBe(true);
            expect(model.supportsMask).toBe(true);
            expect(model.supportsCustomSize).toBe(true);
            expect(model.supportsQuality).toBe(true);
            expect(model.supportsOutputFormat).toBe(true);
            expect(model.supportsBackground).toBe(true);
            expect(model.supportsModeration).toBe(true);
            expect(model.supportsCompression).toBe(true);
        }
    });

    it('registers SenseNova U1 Fast as a first-class custom-size provider model', () => {
        const model = getImageModel(SENSENOVA_U1_FAST_MODEL);

        expect(model.provider).toBe('sensenova');
        expect(model.providerLabel).toBe('SenseNova');
        expect(model.supportsCustomSize).toBe(true);
        expect(model.supportsQuality).toBe(false);
        expect(model.supportsOutputFormat).toBe(false);
        expect(model.supportsEditing).toBe(false);
        expect(model.defaultSize).toBe('2752x1536');
        expect(model.sizePresets).toEqual({
            square: '2048x2048',
            landscape: '2752x1536',
            portrait: '1536x2752'
        });
    });

    it('registers Gemini Nano Banana 3 with mask + background support and Nano Banana 2 with 1K ratio presets', () => {
        const nb3 = getImageModel(GEMINI_NANO_BANANA_3_MODEL);
        expect(nb3.provider).toBe('google');
        expect(nb3.supportsEditing).toBe(true);
        expect(nb3.supportsMask).toBe(true);
        expect(nb3.supportsBackground).toBe(true);
        expect(nb3.sizePresets).toEqual({
            square: '2048x2048',
            landscape: '2528x1696',
            portrait: '1696x2528'
        });

        const nb2 = getImageModel(GEMINI_NANO_BANANA_2_MODEL);
        expect(nb2.provider).toBe('google');
        expect(nb2.supportsEditing).toBe(true);
        expect(nb2.supportsMask).toBe(false);
        expect(nb2.supportsCustomSize).toBe(false);
        expect(nb2.sizePresets).toEqual({
            square: '1024x1024',
            landscape: '1264x848',
            portrait: '848x1264'
        });
    });

    it('registers Seedream 5.5, 5.0, and 5.0 Lite with Ark defaults and background flag on 5.5', () => {
        const s55 = getImageModel(SEEDREAM_5_5_MODEL);
        expect(s55.provider).toBe('seedream');
        expect(s55.providerLabel).toBe('Seedream');
        expect(s55.supportsCustomSize).toBe(true);
        expect(s55.supportsQuality).toBe(false);
        expect(s55.supportsOutputFormat).toBe(true);
        expect(s55.supportsBackground).toBe(true);
        expect(s55.supportsEditing).toBe(true);
        expect(s55.defaultSize).toBe('2K');
        expect(s55.providerOptions).toEqual({ response_format: 'url', watermark: false });

        // Alias resolution preserves requested ID while inheriting spec capabilities
        const s55Alias = getImageModel('doubao-seedream-5-5');
        expect(s55Alias.id).toBe('doubao-seedream-5-5');
        expect(s55Alias.provider).toBe('seedream');
        expect(s55Alias.supportsBackground).toBe(true);

        const s50 = getImageModel(SEEDREAM_5_MODEL);
        expect(s50.supportsBackground).toBe(false);
        expect(s50.supportsOutputFormat).toBe(true);
        expect(s50.defaultSize).toBe('2K');

        const s50Lite = getImageModel(SEEDREAM_5_LITE_MODEL);
        expect(s50Lite.supportsBackground).toBe(false);
        expect(s50Lite.supportsOutputFormat).toBe(true);
        expect(s50Lite.defaultSize).toBe('2K');
    });

    it('infers SenseNova and Seedream providers for unknown model IDs', () => {
        expect(getModelProvider('sensenova-future-model')).toBe('sensenova');
        expect(getModelProvider('doubao-seedream-future')).toBe('seedream');
        expect(getModelProvider('dola-seedream-future')).toBe('seedream');
        expect(getModelProvider('doubao-seededit-future')).toBe('seedream');
    });

    it('groups v3 built-in and custom models by provider without legacy retired models', () => {
        const groups = getImageModelProviderGroups([
            { id: 'vendor-seedream-plus', provider: 'seedream', label: 'Vendor Seedream Plus' },
            { id: 'vendor-google-image', provider: 'google', label: 'Vendor Google Image' }
        ]);

        expect(groups.map((group) => group.provider)).toEqual(['openai', 'google', 'seedream', 'sensenova']);
        expect(groups.find((group) => group.provider === 'openai')?.models.map((model) => model.id)).toEqual([
            'gpt-image-2.6-sunburst',
            'gpt-image-2.6-flare',
            'gpt-image-2.5-sunburst'
        ]);
        expect(groups.find((group) => group.provider === 'google')?.models.map((model) => model.id)).toEqual([
            GEMINI_NANO_BANANA_3_MODEL,
            GEMINI_NANO_BANANA_2_MODEL,
            GEMINI_NANO_BANANA_PRO_MODEL,
            'vendor-google-image'
        ]);
        expect(groups.find((group) => group.provider === 'seedream')?.models.map((model) => model.id)).toEqual([
            SEEDREAM_5_5_MODEL,
            SEEDREAM_5_MODEL,
            SEEDREAM_5_LITE_MODEL,
            'vendor-seedream-plus'
        ]);
        expect(getFirstImageModelForProvider('sensenova')?.id).toBe(SENSENOVA_U1_FAST_MODEL);
    });
});

describe('custom image model normalization', () => {
    it('preserves custom model capabilities, size presets, default size, and provider params', () => {
        expect(
            normalizeCustomImageModels([
                {
                    id: 'vendor-xl-image',
                    provider: 'openai',
                    label: 'Vendor XL',
                    capabilities: {
                        supportsCustomSize: true,
                        supportsStreaming: true,
                        supportsOutputFormat: true,
                        supportsCompression: false
                    },
                    sizePresets: {
                        square: '2048x2048',
                        landscape: '2304x1296',
                        portrait: '1296x2304'
                    },
                    defaultSize: '2304x1296',
                    providerOptions: {
                        watermark: false,
                        nested: { style: 'infographic' }
                    }
                }
            ])
        ).toEqual([
            {
                id: 'vendor-xl-image',
                provider: 'openai',
                label: 'Vendor XL',
                capabilities: {
                    supportsStreaming: true,
                    supportsCustomSize: true,
                    supportsOutputFormat: true,
                    supportsCompression: false
                },
                sizePresets: {
                    square: '2048x2048',
                    landscape: '2304x1296',
                    portrait: '1296x2304'
                },
                defaultSize: '2304x1296',
                providerOptions: {
                    watermark: false,
                    nested: { style: 'infographic' }
                }
            }
        ]);
    });

    it('turns custom capabilities into model definition flags', () => {
        const customModels = normalizeCustomImageModels([
            {
                id: 'custom-size-model',
                provider: 'openai',
                capabilities: { supportsCustomSize: true, supportsMask: false }
            }
        ]);

        const definition = getImageModel('custom-size-model', customModels);
        expect(definition.supportsCustomSize).toBe(true);
        expect(definition.supportsMask).toBe(false);
        expect(definition.custom).toBe(true);
    });

    it('rejects non-json provider options for custom models', () => {
        expect(
            normalizeCustomImageModels([
                {
                    id: 'bad-options-model',
                    provider: 'openai',
                    providerOptions: { ok: true, nope: undefined }
                }
            ])
        ).toEqual([{ id: 'bad-options-model', provider: 'openai' }]);
    });
});
