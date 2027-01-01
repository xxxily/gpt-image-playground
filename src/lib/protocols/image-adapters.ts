import { formatApiError, hasApiErrorPayload } from '@/lib/api-error';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    IMAGE_OUTPUT_FORMAT_OPTIONS,
    resolveModelSpec,
    type ImageComplexityOption,
    type ImageOutputFormatOption,
    type ImageQualityOption
} from '@/lib/models';
import { mergeRequestParams, type ProviderOptions } from '@/lib/provider-options';
import type { ProviderUsage } from '@/lib/provider-types';
import { editGeminiImage, generateGeminiImage } from '@/lib/providers/google-gemini';
import { editOpenAICompatibleImage, generateOpenAICompatibleImage } from '@/lib/providers/openai-compatible';
import { SEEDREAM_PROVIDER_DEFAULTS, SENSENOVA_PROVIDER_DEFAULTS } from '@/lib/providers/openai-compatible-presets';
import {
    ProtocolError,
    resolveImageExecutionProtocol,
    type ImageExecutionProtocol,
    type ResolvedExecutionTarget
} from '@/lib/protocols/types';
import OpenAI from 'openai';

export type ImageProtocolTarget = Pick<
    ResolvedExecutionTarget,
    'protocol' | 'apiBaseUrl' | 'apiKey' | 'rawModelId'
> & {
    provider?: string;
    modelLabel?: string;
    supportsEditing?: boolean;
    supportsMask?: boolean;
    defaultSize?: string;
};

export type ImageProtocolRequest = {
    target: ImageProtocolTarget;
    mode: 'generate' | 'edit';
    prompt: string;
    n: number;
    size?: string;
    quality?: ImageQualityOption;
    complexity?: ImageComplexityOption;
    outputFormat?: ImageOutputFormatOption;
    outputCompression?: number;
    background?: 'transparent' | 'opaque' | 'auto';
    moderation?: 'low' | 'auto';
    providerOptions?: ProviderOptions;
    editImages?: File[];
    maskFile?: File | null;
    partialImages?: 1 | 2 | 3;
    signal?: AbortSignal;
};

export type ImageProtocolExecutionOptions = {
    fetch?: typeof fetch;
    dangerouslyAllowBrowser?: boolean;
};

export type ImageProtocolImageData = {
    b64_json?: string;
    path?: string;
    output_format: ImageOutputFormatOption;
};

export type ImageProtocolOutput = {
    images: ImageProtocolImageData[];
    usage?: ProviderUsage;
};

export type ImageProtocolStreamEvent =
    | {
          type: 'partial_image';
          index: number;
          partial_image_index?: number;
          b64_json?: string;
          output_format: ImageOutputFormatOption;
      }
    | {
          type: 'completed';
          index: number;
          b64_json?: string;
          output_format: ImageOutputFormatOption;
          usage?: ProviderUsage;
      };

type OpenAIImageData = {
    b64_json?: string | null;
    url?: string | null;
};

export function normalizeProtocolOutputFormat(
    format: unknown,
    fallback: ImageOutputFormatOption = 'png'
): ImageOutputFormatOption {
    const normalized = String(format || '').trim().toLowerCase();
    const mapped = normalized === 'jpg' ? 'jpeg' : normalized;
    if ((IMAGE_OUTPUT_FORMAT_OPTIONS as readonly string[]).includes(mapped)) {
        return mapped as ImageOutputFormatOption;
    }
    return fallback;
}

function resolveModelLabel(target: ImageProtocolTarget): string {
    return target.modelLabel?.trim() || target.rawModelId;
}

function resolveEffectiveBackground(request: ImageProtocolRequest): string | undefined {
    if (typeof request.background === 'string' && request.background.trim()) {
        return request.background.trim();
    }
    const fromOptions = request.providerOptions?.background;
    return typeof fromOptions === 'string' && fromOptions.trim() ? fromOptions.trim() : undefined;
}

function resolveEffectiveComplexity(request: ImageProtocolRequest): string | undefined {
    if (typeof request.complexity === 'string' && request.complexity.trim()) {
        return request.complexity.trim();
    }
    const fromOptions = request.providerOptions?.complexity;
    return typeof fromOptions === 'string' && fromOptions.trim() ? fromOptions.trim() : undefined;
}

