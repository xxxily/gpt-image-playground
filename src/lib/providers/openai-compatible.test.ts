import { beforeEach, describe, expect, it, vi } from 'vitest';

const openAIState = vi.hoisted(() => ({
    constructedOptions: [] as Record<string, unknown>[],
    edit: vi.fn(),
    generate: vi.fn(),
    post: vi.fn()
}));

vi.mock('openai', () => ({
    default: class MockOpenAI {
        images = {
            edit: openAIState.edit,
            generate: openAIState.generate
        };

        constructor(options: Record<string, unknown>) {
            openAIState.constructedOptions.push(options);
        }

        post = openAIState.post;
    }
}));

import {
    editOpenAICompatibleImage,
    generateOpenAICompatibleImage,
    type OpenAICompatibleProviderDefaults
} from './openai-compatible';

describe('OpenAI-compatible image providers', () => {
    beforeEach(() => {
        openAIState.constructedOptions.length = 0;
        openAIState.edit.mockReset();
        openAIState.generate.mockReset();
        openAIState.post.mockReset();
    });

    it('routes JSON generations edits through the unified generations endpoint with base64 image input', async () => {
        openAIState.post.mockResolvedValue({ data: [{ url: 'https://cdn.example.com/seedream.jpg' }] });

        const defaults: OpenAICompatibleProviderDefaults = {
            providerLabel: 'Seedream',
            defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
            missingApiKeyMessage: 'missing seedream key',
            defaultEditParams: { response_format: 'url', size: '2K', watermark: false },
            editRequestMode: 'generations-json',
            defaultOutputFormat: 'jpeg',
            maxImages: 15
        };
        const imageFile = new File(['hello'], 'reference.txt', { type: 'text/plain' });

        const result = await editOpenAICompatibleImage(
            {
                model: 'doubao-seedream-5.0-lite',
                prompt: 'make it cinematic',
                imageFiles: [imageFile],
                n: 1,
                size: '2K',
                providerOptions: { watermark: true }
            },
            { apiKey: 'seedream-key' },
            defaults
        );

        expect(openAIState.edit).not.toHaveBeenCalled();
        expect(openAIState.post).toHaveBeenCalledWith('/images/generations', {
            body: expect.objectContaining({
                image: 'data:text/plain;base64,aGVsbG8=',
                model: 'doubao-seedream-5.0-lite',
                prompt: 'make it cinematic',
                response_format: 'url',
                size: '2K',
                watermark: true
            })
        });
        expect(result.images).toEqual([{ path: 'https://cdn.example.com/seedream.jpg', output_format: 'jpeg' }]);
    });

    it('keeps default edit mode on the multipart edits endpoint', async () => {
        openAIState.edit.mockResolvedValue({ data: [{ b64_json: 'image-data' }] });

        const defaults: OpenAICompatibleProviderDefaults = {
            providerLabel: 'Compatible Provider',
            defaultBaseUrl: 'https://compatible.example.com/v1',
            missingApiKeyMessage: 'missing key',
            defaultEditParams: { size: '1024x1024' },
            defaultOutputFormat: 'png'
        };
        const imageFile = new File(['hello'], 'reference.txt', { type: 'text/plain' });

        const result = await editOpenAICompatibleImage(
            {
                model: 'compatible-edit-model',
                prompt: 'edit it',
                imageFiles: [imageFile],
                n: 1,
                size: 'auto'
            },
            { apiKey: 'compatible-key' },
            defaults
        );

        expect(openAIState.post).not.toHaveBeenCalled();
        expect(openAIState.edit).toHaveBeenCalledWith(expect.objectContaining({
            image: [imageFile],
            model: 'compatible-edit-model',
            prompt: 'edit it',
            size: '1024x1024'
        }));
        expect(result.images).toEqual([{ b64_json: 'image-data', output_format: 'png' }]);
    });

    it('strips sequential_image_generation* on Seedream 5.5 and forces output_format=png for transparent background', async () => {
        openAIState.generate.mockResolvedValue({ data: [{ url: 'https://cdn.example.com/s55.png' }] });
        openAIState.post.mockResolvedValue({ data: [{ url: 'https://cdn.example.com/s55-edit.png' }] });

        const defaults: OpenAICompatibleProviderDefaults = {
            providerLabel: 'Seedream',
            defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
            missingApiKeyMessage: 'missing seedream key',
            defaultGenerateParams: { response_format: 'url', size: '2K', watermark: false },
            defaultEditParams: { response_format: 'url', size: '2K', watermark: false },
            editRequestMode: 'generations-json',
            defaultOutputFormat: 'jpeg',
            maxImages: 10
        };

        const genResult = await generateOpenAICompatibleImage(
            {
                model: 'doubao-seedream-5-5-261028',
                prompt: 'transparent sticker',
                n: 1,
                size: '2K',
                background: 'transparent',
                providerOptions: {
                    output_format: 'jpeg',
                    sequential_image_generation: 'auto',
                    sequential_image_generation_options: { max_images: 4 }
                }
            },
            { apiKey: 'test-seedream-key' },
            defaults
        );

        const sentGenBody = openAIState.generate.mock.calls[0]?.[0] as Record<string, unknown>;
        expect(sentGenBody.background).toBe('transparent');
        expect(sentGenBody.output_format).toBe('png');
        expect(sentGenBody).not.toHaveProperty('sequential_image_generation');
        expect(sentGenBody).not.toHaveProperty('sequential_image_generation_options');
        expect(genResult.images).toEqual([{ path: 'https://cdn.example.com/s55.png', output_format: 'png' }]);

        const editResult = await editOpenAICompatibleImage(
            {
                model: 'doubao-seedream-5-5',
                prompt: 'remove background',
                imageFiles: [new File(['img'], 'a.png', { type: 'image/png' })],
                n: 1,
                size: '2K',
                background: 'transparent',
                providerOptions: {
                    sequential_image_generation: 'disabled',
                    sequential_image_generation_options: { max_images: 2 }
                }
            },
            { apiKey: 'test-seedream-key' },
            defaults
        );
        const sentEditBody = (openAIState.post.mock.calls[0]?.[1] as { body: Record<string, unknown> }).body;
        expect(sentEditBody.background).toBe('transparent');
        expect(sentEditBody.output_format).toBe('png');
        expect(sentEditBody).not.toHaveProperty('sequential_image_generation');
        expect(sentEditBody).not.toHaveProperty('sequential_image_generation_options');
        expect(editResult.images).toEqual([{ path: 'https://cdn.example.com/s55-edit.png', output_format: 'png' }]);
    });

    it('preserves sequential_image_generation on Seedream 5.0 Lite', async () => {
        openAIState.generate.mockResolvedValue({ data: [{ url: 'https://cdn.example.com/s50l.jpg' }] });

        const defaults: OpenAICompatibleProviderDefaults = {
            providerLabel: 'Seedream',
            defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
            missingApiKeyMessage: 'missing seedream key',
            defaultGenerateParams: { response_format: 'url', size: '2K', watermark: false },
            editRequestMode: 'generations-json',
            defaultOutputFormat: 'jpeg',
            maxImages: 15
        };

        await generateOpenAICompatibleImage(
            {
                model: 'doubao-seedream-5.0-lite',
                prompt: 'storyboard sequence',
                n: 1,
                size: '2K',
                providerOptions: {
                    sequential_image_generation: 'auto',
                    sequential_image_generation_options: { max_images: 4 }
                }
            },
            { apiKey: 'test-seedream-key' },
            defaults
        );

        const sentBody = openAIState.generate.mock.calls[0]?.[0] as Record<string, unknown>;
        expect(sentBody.sequential_image_generation).toBe('auto');
        expect(sentBody.sequential_image_generation_options).toEqual({ max_images: 4 });
    });
});
