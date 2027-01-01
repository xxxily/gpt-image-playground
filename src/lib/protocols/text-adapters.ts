import { formatApiError, getApiErrorStatus, hasApiErrorPayload, readApiResponseBody } from '@/lib/api-error';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    buildAnthropicMessagesBody,
    buildAnthropicMessagesUrl,
    buildChatCompletionsUrl,
    buildGeminiTextGenerationBody,
    buildPromptPolishThinkingParams,
    extractAnthropicMessageText,
    extractGeminiGenerateContentText,
    extractPromptPolishText,
    type PromptPolishThinkingEffortFormat
} from '@/lib/prompt-polish-core';
import { buildGeminiEndpointUrl } from '@/lib/providers/google-gemini';
import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';
import {
    ProtocolError,
    resolveTextExecutionProtocol,
    type ResolvedExecutionTarget
} from '@/lib/protocols/types';
import {
    buildVisionTextAnthropicContent,
    buildVisionTextChatContent,
    buildVisionTextResponsesContent,
    buildVisionTextResponsesTextFormat,
    buildVisionTextUserInstruction,
    fileToDataUrl,
    parseImageToTextStructuredResultFromText
} from '@/lib/vision-text-core';
import type {
    ImageToTextStructuredResult,
    VisionTextApiCompatibility,
    VisionTextDetail,
    VisionTextResponseFormat,
    VisionTextTaskType
} from '@/lib/vision-text-types';
import OpenAI from 'openai';

export type TextProtocolExecutionOptions = {
    fetch?: typeof fetch;
    dangerouslyAllowBrowser?: boolean;
};

export type TextCompletionProtocolTarget = Pick<
    ResolvedExecutionTarget,
    'protocol' | 'apiBaseUrl' | 'apiKey' | 'rawModelId'
> & {
    provider?: string;
};

export type TextCompletionProtocolRequest = {
    target: TextCompletionProtocolTarget;
    prompt: string;
    systemPrompt: string;
    messages?: Array<{ role: 'system' | 'user'; content: string }>;
    temperature?: number;
    maxTokens?: number;
    thinkingEnabled?: boolean;
    thinkingEffort?: string;
    thinkingEffortFormat?: PromptPolishThinkingEffortFormat;
    responseMimeType?: string;
    signal?: AbortSignal;
};

export type TextCompletionProtocolOutput = {
    text: string;
};

export type VisionTextProtocolTarget = Pick<
    ResolvedExecutionTarget,
    'protocol' | 'apiBaseUrl' | 'apiKey' | 'rawModelId'
> & {
    provider?: string;
    endpointId?: string;
};

export type VisionTextProtocolRequest = {
    target: VisionTextProtocolTarget;
    prompt: string;
    systemPrompt: string;
    taskType: VisionTextTaskType;
    detail: VisionTextDetail;
    responseFormat: VisionTextResponseFormat;
    structuredOutputEnabled: boolean;
    maxOutputTokens: number;
    apiCompatibility: VisionTextApiCompatibility;
    images: File[];
    signal?: AbortSignal;
};

export type VisionTextProtocolOutput = {
    text: string;
    structured: ImageToTextStructuredResult | null;
    usage?: unknown;
};

export type VisionTextProtocolStreamEvent =
    | { type: 'text_delta'; delta: string }
    | { type: 'usage'; usage: unknown }
    | { type: 'final'; text: string; structured: ImageToTextStructuredResult | null; usage?: unknown };

function assertTextTargetConfigured(target: { apiKey: string; rawModelId: string }): void {
    if (!target.apiKey.trim() || !target.rawModelId.trim()) {
        throw new ProtocolError({
            code: 'configuration_required',
            message: CONFIGURATION_REQUIRED_MESSAGE,
            status: 400
        });
    }
}

