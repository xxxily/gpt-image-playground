import { formatApiError } from '@/lib/api-error';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    formatClientDirectLinkRestriction,
    getClientDirectLinkRestriction,
    isEnabledEnvFlag
} from '@/lib/connection-policy';
import type { GptImageModel } from '@/lib/cost-utils';
import {
    formatImageReferenceValidationIssue,
    getImageReferenceConstraints,
    validateImageReferenceFiles
} from '@/lib/image-reference-limits';
import {
    DEFAULT_IMAGE_MODEL,
    getImageModel,
    getModelProvider,
    isImageModelId,
    isOpenAIImageModel,
    normalizeCustomImageModels,
    type StoredCustomImageModel
} from '@/lib/model-registry';
import {
    IMAGE_COMPLEXITY_OPTIONS,
    IMAGE_QUALITY_OPTIONS,
    type ImageComplexityOption,
    type ImageOutputFormatOption,
    type ImageQualityOption
} from '@/lib/models';
import {
    executeImageProtocol,
    executeImageProtocolStream,
    getOfficialDefaultBaseUrlForProtocol,
    mapImageProtocolToProviderFamily,
    normalizeProtocolOutputFormat,
    resolveImageExecutionProtocol,
    type ImageExecutionProtocol,
    type ImageProtocolRequest
} from '@/lib/protocols';
import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';
import { parseProviderOptionsJson, type ProviderOptions } from '@/lib/provider-options';
import type { ProviderUsage } from '@/lib/provider-types';
import {
    ApiRouteError,
    createApiRoute,
    parseSerializedEndpointFormField,
    resolveValidatedServerProxyCredentials
} from '@/lib/server/api-route';
import { createSafeServerFetch } from '@/lib/server/upstream-fetch';
import { NextRequest, NextResponse } from 'next/server';

type StreamingEvent = {
    type: 'partial_image' | 'completed' | 'error' | 'done';
    index?: number;
    partial_image_index?: number;
    b64_json?: string;
    filename?: string;
    path?: string;
    output_format?: string;
    usage?: ProviderUsage;
    images?: Array<{
        filename: string;
        b64_json: string;
        path?: string;
        output_format: string;
    }>;
    error?: string;
};

type SavedImageData = {
    filename: string;
    b64_json?: string;
    path?: string;
    output_format: ImageOutputFormatOption;
};

type ImageProviderFamily = 'openai' | 'google' | 'seedream' | 'sensenova';

const IMAGE_PROXY_MAX_RESPONSE_BYTES = 128 * 1024 * 1024;
const IMAGE_PROXY_TIMEOUT_MS = 180_000;

const LEGACY_FORM_AND_HEADER_KEYS: Record<
    ImageProviderFamily,
    {
        label: string;
        apiKeyField: string;
        apiKeyHeader: string;
        baseUrlField: string;
        baseUrlHeader: string;
        envApiKey: () => string | undefined;
        envBaseUrl: () => string | undefined;
    }
> = {
    openai: {
        label: 'OpenAI',
        apiKeyField: 'x_config_api_key',
        apiKeyHeader: 'x-openai-api-key',
        baseUrlField: 'x_config_api_base_url',
        baseUrlHeader: 'x-openai-api-base-url',
        envApiKey: () => process.env.OPENAI_API_KEY,
        envBaseUrl: () => process.env.OPENAI_API_BASE_URL
    },
    google: {
        label: 'Gemini',
        apiKeyField: 'x_config_gemini_api_key',
        apiKeyHeader: 'x-gemini-api-key',
        baseUrlField: 'x_config_gemini_api_base_url',
        baseUrlHeader: 'x-gemini-api-base-url',
        envApiKey: () => process.env.GEMINI_API_KEY,
        envBaseUrl: () => process.env.GEMINI_API_BASE_URL
    },
    seedream: {
        label: 'Seedream',
        apiKeyField: 'x_config_seedream_api_key',
        apiKeyHeader: 'x-seedream-api-key',
        baseUrlField: 'x_config_seedream_api_base_url',
        baseUrlHeader: 'x-seedream-api-base-url',
        envApiKey: () => process.env.SEEDREAM_API_KEY,
        envBaseUrl: () => process.env.SEEDREAM_API_BASE_URL
    },
    sensenova: {
        label: 'SenseNova',
        apiKeyField: 'x_config_sensenova_api_key',
        apiKeyHeader: 'x-sensenova-api-key',
        baseUrlField: 'x_config_sensenova_api_base_url',
        baseUrlHeader: 'x-sensenova-api-base-url',
        envApiKey: () => process.env.SENSENOVA_API_KEY,
        envBaseUrl: () => process.env.SENSENOVA_API_BASE_URL
    }
};

