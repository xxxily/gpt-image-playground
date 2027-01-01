import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import { GEMINI_NANO_BANANA_3_MODEL } from '@/lib/model-registry';
import {
    filterForbiddenGeminiParams,
    resolveGeminiImageConfigFromSize,
    resolveModelSpec,
    type ImageOutputFormatOption
} from '@/lib/models';
import { ProtocolError } from '@/lib/protocols/types';
import type {
    ProviderConfig,
    ProviderEditParams,
    ProviderGenerateParams,
    ProviderImageResult
} from '@/lib/provider-types';

export const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

type GeminiInlineData = {
    mimeType?: string;
    data?: string;
};

type GeminiPart = {
    text?: string;
    inlineData?: GeminiInlineData;
    image_metadata?: {
        reference_type: 'REFERENCE_TYPE_RAW' | 'REFERENCE_TYPE_SUBJECT' | 'REFERENCE_TYPE_MASK';
    };
};

type GeminiResponse = {
    candidates?: Array<{
        content?: {
            parts?: GeminiPart[];
        };
        finishReason?: string;
    }>;
    usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
    };
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNonEmptyString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function mimeTypeToOutputFormat(mimeType?: string): ImageOutputFormatOption {
    const normalized = mimeType?.trim().toLowerCase();
    if (normalized === 'image/jpeg' || normalized === 'image/jpg') return 'jpeg';
    if (normalized === 'image/webp') return 'webp';
    if (normalized === 'image/svg+xml') return 'svg';
    if (normalized === 'image/gif') return 'gif';
    return 'png';
}

function splitDataUrl(value: string, fallbackMimeType?: string): { mimeType: string; data: string } {
    const match = value.match(/^data:([^;]+);base64,(.*)$/);
    if (!match) return { mimeType: fallbackMimeType || 'image/png', data: value };
    return { mimeType: match[1], data: match[2] };
}

function arrayBufferToBase64(arrayBuffer: ArrayBuffer): string {
    if (typeof Buffer !== 'undefined') {
        return Buffer.from(arrayBuffer).toString('base64');
    }

    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

async function fileToInlineData(file: File): Promise<GeminiInlineData> {
    const arrayBuffer = await file.arrayBuffer();
    return {
        mimeType: file.type || 'image/png',
        data: arrayBufferToBase64(arrayBuffer)
    };
}

function toGeminiUsage(response: GeminiResponse) {
    const usage = response.usageMetadata;
    if (!usage) return undefined;

    return {
        input_tokens_details: {
            text_tokens: usage.promptTokenCount ?? 0,
            image_tokens: 0
        },
        output_tokens:
            usage.candidatesTokenCount ?? Math.max(0, (usage.totalTokenCount ?? 0) - (usage.promptTokenCount ?? 0))
    };
}

function extractImages(response: GeminiResponse, modelLabel: string): ProviderImageResult {
    const parts = response.candidates?.flatMap((candidate) => candidate.content?.parts ?? []) ?? [];
    const images = parts
        .map((part) => part.inlineData)
        .filter((inlineData): inlineData is GeminiInlineData => Boolean(inlineData?.data))
        .map((inlineData) => {
            const parsed = splitDataUrl(inlineData.data || '', inlineData.mimeType);
            return {
                b64_json: parsed.data,
                output_format: mimeTypeToOutputFormat(parsed.mimeType)
            };
        });

    if (images.length === 0) {
        const finishReason = response.candidates?.[0]?.finishReason;
        throw new ProtocolError({
            code: 'empty_upstream_response',
            message: finishReason
                ? `${modelLabel} did not return image data. Finish reason: ${finishReason}`
                : `${modelLabel} did not return image data.`,
            status: 502,
            params: finishReason ? { model: modelLabel, finishReason } : { model: modelLabel }
        });
    }

    return {
        images,
        usage: toGeminiUsage(response)
    };
}

const GEMINI_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,127}$/u;

export function sanitizeGeminiModelId(rawModel: string): string {
    const trimmed = rawModel.trim();
    if (!trimmed || trimmed.includes('..') || !GEMINI_MODEL_ID_PATTERN.test(trimmed)) {
        throw new Error(`Invalid Gemini model identifier: "${rawModel}"`);
    }
    return trimmed;
}

