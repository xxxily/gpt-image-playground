import { formatApiError } from '@/lib/api-error';
import { loadConfig } from '@/lib/config';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import { desktopProxyConfigFromAppConfig } from '@/lib/desktop-config';
import { appendDesktopAppGuidance, isLikelyWebDirectAccessError } from '@/lib/desktop-guidance';
import { invokeDesktopCommand, invokeDesktopStreamingCommand } from '@/lib/desktop-runtime';
import {
    executeVisionTextProtocol,
    executeVisionTextProtocolStream,
    resolveTextExecutionProtocol,
    type SerializedEndpointPayload,
    type TextExecutionProtocol,
    type VisionTextProtocolRequest
} from '@/lib/protocols';
import {
    getVisionTextProviderKindForEndpoint,
    type ProviderEndpoint,
    type ProviderProtocol
} from '@/lib/provider-model-catalog';
import { parseImageToTextStructuredResultFromText } from '@/lib/vision-text-core';
import type {
    ImageToTextStructuredResult,
    VisionTextApiCompatibility,
    VisionTextDetail,
    VisionTextProviderKind,
    VisionTextResponseFormat,
    VisionTextTaskType
} from '@/lib/vision-text-types';

type FileLike = File;

function formatDirectVisionTextError(message: string): string {
    if (!isLikelyWebDirectAccessError(message)) return message;
    return appendDesktopAppGuidance(`直连模式图生文失败：目标地址可能不支持 CORS。原始错误: ${message}`);
}

export type VisionTextTaskProgress =
    | { type: 'text_delta'; delta: string }
    | { type: 'usage'; usage?: unknown }
    | { type: 'streaming_complete'; text: string; structured?: ImageToTextStructuredResult | null };

export type VisionTextTaskResult = {
    text: string;
    structured: ImageToTextStructuredResult | null;
    durationMs: number;
    provider: VisionTextProviderKind;
    providerInstanceId: string;
    model: string;
    usage?: unknown;
};

export type VisionTextTaskError = string;

export type VisionTextTaskExecutionParams = {
    connectionMode: 'proxy' | 'direct';
    providerKind: VisionTextProviderKind;
    providerProtocol?: ProviderProtocol | string;
    providerEndpoints?: readonly ProviderEndpoint[];
    providerEndpointId?: string;
    model: string;
    prompt: string;
    imageFiles: FileLike[];
    taskType: VisionTextTaskType;
    detail: VisionTextDetail;
    responseFormat: VisionTextResponseFormat;
    streamingEnabled: boolean;
    structuredOutputEnabled: boolean;
    maxOutputTokens: number;
    systemPrompt: string;
    apiCompatibility: VisionTextApiCompatibility;
    apiKey?: string;
    apiBaseUrl?: string;
    signal?: AbortSignal;
    onProgress?: (progress: VisionTextTaskProgress) => void;
};

type VisionTextProxyRequest = {
    endpoint?: SerializedEndpointPayload;
    protocol?: TextExecutionProtocol;
    providerKind: VisionTextProviderKind;
    providerProtocol?: ProviderProtocol | string;
    providerInstanceId: string;
    model: string;
    prompt: string;
    systemPrompt: string;
    taskType: VisionTextTaskType;
    detail: VisionTextDetail;
    responseFormat: VisionTextResponseFormat;
    streamingEnabled: boolean;
    structuredOutputEnabled: boolean;
    maxOutputTokens: number;
    apiCompatibility: VisionTextApiCompatibility;
    apiKey?: string;
    apiBaseUrl?: string;
    images: Array<{
        name: string;
        mimeType: string;
        bytes: number[];
    }>;
    proxyConfig?: ReturnType<typeof desktopProxyConfigFromAppConfig>;
    debugMode?: boolean;
};

type VisionTextProxyResponse = {
    text: string;
    structured?: ImageToTextStructuredResult | null;
    usage?: unknown;
    provider?: string;
    providerInstanceId?: string;
    model?: string;
    durationMs?: number;
};

type VisionTextStreamingPayload = {
    eventType: string;
    data: Record<string, unknown>;
};

function bytesToNumberArray(bytes: Uint8Array): number[] {
    return Array.from(bytes);
}

async function fileToDesktopProxyImage(file: FileLike): Promise<{ name: string; mimeType: string; bytes: number[] }> {
    return {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        bytes: bytesToNumberArray(new Uint8Array(await file.arrayBuffer()))
    };
}

