import {
    buildPolishPickerItems,
    clampSlashActiveIndex,
    detectSlashCommand,
    filterSlashTemplates,
    formatPromptHistoryTime
} from '@/components/editing-form/helpers';
import {
    buildModelConfigSummary,
    resolveModelUiCapabilities,
    resolveNextNormalizedEditSize
} from '@/components/editing-form/model-state-helpers';
import { DEFAULT_CONFIG } from '@/lib/config';
import { getImageModel } from '@/lib/model-registry';
import {
    buildSeedreamProviderOptions,
    DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
    getSeedreamCapabilityFlags
} from '@/lib/provider-advanced-options';
import type { PromptTemplateWithSource } from '@/types/prompt-template';
import { describe, expect, it } from 'vitest';

describe('editing-form pure helpers', () => {
    it('detects slash command tokens at cursor positions and ignores non-slash tokens', () => {
        expect(detectSlashCommand('/cine', 5)).toEqual({
            triggerStart: 0,
            query: 'cine',
            activeIndex: 0
        });
        expect(detectSlashCommand('a cat /port', 11)).toEqual({
            triggerStart: 6,
            query: 'port',
            activeIndex: 0
        });
        expect(detectSlashCommand('hello world', 11)).toBeNull();
        expect(detectSlashCommand('/foo bar', 8)).toBeNull();
    });

    it('clamps active slash command index safely without requiring effects', () => {
        expect(clampSlashActiveIndex(2, 5)).toBe(2);
        expect(clampSlashActiveIndex(5, 5)).toBe(0);
        expect(clampSlashActiveIndex(-1, 5)).toBe(0);
        expect(clampSlashActiveIndex(3, 0)).toBe(0);
    });

    it('filters templates by name, description, prompt, and category label', () => {
        const templates: PromptTemplateWithSource[] = [
            {
                id: 't1',
                name: 'Neon Portrait',
                description: 'Cyberpunk lighting',
                prompt: 'portrait under neon signs',
                categoryId: 'photo',
                source: 'default'
            },
            {
                id: 't2',
                name: 'Watercolor Cat',
                description: 'Soft brush',
                prompt: 'cat in watercolor',
                categoryId: 'custom',
                source: 'user'
            }
        ];
        const categories = new Map([
            ['photo', 'Photography'],
            ['custom', 'My Templates']
        ]);

        expect(filterSlashTemplates(templates, 'cyberpunk', categories).map((t) => t.id)).toEqual(['t1']);
        expect(filterSlashTemplates(templates, 'my templates', categories).map((t) => t.id)).toEqual(['t2']);
        expect(filterSlashTemplates(templates, '', categories)).toHaveLength(2);
    });

    it('builds polish picker items respecting custom prompts, built-in presets, and search filtering', () => {
        const t = (key: string, params?: Record<string, string | number | boolean | null | undefined>) =>
            `${key}:${JSON.stringify(params ?? {})}`;

        const items = buildPolishPickerItems({
            promptPolish: {
                ...DEFAULT_CONFIG.promptPolish,
                customPrompts: [
                    {
                        id: 'custom-1',
                        name: 'Studio Lighting Rule',
                        systemPrompt: 'Always use studio softbox lighting.'
                    }
                ]
            },
            configuredPolishPresetId: 'balanced',
            searchQuery: 'softbox',
            t
        });

        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
            id: 'custom-1',
            type: 'custom',
            label: 'Studio Lighting Rule'
        });
    });

    it('formats relative prompt history timestamps cleanly across supported locales', () => {
        const now = 1_700_000_000_000;
        expect(formatPromptHistoryTime(now - 5_000, 'en-US', now)).toBeTruthy();
        expect(formatPromptHistoryTime(now - 5 * 60_000, 'en-US', now)).toContain('5');
        expect(formatPromptHistoryTime(now - 2 * 60 * 60_000, 'en-US', now)).toContain('2');
        expect(formatPromptHistoryTime(now - 5_000, 'zh-CN', now)).toBeTruthy();
        expect(formatPromptHistoryTime(now - 5 * 60_000, 'zh-CN', now)).toContain('5');
    });

    it('normalizes legacy Gemini presets and unsupported sizes deterministically', () => {
        expect(
            resolveNextNormalizedEditSize({
                editModel: 'gemini-nano-banana-3',
                editSize: 'square',
                customImageModels: [],
                showOpenAIResolutionSizeControls: false,
                showGeminiResolutionSizeControls: true
            })
        ).toBe('1024x1024');

        expect(
            resolveNextNormalizedEditSize({
                editModel: 'gpt-image-2.6-sunburst',
                editSize: 'auto',
                customImageModels: [],
                showOpenAIResolutionSizeControls: true,
                showGeminiResolutionSizeControls: false
            })
        ).toBeNull();
    });

    it('builds config summary and streaming hints cleanly for GPT Image 2.6', () => {
        const t = (key: string, params?: Record<string, string | number | boolean | null | undefined>) =>
            params ? `${key}:${JSON.stringify(params)}` : key;
        const summary = buildModelConfigSummary({
            isVisionTextMode: false,
            isImageEditMode: false,
            hasVisionTextModelBinding: false,
            selectedVisionTextEndpointName: '',
            selectedVisionTextModelLabel: '',
            visionTextTaskType: 'image_description',
            visionTextDetail: 'auto',
            selectedImageEndpointName: 'OpenAI Default',
            selectedProvider: 'openai',
            modelDefinition: getImageModel('gpt-image-2.6-sunburst', []),
            seedreamSize: '',
            sensenovaSize: '',
            editSize: 'auto',
            editCustomWidth: 1024,
            editCustomHeight: 1024,
            editQuality: 'xhigh',
            editImageCount: 2,
            customSizeInvalid: false,
            providerOptionsInvalid: false,
            t
        });

        expect(summary.configSummaryNeedsAttention).toBe(false);
        expect(summary.streamingDisabled).toBe(true);
        expect(summary.streamingHint).toBe('editingForm.streamingOnlySingleImage');
        expect(summary.configSummaryText).toContain('OpenAI Default');
    });

    it('resolves 2026-12 model UI capabilities for GPT Image 2.6, Nano Banana 3, and Seedream 5.5', () => {
        const gpt26Caps = resolveModelUiCapabilities({
            editModel: 'gpt-image-2.6-sunburst',
            modelDefinition: getImageModel('gpt-image-2.6-sunburst', []),
            selectedProvider: 'openai',
            effectiveTaskMode: 'image-generate',
            isImageEditMode: false,
            outputFormat: 'png'
        });
        expect(gpt26Caps.modelTier).toBe('flagship');
        expect(gpt26Caps.qualityOptions).toEqual(['auto', 'low', 'medium', 'high', 'xhigh', 'max']);
        expect(gpt26Caps.complexityOptions).toEqual(['low', 'medium', 'high']);
        expect(gpt26Caps.showComplexityControls).toBe(true);
        expect(gpt26Caps.showBackgroundControls).toBe(true);
        expect(gpt26Caps.uiOutputFormats).toEqual(['png', 'jpeg', 'webp']);
        expect(gpt26Caps.transparentDisallowsJpeg).toBe(true);
        expect(gpt26Caps.modelUiNoteKey).toBe('models.notes.gptImage26Generate');

        const nb3Def = getImageModel('gemini-nano-banana-3', []);
        expect(nb3Def.supportsMask).toBe(true);
        const nb3Caps = resolveModelUiCapabilities({
            editModel: 'gemini-nano-banana-3',
            modelDefinition: nb3Def,
            selectedProvider: 'google',
            effectiveTaskMode: 'image-generate',
            isImageEditMode: false,
            outputFormat: 'png'
        });
        expect(nb3Caps.modelTier).toBe('flagship');
        expect(nb3Caps.geminiThinkingLevels).toEqual(['minimal', 'medium', 'high']);
        expect(nb3Caps.supportsGeminiGoogleSearch).toBe(true);
        expect(nb3Caps.showBackgroundControls).toBe(true);
        expect(nb3Caps.geminiSizeOptions.some((opt) => opt.tier === '8K')).toBe(true);
        expect(nb3Caps.geminiSizeOptions.some((opt) => opt.ratio === '1:8')).toBe(true);

        const seedream55Flags = getSeedreamCapabilityFlags('doubao-seedream-5-5-261028');
        expect(seedream55Flags.supportsSequentialGeneration).toBe(false);
        expect(seedream55Flags.supportsBackground).toBe(true);
        expect(seedream55Flags.supportsSeed).toBe(false);
        expect(seedream55Flags.supportsGuidanceScale).toBe(false);
        const seedream55Payload = buildSeedreamProviderOptions('doubao-seedream-5-5-261028', {
            ...DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
            sequentialImageGeneration: 'auto',
            background: 'transparent',
            outputFormat: 'jpeg'
        });
        expect(seedream55Payload.sequential_image_generation).toBeUndefined();
        expect(seedream55Payload.background).toBe('transparent');
        expect(seedream55Payload.output_format).toBe('png');
    });
});