export function buildGeminiEndpointUrl(
    baseUrl: string | undefined,
    rawModel: string,
    action: 'generateContent' | 'streamGenerateContent' = 'generateContent',
    query?: string
): string {
    const safeModel = sanitizeGeminiModelId(rawModel);
    const normalizedBaseUrl = (baseUrl?.trim() || GEMINI_DEFAULT_BASE_URL).replace(/\/+$/u, '');
    const suffix = query?.trim() ? `?${query.trim()}` : '';
    return `${normalizedBaseUrl}/models/${encodeURIComponent(safeModel)}:${action}${suffix}`;
}

export function buildGeminiGenerateContentUrl(baseUrl: string | undefined, rawModel: string): string {
    return buildGeminiEndpointUrl(baseUrl, rawModel, 'generateContent');
}

export function buildGeminiImageRequestBody(
    parts: GeminiPart[],
    params: ProviderGenerateParams | ProviderEditParams,
    model: string
): Record<string, unknown> {
    const spec = resolveModelSpec(model);
    const providerOptions = isRecord(params.providerOptions) ? params.providerOptions : undefined;
    const generationConfig: Record<string, unknown> = {};

    // Merge user-supplied generationConfig extensions first so forbidden parameters can be stripped cleanly.
    if (providerOptions && isRecord(providerOptions.generationConfig)) {
        for (const [key, value] of Object.entries(providerOptions.generationConfig)) {
            if (value !== null && value !== undefined) {
                generationConfig[key] = value;
            }
        }
    }

    generationConfig.responseModalities = ['IMAGE'];

    // Official Gemini image generation config lives under `generationConfig.imageConfig` (never `responseFormat.image`).
    const imageConfig: Record<string, unknown> = isRecord(generationConfig.imageConfig)
        ? { ...generationConfig.imageConfig }
        : {};
    delete generationConfig.imageConfig;

    if (providerOptions && isRecord(providerOptions.imageConfig)) {
        for (const [key, value] of Object.entries(providerOptions.imageConfig)) {
            if (value !== null && value !== undefined) {
                imageConfig[key] = value;
            }
        }
    }

    const mappedSize = 'size' in params ? resolveGeminiImageConfigFromSize(params.size) : null;
    if (mappedSize) {
        if (!optionalNonEmptyString(imageConfig.aspectRatio)) {
            imageConfig.aspectRatio = mappedSize.aspectRatio;
        }
        if (!optionalNonEmptyString(imageConfig.imageSize)) {
            imageConfig.imageSize = mappedSize.imageSize;
        }
    }

    const explicitAspectRatio = optionalNonEmptyString(providerOptions?.aspectRatio);
    if (explicitAspectRatio) {
        imageConfig.aspectRatio = explicitAspectRatio;
    }

    const explicitImageSize = optionalNonEmptyString(providerOptions?.imageSize);
    if (explicitImageSize) {
        imageConfig.imageSize = explicitImageSize;
    }

    // Optional background under imageConfig when supported by model spec (e.g. Nano Banana 3).
    if (spec?.image?.supportsBackground) {
        const bg =
            optionalNonEmptyString(params.background) ?? optionalNonEmptyString(providerOptions?.background);
        if (bg && bg.toLowerCase() !== 'auto') {
            imageConfig.background = bg;
        }
    }

    // Optional task (e.g. UPSCALE / SVG_LAYERING) validated against model spec.
    const allowedTasks = spec?.image?.providerExtensions?.geminiTasks ?? [];
    if (allowedTasks.length > 0) {
        const requestedTask =
            optionalNonEmptyString(providerOptions?.task) ?? optionalNonEmptyString(imageConfig.task);
        if (requestedTask) {
            const matchedTask = allowedTasks.find((task) => task.toLowerCase() === requestedTask.toLowerCase());
            if (matchedTask) {
                imageConfig.task = matchedTask;
            } else {
                delete imageConfig.task;
            }
        }
    }

    if (Object.keys(imageConfig).length > 0) {
        generationConfig.imageConfig = imageConfig;
    }

    // Optional thinkingConfig validated against model spec `geminiThinkingLevels`.
    const allowedThinkingLevels = spec?.image?.providerExtensions?.geminiThinkingLevels ?? [];
    if (allowedThinkingLevels.length > 0) {
        const nestedThinkingConfig = isRecord(providerOptions?.thinkingConfig)
            ? providerOptions.thinkingConfig
            : undefined;
        const requestedLevel =
            optionalNonEmptyString(providerOptions?.thinkingLevel) ??
            optionalNonEmptyString(nestedThinkingConfig?.thinkingLevel);
        if (requestedLevel) {
            const canonical = allowedThinkingLevels.find(
                (level) => level.toLowerCase() === requestedLevel.toLowerCase()
            );
            if (canonical) {
                generationConfig.thinkingConfig = { thinkingLevel: canonical };
            }
        }
    }

    const sanitizedGenerationConfig = filterForbiddenGeminiParams(generationConfig, model);
    // Never emit legacy incorrect `responseFormat`.
    delete sanitizedGenerationConfig.responseFormat;

    const body: Record<string, unknown> = {
        contents: [{ parts }],
        generationConfig: sanitizedGenerationConfig
    };

    // Optional Google Search grounding tool when supported by model spec.
    if (spec?.image?.providerExtensions?.geminiGoogleSearch) {
        if (providerOptions?.googleSearch === true) {
            body.tools = [{ googleSearch: {} }];
        } else if (Array.isArray(providerOptions?.tools) && providerOptions.tools.length > 0) {
            body.tools = providerOptions.tools;
        }
    }

    return body;
}