function resolveVisionTextEndpointContext(params: VisionTextTaskExecutionParams): {
    endpointId: string;
    providerKind: VisionTextProviderKind;
    protocolProvider: string;
    protocol: TextExecutionProtocol;
    apiKey: string;
    apiBaseUrl?: string;
    serializedEndpoint: SerializedEndpointPayload;
} {
    const endpoint = params.providerEndpoints?.find((item) => item.id === params.providerEndpointId);
    const endpointKind = endpoint ? getVisionTextProviderKindForEndpoint(endpoint) : null;
    const providerKind = endpointKind ?? params.providerKind;
    const protocolProvider = endpoint?.provider ?? params.providerKind;
    const protocol = resolveTextExecutionProtocol({
        protocol: params.providerProtocol ?? endpoint?.protocol,
        provider: protocolProvider,
        apiCompatibility: params.apiCompatibility
    });
    const endpointId = endpoint?.id ?? params.providerEndpointId ?? '';
    const apiKey = (params.apiKey ?? endpoint?.apiKey ?? '').trim();
    const apiBaseUrl = (params.apiBaseUrl ?? endpoint?.apiBaseUrl ?? '').trim() || undefined;

    return {
        endpointId,
        providerKind,
        protocolProvider,
        protocol,
        apiKey,
        apiBaseUrl,
        serializedEndpoint: {
            ...(endpointId ? { id: endpointId, endpointId } : {}),
            ...(endpoint?.source ? { source: endpoint.source } : {}),
            provider: protocolProvider,
            protocol,
            ...(apiBaseUrl ? { apiBaseUrl } : {}),
            ...(apiKey ? { apiKey } : {}),
            rawModelId: params.model,
            capability: 'vision.toText'
        }
    };
}

function parseSseBlock(block: string): { eventType: string; data: Record<string, unknown> | null } | null {
    const lines = block.split(/\r?\n/u);
    let eventType = '';
    const dataLines: string[] = [];

    for (const line of lines) {
        if (line.startsWith('event:')) {
            eventType = line.slice('event:'.length).trim();
            continue;
        }
        if (line.startsWith('data:')) {
            dataLines.push(line.slice('data:'.length).trimStart());
        }
    }

    if (!dataLines.length) return null;
    const dataText = dataLines.join('\n');
    try {
        const parsed = JSON.parse(dataText) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
            return null;
        }
        return { eventType, data: parsed as Record<string, unknown> };
    } catch {
        return null;
    }
}

export async function executeVisionTextTask(
    params: VisionTextTaskExecutionParams
): Promise<VisionTextTaskResult | VisionTextTaskError> {
    const startTime = Date.now();
    const startMonotonic = typeof performance !== 'undefined' ? performance.now() : startTime;
    const elapsedMs = () =>
        Math.round(typeof performance !== 'undefined' ? performance.now() - startMonotonic : Date.now() - startTime);
    const endpointContext = resolveVisionTextEndpointContext(params);

    if (!endpointContext.apiKey) {
        return CONFIGURATION_REQUIRED_MESSAGE;
    }

    if (!params.imageFiles.length) {
        return '图生文至少需要一张图片。';
    }

    const protocolRequest: VisionTextProtocolRequest = {
        target: {
            protocol: endpointContext.protocol,
            provider: endpointContext.protocolProvider,
            endpointId: endpointContext.endpointId,
            apiBaseUrl: endpointContext.apiBaseUrl ?? '',
            apiKey: endpointContext.apiKey,
            rawModelId: params.model
        },
        prompt: params.prompt,
        systemPrompt: params.systemPrompt,
        taskType: params.taskType,
        detail: params.detail,
        responseFormat: params.responseFormat,
        structuredOutputEnabled: params.structuredOutputEnabled,
        maxOutputTokens: params.maxOutputTokens,
        apiCompatibility: params.apiCompatibility,
        images: params.imageFiles,
        signal: params.signal
    };

    try {
        if (params.streamingEnabled) {
            const stream = await executeVisionTextProtocolStream(protocolRequest, { dangerouslyAllowBrowser: true });
            let text = '';
            let structured: ImageToTextStructuredResult | null = null;
            let usage: unknown;

            for await (const event of stream) {
                if (params.signal?.aborted) return '任务已取消';

                if (event.type === 'text_delta') {
                    text += event.delta;
                    params.onProgress?.({ type: 'text_delta', delta: event.delta });
                } else if (event.type === 'usage') {
                    usage = event.usage;
                    params.onProgress?.({ type: 'usage', usage: event.usage });
                } else if (event.type === 'final') {
                    text = event.text;
                    structured = event.structured;
                    if (event.usage !== undefined) usage = event.usage;
                    params.onProgress?.({ type: 'streaming_complete', text, structured });
                }
            }

            if (params.signal?.aborted) return '任务已取消';

            return {
                text,
                structured,
                durationMs: elapsedMs(),
                provider: endpointContext.providerKind,
                providerInstanceId: endpointContext.endpointId,
                model: params.model,
                usage
            };
        }

        const result = await executeVisionTextProtocol(protocolRequest, { dangerouslyAllowBrowser: true });
        return {
            text: result.text,
            structured: result.structured,
            durationMs: elapsedMs(),
            provider: endpointContext.providerKind,
            providerInstanceId: endpointContext.endpointId,
            model: params.model,
            usage: result.usage
        };
    } catch (error) {
        if (params.signal?.aborted) return '任务已取消';
        const message = formatApiError(error, '图生文请求失败。');
        return params.connectionMode === 'direct' ? formatDirectVisionTextError(message) : message;
    }
}