function normalizeOptionalString(value: FormDataEntryValue | string | null | undefined): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeModel(value: FormDataEntryValue | null): GptImageModel {
    return isImageModelId(value) ? value.trim() : DEFAULT_IMAGE_MODEL;
}

function parseCustomImageModels(formData: FormData): StoredCustomImageModel[] {
    const raw = formData.get('x_config_custom_image_models');
    if (typeof raw !== 'string' || raw.trim().length === 0) return [];
    try {
        return normalizeCustomImageModels(JSON.parse(raw));
    } catch {
        return [];
    }
}

function parseProviderOptions(formData: FormData): ProviderOptions {
    const raw = formData.get('provider_options');
    if (typeof raw !== 'string') return {};

    const parsed = parseProviderOptionsJson(raw);
    if (parsed.valid) return parsed.value;

    throw new ApiRouteError({
        code: 'invalid_request',
        message: `Invalid provider_options JSON: ${parsed.error}`,
        status: 400,
        params: { field: 'provider_options' }
    });
}

function resolveDirectLinkRestrictionForFamily(
    family: ImageProviderFamily,
    clientApiBaseUrl: string | undefined,
    envApiBaseUrl: string | undefined
): string | null {
    const restriction = getClientDirectLinkRestriction({
        enabled: isEnabledEnvFlag(
            process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
        ),
        openaiApiBaseUrl: family === 'openai' ? clientApiBaseUrl : undefined,
        envOpenaiApiBaseUrl: family === 'openai' ? envApiBaseUrl : undefined,
        geminiApiBaseUrl: family === 'google' ? clientApiBaseUrl : undefined,
        envGeminiApiBaseUrl: family === 'google' ? envApiBaseUrl : undefined,
        sensenovaApiBaseUrl: family === 'sensenova' ? clientApiBaseUrl : undefined,
        envSensenovaApiBaseUrl: family === 'sensenova' ? envApiBaseUrl : undefined,
        seedreamApiBaseUrl: family === 'seedream' ? clientApiBaseUrl : undefined,
        envSeedreamApiBaseUrl: family === 'seedream' ? envApiBaseUrl : undefined,
        providers: [family]
    });
    return restriction ? formatClientDirectLinkRestriction(restriction) : null;
}

function normalizeQuality(value: FormDataEntryValue | null): ImageQualityOption {
    const raw = normalizeOptionalString(value)?.toLowerCase();
    if (raw && (IMAGE_QUALITY_OPTIONS as readonly string[]).includes(raw)) {
        return raw as ImageQualityOption;
    }
    return 'auto';
}

function normalizeComplexity(value: FormDataEntryValue | null): ImageComplexityOption | undefined {
    const raw = normalizeOptionalString(value)?.toLowerCase();
    if (raw && (IMAGE_COMPLEXITY_OPTIONS as readonly string[]).includes(raw)) {
        return raw as ImageComplexityOption;
    }
    return undefined;
}

function formatSavedImages(
    images: Array<{ b64_json?: string; path?: string; output_format: ImageOutputFormatOption }>
): SavedImageData[] {
    const timestamp = Date.now();
    return images.map((image, index) => {
        const filename = `${timestamp}-${index}.${image.output_format}`;
        if (image.path) {
            return { filename, path: image.path, output_format: image.output_format };
        }
        if (!image.b64_json) {
            throw new ApiRouteError({
                code: 'empty_upstream_response',
                message: `Provider image data at index ${index} is missing base64 data or URL.`,
                status: 502
            });
        }
        return { filename, b64_json: image.b64_json, output_format: image.output_format };
    });
}