async function callGeminiGenerateContent(
    parts: GeminiPart[],
    config: ProviderConfig,
    params: ProviderGenerateParams | ProviderEditParams
): Promise<ProviderImageResult> {
    if (!config.apiKey) {
        throw new Error(CONFIGURATION_REQUIRED_MESSAGE);
    }

    const model =
        params.model === undefined ? GEMINI_NANO_BANANA_3_MODEL : sanitizeGeminiModelId(String(params.model));
    const spec = resolveModelSpec(model);
    const modelLabel = spec?.label ?? model;
    const url = buildGeminiGenerateContentUrl(config.baseUrl, model);
    const body = buildGeminiImageRequestBody(parts, params, model);

    const fetchImpl = config.fetch ?? fetch;
    const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': config.apiKey
        },
        body: JSON.stringify(body),
        signal: params.signal
    });

    if (!response.ok) {
        const errorText = await response.text();
        throw new ProtocolError({
            code: 'upstream_error',
            message: `${modelLabel} image request failed (${response.status}): ${errorText}`,
            status: response.status,
            retryable: response.status === 429 || response.status >= 500
        });
    }

    const json = (await response.json()) as GeminiResponse;
    return extractImages(json, modelLabel);
}

export async function generateGeminiImage(
    params: ProviderGenerateParams,
    config: ProviderConfig
): Promise<ProviderImageResult> {
    return callGeminiGenerateContent([{ text: params.prompt }], config, params);
}

export async function editGeminiImage(
    params: ProviderEditParams,
    config: ProviderConfig
): Promise<ProviderImageResult> {
    const model =
        params.model === undefined ? GEMINI_NANO_BANANA_3_MODEL : sanitizeGeminiModelId(String(params.model));
    const spec = resolveModelSpec(model);
    if (params.maskFile && spec?.image && spec.image.maskMode === 'none') {
        const modelLabel = spec.label || model;
        throw new ProtocolError({
            code: 'mask_not_supported',
            message: `${modelLabel} does not support mask editing.`,
            status: 400,
            params: { model: modelLabel }
        });
    }

    const hasMask = Boolean(params.maskFile);
    const inlineImages = await Promise.all(params.imageFiles.map(fileToInlineData));
    const parts: GeminiPart[] = [
        { text: params.prompt },
        ...inlineImages.map((inlineData, index): GeminiPart => ({
            inlineData,
            ...(hasMask
                ? {
                      image_metadata: {
                          reference_type: index === 0 ? 'REFERENCE_TYPE_RAW' : 'REFERENCE_TYPE_SUBJECT'
                      }
                  }
                : {})
        }))
    ];

    if (params.maskFile) {
        parts.push({
            inlineData: await fileToInlineData(params.maskFile),
            image_metadata: {
                reference_type: 'REFERENCE_TYPE_MASK'
            }
        });
    }

    return callGeminiGenerateContent(parts, config, params);
}
