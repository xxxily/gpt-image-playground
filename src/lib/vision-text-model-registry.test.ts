import { describe, expect, it } from 'vitest';
import {
    DEFAULT_VISION_TEXT_MODEL,
    VISION_TEXT_MODELS,
    VISION_TEXT_MODEL_IDS,
    getVisionTextModelDefinition
} from './vision-text-model-registry';

describe('vision-text-model-registry (v3 single source of truth)', () => {
    it('defaults to gpt-5.6-terra and exposes OpenAI 5.6, Anthropic 5.6, and Google Gemini 4 models', () => {
        expect(DEFAULT_VISION_TEXT_MODEL).toBe('gpt-5.6-terra');
        expect(VISION_TEXT_MODEL_IDS).toEqual(
            expect.arrayContaining([
                'gpt-5.6-terra',
                'gpt-5.6-sol',
                'gpt-5.6-luna',
                'gpt-5.5',
                'claude-sonnet-5-6',
                'claude-opus-5-6',
                'claude-haiku-5-5',
                'gemini-4-neon',
                'gemini-4-carbon',
                'gemini-3.5-flash-lite'
            ])
        );
        expect(VISION_TEXT_MODELS.find((m) => m.id === 'gemini-4-neon')?.providerKind).toBe('google-gemini');
        expect(VISION_TEXT_MODELS.find((m) => m.id === 'claude-sonnet-5-6')?.providerKind).toBe('anthropic');
    });

    it('resolves aliases from shared/model-specs.json', () => {
        const aliased = getVisionTextModelDefinition('gpt-5.6');
        expect(aliased.id).toBe('gpt-5.6');
        expect(aliased.providerKind).toBe('openai');
        expect(aliased.supportsStructuredOutput).toBe(true);
    });
});