export async function executeTextCompletionProtocol(
    request: TextCompletionProtocolRequest,
    options: TextProtocolExecutionOptions = {}
): Promise<TextCompletionProtocolOutput> {
    if (!request.prompt.trim()) {
        throw new ProtocolError({
            code: 'missing_parameter',
            message: 'Missing required parameter: prompt',
            status: 400,
            params: { field: 'prompt' }
        });
    }
    assertTextTargetConfigured(request.target);

    const protocol = resolveTextExecutionProtocol({
        protocol: request.target.protocol,
        provider: request.target.provider
    });
    const fetchImpl = options.fetch ?? fetch;
    const apiKey = request.target.apiKey.trim();
    const baseUrl = request.target.apiBaseUrl.trim() || undefined;
    const modelId = request.target.rawModelId.trim();
    const temperature = request.temperature ?? 0.7;
    const maxTokens = request.maxTokens ?? 1200;

    if (protocol === 'gemini-generate-content') {
        const userMessageContent =
            request.messages?.find((message) => message.role === 'user')?.content ?? request.prompt;
        const response = await fetchImpl(buildGeminiEndpointUrl(baseUrl, modelId, 'generateContent'), {
            method: 'POST',
            signal: request.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
            },
            body: JSON.stringify(
                buildGeminiTextGenerationBody({
                    userContent: userMessageContent,
                    systemPrompt: request.systemPrompt,
                    temperature,
                    maxTokens,
                    thinkingEnabled: Boolean(request.thinkingEnabled),
                    thinkingEffort: request.thinkingEffort ?? 'medium',
                    responseMimeType: request.responseMimeType
                })
            )
        });

        const data = await readApiResponseBody(response);
        if (!response.ok) {
            throw new ProtocolError({
                code: 'upstream_error',
                message: formatApiError(data, response.statusText || `HTTP ${response.status}`),
                status: response.status,
                retryable: response.status === 429 || response.status >= 500
            });
        }

        const content = extractGeminiGenerateContentText(data);
        if (!content) {
            throw new ProtocolError({
                code: 'empty_upstream_response',
                message: 'Model returned empty text content.',
                status: 502
            });
        }

        return { text: content };
    }

    if (protocol === 'anthropic-messages') {
        const response = await fetchImpl(buildAnthropicMessagesUrl(baseUrl), {
            method: 'POST',
            signal: request.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': apiKey,
                'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify(
                buildAnthropicMessagesBody({
                    prompt: request.prompt,
                    systemPrompt: request.systemPrompt,
                    model: modelId,
                    temperature,
                    maxTokens,
                    thinkingEnabled: Boolean(request.thinkingEnabled),
                    thinkingEffort: request.thinkingEffort ?? 'high'
                })
            )
        });

        const data = await readApiResponseBody(response);
        if (!response.ok) {
            throw new ProtocolError({
                code: 'upstream_error',
                message: formatApiError(data, response.statusText || `HTTP ${response.status}`),
                status: response.status,
                retryable: response.status === 429 || response.status >= 500
            });
        }

        const content = extractAnthropicMessageText(data);
        if (!content) {
            throw new ProtocolError({
                code: 'empty_upstream_response',
                message: 'Model returned empty text content.',
                status: 502
            });
        }

        return { text: content };
    }

    const thinkingParams = buildPromptPolishThinkingParams({
        enabled: Boolean(request.thinkingEnabled),
        effort: request.thinkingEffort ?? 'high',
        effortFormat: request.thinkingEffortFormat ?? 'openai'
    });
    const messages = request.messages ?? [
        { role: 'system' as const, content: request.systemPrompt },
        { role: 'user' as const, content: request.prompt }
    ];

    const response = await fetchImpl(buildChatCompletionsUrl(baseUrl), {
        method: 'POST',
        signal: request.signal,
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: modelId,
            messages,
            temperature,
            max_tokens: maxTokens,
            ...thinkingParams
        })
    });

    const data = await readApiResponseBody(response);
    if (!response.ok) {
        throw new ProtocolError({
            code: 'upstream_error',
            message: formatApiError(data, response.statusText || `HTTP ${response.status}`),
            status: response.status,
            retryable: response.status === 429 || response.status >= 500
        });
    }

    if (hasApiErrorPayload(data)) {
        const status = getApiErrorStatus(data, 502);
        throw new ProtocolError({
            code: 'upstream_error',
            message: formatApiError(data),
            status,
            retryable: status === 429 || status >= 500
        });
    }

    const content = extractPromptPolishText(data);
    if (!content) {
        throw new ProtocolError({
            code: 'empty_upstream_response',
            message: 'Model returned empty text content.',
            status: 502
        });
    }

    return { text: content };
}

function buildVisionInstructions(request: VisionTextProtocolRequest): string {
    const structuredGuidance =
        request.structuredOutputEnabled || request.responseFormat === 'json_schema'
            ? '\n\n请严格输出 JSON，不要使用代码块，不要附加额外解释。'
            : '';
    return `${request.systemPrompt}${structuredGuidance}`;
}

