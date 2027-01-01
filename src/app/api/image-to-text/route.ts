import { formatApiError, getApiErrorStatus } from '@/lib/api-error';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    formatClientDirectLinkRestriction,
    getClientDirectLinkRestriction,
    isEnabledEnvFlag
} from '@/lib/connection-policy';
import {
    executeVisionTextProtocol,
    executeVisionTextProtocolStream,
    getOfficialDefaultBaseUrlForProtocol,
    resolveTextExecutionProtocol,
    type VisionTextProtocolRequest
} from '@/lib/protocols';
import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';
import {
    ApiRouteError,
    createApiRoute,
    parseSerializedEndpointFormField,
    resolveValidatedServerProxyCredentials
} from '@/lib/server/api-route';
import { createSafeServerFetch } from '@/lib/server/upstream-fetch';
import {
    normalizeVisionTextApiCompatibility,
    normalizeVisionTextDetail,
    normalizeVisionTextMaxOutputTokens,
    normalizeVisionTextResponseFormat,
    normalizeVisionTextStreamingEnabled,
    normalizeVisionTextStructuredOutputEnabled,
    normalizeVisionTextSystemPrompt,
    normalizeVisionTextTaskType
} from '@/lib/vision-text-core';
import type {
    ImageToTextStructuredResult,
    VisionTextApiCompatibility,
    VisionTextResponseFormat,
    VisionTextTaskType
} from '@/lib/vision-text-types';
import {
    DEFAULT_VISION_TEXT_API_COMPATIBILITY,
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE
} from '@/lib/vision-text-types';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 120 * 1024 * 1024;

type ImageToTextRequest = {
    providerKind: string;
    providerProtocol?: string;
    providerInstanceId: string;
    model: string;
    prompt: string;
    systemPrompt: string;
    taskType: VisionTextTaskType;
    detail: 'auto' | 'low' | 'high' | 'original';
    responseFormat: VisionTextResponseFormat;
    stream: boolean;
    structuredOutputEnabled: boolean;
    maxOutputTokens: number;
    apiCompatibility: VisionTextApiCompatibility;
    apiKey?: string;
    apiBaseUrl?: string;
    openaiApiKey?: string;
    openaiApiBaseUrl?: string;
    images: File[];
};

type SseEvent =
    | { event: 'meta'; data: Record<string, unknown> }
    | { event: 'text_delta'; data: { delta: string } }
    | { event: 'usage'; data: unknown }
    | { event: 'final'; data: { text: string; structured: ImageToTextStructuredResult | null } }
    | { event: 'error'; data: { message: string; status?: number } }
    | { event: 'done'; data: Record<string, never> };

function normalizeOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function getFormString(formData: FormData, key: string): string | undefined {
    return normalizeOptionalString(formData.get(key));
}

function getImageFiles(formData: FormData): File[] {
    return Array.from(formData.entries())
        .filter(([key, value]) => key.startsWith('image_') && value instanceof File)
        .map(([, value]) => value as File);
}

function readImageToTextRequest(formData: FormData): ImageToTextRequest {
    const endpoint = parseSerializedEndpointFormField(formData.get('endpoint'));
    const envModel = process.env.VISION_TEXT_MODEL_ID;
    const envCompatibility = process.env.VISION_TEXT_API_COMPATIBILITY;
    const envDetail = process.env.VISION_TEXT_DEFAULT_DETAIL;
    const envStreaming = process.env.VISION_TEXT_STREAMING_ENABLED;

    return {
        providerKind: normalizeOptionalString(endpoint?.provider) || getFormString(formData, 'providerKind') || 'openai',
        providerProtocol:
            normalizeOptionalString(endpoint?.protocol) ||
            getFormString(formData, 'x_config_provider_protocol') ||
            getFormString(formData, 'providerProtocol'),
        providerInstanceId:
            normalizeOptionalString(endpoint?.id) ||
            normalizeOptionalString(endpoint?.endpointId) ||
            getFormString(formData, 'providerInstanceId') ||
            '',
        model: getFormString(formData, 'model') || envModel || '',
        prompt: getFormString(formData, 'prompt') || '',
        systemPrompt: normalizeVisionTextSystemPrompt(
            getFormString(formData, 'systemPrompt') ||
                process.env.VISION_TEXT_SYSTEM_PROMPT ||
                DEFAULT_VISION_TEXT_SYSTEM_PROMPT
        ),
        taskType: normalizeVisionTextTaskType(getFormString(formData, 'taskType') || DEFAULT_VISION_TEXT_TASK_TYPE),
        detail: normalizeVisionTextDetail(getFormString(formData, 'detail') || envDetail || DEFAULT_VISION_TEXT_DETAIL),
        responseFormat: normalizeVisionTextResponseFormat(
            getFormString(formData, 'responseFormat') || DEFAULT_VISION_TEXT_RESPONSE_FORMAT
        ),
        stream: normalizeVisionTextStreamingEnabled(getFormString(formData, 'stream') ?? envStreaming),
        structuredOutputEnabled: normalizeVisionTextStructuredOutputEnabled(
            getFormString(formData, 'structuredOutputEnabled')
        ),
        maxOutputTokens: normalizeVisionTextMaxOutputTokens(
            getFormString(formData, 'maxOutputTokens') || DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS
        ),
        apiCompatibility: normalizeVisionTextApiCompatibility(
            getFormString(formData, 'apiCompatibility') || envCompatibility || DEFAULT_VISION_TEXT_API_COMPATIBILITY
        ),
        apiKey: normalizeOptionalString(endpoint?.apiKey) || getFormString(formData, 'x_config_vision_text_api_key'),
        apiBaseUrl:
            normalizeOptionalString(endpoint?.apiBaseUrl) || getFormString(formData, 'x_config_vision_text_api_base_url'),
        openaiApiKey: getFormString(formData, 'x_config_openai_api_key'),
        openaiApiBaseUrl: getFormString(formData, 'x_config_openai_api_base_url'),
        images: getImageFiles(formData)
    };
}