export type { VisionTextProxyRequest, VisionTextStreamingPayload };

export async function executeVisionTextDesktopProxyRequest(
    params: VisionTextTaskExecutionParams
): Promise<VisionTextTaskResult | VisionTextTaskError> {
    if (params.signal?.aborted) return '任务已取消';

    const appConfig = loadConfig();
    const proxyConfig = desktopProxyConfigFromAppConfig(appConfig);
    const endpointContext = resolveVisionTextEndpointContext(params);
    const request: VisionTextProxyRequest = {
        endpoint: endpointContext.serializedEndpoint,
        protocol: endpointContext.protocol,
        providerKind: endpointContext.providerKind,
        providerProtocol: params.providerProtocol ?? endpointContext.protocol,
        providerInstanceId: endpointContext.endpointId,
        model: params.model,
        prompt: params.prompt,
        systemPrompt: params.systemPrompt,
        taskType: params.taskType,
        detail: params.detail,
        responseFormat: params.responseFormat,
        streamingEnabled: params.streamingEnabled,
        structuredOutputEnabled: params.structuredOutputEnabled,
        maxOutputTokens: params.maxOutputTokens,
        apiCompatibility: params.apiCompatibility,
        apiKey: endpointContext.apiKey || undefined,
        apiBaseUrl: endpointContext.apiBaseUrl,
        images: await Promise.all(params.imageFiles.map(fileToDesktopProxyImage)),
        proxyConfig,
        debugMode: appConfig.runtime.desktopDebugMode
    };

    if (params.streamingEnabled) {
        let streamingError: string | null = null;
        let text = '';
        let structured: ImageToTextStructuredResult | null = null;
        const startTime = Date.now();
        const startMonotonic = typeof performance !== 'undefined' ? performance.now() : startTime;
        const elapsedMs = () =>
            Math.round(
                typeof performance !== 'undefined' ? performance.now() - startMonotonic : Date.now() - startTime
            );

        try {
            await invokeDesktopStreamingCommand<VisionTextStreamingPayload>(
                'proxy_image_to_text_streaming',
                { request },
                (event) => {
                    if (params.signal?.aborted) return;
                    if (event.eventType === 'text_delta') {
                        const delta = typeof event.data.delta === 'string' ? event.data.delta : '';
                        if (delta) {
                            text += delta;
                            params.onProgress?.({ type: 'text_delta', delta });
                        }
                    } else if (event.eventType === 'final') {
                        const finalText = typeof event.data.text === 'string' ? event.data.text : text;
                        const finalStructured = parseImageToTextStructuredResultFromText(finalText);
                        text = finalText;
                        structured = finalStructured;
                        params.onProgress?.({ type: 'streaming_complete', text, structured });
                    } else if (event.eventType === 'error') {
                        streamingError = formatApiError(event.data.error ?? event.data.message, '图生文流式请求失败。');
                    }
                }
            );
        } catch (error) {
            return formatApiError(error, '桌面端图生文中转请求失败。');
        }

        if (params.signal?.aborted) return '任务已取消';
        if (streamingError) return streamingError;

        return {
            text,
            structured,
            durationMs: elapsedMs(),
            provider: endpointContext.providerKind,
            providerInstanceId: endpointContext.endpointId,
            model: params.model
        };
    }

    try {
        const result = await invokeDesktopCommand<VisionTextProxyResponse>('proxy_image_to_text', { request });
        return {
            text: result.text,
            structured: result.structured ?? null,
            durationMs: result.durationMs ?? 0,
            provider: (result.provider as VisionTextProviderKind) || endpointContext.providerKind,
            providerInstanceId: result.providerInstanceId || endpointContext.endpointId,
            model: result.model || params.model,
            usage: result.usage
        };
    } catch (error) {
        return formatApiError(error, '桌面端图生文中转请求失败。');
    }
}

