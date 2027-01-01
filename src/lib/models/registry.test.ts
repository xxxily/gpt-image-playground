import rawModelSpecsJson from '../../../shared/model-specs.json';
import {
    estimateImageTokenCost,
    filterForbiddenGeminiParams,
    getAllModelSpecs,
    getDefaultModelId,
    getDefaultModelSpec,
    getEffectiveImageReferenceLimits,
    getGeminiSizeMappings,
    getGeminiSizeOptionsForModel,
    getModelPricing,
    getModelSpecsByTask,
    getModelSpecsByVendor,
    getModelSpecsDocument,
    getModelsWithPricing,
    inferDiscoveredModelCapabilities,
    modelSpecsDocumentSchema,
    normalizeModelVendorId,
    resolveGeminiImageConfigFromSize,
    resolveModelSpec
} from '@/lib/models';
import { describe, expect, it } from 'vitest';

describe('shared/model-specs.json single source of truth', () => {
    it('validates against the strict Zod v4 schema and schemaVersion=1', () => {
        const parsed = modelSpecsDocumentSchema.parse(rawModelSpecsJson);
        expect(parsed.schemaVersion).toBe(1);
        expect(parsed.models.length).toBeGreaterThanOrEqual(20);
        expect(getModelSpecsDocument()).toEqual(parsed);
    });

    it('guarantees globally unique model IDs and aliases (case-insensitive)', () => {
        const seen = new Map<string, string>();
        for (const model of getAllModelSpecs()) {
            const idKey = model.id.toLowerCase();
            expect(seen.has(idKey), `Duplicate model id: ${model.id}`).toBe(false);
            seen.set(idKey, model.id);

            for (const alias of model.aliases) {
                const aliasKey = alias.toLowerCase();
                expect(
                    seen.has(aliasKey),
                    `Alias "${alias}" on "${model.id}" collides with "${seen.get(aliasKey)}"`
                ).toBe(false);
                seen.set(aliasKey, model.id);
            }
        }
    });

    it('ensures every task default and providerDefault resolves to an existing model supporting that task', () => {
        const doc = getModelSpecsDocument();
        for (const [task, modelId] of Object.entries(doc.defaults)) {
            const spec = resolveModelSpec(modelId);
            expect(spec, `Default model "${modelId}" for task "${task}" not found`).not.toBeNull();
            expect(spec?.tasks).toContain(task);
        }

        for (const [vendor, taskMap] of Object.entries(doc.providerDefaults)) {
            for (const [task, modelId] of Object.entries(taskMap ?? {})) {
                const spec = resolveModelSpec(modelId);
                expect(spec, `Provider default "${vendor}.${task}" -> "${modelId}" not found`).not.toBeNull();
                expect(spec?.vendor).toBe(vendor);
                expect(spec?.tasks).toContain(task);
            }
        }
    });

    it('enforces D1 / D5 locked default models across all domains and vendors', () => {
        expect(getDefaultModelId('image.generate')).toBe('gpt-image-2.6-sunburst');
        expect(getDefaultModelId('image.edit')).toBe('gpt-image-2.6-sunburst');
        expect(getDefaultModelId('image.generate', 'google')).toBe('gemini-nano-banana-3');
        expect(getDefaultModelId('image.generate', 'volcengine')).toBe('doubao-seedream-5-5-261028');
        expect(getDefaultModelId('image.generate', 'seedream')).toBe('doubao-seedream-5-5-261028');
        expect(getDefaultModelId('image.generate', 'sensenova')).toBe('sensenova-u1-fast');

        expect(getDefaultModelId('vision.text')).toBe('gpt-5.6-terra');
        expect(getDefaultModelId('prompt.polish')).toBe('gpt-5.6-terra');
        expect(getDefaultModelId('prompt.batchPlan')).toBe('gpt-5.6-terra');
        expect(getDefaultModelId('vision.text', 'anthropic')).toBe('claude-sonnet-5-6');
        expect(getDefaultModelId('prompt.polish', 'anthropic')).toBe('claude-sonnet-5-6');
        expect(getDefaultModelId('vision.text', 'google')).toBe('gemini-4-neon');

        expect(getDefaultModelId('video.generate')).toBe('wan3.0-video');
        expect(getDefaultModelId('video.imageToVideo')).toBe('wan3.0-video');
        expect(getDefaultModelSpec('video.generate', 'aliyun')?.id).toBe('wan3.0-video');
    });

    it('resolves aliases and vendor-namespaced IDs from aggregator relays', () => {
        expect(resolveModelSpec('openai/gpt-image-2.6-sunburst')?.id).toBe('gpt-image-2.6-sunburst');
        expect(resolveModelSpec('google/gemini-nano-banana-3')?.id).toBe('gemini-nano-banana-3');
        expect(resolveModelSpec('doubao-seedream-5-5')?.id).toBe('doubao-seedream-5-5-261028');
        expect(resolveModelSpec('dola-seedream-5-5-261028')?.id).toBe('doubao-seedream-5-5-261028');
        expect(resolveModelSpec('volcengine/doubao-seedream-5-5')?.id).toBe('doubao-seedream-5-5-261028');
        expect(resolveModelSpec('gpt-5.6')?.id).toBe('gpt-5.6-sol');
        expect(resolveModelSpec('openai/gpt-5.6')?.id).toBe('gpt-5.6-sol');
        expect(resolveModelSpec('gemini-nano-banana-2.1')?.id).toBe('gemini-3.1-flash-image-preview');
        expect(resolveModelSpec('unknown-model-xyz')).toBeNull();
    });
});

