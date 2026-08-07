import { executeAccountImageRequest, parseAccountImageFormData } from '@/lib/server/account-images';
import type { AccountSessionContext } from '@/lib/server/account-session';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const openAIState = vi.hoisted(() => ({
    constructor: vi.fn(),
    generate: vi.fn(),
    edit: vi.fn()
}));

const accountSessionState = vi.hoisted(() => ({
    getCredential: vi.fn()
}));

vi.mock('openai', () => ({
    default: class MockOpenAI {
        images = { generate: openAIState.generate, edit: openAIState.edit };

        constructor(config: unknown) {
            openAIState.constructor(config);
        }
    }
}));

vi.mock('@/lib/server/account-session', () => ({
    getAccountDefaultTokenCredential: accountSessionState.getCredential
}));

const context = {
    integration: { record: { publicBaseUrl: 'https://new-api.example.test' } }
} as unknown as AccountSessionContext;

describe('account image relay', () => {
    beforeEach(() => {
        openAIState.constructor.mockReset();
        openAIState.generate.mockReset();
        openAIState.edit.mockReset();
        accountSessionState.getCredential.mockReset();
        accountSessionState.getCredential.mockResolvedValue({
            tokenId: 'token-1',
            apiKey: 'sk-account-secret',
            keyPrefix: 'account',
            fingerprint: 'fingerprint',
            integrationId: 'integration-1',
            integrationEpoch: 1
        });
    });

    it('uses the vault credential server-side and returns a normalized generation result', async () => {
        openAIState.generate.mockResolvedValue({
            data: [{ b64_json: Buffer.from('image-result').toString('base64') }],
            usage: { output_tokens: 12 }
        });
        const formData = new FormData();
        formData.set('mode', 'generate');
        formData.set('model', 'gpt-image-2');
        formData.set('prompt', 'draw a secure icon');
        formData.set('n', '1');
        formData.set('size', '1024x1024');
        formData.set('output_format', 'png');

        const result = await executeAccountImageRequest(context, formData);

        expect(openAIState.constructor).toHaveBeenCalledWith({
            apiKey: 'sk-account-secret',
            baseURL: 'https://new-api.example.test/v1',
            fetch: expect.any(Function),
            maxRetries: 0,
            timeout: 300_000
        });
        expect(openAIState.generate).toHaveBeenCalledWith(
            expect.objectContaining({ model: 'gpt-image-2', prompt: 'draw a secure icon', n: 1 })
        );
        expect(JSON.stringify(openAIState.generate.mock.calls[0]?.[0])).not.toContain('sk-account-secret');
        expect(result.images[0]).toMatchObject({ output_format: 'png' });
        expect(result.usage).toEqual({ output_tokens: 12 });
    });

    it('fails closed when a client attempts account-managed streaming', async () => {
        const formData = new FormData();
        formData.set('mode', 'generate');
        formData.set('model', 'gpt-image-2');
        formData.set('prompt', 'draw a secure icon');
        formData.set('stream', 'true');

        await expect(executeAccountImageRequest(context, formData)).rejects.toMatchObject({
            code: 'invalid_request',
            status: 400
        });
        expect(accountSessionState.getCredential).not.toHaveBeenCalled();
        expect(openAIState.generate).not.toHaveBeenCalled();
    });

    it('rejects empty edit inputs and non-PNG masks before calling the provider', async () => {
        const emptyEdit = new FormData();
        emptyEdit.set('mode', 'edit');
        emptyEdit.set('model', 'gpt-image-2');
        emptyEdit.set('prompt', 'edit this image');

        await expect(executeAccountImageRequest(context, emptyEdit)).rejects.toMatchObject({
            code: 'invalid_request',
            status: 400
        });

        const invalidMaskEdit = new FormData();
        invalidMaskEdit.set('mode', 'edit');
        invalidMaskEdit.set('model', 'gpt-image-2');
        invalidMaskEdit.set('prompt', 'edit this image');
        invalidMaskEdit.set('image_0', new File([Buffer.from('image')], 'source.png', { type: 'image/png' }));
        invalidMaskEdit.set('mask', new File([Buffer.from('mask')], 'mask.jpg', { type: 'image/jpeg' }));

        await expect(executeAccountImageRequest(context, invalidMaskEdit)).rejects.toMatchObject({
            code: 'invalid_request',
            status: 400
        });
        expect(openAIState.edit).not.toHaveBeenCalled();
    });

    it('bounds multipart bodies even when content-length is absent', async () => {
        const formData = new FormData();
        formData.set('mode', 'generate');
        formData.set('model', 'gpt-image-2');
        formData.set('prompt', 'a prompt larger than the test limit');
        const request = new Request('https://app.example.test/api/account/images', {
            method: 'POST',
            body: formData
        });

        await expect(parseAccountImageFormData(request, 16)).rejects.toMatchObject({
            code: 'invalid_request',
            status: 413
        });
    });

    it('drops unsafe upstream image URL schemes', async () => {
        openAIState.generate.mockResolvedValue({ data: [{ url: 'file:///tmp/private-image.png' }] });
        const formData = new FormData();
        formData.set('mode', 'generate');
        formData.set('model', 'gpt-image-2');
        formData.set('prompt', 'draw a secure icon');

        await expect(executeAccountImageRequest(context, formData)).rejects.toMatchObject({
            code: 'upstream_error',
            status: 502
        });
    });
});