export async function executeVisionTextWebProxyRequest(
    params: VisionTextTaskExecutionParams
): Promise<VisionTextTaskResult | VisionTextTaskError> {
    const startTime = Date.now();
    const startMonotonic = typeof performance !== 'undefined' ? performance.now() : startTime;
    const elapsedMs = () =>
        Math.round(typeof performance !== 'undefined' ? performance.now() - startMonotonic : Date.now() - startTime);
    const endpointContext = resolveVisionTextEndpointContext(params);
    const formData = new FormData();
    formData.append('endpoint', JSON.stringify(endpointContext.serializedEndpoint));
    formData.append('providerKind', endpointContext.providerKind);
    formData.append('providerInstanceId', endpointContext.endpointId);
    formData.append('model', params.model);
    formData.append('prompt', params.prompt);
    formData.append('systemPrompt', params.systemPrompt);
    formData.append('taskType', params.taskType);
    formData.append('detail', params.detail);
    formData.append('responseFormat', params.responseFormat);
    formData.append('stream', params.streamingEnabled ? 'true' : 'false');
    formData.append('structuredOutputEnabled', params.structuredOutputEnabled ? 'true' : 'false');
    formData.append('maxOutputTokens', String(params.maxOutputTokens));
    formData.append('apiCompatibility', params.apiCompatibility);
    for (const [index, file] of params.imageFiles.entries()) {
        formData.append(`image_${index}`, file, file.name);
    }

    const response = await fetch('/api/image-to-text', {
        method: 'POST',
        body: formData,
        signal: params.signal
    });

    const contentType = response.headers.get('content-type');
    if (contentType?.includes('text/event-stream')) {
        if (!response.body) return 'Response body is null';

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let text = '';
        let structured: ImageToTextStructuredResult | null = null;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (params.signal?.aborted) {
                reader.releaseLock();
                return '任务已取消';
            }

            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() || '';

            for (const block of blocks) {
                const parsed = parseSseBlock(block);
                if (!parsed) continue;
                const { eventType, data } = parsed;
                if (!data) continue;

                if (eventType === 'text_delta' && typeof data.delta === 'string') {
                    text += data.delta;
                    params.onProgress?.({ type: 'text_delta', delta: data.delta });
                } else if (eventType === 'final') {
                    const finalText = typeof data.text === 'string' ? data.text : text;
                    text = finalText;
                    structured = parseImageToTextStructuredResultFromText(finalText);
                    params.onProgress?.({ type: 'streaming_complete', text, structured });
                } else if (eventType === 'error') {
                    return formatApiError(data.error ?? data.message, '图生文流式请求失败。');
                }
            }
        }

        return {
            text,
            structured,
            durationMs: elapsedMs(),
            provider: endpointContext.providerKind,
            providerInstanceId: endpointContext.endpointId,
            model: params.model
        };
    }

    const result = await response.json().catch((error) => ({ error: formatApiError(error, '图生文请求失败。') }));
    if (!response.ok) {
        return formatApiError(result, `API request failed with status ${response.status}`);
    }

    return {
        text: typeof result.text === 'string' ? result.text : '',
        structured: result.structured ?? null,
        durationMs: typeof result.durationMs === 'number' ? result.durationMs : 0,
        provider: endpointContext.providerKind,
        providerInstanceId: endpointContext.endpointId,
        model: params.model,
        usage: result.usage
    };
}