function formatStreamingImage(
    b64Json: string,
    timestamp: number,
    index: number,
    outputFormat: ImageOutputFormatOption
): SavedImageData & { b64_json: string } {
    return {
        filename: `${timestamp}-${index}.${outputFormat}`,
        b64_json: b64Json,
        output_format: outputFormat
    };
}

function extractClientEndpointInputs(
    formData: FormData,
    request: NextRequest,
    inferredProvider: string
): {
    protocol: ImageExecutionProtocol;
    family: ImageProviderFamily;
    clientApiKey?: string;
    clientApiBaseUrl?: string;
    hasExplicitEndpoint: boolean;
} {
    const endpoint = parseSerializedEndpointFormField(formData.get('endpoint'));
    const protocol = resolveImageExecutionProtocol({
        protocol: endpoint?.protocol,
        provider: endpoint?.provider ?? inferredProvider
    });
    const family = mapImageProtocolToProviderFamily(protocol);
    const legacy = LEGACY_FORM_AND_HEADER_KEYS[family];

    const clientApiKey =
        normalizeOptionalString(endpoint?.apiKey) ||
        normalizeOptionalString(formData.get(legacy.apiKeyField)) ||
        normalizeOptionalString(request.headers.get(legacy.apiKeyHeader));
    const clientApiBaseUrl =
        normalizeOptionalString(endpoint?.apiBaseUrl) ||
        normalizeOptionalString(formData.get(legacy.baseUrlField)) ||
        normalizeOptionalString(request.headers.get(legacy.baseUrlHeader));

    return {
        protocol,
        family,
        clientApiKey,
        clientApiBaseUrl,
        hasExplicitEndpoint: Boolean(endpoint?.protocol || endpoint?.provider)
    };
}

