import type { ImageModelId } from '@/lib/model-registry';
import { DEFAULT_IMAGE_MODEL } from '@/lib/model-registry';
import { estimateImageTokenCost, getModelPricing } from '@/lib/models';

type ApiUsage = {
    input_tokens_details?: {
        text_tokens?: number;
        image_tokens?: number;
    };
    output_tokens?: number;
};

export type CostDetails = {
    estimated_cost_usd: number;
    text_input_tokens: number;
    image_input_tokens: number;
    image_output_tokens: number;
};

export type GptImageModel = ImageModelId;

export type ModelRates = {
    textInputPerToken: number;
    imageInputPerToken: number;
    imageOutputPerToken: number;
    textInputPerMillion: number;
    imageInputPerMillion: number;
    imageOutputPerMillion: number;
};

export function getModelRates(model: GptImageModel): ModelRates {
    const pricing = getModelPricing(String(model));
    const textInputPerMillion = pricing?.textInputPerMillion ?? 0;
    const imageInputPerMillion = pricing?.imageInputPerMillion ?? 0;
    const imageOutputPerMillion = pricing?.imageOutputPerMillion ?? 0;

    return {
        textInputPerToken: textInputPerMillion / 1_000_000,
        imageInputPerToken: imageInputPerMillion / 1_000_000,
        imageOutputPerToken: imageOutputPerMillion / 1_000_000,
        textInputPerMillion,
        imageInputPerMillion,
        imageOutputPerMillion
    };
}

/**
 * Estimates the cost of an image model API call based on token usage using the
 * unified model specs registry (`shared/model-specs.json`).
 */
export function calculateApiCost(
    usage: ApiUsage | undefined | null,
    model: GptImageModel = DEFAULT_IMAGE_MODEL
): CostDetails | null {
    if (!usage || !usage.input_tokens_details || usage.output_tokens === undefined || usage.output_tokens === null) {
        console.warn('Invalid or missing usage data for cost calculation:', usage);
        return null;
    }

    const result = estimateImageTokenCost(usage, String(model));
    if (!result) {
        console.error('Invalid token types in usage data:', usage);
        return null;
    }

    return result;
}