function resolveEffectiveRequestedOutputFormat(
    request: ImageProtocolRequest
): ImageOutputFormatOption | undefined {
    const fromOptions = request.providerOptions?.output_format;
    if (typeof fromOptions === 'string' && fromOptions.trim()) {
        return normalizeProtocolOutputFormat(fromOptions, 'png');
    }
    if (request.outputFormat) {
        return normalizeProtocolOutputFormat(request.outputFormat, 'png');
    }
    return undefined;
}

function supportsComplexityForModel(modelId: string): boolean {
    const spec = resolveModelSpec(modelId);
    return !spec || Boolean(spec.image?.complexityOptions && spec.image.complexityOptions.length > 0);
}

function assertMaskSupported(request: ImageProtocolRequest, protocol: ImageExecutionProtocol): void {
    const modelLabel = resolveModelLabel(request.target);
    if (request.target.supportsMask === false) {
        throw new ProtocolError({
            code: 'mask_not_supported',
            message: `${modelLabel} does not support mask editing.`,
            status: 400,
            params: { model: modelLabel }
        });
    }

    if (protocol === 'openai-images') {
        return;
    }

    if (protocol === 'gemini-generate-content') {
        const spec = resolveModelSpec(request.target.rawModelId);
        const allowsMask =
            request.target.supportsMask === true ||
            (spec?.image ? spec.image.maskMode !== 'none' : false);
        if (allowsMask) return;
    }

    throw new ProtocolError({
        code: 'mask_not_supported',
        message: `${modelLabel} does not support mask editing.`,
        status: 400,
        params: { model: modelLabel }
    });
}

function assertBackgroundFormatCompatible(request: ImageProtocolRequest, protocol: ImageExecutionProtocol): void {
    const bg = resolveEffectiveBackground(request);
    if (!bg || bg.toLowerCase() !== 'transparent') return;

    // Seedream 5.5 automatically coerces transparent background to output_format='png'.
    if (protocol === 'ark-images') return;

    if (protocol !== 'openai-images') return;

    const spec = resolveModelSpec(request.target.rawModelId);
    const compatible = spec?.image?.transparentCompatibleFormats;
    if (!compatible || compatible.length === 0) return;

    const chosenFormat =
        resolveEffectiveRequestedOutputFormat(request) ?? spec?.image?.defaultOutputFormat ?? 'png';
    if (!compatible.some((fmt) => fmt.toLowerCase() === chosenFormat.toLowerCase())) {
        throw new ProtocolError({
            code: 'incompatible_transparent_format',
            message: `Transparent background requires one of [${compatible.join(', ')}] output formats (got "${chosenFormat}").`,
            status: 400,
            params: { format: chosenFormat, allowed: compatible.join(', ') }
        });
    }
}

function assertCommonImageRequestValid(request: ImageProtocolRequest, protocol: ImageExecutionProtocol): void {
    const modelLabel = resolveModelLabel(request.target);

    if (!request.prompt.trim()) {
        throw new ProtocolError({
            code: 'missing_parameter',
            message: 'Missing required parameter: prompt',
            status: 400,
            params: { field: 'prompt' }
        });
    }

    assertBackgroundFormatCompatible(request, protocol);

    if (request.mode === 'edit') {
        if (request.target.supportsEditing === false) {
            throw new ProtocolError({
                code: 'editing_not_supported',
                message: `${modelLabel} does not support image editing.`,
                status: 400,
                params: { model: modelLabel }
            });
        }

        if (request.maskFile) {
            assertMaskSupported(request, protocol);
        }

        if (!request.editImages || request.editImages.length === 0) {
            throw new ProtocolError({
                code: 'missing_parameter',
                message: 'No image file provided for editing.',
                status: 400,
                params: { field: 'image' }
            });
        }
    }

    if (!request.target.apiKey.trim()) {
        throw new ProtocolError({
            code: 'configuration_required',
            message: CONFIGURATION_REQUIRED_MESSAGE,
            status: 400
        });
    }
}