export const POST = createApiRoute({
    loggerScope: 'api.images',
    fallbackErrorMessage: 'An unexpected error occurred.',
    handler: async ({ request, logger }) => {
        logger.info('image request received');
        const formData = await request.formData();

        const configStorageMode =
            normalizeOptionalString(formData.get('x_config_storage_mode')) ||
            normalizeOptionalString(request.headers.get('x-storage-mode'));
        if (configStorageMode && configStorageMode.toLowerCase() === 'fs') {
            throw new ApiRouteError({
                code: 'server_fs_storage_disabled',
                message: 'Web server local filesystem (fs) storage is disabled. Use IndexedDB or S3 storage.',
                status: 400
            });
        }

        const rawMode = normalizeOptionalString(formData.get('mode'));
        const prompt = normalizeOptionalString(formData.get('prompt'));
        if (!rawMode || !prompt) {
            throw new ApiRouteError({
                code: 'missing_parameter',
                message: 'Missing required parameters: mode and prompt',
                status: 400
            });
        }
        if (rawMode !== 'generate' && rawMode !== 'edit') {
            throw new ApiRouteError({
                code: 'invalid_request',
                message: 'Invalid mode specified',
                status: 400,
                params: { field: 'mode' }
            });
        }

        const mode: 'generate' | 'edit' = rawMode;
        const model = normalizeModel(formData.get('model'));
        const customImageModels = parseCustomImageModels(formData);
        const parsedProviderOptions = parseProviderOptions(formData);
        const streamEnabled = formData.get('stream') === 'true';
        const partialImagesCount = parseInt((formData.get('partial_images') as string) || '2', 10);

        const inferredProvider = getModelProvider(model, customImageModels);
        const modelDefinition = getImageModel(model, customImageModels);
        const providerOptions = { ...(modelDefinition.providerOptions ?? {}), ...parsedProviderOptions };

        const endpointInputs = extractClientEndpointInputs(formData, request, inferredProvider);
        if (
            endpointInputs.protocol === 'openai-images' &&
            !endpointInputs.hasExplicitEndpoint &&
            !isOpenAIImageModel(model, customImageModels)
        ) {
            throw new ApiRouteError({
                code: 'unsupported_model',
                message: `Unsupported image model: ${model}`,
                status: 400,
                params: { model }
            });
        }

        const familyMeta = LEGACY_FORM_AND_HEADER_KEYS[endpointInputs.family];
        const envApiBaseUrl = familyMeta.envBaseUrl();
        const directLinkMessage = resolveDirectLinkRestrictionForFamily(
            endpointInputs.family,
            endpointInputs.clientApiBaseUrl,
            envApiBaseUrl
        );
        if (directLinkMessage) {
            throw new ApiRouteError({
                code: 'direct_link_priority_blocked',
                message: directLinkMessage,
                status: 400
            });
        }

        const credentials = resolveValidatedServerProxyCredentials({
            scopeLabel: familyMeta.label,
            clientApiKey: endpointInputs.clientApiKey,
            clientApiBaseUrl: endpointInputs.clientApiBaseUrl,
            envApiKey: familyMeta.envApiKey(),
            envApiBaseUrl,
            officialDefaultBaseUrl: getOfficialDefaultBaseUrlForProtocol(endpointInputs.protocol),
            normalizeBaseUrl:
                endpointInputs.protocol === 'openai-images' ? normalizeOpenAICompatibleBaseUrl : undefined
        });

        if (!credentials.apiKey) {
            logger.warn('image provider credentials missing', {
                protocol: endpointInputs.protocol,
                hasClientKey: Boolean(endpointInputs.clientApiKey),
                hasEnvKey: Boolean(familyMeta.envApiKey())
            });
            throw new ApiRouteError({
                code: 'configuration_required',
                message: CONFIGURATION_REQUIRED_MESSAGE,
                status: 400
            });
        }

        const n = parseInt((formData.get('n') as string) || '1', 10);
        const rawSize = normalizeOptionalString(formData.get('size'));
        const size =
            rawSize ||
            (endpointInputs.protocol === 'ark-images' || endpointInputs.protocol === 'sensenova-images'
                ? modelDefinition.defaultSize
                : mode === 'generate'
                  ? '1024x1024'
                  : 'auto');
        const quality = normalizeQuality(formData.get('quality'));
        const complexity = normalizeComplexity(formData.get('complexity'));
        const rawOutputFormat = normalizeOptionalString(formData.get('output_format'));
        const outputFormat = rawOutputFormat ? normalizeProtocolOutputFormat(rawOutputFormat, 'png') : undefined;
        const rawCompression = normalizeOptionalString(formData.get('output_compression'));
        const outputCompression = rawCompression ? parseInt(rawCompression, 10) : undefined;
        const background =
            (normalizeOptionalString(formData.get('background')) as 'transparent' | 'opaque' | 'auto' | undefined) ||
            'auto';
        const moderation =
            (normalizeOptionalString(formData.get('moderation')) as 'low' | 'auto' | undefined) || 'auto';

        const editImages =
            mode === 'edit'
                ? Array.from(formData.entries())
                      .filter(([key, value]) => key.startsWith('image_') && value instanceof File)
                      .map(([, value]) => value as File)
                : [];
        const rawMask = formData.get('mask');
        const maskFile = rawMask instanceof File ? rawMask : null;

        if (mode === 'edit' && editImages.length > 0) {
            const constraints = getImageReferenceConstraints(model, { customImageModels, outputCount: n });
            const validation = validateImageReferenceFiles(editImages, constraints);
            if (!validation.valid) {
                throw new ApiRouteError({
                    code: 'invalid_request',
                    message: formatImageReferenceValidationIssue(validation.issue),
                    status: 400
                });
            }
        }

        const safeFetch = createSafeServerFetch({
            maxResponseBytes: IMAGE_PROXY_MAX_RESPONSE_BYTES,
            timeoutMs: IMAGE_PROXY_TIMEOUT_MS
        });

        const protocolRequest: ImageProtocolRequest = {
            target: {
                protocol: endpointInputs.protocol,
                provider: endpointInputs.family,
                apiBaseUrl: credentials.apiBaseUrl || '',
                apiKey: credentials.apiKey,
                rawModelId: model,
                modelLabel: modelDefinition.label,
                supportsEditing: modelDefinition.supportsEditing,
                supportsMask: modelDefinition.supportsMask,
                defaultSize: modelDefinition.defaultSize
            },
            mode,
            prompt,
            n,
            size,
            quality,
            ...(complexity ? { complexity } : {}),
            ...(outputFormat ? { outputFormat } : mode === 'generate' ? { outputFormat: 'png' } : {}),
            outputCompression,
            background,
            moderation,
            providerOptions,
            editImages,
            maskFile,
            partialImages: Math.max(1, Math.min(partialImagesCount || 2, 3)) as 1 | 2 | 3
        };

        if (streamEnabled) {
            const stream = await executeImageProtocolStream(protocolRequest, { fetch: safeFetch });
            const encoder = new TextEncoder();
            const timestamp = Date.now();
            const fallbackFormat: ImageOutputFormatOption = outputFormat ?? 'png';

            const readableStream = new ReadableStream({
                async start(controller) {
                    try {
                        const completedImages: Array<SavedImageData & { b64_json: string }> = [];
                        let latestPartialImage: { b64_json: string; output_format: ImageOutputFormatOption } | null =
                            null;
                        let finalUsage: ProviderUsage | undefined;

                        for await (const event of stream) {
                            if (event.type === 'partial_image') {
                                if (event.b64_json) {
                                    latestPartialImage = {
                                        b64_json: event.b64_json,
                                        output_format: normalizeProtocolOutputFormat(
                                            event.output_format,
                                            fallbackFormat
                                        )
                                    };
                                }
                                const partialEvent: StreamingEvent = {
                                    type: 'partial_image',
                                    index: event.index,
                                    partial_image_index: event.partial_image_index,
                                    b64_json: event.b64_json
                                };
                                controller.enqueue(encoder.encode(`data: ${JSON.stringify(partialEvent)}\n\n`));
                            } else if (event.type === 'completed') {
                                const resolvedB64 = event.b64_json || latestPartialImage?.b64_json;
                                const resolvedOutputFormat = normalizeProtocolOutputFormat(
                                    event.output_format ?? latestPartialImage?.output_format,
                                    fallbackFormat
                                );
                                let imageData: (SavedImageData & { b64_json: string }) | undefined;
                                if (resolvedB64) {
                                    imageData = formatStreamingImage(
                                        resolvedB64,
                                        timestamp,
                                        event.index,
                                        resolvedOutputFormat
                                    );
                                    completedImages.push(imageData);
                                }
                                if (event.usage) {
                                    finalUsage = event.usage;
                                }
                                const completedEvent: StreamingEvent = {
                                    type: 'completed',
                                    index: event.index,
                                    filename: imageData?.filename,
                                    b64_json: imageData?.b64_json,
                                    path: imageData?.path,
                                    output_format: imageData?.output_format
                                };
                                controller.enqueue(encoder.encode(`data: ${JSON.stringify(completedEvent)}\n\n`));
                            }
                        }

                        if (completedImages.length === 0 && latestPartialImage) {
                            completedImages.push(
                                formatStreamingImage(
                                    latestPartialImage.b64_json,
                                    timestamp,
                                    0,
                                    latestPartialImage.output_format
                                )
                            );
                        }

                        const doneEvent: StreamingEvent = {
                            type: 'done',
                            images: completedImages,
                            usage: finalUsage
                        };
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(doneEvent)}\n\n`));
                        controller.close();
                    } catch (error) {
                        logger.error('image streaming failed', { error });
                        const errorEvent: StreamingEvent = {
                            type: 'error',
                            error: formatApiError(error, 'Streaming error occurred')
                        };
                        controller.enqueue(encoder.encode(`data: ${JSON.stringify(errorEvent)}\n\n`));
                        controller.close();
                    }
                }
            });

            return new Response(readableStream, {
                headers: {
                    'Content-Type': 'text/event-stream',
                    'Cache-Control': 'no-cache',
                    Connection: 'keep-alive'
                }
            });
        }

        const providerResult = await executeImageProtocol(protocolRequest, { fetch: safeFetch });
        const savedImagesData = formatSavedImages(providerResult.images);
        logger.info('image request completed', {
            protocol: endpointInputs.protocol,
            imageCount: savedImagesData.length
        });

        return NextResponse.json({ images: savedImagesData, usage: providerResult.usage });
    }
});
