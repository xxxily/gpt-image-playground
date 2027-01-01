import { describe, expect, it, vi } from 'vitest';
import {
    buildGeminiEndpointUrl,
    buildGeminiGenerateContentUrl,
    editGeminiImage,
    generateGeminiImage,
    sanitizeGeminiModelId
} from './google-gemini';

describe('google-gemini model path validation and encoding (M6)', () => {
    it('accepts valid Gemini model IDs and builds encoded generateContent / streamGenerateContent URLs', () => {
        expect(sanitizeGeminiModelId('gemini-nano-banana-3')).toBe('gemini-nano-banana-3');
        expect(sanitizeGeminiModelId('gemini-3.1-flash-image-preview')).toBe('gemini-3.1-flash-image-preview');
        expect(
            buildGeminiGenerateContentUrl(
                'https://generativelanguage.googleapis.com/v1beta/',
                'gemini-nano-banana-3'
            )
        ).toBe(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent'
        );
        expect(
            buildGeminiEndpointUrl(
                'https://generativelanguage.googleapis.com/v1beta',
                'gemini-4-neon',
                'streamGenerateContent',
                'alt=sse'
            )
        ).toBe(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse'
        );
    });

    it('rejects path traversal, slashes, query/fragment injection, action colons, and whitespace', async () => {
        expect(() => sanitizeGeminiModelId('')).toThrow(/Invalid Gemini model identifier/u);
        expect(() => sanitizeGeminiModelId('   ')).toThrow(/Invalid Gemini model identifier/u);

        const maliciousModels = [
            '../other/endpoint',
            'gemini-2.5/../../secret',
            'gemini-2.5\\evil',
            'gemini-2.5?key=override',
            'gemini-2.5#fragment',
            'gemini-2.5:batchEmbedContents',
            'gemini 2.5',
            '..',
            '   '
        ];

        const mockFetch = vi.fn();

        for (const badModel of maliciousModels) {
            expect(() => sanitizeGeminiModelId(badModel), badModel).toThrow(/Invalid Gemini model identifier/u);
            await expect(
                generateGeminiImage(
                    {
                        model: badModel as never,
                        prompt: 'draw a tree',
                        n: 1
                    },
                    {
                        apiKey: 'test-gemini-key',
                        fetch: mockFetch as unknown as typeof fetch
                    }
                )
            ).rejects.toThrow(/Invalid Gemini model identifier/u);
        }

        expect(mockFetch).not.toHaveBeenCalled();
    });
});

describe('google-gemini Nano Banana 3 protocol conformance', () => {
    it('emits generationConfig.imageConfig (never responseFormat.image), thinkingConfig, googleSearch, and strips forbidden params', async () => {
        const mockFetch = vi.fn().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } }]
                            }
                        }
                    ]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        );

        const result = await generateGeminiImage(
            {
                model: 'gemini-nano-banana-3',
                prompt: 'draw an 8K architectural glass dome',
                n: 1,
                size: '8192x8192',
                background: 'transparent',
                providerOptions: {
                    thinkingLevel: 'high',
                    googleSearch: true,
                    task: 'UPSCALE',
                    generationConfig: {
                        temperature: 0.9,
                        topP: 0.95,
                        topK: 40,
                        maxOutputTokens: 2048,
                        seed: 12345,
                        logprobs: 5,
                        responseLogprobs: true,
                        responseFormat: { image: { aspectRatio: '1:1' } }
                    }
                }
            },
            {
                apiKey: 'test-gemini-key',
                fetch: mockFetch as unknown as typeof fetch
            }
        );

        expect(mockFetch).toHaveBeenCalledTimes(1);
        expect(mockFetch.mock.calls[0]?.[0]).toBe(
            'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent'
        );
        const body = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body ?? '{}'));
        expect(body.generationConfig.responseFormat).toBeUndefined();
        expect(body.generationConfig.imageConfig).toEqual({
            aspectRatio: '1:1',
            imageSize: '8K',
            background: 'transparent',
            task: 'UPSCALE'
        });
        expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'high' });
        expect(body.tools).toEqual([{ googleSearch: {} }]);

        // Forbidden params must all be stripped
        for (const forbidden of ['temperature', 'topP', 'topK', 'maxOutputTokens', 'seed', 'logprobs', 'responseLogprobs']) {
            expect(body.generationConfig[forbidden]).toBeUndefined();
        }
        expect(result.images).toHaveLength(1);
    });

    it('supports mask editing on gemini-nano-banana-3 with image_metadata reference_type and rejects mask on Nano Banana 2', async () => {
        const mockFetch = vi.fn().mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [{ inlineData: { mimeType: 'image/svg+xml', data: 'PHN2Zz48L3N2Zz4=' } }]
                            }
                        }
                    ]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        );

        const baseFile = new File(['base'], 'base.png', { type: 'image/png' });
        const refFile = new File(['ref'], 'ref.png', { type: 'image/png' });
        const maskFile = new File(['mask'], 'mask.png', { type: 'image/png' });

        const result = await editGeminiImage(
            {
                model: 'gemini-nano-banana-3',
                prompt: 'replace the masked object',
                imageFiles: [baseFile, refFile],
                maskFile,
                n: 1,
                size: '2048x2048'
            },
            {
                apiKey: 'test-gemini-key',
                fetch: mockFetch as unknown as typeof fetch
            }
        );

        const body = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body ?? '{}'));
        const parts = body.contents[0].parts;
        expect(parts).toHaveLength(4);
        expect(parts[1].image_metadata).toEqual({ reference_type: 'REFERENCE_TYPE_RAW' });
        expect(parts[2].image_metadata).toEqual({ reference_type: 'REFERENCE_TYPE_SUBJECT' });
        expect(parts[3].image_metadata).toEqual({ reference_type: 'REFERENCE_TYPE_MASK' });
        expect(result.images[0]).toEqual({
            b64_json: 'PHN2Zz48L3N2Zz4=',
            output_format: 'svg'
        });

        await expect(
            editGeminiImage(
                {
                    model: 'gemini-3.1-flash-image-preview',
                    prompt: 'mask edit on unsupported model',
                    imageFiles: [baseFile],
                    maskFile,
                    n: 1
                },
                {
                    apiKey: 'test-gemini-key',
                    fetch: mockFetch as unknown as typeof fetch
                }
            )
        ).rejects.toMatchObject({ code: 'mask_not_supported', status: 400 });
    });

    it('maps legacy pixel sizes into generationConfig.imageConfig without emitting responseFormat', async () => {
        const mockFetch = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    candidates: [
                        {
                            content: {
                                parts: [{ inlineData: { mimeType: 'image/png', data: 'iVBORw0KGgo=' } }]
                            }
                        }
                    ]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        );

        await generateGeminiImage(
            {
                model: 'gemini-3.1-flash-image-preview',
                prompt: 'draw with legacy size',
                n: 1,
                size: '1536x1024'
            },
            {
                apiKey: 'test-gemini-key',
                fetch: mockFetch as unknown as typeof fetch
            }
        );

        const body = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body ?? '{}'));
        expect(body.generationConfig?.responseFormat).toBeUndefined();
        expect(body.generationConfig?.imageConfig).toEqual({
            aspectRatio: '3:2',
            imageSize: '1K'
        });
    });
});