function createOpenAIImageClient(
    target: ImageProtocolTarget,
    options: ImageProtocolExecutionOptions
): OpenAI {
    const baseUrl = target.apiBaseUrl.trim();
    return new OpenAI({
        apiKey: target.apiKey.trim(),
        ...(baseUrl ? { baseURL: baseUrl } : {}),
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.dangerouslyAllowBrowser ? { dangerouslyAllowBrowser: true } : {})
    });
}

function normalizeOpenAIImageList(
    data: OpenAIImageData[],
    outputFormat: ImageOutputFormatOption
): ImageProtocolImageData[] {
    return data
        .map((imageData): ImageProtocolImageData | null => {
            if (imageData.b64_json) {
                return { b64_json: imageData.b64_json, output_format: outputFormat };
            }
            if (imageData.url) {
                return { path: imageData.url, output_format: outputFormat };
            }
            return null;
        })
        .filter((image): image is ImageProtocolImageData => image !== null);
}

function buildOpenAIGenerateParams(request: ImageProtocolRequest): Record<string, unknown> {
    const spec = resolveModelSpec(request.target.rawModelId);
    const maxOutputCount = spec?.image?.maxOutputCount ?? 10;
    const outputFormat = normalizeProtocolOutputFormat(request.outputFormat, 'png');
    const complexity = resolveEffectiveComplexity(request);
    const baseFields: Record<string, unknown> = {
        model: request.target.rawModelId,
        prompt: request.prompt,
        n: Math.max(1, Math.min(request.n || 1, maxOutputCount)),
        size: (request.size || 'auto') as OpenAI.Images.ImageGenerateParams['size'],
        quality: request.quality || 'auto',
        output_format: outputFormat,
        background: request.background || 'auto',
        moderation: request.moderation || 'auto'
    };

    if (complexity && supportsComplexityForModel(request.target.rawModelId)) {
        baseFields.complexity = complexity;
    }

    if (
        (outputFormat === 'jpeg' || outputFormat === 'webp') &&
        typeof request.outputCompression === 'number' &&
        !Number.isNaN(request.outputCompression) &&
        request.outputCompression >= 0 &&
        request.outputCompression <= 100
    ) {
        baseFields.output_compression = request.outputCompression;
    }

    return mergeRequestParams(baseFields, request.providerOptions);
}

function buildOpenAIEditParams(request: ImageProtocolRequest): Record<string, unknown> {
    const spec = resolveModelSpec(request.target.rawModelId);
    const maxOutputCount = spec?.image?.maxOutputCount ?? 10;
    const complexity = resolveEffectiveComplexity(request);
    const outputFormat = request.outputFormat ? normalizeProtocolOutputFormat(request.outputFormat, 'png') : undefined;
    const baseFields: Record<string, unknown> = {
        model: request.target.rawModelId,
        prompt: request.prompt,
        image: request.editImages ?? [],
        n: Math.max(1, Math.min(request.n || 1, maxOutputCount)),
        size: !request.size || request.size === 'auto' ? undefined : request.size,
        quality: !request.quality || request.quality === 'auto' ? undefined : request.quality,
        ...(complexity && supportsComplexityForModel(request.target.rawModelId) ? { complexity } : {}),
        ...(outputFormat ? { output_format: outputFormat } : {}),
        ...(request.background && request.background !== 'auto' ? { background: request.background } : {}),
        ...(request.moderation && request.moderation !== 'auto' ? { moderation: request.moderation } : {}),
        ...(request.maskFile ? { mask: request.maskFile } : {})
    };

    if (
        (outputFormat === 'jpeg' || outputFormat === 'webp') &&
        typeof request.outputCompression === 'number' &&
        !Number.isNaN(request.outputCompression) &&
        request.outputCompression >= 0 &&
        request.outputCompression <= 100
    ) {
        baseFields.output_compression = request.outputCompression;
    }

    return mergeRequestParams(baseFields, request.providerOptions);
}