describe('verified protocol constraints (4 critical fixes + D2 staging)', () => {
    it('enforces OpenAI GPT Image 2.6 & 2.5 constraints (background, 6 quality tiers, complexity, D2 UI outputFormats, 16 refs)', () => {
        const sunburst26 = resolveModelSpec('gpt-image-2.6-sunburst');
        const flare26 = resolveModelSpec('gpt-image-2.6-flare');
        const sunburst25 = resolveModelSpec('gpt-image-2.5-sunburst');

        expect(sunburst26?.image?.supportsBackground).toBe(true);
        expect(sunburst26?.image?.backgroundOptions).toEqual(['auto', 'opaque', 'transparent']);
        expect(sunburst26?.image?.qualityOptions).toEqual(['auto', 'low', 'medium', 'high', 'xhigh', 'max']);
        expect(sunburst26?.image?.complexityOptions).toEqual(['low', 'medium', 'high']);
        expect(sunburst26?.image?.outputFormats).toEqual(['png', 'jpeg', 'webp', 'svg', 'gif']);
        expect(sunburst26?.image?.uiOutputFormats).toEqual(['png', 'jpeg', 'webp']);
        expect(sunburst26?.image?.nonStreamingOutputFormats).toEqual(['svg', 'gif']);
        expect(sunburst26?.image?.referenceLimits.maxCount).toBe(16);

        expect(flare26?.image?.supportsBackground).toBe(true);
        expect(flare26?.image?.qualityOptions).toContain('xhigh');
        expect(flare26?.image?.qualityOptions).toContain('max');
        expect(flare26?.image?.uiOutputFormats).toEqual(['png', 'jpeg', 'webp']);
        expect(flare26?.image?.referenceLimits.maxCount).toBe(16);

        expect(sunburst25?.image?.supportsBackground).toBe(true);
        expect(sunburst25?.image?.referenceLimits.maxCount).toBe(16);
    });

    it('enforces Gemini Nano Banana 3 constraints (imageConfig, 1K-8K, 1:8~8:1, binary-mask, 14 refs, thinking, search, forbiddenParams)', () => {
        const nb3 = resolveModelSpec('gemini-nano-banana-3');
        expect(nb3?.nativeProtocol).toBe('gemini-generate-content');
        expect(nb3?.image?.maskMode).toBe('binary-mask');
        expect(nb3?.image?.supportsBackground).toBe(true);
        expect(nb3?.image?.backgroundOptions).toEqual(['auto', 'opaque', 'transparent']);
        expect(nb3?.image?.referenceLimits.maxCount).toBe(14);
        expect(nb3?.image?.referenceLimits.maxTotalBytes).toBe(20 * 1024 * 1024);

        expect(nb3?.image?.sizePolicy.kind).toBe('aspect-and-tier');
        if (nb3?.image?.sizePolicy.kind === 'aspect-and-tier') {
            expect(nb3.image.sizePolicy.tiers).toEqual(['1K', '2K', '4K', '8K']);
            expect(nb3.image.sizePolicy.ratios).toContain('1:8');
            expect(nb3.image.sizePolicy.ratios).toContain('8:1');
            expect(nb3.image.sizePolicy.ratios).toHaveLength(14);
        }

        const ext = nb3?.image?.providerExtensions;
        expect(ext?.geminiImageConfigField).toBe('imageConfig');
        expect(ext?.geminiThinkingLevels).toEqual(['minimal', 'medium', 'high']);
        expect(ext?.geminiGoogleSearch).toBe(true);
        expect(ext?.geminiRequireGlobalLocationOnVertex).toBe(true);
        expect(ext?.forbiddenParams).toEqual([
            'maxOutputTokens',
            'temperature',
            'topP',
            'topK',
            'seed',
            'logprobs',
            'responseLogprobs'
        ]);

        const sanitized = filterForbiddenGeminiParams(
            {
                responseModalities: ['IMAGE'],
                maxOutputTokens: 2048,
                temperature: 0.7,
                topP: 0.9,
                topK: 40,
                seed: 42,
                logprobs: true,
                responseLogprobs: true,
                imageConfig: { aspectRatio: '16:9', imageSize: '4K' }
            },
            'gemini-nano-banana-3'
        );
        expect(sanitized).toEqual({
            responseModalities: ['IMAGE'],
            imageConfig: { aspectRatio: '16:9', imageSize: '4K' }
        });

        expect(getGeminiSizeMappings().rows).toHaveLength(14);
        expect(resolveGeminiImageConfigFromSize('1024x1024')).toEqual({ aspectRatio: '1:1', imageSize: '1K' });
        expect(resolveGeminiImageConfigFromSize('8192x8192')).toEqual({ aspectRatio: '1:1', imageSize: '8K' });
        expect(resolveGeminiImageConfigFromSize('3392x5056')).toEqual({ aspectRatio: '2:3', imageSize: '4K' });
        expect(resolveGeminiImageConfigFromSize('1536x1024')).toEqual({ aspectRatio: '3:2', imageSize: '1K' });
        expect(resolveGeminiImageConfigFromSize('auto')).toBeNull();
        expect(getGeminiSizeOptionsForModel('gemini-nano-banana-3')).toHaveLength(56);
        expect(getGeminiSizeOptionsForModel('gemini-3.1-flash-image-preview')).toHaveLength(56);
    });

    it('enforces Seedream 5.5 constraints (no sequential_image_generation, 10 refs, transparent requires png, 1K-4K) vs 5.0-lite combined limit', () => {
        const s55 = resolveModelSpec('doubao-seedream-5-5-261028');
        expect(s55?.image?.providerExtensions?.seedreamSequentialGeneration).toBe(false);
        expect(s55?.image?.supportsBackground).toBe(true);
        expect(s55?.image?.backgroundOptions).toEqual(['auto', 'opaque', 'transparent']);
        expect(s55?.image?.transparentRequiresFormat).toBe('png');
        expect(s55?.image?.referenceLimits.maxCount).toBe(10);
        if (s55?.image?.sizePolicy.kind === 'aspect-and-tier') {
            expect(s55.image.sizePolicy.tiers).toEqual(['1K', '1.5K', '2K', '4K']);
        }
        expect(getEffectiveImageReferenceLimits('doubao-seedream-5-5', 4)?.effectiveMaxCount).toBe(10);

        const s5Lite = resolveModelSpec('doubao-seedream-5.0-lite');
        expect(s5Lite?.image?.providerExtensions?.seedreamSequentialGeneration).toBe(true);
        expect(s5Lite?.image?.referenceLimits.combinedOutputLimit).toBe(15);
        expect(getEffectiveImageReferenceLimits('doubao-seedream-5.0-lite', 1)?.effectiveMaxCount).toBe(14);
        expect(getEffectiveImageReferenceLimits('doubao-seedream-5.0-lite', 5)?.effectiveMaxCount).toBe(10);
        expect(getEffectiveImageReferenceLimits('doubao-seedream-5.0-lite', 15)?.effectiveMaxCount).toBe(0);
    });

    it('enforces DashScope Wan 3.0 unified endpoint and video spec', () => {
        const wan3 = resolveModelSpec('wan3.0-video');
        expect(wan3?.nativeProtocol).toBe('dashscope-video-generation');
        expect(wan3?.video?.submitPath).toBe('/api/v1/services/aigc/video-generation/video-synthesis');
        expect(wan3?.video?.maxDurationSeconds).toBe(30);
        expect(wan3?.video?.nativeAudio).toBe(true);
        expect(wan3?.video?.resolutions).toEqual(['480P', '720P', '1080P']);
    });
});

