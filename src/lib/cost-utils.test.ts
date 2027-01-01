import { describe, expect, it } from 'vitest';
import { calculateApiCost, getModelRates } from './cost-utils';

describe('cost-utils model rates and calculation', () => {
    it('reads model rates from shared/model-specs.json for 2026-12 models', () => {
        const sunburst26 = getModelRates('gpt-image-2.6-sunburst');
        const flare26 = getModelRates('gpt-image-2.6-flare');
        const sunburst25 = getModelRates('gpt-image-2.5-sunburst');
        const nanoBanana3 = getModelRates('gemini-nano-banana-3');

        expect(sunburst26.textInputPerMillion).toBe(5);
        expect(sunburst26.imageInputPerMillion).toBe(8);
        expect(sunburst26.imageOutputPerMillion).toBe(30);
        expect(flare26).toEqual(sunburst26);
        expect(sunburst25).toEqual(sunburst26);

        expect(nanoBanana3.textInputPerMillion).toBe(0);
        expect(nanoBanana3.imageOutputPerMillion).toBe(0);
    });

    it('calculates API cost accurately for gpt-image-2.6 and gpt-image-2.5 models', () => {
        const usage = {
            input_tokens_details: {
                text_tokens: 1000,
                image_tokens: 2000
            },
            output_tokens: 500
        };

        const costSunburst = calculateApiCost(usage, 'gpt-image-2.6-sunburst');
        const costFlare = calculateApiCost(usage, 'gpt-image-2.6-flare');
        const costSunburst25 = calculateApiCost(usage, 'gpt-image-2.5-sunburst');

        expect(costSunburst).toEqual({
            estimated_cost_usd: 0.036,
            text_input_tokens: 1000,
            image_input_tokens: 2000,
            image_output_tokens: 500
        });
        expect(costFlare).toEqual(costSunburst);
        expect(costSunburst25).toEqual(costSunburst);
    });
});
