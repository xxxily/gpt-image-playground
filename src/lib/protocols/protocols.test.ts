import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const upstreamMock = vi.hoisted(() => ({
    safeServerFetch: vi.fn()
}));

vi.mock('@/lib/server/upstream-fetch', async () => {
    const actual = await vi.importActual<typeof import('@/lib/server/upstream-fetch')>('@/lib/server/upstream-fetch');
    return {
        ...actual,
        safeServerFetch: upstreamMock.safeServerFetch,
        createSafeServerFetch: () => upstreamMock.safeServerFetch
    };
});

import { POST as batchPlanPOST } from '@/app/api/batch-plan/route';
import { POST as imageToTextPOST } from '@/app/api/image-to-text/route';
import { POST as imagesPOST } from '@/app/api/images/route';
import { POST as promptPolishPOST } from '@/app/api/prompt-polish/route';
import {
    executeImageProtocol,
    executeImageProtocolStream,
    executeTextCompletionProtocol,
    executeVisionTextProtocol,
    executeVisionTextProtocolStream,
    ProtocolError,
    resolveImageExecutionProtocol,
    resolveTextExecutionProtocol
} from '@/lib/protocols';

function makeNextRequest(url: string, init: RequestInit): NextRequest {
    return new Request(url, init) as unknown as NextRequest;
}

describe('Unified isomorphic protocols: resolution & error contracts', () => {
    it('resolves image and text execution protocols consistently across provider & protocol inputs', () => {
        expect(resolveImageExecutionProtocol({ provider: 'google' })).toBe('gemini-generate-content');
        expect(resolveImageExecutionProtocol({ provider: 'google-gemini' })).toBe('gemini-generate-content');
        expect(resolveImageExecutionProtocol({ provider: 'volcengine-ark', protocol: 'ark-openai-compatible' })).toBe(
            'ark-images'
        );
        expect(resolveImageExecutionProtocol({ provider: 'sensenova' })).toBe('sensenova-images');
        expect(resolveImageExecutionProtocol({ provider: 'openai-compatible', protocol: 'openai-images' })).toBe(
            'openai-images'
        );

        expect(resolveTextExecutionProtocol({ protocol: 'anthropic-messages' })).toBe('anthropic-messages');
        expect(resolveTextExecutionProtocol({ provider: 'anthropic-compatible' })).toBe('anthropic-messages');
        expect(resolveTextExecutionProtocol({ provider: 'openai', apiCompatibility: 'responses' })).toBe(
            'openai-responses'
        );
        expect(resolveTextExecutionProtocol({ provider: 'openai', apiCompatibility: 'chat-completions' })).toBe(
            'openai-chat-completions'
        );
        expect(resolveTextExecutionProtocol({ provider: 'google-gemini' })).toBe('gemini-generate-content');
        expect(resolveTextExecutionProtocol({ protocol: 'gemini-generate-content' })).toBe('gemini-generate-content');
    });

    it('rejects unsupported image streaming and mask capabilities with structured ProtocolError codes', async () => {
        await expect(
            executeImageProtocolStream({
                target: {
                    protocol: 'gemini-generate-content',
                    provider: 'google',
                    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                    apiKey: 'test-gemini-key',
                    rawModelId: 'gemini-3.1-flash-image-preview',
                    modelLabel: 'Gemini Image'
                },
                mode: 'generate',
                prompt: 'draw a tree',
                n: 1
            })
        ).rejects.toMatchObject({
            name: 'ProtocolError',
            code: 'streaming_not_supported',
            status: 400,
            params: { model: 'Gemini Image' }
        });

        await expect(
            executeImageProtocol({
                target: {
                    protocol: 'gemini-generate-content',
                    provider: 'google',
                    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                    apiKey: 'test-gemini-key',
                    rawModelId: 'gemini-3.1-flash-image-preview',
                    modelLabel: 'Gemini Image',
                    supportsMask: false
                },
                mode: 'edit',
                prompt: 'replace sky',
                n: 1,
                editImages: [new File(['img'], 'img.png', { type: 'image/png' })],
                maskFile: new File(['mask'], 'mask.png', { type: 'image/png' })
            })
        ).rejects.toMatchObject({
            name: 'ProtocolError',
            code: 'mask_not_supported',
            status: 400,
            params: { model: 'Gemini Image' }
        });
    });
});