export async function executeImageProtocol(
    request: ImageProtocolRequest,
    options: ImageProtocolExecutionOptions = {}
): Promise<ImageProtocolOutput> {
    const protocol = resolveImageExecutionProtocol({
        protocol: request.target.protocol,
        provider: request.target.provider
    });
    assertCommonImageRequestValid(request, protocol);

    const apiKey = request.target.apiKey.trim();
    const baseUrl = request.target.apiBaseUrl.trim() || undefined;
    const providerConfig = {
        apiKey,
        baseUrl,
        ...(options.fetch ? { fetch: options.fetch } : {})
    };

    if (protocol === 'gemini-generate-content') {
        const result =
            request.mode === 'generate'
                ? await generateGeminiImage(
                      {
                          model: request.target.rawModelId,
                          prompt: request.prompt,
                          n: Math.max(1, Math.min(request.n || 1, 10)),
                          size: request.size || 'auto',
                          quality: request.quality || 'auto',
                          output_format: normalizeProtocolOutputFormat(request.outputFormat, 'png'),
                          output_compression: request.outputCompression,
                          background: request.background || 'auto',
                          moderation: request.moderation || 'auto',
                          providerOptions: request.providerOptions,
                          signal: request.signal
                      },
                      providerConfig
                  )
                : await editGeminiImage(
                      {
                          model: request.target.rawModelId,
                          prompt: request.prompt,
                          imageFiles: request.editImages ?? [],
                          maskFile: request.maskFile ?? null,
                          n: Math.max(1, Math.min(request.n || 1, 10)),
                          size: request.size || 'auto',
                          quality: request.quality || 'auto',
                          background: request.background || 'auto',
                          providerOptions: request.providerOptions,
                          signal: request.signal
                      },
                      providerConfig
                  );
        return {
            images: result.images,
            usage: result.usage
        };
    }

    if (protocol === 'ark-images' || protocol === 'sensenova-images') {
        const defaults = protocol === 'ark-images' ? SEEDREAM_PROVIDER_DEFAULTS : SENSENOVA_PROVIDER_DEFAULTS;
        const size = request.size || request.target.defaultSize;
        const result =
            request.mode === 'generate'
                ? await generateOpenAICompatibleImage(
                      {
                          model: request.target.rawModelId,
                          prompt: request.prompt,
                          n: request.n,
                          size,
                          quality: request.quality || 'auto',
                          output_format: normalizeProtocolOutputFormat(request.outputFormat, 'png'),
                          output_compression: request.outputCompression,
                          background: request.background || 'auto',
                          moderation: request.moderation || 'auto',
                          providerOptions: request.providerOptions,
                          signal: request.signal
                      },
                      providerConfig,
                      defaults
                  )
                : await editOpenAICompatibleImage(
                      {
                          model: request.target.rawModelId,
                          prompt: request.prompt,
                          imageFiles: request.editImages ?? [],
                          maskFile: null,
                          n: request.n,
                          size,
                          quality: request.quality || 'auto',
                          background: request.background || 'auto',
                          providerOptions: request.providerOptions,
                          signal: request.signal
                      },
                      providerConfig,
                      defaults
                  );
        return {
            images: result.images,
            usage: result.usage
        };
    }

    const client = createOpenAIImageClient(request.target, options);
    const outputFormat: ImageOutputFormatOption =
        resolveEffectiveRequestedOutputFormat(request) ?? 'png';
    const response =
        request.mode === 'generate'
            ? await client.images.generate(
                  buildOpenAIGenerateParams(request) as unknown as OpenAI.Images.ImageGenerateParamsNonStreaming,
                  request.signal ? { signal: request.signal } : undefined
              )
            : await client.images.edit(
                  buildOpenAIEditParams(request) as unknown as OpenAI.Images.ImageEditParamsNonStreaming,
                  request.signal ? { signal: request.signal } : undefined
              );

    if (hasApiErrorPayload(response)) {
        throw new ProtocolError({
            code: 'upstream_error',
            message: formatApiError(response),
            status: 502
        });
    }

    const images = Array.isArray(response?.data) ? normalizeOpenAIImageList(response.data, outputFormat) : [];
    if (images.length === 0) {
        throw new ProtocolError({
            code: 'empty_upstream_response',
            message: 'Failed to retrieve image data from API.',
            status: 502
        });
    }

    return {
        images,
        usage: response.usage
    };
}

