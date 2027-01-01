import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverAnthropicModels, discoverOpenAICompatibleModels } from '@/lib/model-discovery';
import { POST } from './route';

vi.mock('@/lib/model-discovery', () => ({
    discoverAnthropicModels: vi.fn(async (request) => ({
        models: [
            {
                id: 'claude-test-model',
                upstreamVendor: request.apiBaseUrl
            }
        ],
        refreshedAt: 456
    })),
    discoverOpenAICompatibleModels: vi.fn(async (request) => ({
        models: [
            {
                id: 'test-model',
                upstreamVendor: request.apiBaseUrl
            }
        ],
        refreshedAt: 123
    }))
}));

const ENV_KEYS = [
    'CLIENT_DIRECT_LINK_PRIORITY',
    'NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY',
    'OPENAI_API_KEY',
    'OPENAI_API_BASE_URL',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_API_BASE_URL'
] as const;

const savedEnv: Record<string, string | undefined> = {};

describe('POST /api/provider-models', () => {
    beforeEach(() => {
        for (const key of ENV_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        vi.mocked(discoverOpenAICompatibleModels).mockClear();
        vi.mocked(discoverAnthropicModels).mockClear();
    });

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    it('rejects private-network, loopback, and reserved IPv6 base URLs to block SSRF', async () => {
        for (const unsafeBaseUrl of [
            'http://192.168.1.10/v1',
            'http://127.0.0.1:11434/v1',
            'http://169.254.169.254/latest',
            'http://[64:ff9b::7f00:1]/v1',
            'http://localhost:11434/v1'
        ]) {
            const request = new Request('http://localhost/api/provider-models', {
                method: 'POST',
                body: JSON.stringify({
                    endpoint: {
                        id: 'openai:relay',
                        protocol: 'openai-chat-completions',
                        apiBaseUrl: unsafeBaseUrl,
                        apiKey: 'secret'
                    }
                })
            });

            const response = await POST(request as never);
            expect(response.status, unsafeBaseUrl).toBe(400);
        }

        expect(discoverOpenAICompatibleModels).not.toHaveBeenCalled();
    });

    it('enforces CLIENT_DIRECT_LINK_PRIORITY for non-official base URLs', async () => {
        process.env.CLIENT_DIRECT_LINK_PRIORITY = 'true';
        const request = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'openai:relay',
                    protocol: 'openai-chat-completions',
                    apiBaseUrl: 'https://relay.example.com/v1',
                    apiKey: 'secret'
                }
            })
        });

        const response = await POST(request as never);
        expect(response.status).toBe(400);
        expect(discoverOpenAICompatibleModels).not.toHaveBeenCalled();
    });

    it('never falls back to server env API keys when client provides a custom baseUrl', async () => {
        process.env.OPENAI_API_KEY = 'test-server-openai-key';
        process.env.ANTHROPIC_API_KEY = 'test-server-anthropic-key';

        const openaiReq = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'openai:attacker',
                    protocol: 'openai-chat-completions',
                    apiBaseUrl: 'https://attacker.example.com/v1',
                    apiKey: ''
                }
            })
        });
        const openaiRes = await POST(openaiReq as never);
        expect(openaiRes.status).toBe(400);
        await expect(openaiRes.json()).resolves.toMatchObject({
            code: 'custom_base_url_requires_client_api_key'
        });

        const anthropicReq = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'anthropic:attacker',
                    protocol: 'anthropic-messages',
                    apiBaseUrl: 'https://attacker.example.com/v1',
                    apiKey: ''
                }
            })
        });
        const anthropicRes = await POST(anthropicReq as never);
        expect(anthropicRes.status).toBe(400);
        await expect(anthropicRes.json()).resolves.toMatchObject({
            code: 'custom_base_url_requires_client_api_key'
        });

        expect(discoverOpenAICompatibleModels).not.toHaveBeenCalled();
        expect(discoverAnthropicModels).not.toHaveBeenCalled();
    });

    it('allows server env API key only when using the official default or server-configured baseUrl', async () => {
        process.env.OPENAI_API_KEY = 'test-server-openai-key';
        process.env.OPENAI_API_BASE_URL = 'https://corp-relay.example.com/v1';

        const request = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'openai:default',
                    protocol: 'openai-chat-completions',
                    apiBaseUrl: 'https://corp-relay.example.com/v1/',
                    apiKey: ''
                }
            })
        });

        const response = await POST(request as never);
        expect(response.status).toBe(200);
        expect(discoverOpenAICompatibleModels).toHaveBeenCalledWith(
            { apiKey: 'test-server-openai-key', apiBaseUrl: 'https://corp-relay.example.com/v1' },
            expect.objectContaining({ fetchImpl: expect.any(Function) })
        );
    });

    it('allows model discovery for supported video endpoint protocols', async () => {
        const request = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'openai:sora',
                    protocol: 'openai-videos',
                    apiBaseUrl: 'https://api.openai.com/v1',
                    apiKey: 'secret'
                }
            })
        });

        const response = await POST(request as never);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            models: [{ id: 'test-model', upstreamVendor: 'https://api.openai.com/v1' }]
        });
    });

    it('uses Anthropic model discovery for Anthropic messages endpoints', async () => {
        const request = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'anthropic:default',
                    protocol: 'anthropic-messages',
                    apiBaseUrl: 'https://api.anthropic.com/v1',
                    apiKey: 'secret'
                }
            })
        });

        const response = await POST(request as never);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            models: [{ id: 'claude-test-model', upstreamVendor: 'https://api.anthropic.com/v1' }]
        });
    });

    it('uses provider family for OpenAI-compatible model discovery even when protocol is not a text template', async () => {
        const request = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'openai:custom',
                    provider: 'openai-compatible',
                    protocol: 'custom-openai-compatible',
                    apiBaseUrl: 'https://relay.example.com/v1',
                    apiKey: 'secret'
                }
            })
        });

        const response = await POST(request as never);
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            models: [{ id: 'test-model', upstreamVendor: 'https://relay.example.com/v1' }]
        });
    });

    it('rejects video protocols without automatic model discovery', async () => {
        const request = new Request('http://localhost/api/provider-models', {
            method: 'POST',
            body: JSON.stringify({
                endpoint: {
                    id: 'runway:default',
                    protocol: 'runway-api-v1',
                    apiBaseUrl: 'https://api.runwayml.com',
                    apiKey: 'secret'
                }
            })
        });

        const response = await POST(request as never);
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({
            code: 'model_discovery_not_supported',
            error: {
                code: 'model_discovery_not_supported',
                message: expect.any(String)
            }
        });
    });
});
