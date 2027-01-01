import { DEFAULT_IMAGE_FORM_PREFERENCES, normalizeImageFormPreferences } from '@/lib/form-preferences';
import { describe, expect, it } from 'vitest';

describe('normalizeImageFormPreferences', () => {
    it('defaults to gpt-image-2.6-sunburst and high complexity', () => {
        expect(DEFAULT_IMAGE_FORM_PREFERENCES.model).toBe('gpt-image-2.6-sunburst');
        expect(DEFAULT_IMAGE_FORM_PREFERENCES.complexity).toBe('high');
        expect(normalizeImageFormPreferences(null)).toEqual(DEFAULT_IMAGE_FORM_PREFERENCES);
    });

    it('preserves GPT Image 2.6 extended quality tiers and complexity', () => {
        const xhigh = normalizeImageFormPreferences({
            model: 'gpt-image-2.6-sunburst',
            quality: 'xhigh',
            complexity: 'medium'
        });
        expect(xhigh.quality).toBe('xhigh');
        expect(xhigh.complexity).toBe('medium');

        const max = normalizeImageFormPreferences({
            model: 'gpt-image-2.6-flare',
            quality: 'max',
            complexity: 'low'
        });
        expect(max.quality).toBe('max');
        expect(max.complexity).toBe('low');

        const fallback = normalizeImageFormPreferences({
            quality: 'invalid',
            complexity: 'invalid'
        });
        expect(fallback.quality).toBe('auto');
        expect(fallback.complexity).toBe('high');
    });

    it('preserves scenario-selected sizes when the marker matches the stored size', () => {
        const preferences = normalizeImageFormPreferences({
            model: 'gpt-image-2.6-sunburst',
            size: '1536x2048',
            scenarioSelectedSize: '1536x2048'
        });

        expect(preferences.size).toBe('1536x2048');
        expect(preferences.scenarioSelectedSize).toBe('1536x2048');
    });

    it('clears stale scenario-selected markers when they no longer match the size', () => {
        const preferences = normalizeImageFormPreferences({
            model: 'gpt-image-2.6-sunburst',
            size: '1536x2048',
            scenarioSelectedSize: '2048x1536'
        });

        expect(preferences.size).toBe('1536x2048');
        expect(preferences.scenarioSelectedSize).toBeNull();
    });

    it('does not treat legacy size presets as scenario-selected sizes', () => {
        const preferences = normalizeImageFormPreferences({
            model: 'gpt-image-2.6-sunburst',
            size: 'auto',
            scenarioSelectedSize: 'auto'
        });

        expect(preferences.size).toBe('auto');
        expect(preferences.scenarioSelectedSize).toBeNull();
    });
});