function parseVisionStructuredOutput(
    text: string,
    request: Pick<VisionTextProtocolRequest, 'structuredOutputEnabled' | 'responseFormat'>
): ImageToTextStructuredResult | null {
    if (!request.structuredOutputEnabled && request.responseFormat !== 'json_schema') return null;
    return parseImageToTextStructuredResultFromText(text);
}

function extractTextFromResponsesOutput(response: unknown): string {
    if (typeof response !== 'object' || response === null) return '';
    const record = response as Record<string, unknown>;
    if (typeof record.output_text === 'string' && record.output_text.trim()) {
        return record.output_text.trim();
    }

    const output = Array.isArray(record.output) ? record.output : [];
    const parts: string[] = [];
    for (const item of output) {
        if (typeof item !== 'object' || item === null) continue;
        const content = Array.isArray((item as Record<string, unknown>).content)
            ? ((item as Record<string, unknown>).content as unknown[])
            : [];
        for (const part of content) {
            if (typeof part !== 'object' || part === null) continue;
            const text = (part as Record<string, unknown>).text;
            if (typeof text === 'string' && text) parts.push(text);
        }
    }

    return parts.join('').trim();
}

function parseAnthropicSseBlock(block: string): { eventType: string; data: Record<string, unknown> | null } | null {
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
    try {
        const parsed = JSON.parse(dataLines.join('\n')) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
        return { eventType, data: parsed as Record<string, unknown> };
    } catch {
        return null;
    }
}

function getAnthropicDeltaText(data: Record<string, unknown>): string {
    const delta = data.delta;
    if (typeof delta !== 'object' || delta === null) return '';
    const text = (delta as Record<string, unknown>).text;
    return typeof text === 'string' ? text : '';
}

function createVisionOpenAIClient(
    target: VisionTextProtocolTarget,
    options: TextProtocolExecutionOptions
): OpenAI {
    const baseUrl = target.apiBaseUrl.trim();
    return new OpenAI({
        apiKey: target.apiKey.trim(),
        ...(baseUrl ? { baseURL: normalizeOpenAICompatibleBaseUrl(baseUrl) } : {}),
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.dangerouslyAllowBrowser ? { dangerouslyAllowBrowser: true } : {})
    });
}

async function buildAnthropicVisionBody(request: VisionTextProtocolRequest, stream: boolean) {
    const instructions = buildVisionInstructions(request).trim();
    return {
        model: request.target.rawModelId.trim(),
        ...(instructions ? { system: instructions } : {}),
        messages: [
            {
                role: 'user',
                content: await buildVisionTextAnthropicContent(request.images, request.taskType, request.prompt)
            }
        ],
        max_tokens: request.maxOutputTokens,
        ...(stream ? { stream: true } : {})
    };
}

async function buildGeminiVisionBody(request: VisionTextProtocolRequest) {
    const userInstruction = buildVisionTextUserInstruction(
        request.taskType,
        request.prompt,
        request.images.length
    );
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: userInstruction }
    ];
    for (const image of request.images) {
        const dataUrl = await fileToDataUrl(image);
        const match = /^data:([^;,]+);base64,(.*)$/u.exec(dataUrl);
        parts.push({
            inlineData: {
                mimeType: match?.[1] || image.type?.trim() || 'application/octet-stream',
                data: match?.[2] || ''
            }
        });
    }

    const generationConfig: Record<string, unknown> = {
        maxOutputTokens: request.maxOutputTokens
    };
    if (request.structuredOutputEnabled || request.responseFormat === 'json_schema') {
        generationConfig.responseMimeType = 'application/json';
    }

    return {
        systemInstruction: {
            parts: [{ text: buildVisionInstructions(request) }]
        },
        contents: [
            {
                role: 'user',
                parts
            }
        ],
        generationConfig
    };
}

function parseGenericSseJsonBlock(block: string): Record<string, unknown> | null {
    const lines = block.split(/\r?\n/u);
    const dataLines: string[] = [];
    for (const line of lines) {
        if (line.startsWith('data:')) {
            dataLines.push(line.slice('data:'.length).trimStart());
        }
    }
    if (!dataLines.length) return null;
    const raw = dataLines.join('\n').trim();
    if (!raw || raw === '[DONE]') return null;
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
        return parsed as Record<string, unknown>;
    } catch {
        return null;
    }
}

