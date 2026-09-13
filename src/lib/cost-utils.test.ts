import { describe, expect, it } from 'vitest';
import { calculateApiCost, getModelRates } from './cost-utils';

describe('cost-utils model rates and calculation', () => {
    it('returns consistent rates for gpt-image-2, gpt-image-2.5-flare, and gpt-image-2.5-sunburst', () => {
        const baseRates = getModelRates('gpt-image-2');
        const flareRates = getModelRates('gpt-image-2.5-flare');
        const sunburstRates = getModelRates('gpt-image-2.5-sunburst');

        expect(flareRates).toEqual(baseRates);
        expect(sunburstRates).toEqual(baseRates);
        expect(flareRates.textInputPerMillion).toBe(5);
        expect(flareRates.imageInputPerMillion).toBe(8);
        expect(flareRates.imageOutputPerMillion).toBe(30);
    });

    it('calculates API cost identically for gpt-image-2 and gpt-image-2.5 models', () => {
        const usage = {
            input_tokens_details: {
                text_tokens: 1000,
                image_tokens: 2000
            },
            output_tokens: 500
        };

        const costGpt2 = calculateApiCost(usage, 'gpt-image-2');
        const costFlare = calculateApiCost(usage, 'gpt-image-2.5-flare');
        const costSunburst = calculateApiCost(usage, 'gpt-image-2.5-sunburst');

        expect(costGpt2).not.toBeNull();
        expect(costFlare).toEqual(costGpt2);
        expect(costSunburst).toEqual(costGpt2);
    });
});