function assertImagesValid(images: File[]): void {
    if (images.length === 0) {
        throw new ApiRouteError({
            code: 'missing_parameter',
            message: 'At least one image is required for image-to-text.',
            status: 400,
            params: { field: 'image' }
        });
    }

    let totalBytes = 0;
    for (const image of images) {
        totalBytes += image.size;
        if (image.size > MAX_IMAGE_BYTES) {
            throw new ApiRouteError({
                code: 'invalid_request',
                message: `Image ${image.name || 'unnamed'} exceeds the 50MB limit.`,
                status: 400
            });
        }
    }
    if (totalBytes > MAX_TOTAL_IMAGE_BYTES) {
        throw new ApiRouteError({
            code: 'invalid_request',
            message: 'Total image size exceeds the 120MB limit.',
            status: 400
        });
    }
}

function writeSse(controller: ReadableStreamDefaultController<Uint8Array>, event: SseEvent): void {
    const encoder = new TextEncoder();
    controller.enqueue(encoder.encode(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`));
}

export const POST = createApiRoute({
    loggerScope: 'api.image-to-text',
    fallbackErrorMessage: 'Image-to-text request failed.',
    handler: async ({ request }) => {
        const startedAt = Date.now();
        const formData = await request.formData();
        const body = readImageToTextRequest(formData);

        assertImagesValid(body.images);
        if (!body.model.trim()) {
            throw new ApiRouteError({
                code: 'missing_parameter',
                message: 'Missing required parameter: model',
                status: 400,
                params: { field: 'model' }
            });
        }

        const resolvedProtocol = resolveTextExecutionProtocol({
            protocol: body.providerProtocol,
            provider: body.providerKind,
            apiCompatibility: body.apiCompatibility
        });
        const anthropicMessages = resolvedProtocol === 'anthropic-messages';
        const geminiGenerateContent = resolvedProtocol === 'gemini-generate-content';

        const directLinkRestriction = getClientDirectLinkRestriction({
            enabled: isEnabledEnvFlag(
                process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
            ),
            providers: anthropicMessages ? ['anthropic'] : geminiGenerateContent ? ['google'] : ['openai'],
            openaiApiBaseUrl:
                !anthropicMessages && !geminiGenerateContent && body.providerKind === 'openai'
                    ? body.apiBaseUrl || body.openaiApiBaseUrl
                    : body.openaiApiBaseUrl,
            envOpenaiApiBaseUrl: process.env.OPENAI_API_BASE_URL,
            additionalOpenaiCompatibleBaseUrl:
                !anthropicMessages && !geminiGenerateContent && body.providerKind !== 'openai'
                    ? body.apiBaseUrl
                    : undefined,
            envAdditionalOpenaiCompatibleBaseUrl:
                !anthropicMessages && !geminiGenerateContent ? process.env.VISION_TEXT_API_BASE_URL : undefined,
            anthropicApiBaseUrl: anthropicMessages ? body.apiBaseUrl : undefined,
            envAnthropicApiBaseUrl: anthropicMessages
                ? process.env.VISION_TEXT_API_BASE_URL || process.env.ANTHROPIC_API_BASE_URL
                : undefined,
            geminiApiBaseUrl: geminiGenerateContent ? body.apiBaseUrl : undefined,
            envGeminiApiBaseUrl: geminiGenerateContent
                ? process.env.VISION_TEXT_API_BASE_URL || process.env.GEMINI_API_BASE_URL
                : undefined
        });
        if (directLinkRestriction) {
            throw new ApiRouteError({
                code: 'direct_link_priority_blocked',
                message: formatClientDirectLinkRestriction(directLinkRestriction),
                status: 400
            });
        }

        const clientApiBaseUrl =
            anthropicMessages || geminiGenerateContent ? body.apiBaseUrl : body.apiBaseUrl || body.openaiApiBaseUrl;
        const clientApiKey =
            anthropicMessages || geminiGenerateContent ? body.apiKey : body.apiKey || body.openaiApiKey;
        const envApiBaseUrl = anthropicMessages
            ? process.env.VISION_TEXT_API_BASE_URL || process.env.ANTHROPIC_API_BASE_URL
            : geminiGenerateContent
              ? process.env.VISION_TEXT_API_BASE_URL || process.env.GEMINI_API_BASE_URL
              : process.env.VISION_TEXT_API_BASE_URL || process.env.OPENAI_API_BASE_URL;
        const envApiKey = anthropicMessages
            ? process.env.VISION_TEXT_API_KEY || process.env.ANTHROPIC_API_KEY
            : geminiGenerateContent
              ? process.env.VISION_TEXT_API_KEY || process.env.GEMINI_API_KEY
              : process.env.VISION_TEXT_API_KEY || process.env.OPENAI_API_KEY;

        const credentials = resolveValidatedServerProxyCredentials({
            scopeLabel: 'Image-to-text',
            clientApiKey,
            clientApiBaseUrl,
            envApiKey,
            envApiBaseUrl,
            officialDefaultBaseUrl: getOfficialDefaultBaseUrlForProtocol(resolvedProtocol),
            normalizeBaseUrl: geminiGenerateContent ? undefined : normalizeOpenAICompatibleBaseUrl
        });

        const apiKey = credentials.apiKey || '';
        const apiBaseUrl = credentials.apiBaseUrl || '';
        if (!apiKey) {
            throw new ApiRouteError({
                code: 'configuration_required',
                message: CONFIGURATION_REQUIRED_MESSAGE,
                status: 400
            });
        }

        const safeFetch = createSafeServerFetch({ maxResponseBytes: 20 * 1024 * 1024, timeoutMs: 120_000 });
        const protocolRequest: VisionTextProtocolRequest = {
            target: {
                protocol: resolvedProtocol,
                provider: body.providerKind,
                endpointId: body.providerInstanceId,
                apiBaseUrl,
                apiKey,
                rawModelId: body.model
            },
            prompt: body.prompt,
            systemPrompt: body.systemPrompt,
            taskType: body.taskType,
            detail: body.detail,
            responseFormat: body.responseFormat,
            structuredOutputEnabled: body.structuredOutputEnabled,
            maxOutputTokens: body.maxOutputTokens,
            apiCompatibility: body.apiCompatibility,
            images: body.images
        };

        if (body.stream) {
            const upstreamStream = await executeVisionTextProtocolStream(protocolRequest, { fetch: safeFetch });
            const stream = new ReadableStream<Uint8Array>({
                async start(controller) {
                    try {
                        writeSse(controller, {
                            event: 'meta',
                            data: {
                                provider: body.providerKind,
                                providerInstanceId: body.providerInstanceId,
                                model: body.model,
                                taskType: body.taskType,
                                apiCompatibility: anthropicMessages
                                    ? 'anthropic-messages'
                                    : geminiGenerateContent
                                      ? 'gemini-generate-content'
                                      : body.apiCompatibility
                            }
                        });

                        let finalUsage: unknown;
                        for await (const event of upstreamStream) {
                            if (event.type === 'text_delta') {
                                writeSse(controller, { event: 'text_delta', data: { delta: event.delta } });
                            } else if (event.type === 'usage') {
                                finalUsage = event.usage;
                                writeSse(controller, { event: 'usage', data: event.usage });
                            } else if (event.type === 'final') {
                                writeSse(controller, {
                                    event: 'final',
                                    data: { text: event.text, structured: event.structured }
                                });
                                if (event.usage !== undefined && event.usage !== finalUsage) {
                                    writeSse(controller, { event: 'usage', data: event.usage });
                                }
                            }
                        }

                        writeSse(controller, { event: 'done', data: {} });
                    } catch (error) {
                        writeSse(controller, {
                            event: 'error',
                            data: {
                                message: formatApiError(error, 'Image-to-text streaming failed.'),
                                status: getApiErrorStatus(error, 500)
                            }
                        });
                    } finally {
                        if (Date.now() - startedAt >= 0) controller.close();
                    }
                }
            });

            return new Response(stream, {
                headers: {
                    'Content-Type': 'text/event-stream; charset=utf-8',
                    'Cache-Control': 'no-cache, no-transform',
                    Connection: 'keep-alive'
                }
            });
        }

        const result = await executeVisionTextProtocol(protocolRequest, { fetch: safeFetch });
        return NextResponse.json({
            text: result.text,
            structured: result.structured,
            usage: result.usage,
            provider: body.providerKind,
            providerInstanceId: body.providerInstanceId,
            model: body.model,
            durationMs: Date.now() - startedAt
        });
    }
});