function assertVisionRequestValid(request: VisionTextProtocolRequest): void {
    if (!request.images.length) {
        throw new ProtocolError({
            code: 'missing_parameter',
            message: 'At least one image is required for image-to-text.',
            status: 400,
            params: { field: 'image' }
        });
    }
    assertTextTargetConfigured(request.target);
}

export async function executeVisionTextProtocol(
    request: VisionTextProtocolRequest,
    options: TextProtocolExecutionOptions = {}
): Promise<VisionTextProtocolOutput> {
    assertVisionRequestValid(request);

    const protocol = resolveTextExecutionProtocol({
        protocol: request.target.protocol,
        provider: request.target.provider,
        apiCompatibility: request.apiCompatibility
    });
    const fetchImpl = options.fetch ?? fetch;

    if (protocol === 'gemini-generate-content') {
        const url = buildGeminiEndpointUrl(
            request.target.apiBaseUrl.trim() || undefined,
            request.target.rawModelId.trim(),
            'generateContent'
        );
        const response = await fetchImpl(url, {
            method: 'POST',
            signal: request.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': request.target.apiKey.trim()
            },
            body: JSON.stringify(await buildGeminiVisionBody(request))
        });

        const data = await readApiResponseBody(response);
        if (!response.ok) {
            throw new ProtocolError({
                code: 'upstream_error',
                message: formatApiError(data, response.statusText || `HTTP ${response.status}`),
                status: response.status,
                retryable: response.status === 429 || response.status >= 500
            });
        }

        const text = extractGeminiGenerateContentText(data)?.trim() || '';
        return {
            text,
            structured: parseVisionStructuredOutput(text, request),
            usage: typeof data === 'object' && data !== null ? (data as Record<string, unknown>).usageMetadata : undefined
        };
    }

    if (protocol === 'anthropic-messages') {
        const response = await fetchImpl(buildAnthropicMessagesUrl(request.target.apiBaseUrl.trim() || undefined), {
            method: 'POST',
            signal: request.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': request.target.apiKey.trim(),
                'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify(await buildAnthropicVisionBody(request, false))
        });

        const data = await readApiResponseBody(response);
        if (!response.ok) {
            throw new ProtocolError({
                code: 'upstream_error',
                message: formatApiError(data, response.statusText || `HTTP ${response.status}`),
                status: response.status,
                retryable: response.status === 429 || response.status >= 500
            });
        }

        const text = extractAnthropicMessageText(data) || '';
        return {
            text,
            structured: parseVisionStructuredOutput(text, request),
            usage: typeof data === 'object' && data !== null ? (data as Record<string, unknown>).usage : undefined
        };
    }

    const client = createVisionOpenAIClient(request.target, options);
    const instructions = buildVisionInstructions(request);

    if (protocol === 'openai-responses') {
        const textFormat =
            request.responseFormat === 'json_schema'
                ? buildVisionTextResponsesTextFormat('json_schema', request.taskType)
                : undefined;
        const response = await client.responses.create(
            {
                model: request.target.rawModelId.trim(),
                instructions,
                input: [
                    {
                        role: 'user',
                        content: await buildVisionTextResponsesContent(
                            request.images,
                            request.taskType,
                            request.prompt,
                            request.detail
                        )
                    }
                ],
                max_output_tokens: request.maxOutputTokens,
                ...(textFormat ? { text: { format: textFormat } } : {})
            } as never,
            request.signal ? { signal: request.signal } : undefined
        );
        const text = extractTextFromResponsesOutput(response);
        return {
            text,
            structured: parseVisionStructuredOutput(text, request),
            usage: (response as unknown as Record<string, unknown>).usage
        };
    }

    const response = await client.chat.completions.create(
        {
            model: request.target.rawModelId.trim(),
            messages: [
                { role: 'system', content: instructions },
                {
                    role: 'user',
                    content: await buildVisionTextChatContent(
                        request.images,
                        request.taskType,
                        request.prompt,
                        request.detail
                    )
                }
            ],
            max_tokens: request.maxOutputTokens,
            ...(request.responseFormat === 'json_schema' ? { response_format: { type: 'json_object' } } : {})
        } as never,
        request.signal ? { signal: request.signal } : undefined
    );
    const content = response.choices?.[0]?.message?.content;
    const text = typeof content === 'string' ? content.trim() : '';
    return {
        text,
        structured: parseVisionStructuredOutput(text, request),
        usage: response.usage
    };
}