export async function executeImageProtocolStream(
    request: ImageProtocolRequest,
    options: ImageProtocolExecutionOptions = {}
): Promise<AsyncIterable<ImageProtocolStreamEvent>> {
    const protocol = resolveImageExecutionProtocol({
        protocol: request.target.protocol,
        provider: request.target.provider
    });
    const modelLabel = resolveModelLabel(request.target);

    if (protocol !== 'openai-images') {
        throw new ProtocolError({
            code: 'streaming_not_supported',
            message: `${modelLabel} does not support streaming preview.`,
            status: 400,
            params: { model: modelLabel }
        });
    }

    const spec = resolveModelSpec(request.target.rawModelId);
    if (spec?.image && !spec.image.streaming) {
        throw new ProtocolError({
            code: 'streaming_not_supported',
            message: `${modelLabel} does not support streaming preview.`,
            status: 400,
            params: { model: modelLabel }
        });
    }

    const requestedFormat = resolveEffectiveRequestedOutputFormat(request);
    if (requestedFormat) {
        const disallowed = spec?.image?.nonStreamingOutputFormats ?? [];
        const isDisallowed =
            disallowed.some((fmt) => fmt.toLowerCase() === requestedFormat.toLowerCase()) ||
            requestedFormat === 'svg' ||
            requestedFormat === 'gif';
        if (isDisallowed) {
            throw new ProtocolError({
                code: 'streaming_unsupported_format',
                message: `Streaming preview is not supported for output_format "${requestedFormat}". Disable streaming to generate ${requestedFormat}.`,
                status: 400,
                params: { format: requestedFormat }
            });
        }
    }

    assertCommonImageRequestValid(request, protocol);

    const client = createOpenAIImageClient(request.target, options);
    const actualPartialImages = Math.max(1, Math.min(request.partialImages ?? 2, 3)) as 1 | 2 | 3;
    const defaultOutputFormat: ImageOutputFormatOption =
        resolveEffectiveRequestedOutputFormat(request) ?? 'png';

    const upstream =
        request.mode === 'generate'
            ? await client.images.generate(
                  {
                      ...buildOpenAIGenerateParams(request),
                      stream: true as const,
                      partial_images: actualPartialImages
                  } as unknown as OpenAI.Images.ImageGenerateParamsStreaming,
                  request.signal ? { signal: request.signal } : undefined
              )
            : await client.images.edit(
                  {
                      ...buildOpenAIEditParams(request),
                      stream: true as const,
                      partial_images: actualPartialImages
                  } as unknown as OpenAI.Images.ImageEditParamsStreaming,
                  request.signal ? { signal: request.signal } : undefined
              );

    const expectedPartialType =
        request.mode === 'generate' ? 'image_generation.partial_image' : 'image_edit.partial_image';
    const expectedCompletedType =
        request.mode === 'generate' ? 'image_generation.completed' : 'image_edit.completed';

    async function* iterateEvents(): AsyncGenerator<ImageProtocolStreamEvent> {
        let imageIndex = 0;

        for await (const event of upstream as unknown as AsyncIterable<Record<string, unknown>>) {
            if (request.signal?.aborted) return;

            if (event.type === expectedPartialType) {
                yield {
                    type: 'partial_image',
                    index: imageIndex,
                    partial_image_index:
                        typeof event.partial_image_index === 'number' ? event.partial_image_index : undefined,
                    b64_json: typeof event.b64_json === 'string' ? event.b64_json : undefined,
                    output_format: normalizeProtocolOutputFormat(event.output_format, defaultOutputFormat)
                };
            } else if (event.type === expectedCompletedType) {
                const currentIndex = imageIndex;
                imageIndex += 1;
                yield {
                    type: 'completed',
                    index: currentIndex,
                    b64_json: typeof event.b64_json === 'string' ? event.b64_json : undefined,
                    output_format: normalizeProtocolOutputFormat(event.output_format, defaultOutputFormat),
                    usage:
                        event.usage && typeof event.usage === 'object'
                            ? (event.usage as ProviderUsage)
                            : undefined
                };
            }
        }
    }

    return iterateEvents();
}