describe('filtering, discovery inference, and dynamic pricing', () => {
    it('filters models by task and vendor cleanly', () => {
        const openaiImageModels = getModelSpecsByTask('image.generate', { vendor: 'openai' });
        expect(openaiImageModels.map((m) => m.id)).toEqual([
            'gpt-image-2.6-sunburst',
            'gpt-image-2.6-flare',
            'gpt-image-2.5-sunburst'
        ]);

        const anthropicModels = getModelSpecsByVendor('anthropic-compatible');
        expect(anthropicModels.map((m) => m.id)).toEqual([
            'claude-sonnet-5-6',
            'claude-opus-5-6',
            'claude-haiku-5-5'
        ]);
        expect(normalizeModelVendorId('volcengine-ark')).toBe('volcengine');
        expect(normalizeModelVendorId('unknown-vendor')).toBeNull();
    });

    it('infers capabilities accurately for built-in, aliased, and discovered remote models', () => {
        const exact = inferDiscoveredModelCapabilities('gpt-image-2.6-sunburst');
        expect(exact.matchedSpecId).toBe('gpt-image-2.6-sunburst');
        expect(exact.confidence).toBe('high');
        expect(exact.features?.background).toBe(true);

        const custom26 = inferDiscoveredModelCapabilities('openai/gpt-image-2.6-experimental');
        expect(custom26.matchedRuleId).toBe('openai-gpt-image-2.6');
        expect(custom26.tasks).toContain('image.maskEdit');
        expect(custom26.features?.background).toBe(true);

        const nb3Upscale = inferDiscoveredModelCapabilities('gemini-nano-banana-3-upscale');
        expect(nb3Upscale.matchedRuleId).toBe('google-nano-banana-3');
        expect(nb3Upscale.vendor).toBe('google');
        expect(nb3Upscale.tasks).toContain('image.edit');

        const seedream55Custom = inferDiscoveredModelCapabilities('dola-seedream-5-5-preview');
        expect(seedream55Custom.matchedRuleId).toBe('volcengine-seedream-5.5');
        expect(seedream55Custom.features?.background).toBe(true);

        const wan3Custom = inferDiscoveredModelCapabilities('wan3.0-video-ultra');
        expect(wan3Custom.matchedRuleId).toBe('aliyun-wan-3-video');
        expect(wan3Custom.tasks).toContain('video.generate');
        expect(wan3Custom.tasks).toContain('video.extend');

        const flux2 = inferDiscoveredModelCapabilities('black-forest-labs/flux-2-pro');
        expect(flux2.matchedRuleId).toBe('bfl-flux-2');
        expect(flux2.tasks).toContain('image.generate');

        const qwenImg = inferDiscoveredModelCapabilities('alibaba/qwen-image-3.0-pro');
        expect(qwenImg.matchedRuleId).toBe('alibaba-qwen-image');
        expect(qwenImg.vendor).toBe('aliyun');

        const grokImg = inferDiscoveredModelCapabilities('xai/grok-imagine-image-2.0');
        expect(grokImg.matchedRuleId).toBe('xai-grok-imagine-image');
        expect(grokImg.vendor).toBe('xai');

        const gpt56 = inferDiscoveredModelCapabilities('gpt-5.6-custom');
        expect(gpt56.matchedRuleId).toBe('openai-gpt-5.6-multimodal');
        expect(gpt56.tasks).toContain('vision.text');
        expect(gpt56.tasks).toContain('prompt.polish');

        const claude56 = inferDiscoveredModelCapabilities('claude-sonnet-5-6-20261221');
        expect(claude56.matchedRuleId).toBe('anthropic-claude-5');
        expect(claude56.vendor).toBe('anthropic');

        const gemini4 = inferDiscoveredModelCapabilities('gemini-4-pro-exp');
        expect(gemini4.matchedRuleId).toBe('google-gemini-multimodal');
        expect(gemini4.vendor).toBe('google');

        const fallbackChat = inferDiscoveredModelCapabilities('my-internal-llm', {
            provider: 'openai-compatible',
            protocol: 'openai-chat-completions'
        });
        expect(fallbackChat.tasks).toContain('prompt.polish');
        expect(fallbackChat.confidence).toBe('medium');

        const unknown = inferDiscoveredModelCapabilities('opaque-model-id');
        expect(unknown.tasks).toEqual([]);
        expect(unknown.confidence).toBe('low');
    });

    it('calculates image token costs dynamically from model pricing specs', () => {
        expect(getModelPricing('gpt-image-2.6-sunburst')?.imageOutputPerMillion).toBe(30);
        expect(getModelsWithPricing().length).toBeGreaterThanOrEqual(10);

        const cost = estimateImageTokenCost(
            {
                input_tokens_details: {
                    text_tokens: 1_000,
                    image_tokens: 2_000
                },
                output_tokens: 4_000
            },
            'gpt-image-2.6-sunburst'
        );
        // 1000*5/1M (0.005) + 2000*8/1M (0.016) + 4000*30/1M (0.12) = 0.141
        expect(cost).toEqual({
            estimated_cost_usd: 0.141,
            text_input_tokens: 1_000,
            image_input_tokens: 2_000,
            image_output_tokens: 4_000
        });

        const geminiCost = estimateImageTokenCost(
            {
                input_tokens_details: { text_tokens: 1_000, image_tokens: 0 },
                output_tokens: 2_000
            },
            'gemini-nano-banana-3'
        );
        expect(geminiCost?.estimated_cost_usd).toBe(0);
        expect(estimateImageTokenCost(null, 'gpt-image-2.6-sunburst')).toBeNull();
    });
});