export async function executeVisionTextProtocolStream(
    request: VisionTextProtocolRequest,
    options: TextProtocolExecutionOptions = {}
): Promise<AsyncIterable<VisionTextProtocolStreamEvent>> {
    assertVisionRequestValid(request);

    const protocol = resolveTextExecutionProtocol({
        protocol: request.target.protocol,
        provider: request.target.provider,
        apiCompatibility: request.apiCompatibility
    });
    const fetchImpl = options.fetch ?? fetch;

    if (protocol === 'gemini-generate-content') {
        const url = buildGeminiEndpointUrl(
            request.target.apiBaseUrl.trim() || undefined,
            request.target.rawModelId.trim(),
            'streamGenerateContent',
            'alt=sse'
        );
        const upstream = await fetchImpl(url, {
            method: 'POST',
            signal: request.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': request.target.apiKey.trim(),
                Accept: 'text/event-stream'
            },
            body: JSON.stringify(await buildGeminiVisionBody(request))
        });

        if (!upstream.ok) {
            const data = await readApiResponseBody(upstream);
            throw new ProtocolError({
                code: 'upstream_error',
                message: formatApiError(data, upstream.statusText || `HTTP ${upstream.status}`),
                status: upstream.status,
                retryable: upstream.status === 429 || upstream.status >= 500
            });
        }
        if (!upstream.body) {
            throw new ProtocolError({
                code: 'empty_upstream_response',
                message: 'Response body is null.',
                status: 502
            });
        }

        const reader = upstream.body.getReader();
        async function* iterateGemini(): AsyncGenerator<VisionTextProtocolStreamEvent> {
            const decoder = new TextDecoder();
            let buffer = '';
            let text = '';
            let usage: unknown;

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (request.signal?.aborted) {
                        reader.releaseLock();
                        return;
                    }

                    buffer += decoder.decode(value, { stream: true });
                    const blocks = buffer.split(/\r?\n\r?\n/u);
                    buffer = blocks.pop() || '';

                    for (const block of blocks) {
                        const data = parseGenericSseJsonBlock(block);
                        if (!data) continue;
                        if (hasApiErrorPayload(data)) {
                            throw new ProtocolError({
                                code: 'upstream_error',
                                message: formatApiError(data, 'Gemini vision streaming error.'),
                                status: 502
                            });
                        }
                        const delta = extractGeminiGenerateContentText(data, { normalize: false });
                        if (delta) {
                            text += delta;
                            yield { type: 'text_delta', delta };
                        }
                        if (data.usageMetadata !== undefined) {
                            usage = data.usageMetadata;
                            yield { type: 'usage', usage };
                        }
                    }
                }

                if (buffer.trim()) {
                    const data = parseGenericSseJsonBlock(buffer);
                    if (data) {
                        const delta = extractGeminiGenerateContentText(data, { normalize: false });
                        if (delta) {
                            text += delta;
                            yield { type: 'text_delta', delta };
                        }
                        if (data.usageMetadata !== undefined) {
                            usage = data.usageMetadata;
                            yield { type: 'usage', usage };
                        }
                    }
                }
            } finally {
                try {
                    reader.releaseLock();
                } catch {
                    // ignore already released lock
                }
            }

            yield {
                type: 'final',
                text,
                structured: parseVisionStructuredOutput(text, request),
                ...(usage !== undefined ? { usage } : {})
            };
        }

        return iterateGemini();
    }

    if (protocol === 'anthropic-messages') {
        const upstream = await fetchImpl(buildAnthropicMessagesUrl(request.target.apiBaseUrl.trim() || undefined), {
            method: 'POST',
            signal: request.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-api-key': request.target.apiKey.trim(),
                'anthropic-version': '2023-06-01'
            },
            body: JSON.stringify(await buildAnthropicVisionBody(request, true))
        });

        if (!upstream.ok) {
            const data = await readApiResponseBody(upstream);
            throw new ProtocolError({
                code: 'upstream_error',
                message: formatApiError(data, upstream.statusText || `HTTP ${upstream.status}`),
                status: upstream.status,
                retryable: upstream.status === 429 || upstream.status >= 500
            });
        }
        if (!upstream.body) {
            throw new ProtocolError({
                code: 'empty_upstream_response',
                message: 'Response body is null.',
                status: 502
            });
        }

        const reader = upstream.body.getReader();
        async function* iterateAnthropic(): AsyncGenerator<VisionTextProtocolStreamEvent> {
            const decoder = new TextDecoder();
            let buffer = '';
            let text = '';
            let usage: unknown;

            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (request.signal?.aborted) {
                        reader.releaseLock();
                        return;
                    }

                    buffer += decoder.decode(value, { stream: true });
                    const blocks = buffer.split('\n\n');
                    buffer = blocks.pop() || '';

                    for (const block of blocks) {
                        const parsed = parseAnthropicSseBlock(block);
                        if (!parsed?.data) continue;
                        if (parsed.eventType === 'error' || parsed.data.type === 'error') {
                            throw new ProtocolError({
                                code: 'upstream_error',
                                message: formatApiError(parsed.data.error ?? parsed.data, 'Vision streaming error.'),
                                status: 502
                            });
                        }
                        const delta = getAnthropicDeltaText(parsed.data);
                        if (delta) {
                            text += delta;
                            yield { type: 'text_delta', delta };
                        }
                        if (parsed.data.usage) {
                            usage = parsed.data.usage;
                            yield { type: 'usage', usage };
                        }
                    }
                }
            } finally {
                try {
                    reader.releaseLock();
                } catch {
                    // ignore already released lock
                }
            }

            yield {
                type: 'final',
                text,
                structured: parseVisionStructuredOutput(text, request),
                ...(usage !== undefined ? { usage } : {})
            };
        }

        return iterateAnthropic();
    }

    const client = createVisionOpenAIClient(request.target, options);
    const instructions = buildVisionInstructions(request);

    if (protocol === 'openai-responses') {
        const textFormat =
            request.responseFormat === 'json_schema'
                ? buildVisionTextResponsesTextFormat('json_schema', request.taskType)
                : undefined;
        const upstream = await client.responses.create(
            {
                model: request.target.rawModelId.trim(),
                instructions,
                input: [
                    {
                        role: 'user',
                        content: await buildVisionTextResponsesContent(
                            request.images,
                            request.taskType,
                            request.prompt,
                            request.detail
                        )
                    }
                ],
                max_output_tokens: request.maxOutputTokens,
                ...(textFormat ? { text: { format: textFormat } } : {}),
                stream: true
            } as never,
            request.signal ? { signal: request.signal } : undefined
        );

        async function* iterateResponses(): AsyncGenerator<VisionTextProtocolStreamEvent> {
            let text = '';
            let usage: unknown;

            for await (const event of upstream as unknown as AsyncIterable<Record<string, unknown>>) {
                if (request.signal?.aborted) return;
                if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
                    text += event.delta;
                    yield { type: 'text_delta', delta: event.delta };
                } else if (event.type === 'response.completed' && event.response) {
                    text = extractTextFromResponsesOutput(event.response);
                    const responseUsage = (event.response as Record<string, unknown>).usage;
                    if (responseUsage !== undefined) {
                        usage = responseUsage;
                        yield { type: 'usage', usage: responseUsage };
                    }
                }
            }

            yield {
                type: 'final',
                text,
                structured: parseVisionStructuredOutput(text, request),
                ...(usage !== undefined ? { usage } : {})
            };
        }

        return iterateResponses();
    }

    const upstream = await client.chat.completions.create(
        {
            model: request.target.rawModelId.trim(),
            messages: [
                { role: 'system', content: instructions },
                {
                    role: 'user',
                    content: await buildVisionTextChatContent(
                        request.images,
                        request.taskType,
                        request.prompt,
                        request.detail
                    )
                }
            ],
            max_tokens: request.maxOutputTokens,
            stream: true,
            ...(request.responseFormat === 'json_schema' ? { response_format: { type: 'json_object' } } : {})
        } as never,
        request.signal ? { signal: request.signal } : undefined
    );

    async function* iterateChat(): AsyncGenerator<VisionTextProtocolStreamEvent> {
        let text = '';

        for await (const chunk of upstream as unknown as AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>) {
            if (request.signal?.aborted) return;
            const delta = chunk.choices?.[0]?.delta?.content;
            if (typeof delta === 'string' && delta) {
                text += delta;
                yield { type: 'text_delta', delta };
            }
        }

        yield {
            type: 'final',
            text,
            structured: parseVisionStructuredOutput(text, request)
        };
    }

    return iterateChat();
}