describe('Cross-mode contract matrix: Web Proxy × Web Direct share the same protocol adapters', () => {
    beforeEach(() => {
        upstreamMock.safeServerFetch.mockReset();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('executes gemini-generate-content identically in Direct mode and Web Proxy (/api/images)', async () => {
        const fakePngBase64 = Buffer.from('fake-gemini-png').toString('base64');
        const mockFetch = vi.fn(async (_url: string | URL, _init?: RequestInit) => {
            void _url;
            void _init;
            return new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [{ inlineData: { mimeType: 'image/png', data: fakePngBase64 } }]
                            }
                        }
                    ],
                    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20, totalTokenCount: 30 }
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });
        upstreamMock.safeServerFetch.mockImplementation(mockFetch);

        const directOutput = await executeImageProtocol(
            {
                target: {
                    protocol: 'gemini-generate-content',
                    provider: 'google-gemini',
                    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                    apiKey: 'test-gemini-key',
                    rawModelId: 'gemini-3.1-flash-image-preview'
                },
                mode: 'generate',
                prompt: 'a lantern at dusk',
                n: 1
            },
            { fetch: mockFetch as unknown as typeof fetch, dangerouslyAllowBrowser: true }
        );

        const form = new FormData();
        form.append('mode', 'generate');
        form.append('prompt', 'a lantern at dusk');
        form.append('model', 'gemini-3.1-flash-image-preview');
        form.append(
            'endpoint',
            JSON.stringify({
                id: 'gemini:default',
                provider: 'google-gemini',
                protocol: 'gemini-generate-content',
                apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                apiKey: 'test-gemini-key'
            })
        );
        const proxyResponse = await imagesPOST(
            makeNextRequest('http://localhost/api/images', { method: 'POST', body: form })
        );
        expect(proxyResponse.status).toBe(200);
        const proxyJson = (await proxyResponse.json()) as {
            images: Array<{ b64_json?: string; output_format: string }>;
            usage?: unknown;
        };

        expect(directOutput.images).toEqual([{ b64_json: fakePngBase64, output_format: 'png' }]);
        expect(proxyJson.images[0]).toMatchObject({ b64_json: fakePngBase64, output_format: 'png' });
        expect(proxyJson.usage).toEqual(directOutput.usage);
        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(mockFetch.mock.calls[0]?.[0]).toBe(mockFetch.mock.calls[1]?.[0]);
    });

    it('executes openai-images and ark-images through unified endpoint in Web Proxy (/api/images)', async () => {
        const openAIB64 = Buffer.from('fake-openai-png').toString('base64');
        upstreamMock.safeServerFetch.mockImplementation(async (url: string | URL) => {
            const urlStr = String(url);
            if (urlStr.includes('ark.cn-beijing.volces.com')) {
                return new Response(
                    JSON.stringify({
                        data: [{ url: 'https://cdn.example.com/seedream.jpg' }]
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            return new Response(
                JSON.stringify({
                    data: [{ b64_json: openAIB64 }]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });

        const openaiForm = new FormData();
        openaiForm.append('mode', 'generate');
        openaiForm.append('prompt', 'minimalist cube');
        openaiForm.append('model', 'gpt-image-2');
        openaiForm.append(
            'endpoint',
            JSON.stringify({
                id: 'openai:default',
                provider: 'openai',
                protocol: 'openai-images',
                apiBaseUrl: 'https://api.openai.com/v1',
                apiKey: 'test-openai-key'
            })
        );
        const openaiRes = await imagesPOST(
            makeNextRequest('http://localhost/api/images', { method: 'POST', body: openaiForm })
        );
        expect(openaiRes.status).toBe(200);
        await expect(openaiRes.json()).resolves.toMatchObject({
            images: [{ b64_json: openAIB64, output_format: 'png' }]
        });

        const arkForm = new FormData();
        arkForm.append('mode', 'generate');
        arkForm.append('prompt', 'red ceramic vase');
        arkForm.append('model', 'doubao-seedream-5-0-260128');
        arkForm.append(
            'endpoint',
            JSON.stringify({
                id: 'seedream:default',
                provider: 'volcengine-ark',
                protocol: 'ark-images',
                apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
                apiKey: 'test-ark-key'
            })
        );
        const arkRes = await imagesPOST(
            makeNextRequest('http://localhost/api/images', { method: 'POST', body: arkForm })
        );
        expect(arkRes.status).toBe(200);
        await expect(arkRes.json()).resolves.toMatchObject({
            images: [{ path: 'https://cdn.example.com/seedream.jpg', output_format: 'jpeg' }]
        });
    });

    it('executes openai-chat-completions and anthropic-messages identically across Direct, /api/prompt-polish, and /api/batch-plan', async () => {
        const mockFetch = vi.fn(async (url: string | URL) => {
            if (String(url).includes('/messages')) {
                return new Response(
                    JSON.stringify({
                        content: [{ type: 'text', text: 'Anthropic polished prompt' }]
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            return new Response(
                JSON.stringify({
                    choices: [{ message: { content: 'OpenAI polished prompt' } }]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });
        upstreamMock.safeServerFetch.mockImplementation(mockFetch);

        const directOpenAI = await executeTextCompletionProtocol(
            {
                target: {
                    protocol: 'openai-chat-completions',
                    provider: 'openai',
                    apiBaseUrl: 'https://api.openai.com/v1',
                    apiKey: 'test-openai-key',
                    rawModelId: 'gpt-5.4'
                },
                prompt: 'a cat',
                systemPrompt: 'Polish prompts.'
            },
            { fetch: mockFetch as unknown as typeof fetch, dangerouslyAllowBrowser: true }
        );
        expect(directOpenAI.text).toBe('OpenAI polished prompt');

        const proxyPolishRes = await promptPolishPOST(
            makeNextRequest('http://localhost/api/prompt-polish', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    prompt: 'a cat',
                    modelId: 'claude-sonnet-4-5',
                    endpoint: {
                        id: 'anthropic:default',
                        provider: 'anthropic',
                        protocol: 'anthropic-messages',
                        apiBaseUrl: 'https://api.anthropic.com/v1',
                        apiKey: 'test-anthropic-key'
                    }
                })
            })
        );
        expect(proxyPolishRes.status).toBe(200);
        await expect(proxyPolishRes.json()).resolves.toEqual({ polishedPrompt: 'Anthropic polished prompt' });

        const proxyBatchRes = await batchPlanPOST(
            makeNextRequest('http://localhost/api/batch-plan', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    prompt: 'plan 2 shots',
                    modelId: 'gpt-5.4',
                    endpoint: {
                        id: 'openai:default',
                        provider: 'openai',
                        protocol: 'openai-chat-completions',
                        apiBaseUrl: 'https://api.openai.com/v1',
                        apiKey: 'test-openai-key'
                    }
                })
            })
        );
        expect(proxyBatchRes.status).toBe(200);
        await expect(proxyBatchRes.json()).resolves.toEqual({ planText: 'OpenAI polished prompt' });
    });

    it('executes anthropic-messages vision-to-text non-streaming and streaming across Direct and Web Proxy (/api/image-to-text)', async () => {
        const ssePayload = [
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello "}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"world"}}\n\n',
            'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":4}}\n\n'
        ].join('');

        const mockFetch = vi.fn(async (_url: string | URL, init?: RequestInit) => {
            const parsedBody = JSON.parse(String(init?.body || '{}')) as { stream?: boolean };
            if (parsedBody.stream) {
                const stream = new ReadableStream<Uint8Array>({
                    start(controller) {
                        controller.enqueue(new TextEncoder().encode(ssePayload));
                        controller.close();
                    }
                });
                return new Response(stream, {
                    status: 200,
                    headers: { 'content-type': 'text/event-stream' }
                });
            }
            return new Response(
                JSON.stringify({
                    content: [{ type: 'text', text: 'A serene mountain lake' }],
                    usage: { input_tokens: 12, output_tokens: 6 }
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });
        upstreamMock.safeServerFetch.mockImplementation(mockFetch);

        const sampleFile = new File([new Uint8Array([1, 2, 3])], 'lake.png', { type: 'image/png' });

        // Direct non-streaming
        const directResult = await executeVisionTextProtocol(
            {
                target: {
                    protocol: 'anthropic-messages',
                    provider: 'anthropic',
                    apiBaseUrl: 'https://api.anthropic.com/v1',
                    apiKey: 'test-anthropic-key',
                    rawModelId: 'claude-sonnet-4-5'
                },
                prompt: 'describe image',
                systemPrompt: 'Describe clearly.',
                taskType: 'image_description',
                detail: 'auto',
                responseFormat: 'text',
                structuredOutputEnabled: false,
                maxOutputTokens: 256,
                apiCompatibility: 'chat-completions',
                images: [sampleFile]
            },
            { fetch: mockFetch as unknown as typeof fetch, dangerouslyAllowBrowser: true }
        );
        expect(directResult.text).toBe('A serene mountain lake');

        // Direct streaming
        const directStream = await executeVisionTextProtocolStream(
            {
                target: {
                    protocol: 'anthropic-messages',
                    provider: 'anthropic',
                    apiBaseUrl: 'https://api.anthropic.com/v1',
                    apiKey: 'test-anthropic-key',
                    rawModelId: 'claude-sonnet-4-5'
                },
                prompt: 'describe image',
                systemPrompt: 'Describe clearly.',
                taskType: 'image_description',
                detail: 'auto',
                responseFormat: 'text',
                structuredOutputEnabled: false,
                maxOutputTokens: 256,
                apiCompatibility: 'chat-completions',
                images: [sampleFile]
            },
            { fetch: mockFetch as unknown as typeof fetch, dangerouslyAllowBrowser: true }
        );
        const deltas: string[] = [];
        let finalText = '';
        for await (const event of directStream) {
            if (event.type === 'text_delta') deltas.push(event.delta);
            if (event.type === 'final') finalText = event.text;
        }
        expect(deltas).toEqual(['Hello ', 'world']);
        expect(finalText).toBe('Hello world');

        // Web Proxy non-streaming with unified endpoint JSON
        const proxyForm = new FormData();
        proxyForm.append('model', 'claude-sonnet-4-5');
        proxyForm.append('prompt', 'describe image');
        proxyForm.append('stream', 'false');
        proxyForm.append(
            'endpoint',
            JSON.stringify({
                id: 'anthropic:default',
                provider: 'anthropic',
                protocol: 'anthropic-messages',
                apiBaseUrl: 'https://api.anthropic.com/v1',
                apiKey: 'test-anthropic-key'
            })
        );
        proxyForm.append('image_0', sampleFile);
        const proxyRes = await imageToTextPOST(
            makeNextRequest('http://localhost/api/image-to-text', { method: 'POST', body: proxyForm })
        );
        expect(proxyRes.status).toBe(200);
        await expect(proxyRes.json()).resolves.toMatchObject({
            text: 'A serene mountain lake',
            provider: 'anthropic',
            providerInstanceId: 'anthropic:default',
            model: 'claude-sonnet-4-5'
        });

        // Web Proxy streaming with unified endpoint JSON
        const streamForm = new FormData();
        streamForm.append('model', 'claude-sonnet-4-5');
        streamForm.append('prompt', 'describe image');
        streamForm.append('stream', 'true');
        streamForm.append(
            'endpoint',
            JSON.stringify({
                id: 'anthropic:default',
                provider: 'anthropic',
                protocol: 'anthropic-messages',
                apiBaseUrl: 'https://api.anthropic.com/v1',
                apiKey: 'test-anthropic-key'
            })
        );
        streamForm.append('image_0', sampleFile);
        const streamRes = await imageToTextPOST(
            makeNextRequest('http://localhost/api/image-to-text', { method: 'POST', body: streamForm })
        );
        expect(streamRes.status).toBe(200);
        expect(streamRes.headers.get('content-type')).toContain('text/event-stream');
        const sseText = await streamRes.text();
        expect(sseText).toContain('event: text_delta');
        expect(sseText).toContain('"delta":"Hello "');
        expect(sseText).toContain('"text":"Hello world"');
        expect(sseText).toContain('event: done');
    });

    it('surfaces upstream HTTP status codes from ProtocolError in text completion', async () => {
        const mockFetch = vi.fn(async (_url: string | URL, _init?: RequestInit) => {
            void _url;
            void _init;
            return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
                status: 429,
                headers: { 'content-type': 'application/json' }
            });
        });

        await expect(
            executeTextCompletionProtocol(
                {
                    target: {
                        protocol: 'openai-chat-completions',
                        provider: 'openai',
                        apiBaseUrl: 'https://api.openai.com/v1',
                        apiKey: 'test-openai-key',
                        rawModelId: 'gpt-5.4'
                    },
                    prompt: 'hello',
                    systemPrompt: 'sys'
                },
                { fetch: mockFetch as unknown as typeof fetch }
            )
        ).rejects.toSatisfy((error: unknown) => {
            return error instanceof ProtocolError && error.status === 429 && error.retryable === true;
        });
    });

    it('enforces OpenAI gpt-image-2.6 quality/complexity/background rules and rejects svg/gif streaming with streaming_unsupported_format', async () => {
        const openAIB64 = Buffer.from('fake-26-png').toString('base64');
        const capturedBodies: Record<string, unknown>[] = [];
        const mockFetch = vi.fn(async (_url: string | URL, init?: RequestInit) => {
            capturedBodies.push(JSON.parse(String(init?.body ?? '{}')));
            return new Response(JSON.stringify({ data: [{ b64_json: openAIB64 }] }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            });
        });
        upstreamMock.safeServerFetch.mockImplementation(mockFetch);

        // 1. Direct mode: quality=xhigh, complexity=high, background=transparent + outputFormat=png succeeds
        await executeImageProtocol(
            {
                target: {
                    protocol: 'openai-images',
                    provider: 'openai',
                    apiBaseUrl: 'https://api.openai.com/v1',
                    apiKey: 'test-openai-key',
                    rawModelId: 'gpt-image-2.6-sunburst'
                },
                mode: 'generate',
                prompt: 'isometric glass cube',
                n: 1,
                quality: 'xhigh',
                complexity: 'high',
                outputFormat: 'png',
                background: 'transparent'
            },
            { fetch: mockFetch as unknown as typeof fetch, dangerouslyAllowBrowser: true }
        );
        expect(capturedBodies[0]).toMatchObject({
            model: 'gpt-image-2.6-sunburst',
            quality: 'xhigh',
            complexity: 'high',
            output_format: 'png',
            background: 'transparent'
        });

        // 2. Transparent + jpeg rejected with incompatible_transparent_format
        await expect(
            executeImageProtocol(
                {
                    target: {
                        protocol: 'openai-images',
                        provider: 'openai',
                        apiBaseUrl: 'https://api.openai.com/v1',
                        apiKey: 'test-openai-key',
                        rawModelId: 'gpt-image-2.6-sunburst'
                    },
                    mode: 'generate',
                    prompt: 'sticker',
                    n: 1,
                    outputFormat: 'jpeg',
                    background: 'transparent'
                },
                { fetch: mockFetch as unknown as typeof fetch }
            )
        ).rejects.toMatchObject({
            code: 'incompatible_transparent_format',
            status: 400
        });

        // 3. Streaming with svg or gif rejected with streaming_unsupported_format (Direct & Web Proxy)
        for (const format of ['svg', 'gif'] as const) {
            await expect(
                executeImageProtocolStream(
                    {
                        target: {
                            protocol: 'openai-images',
                            provider: 'openai',
                            apiBaseUrl: 'https://api.openai.com/v1',
                            apiKey: 'test-openai-key',
                            rawModelId: 'gpt-image-2.6-sunburst'
                        },
                        mode: 'generate',
                        prompt: 'vector icon',
                        n: 1,
                        outputFormat: format
                    },
                    { fetch: mockFetch as unknown as typeof fetch }
                )
            ).rejects.toMatchObject({
                code: 'streaming_unsupported_format',
                status: 400
            });

            const proxyForm = new FormData();
            proxyForm.append('mode', 'generate');
            proxyForm.append('prompt', 'vector icon');
            proxyForm.append('model', 'gpt-image-2.6-sunburst');
            proxyForm.append('stream', 'true');
            proxyForm.append('output_format', format);
            proxyForm.append(
                'endpoint',
                JSON.stringify({
                    id: 'openai:default',
                    provider: 'openai',
                    protocol: 'openai-images',
                    apiBaseUrl: 'https://api.openai.com/v1',
                    apiKey: 'test-openai-key'
                })
            );
            const res = await imagesPOST(
                makeNextRequest('http://localhost/api/images', { method: 'POST', body: proxyForm })
            );
            expect(res.status).toBe(400);
            await expect(res.json()).resolves.toMatchObject({
                code: 'streaming_unsupported_format'
            });
        }
    });

    it('executes native gemini-generate-content across prompt-polish, batch-plan, and vision-text (sync + SSE)', async () => {
        const mockFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
            const urlStr = String(url);
            const headers = new Headers(init?.headers);
            expect(headers.get('x-goog-api-key')).toBe('test-gemini-key');

            if (urlStr.includes(':streamGenerateContent?alt=sse')) {
                const sse = [
                    `data: ${JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'Neon ' }] } }]
                    })}\n\n`,
                    `data: ${JSON.stringify({
                        candidates: [{ content: { parts: [{ text: 'skyline' }] } }],
                        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4 }
                    })}\n\n`
                ].join('');
                return new Response(sse, {
                    status: 200,
                    headers: { 'content-type': 'text/event-stream' }
                });
            }

            const body = JSON.parse(String(init?.body ?? '{}'));
            if (body.generationConfig?.responseMimeType === 'application/json') {
                return new Response(
                    JSON.stringify({
                        candidates: [{ content: { parts: [{ text: '{"tasks":[]}' }] } }]
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }

            return new Response(
                JSON.stringify({
                    candidates: [{ content: { parts: [{ text: 'A cinematic neon cityscape at twilight' }] } }],
                    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8 }
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });
        upstreamMock.safeServerFetch.mockImplementation(mockFetch);

        // Prompt polish via /api/prompt-polish with Gemini native endpoint
        const polishRes = await promptPolishPOST(
            makeNextRequest('http://localhost/api/prompt-polish', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    prompt: 'neon city',
                    modelId: 'gemini-4-neon',
                    thinkingEnabled: true,
                    thinkingEffort: 'high',
                    endpoint: {
                        id: 'google:default',
                        provider: 'google-gemini',
                        protocol: 'gemini-generate-content',
                        apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                        apiKey: 'test-gemini-key'
                    }
                })
            })
        );
        expect(polishRes.status).toBe(200);
        await expect(polishRes.json()).resolves.toEqual({
            polishedPrompt: 'A cinematic neon cityscape at twilight'
        });
        expect(mockFetch.mock.calls[0]?.[0]).toBe(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent'
        );
        const polishBody = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body ?? '{}'));
        expect(polishBody.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'high' });

        // Batch plan via /api/batch-plan sets responseMimeType=application/json
        const batchRes = await batchPlanPOST(
            makeNextRequest('http://localhost/api/batch-plan', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    prompt: 'plan 3 shots',
                    modelId: 'gemini-4-neon',
                    endpoint: {
                        id: 'google:default',
                        provider: 'google-gemini',
                        protocol: 'gemini-generate-content',
                        apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                        apiKey: 'test-gemini-key'
                    }
                })
            })
        );
        expect(batchRes.status).toBe(200);
        await expect(batchRes.json()).resolves.toEqual({ planText: '{"tasks":[]}' });
        const batchBody = JSON.parse(String(mockFetch.mock.calls[1]?.[1]?.body ?? '{}'));
        expect(batchBody.generationConfig.responseMimeType).toBe('application/json');

        // Vision-to-text non-streaming & SSE streaming via /api/image-to-text
        const sampleFile = new File([new Uint8Array([1, 2, 3])], 'city.png', { type: 'image/png' });
        const visionForm = new FormData();
        visionForm.append('model', 'gemini-4-neon');
        visionForm.append('prompt', 'describe image');
        visionForm.append('stream', 'false');
        visionForm.append(
            'endpoint',
            JSON.stringify({
                id: 'google:default',
                provider: 'google-gemini',
                protocol: 'gemini-generate-content',
                apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                apiKey: 'test-gemini-key'
            })
        );
        visionForm.append('image_0', sampleFile);
        const visionRes = await imageToTextPOST(
            makeNextRequest('http://localhost/api/image-to-text', { method: 'POST', body: visionForm })
        );
        expect(visionRes.status).toBe(200);
        await expect(visionRes.json()).resolves.toMatchObject({
            text: 'A cinematic neon cityscape at twilight',
            model: 'gemini-4-neon'
        });

        const visionStreamForm = new FormData();
        visionStreamForm.append('model', 'gemini-4-neon');
        visionStreamForm.append('prompt', 'describe image');
        visionStreamForm.append('stream', 'true');
        visionStreamForm.append(
            'endpoint',
            JSON.stringify({
                id: 'google:default',
                provider: 'google-gemini',
                protocol: 'gemini-generate-content',
                apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                apiKey: 'test-gemini-key'
            })
        );
        visionStreamForm.append('image_0', sampleFile);
        const visionStreamRes = await imageToTextPOST(
            makeNextRequest('http://localhost/api/image-to-text', { method: 'POST', body: visionStreamForm })
        );
        expect(visionStreamRes.status).toBe(200);
        expect(visionStreamRes.headers.get('content-type')).toContain('text/event-stream');
        const ssePayload = await visionStreamRes.text();
        expect(ssePayload).toContain('"apiCompatibility":"gemini-generate-content"');
        expect(ssePayload).toContain('"delta":"Neon "');
        expect(ssePayload).toContain('"text":"Neon skyline"');
        expect(ssePayload).toContain('event: done');
    });
});
