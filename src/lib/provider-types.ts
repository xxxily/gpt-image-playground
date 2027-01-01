import type { ImageModelId } from '@/lib/model-registry';
import type { ImageComplexityOption, ImageOutputFormatOption, ImageQualityOption } from '@/lib/models';
import type { ProviderOptions } from '@/lib/provider-options';
import type { ImageBackground, ImageModeration } from '@/types/history';

export type ProviderUsage = {
    input_tokens_details?: {
        text_tokens?: number;
        image_tokens?: number;
    };
    output_tokens?: number;
};

export type ProviderGeneratedImage = {
    b64_json?: string;
    path?: string;
    output_format: ImageOutputFormatOption;
};

export type ProviderImageResult = {
    images: ProviderGeneratedImage[];
    usage?: ProviderUsage;
};

export type ProviderConfig = {
    apiKey?: string;
    baseUrl?: string;
    fetch?: typeof fetch;
};

export type ProviderGenerateParams = {
    model: ImageModelId;
    prompt: string;
    n: number;
    size?: string;
    quality?: ImageQualityOption;
    complexity?: ImageComplexityOption;
    output_format?: ImageOutputFormatOption;
    output_compression?: number;
    background?: ImageBackground;
    moderation?: ImageModeration;
    providerOptions?: ProviderOptions;
    signal?: AbortSignal;
};

export type ProviderEditParams = {
    model: ImageModelId;
    prompt: string;
    imageFiles: File[];
    maskFile?: File | null;
    n: number;
    size?: string;
    quality?: ImageQualityOption;
    complexity?: ImageComplexityOption;
    output_format?: ImageOutputFormatOption;
    output_compression?: number;
    background?: ImageBackground;
    moderation?: ImageModeration;
    providerOptions?: ProviderOptions;
    signal?: AbortSignal;
};
