import fs from 'node:fs';
import path from 'node:path';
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

const ENV_KEYS = [
    'CLIENT_DIRECT_LINK_PRIORITY',
    'NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY',
    'NEXT_PUBLIC_IMAGE_STORAGE_MODE',
    'OPENAI_API_KEY',
    'OPENAI_API_BASE_URL',
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_API_BASE_URL',
    'GEMINI_API_KEY',
    'GEMINI_API_BASE_URL',
    'SENSENOVA_API_KEY',
    'SENSENOVA_API_BASE_URL',
    'SEEDREAM_API_KEY',
    'SEEDREAM_API_BASE_URL',
    'VISION_TEXT_API_KEY',
    'VISION_TEXT_API_BASE_URL'
] as const;

const savedEnv: Record<string, string | undefined> = {};

function makeNextRequest(url: string, init: RequestInit): NextRequest {
    return new Request(url, init) as unknown as NextRequest;
}

describe('Phase 0 Security: C2/D4 Web fs sunset & C4 SSRF/Env-Key isolation across proxy routes', () => {
    beforeEach(() => {
        for (const key of ENV_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        upstreamMock.safeServerFetch.mockReset();
        upstreamMock.safeServerFetch.mockImplementation(() => {
            throw new Error('safeServerFetch must not be called for blocked requests');
        });
    });

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    describe('C2 / D4 & D3: Web server filesystem storage & legacy APP_PASSWORD removal', () => {
        it('has removed legacy local filesystem routes, api-password, auth-status, and dead code files', () => {
            const root = process.cwd();
            expect(fs.existsSync(path.join(root, 'src/app/api/history-assets/route.ts'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/app/api/image/[filename]/route.ts'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/app/api/image-delete/route.ts'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/lib/api-password.ts'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/app/api/auth-status/route.ts'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/lib/i18n/legacy-text.ts'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/components/generation-form.tsx'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'scripts/deploy.sh'))).toBe(false);
            expect(fs.existsSync(path.join(root, 'src/lib/video-providers/placeholder-adapters.ts'))).toBe(false);
        });

        it('rejects x_config_storage_mode=fs and x-storage-mode: fs in POST /api/images', async () => {
            const form1 = new FormData();
            form1.append('mode', 'generate');
            form1.append('prompt', 'a cat');
            form1.append('x_config_storage_mode', 'fs');
            const res1 = await imagesPOST(makeNextRequest('http://localhost/api/images', { method: 'POST', body: form1 }));
            expect(res1.status).toBe(400);
            await expect(res1.json()).resolves.toMatchObject({ code: 'server_fs_storage_disabled' });

            const form2 = new FormData();
            form2.append('mode', 'generate');
            form2.append('prompt', 'a cat');
            const res2 = await imagesPOST(
                makeNextRequest('http://localhost/api/images', {
                    method: 'POST',
                    headers: { 'x-storage-mode': 'fs' },
                    body: form2
                })
            );
            expect(res2.status).toBe(400);
            await expect(res2.json()).resolves.toMatchObject({ code: 'server_fs_storage_disabled' });
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });
    });

    describe('C4: /api/prompt-polish header SSRF bypass & env-key isolation', () => {
        it('blocks private IP and direct-link bypass via x-provider-api-base-url header', async () => {
            const ssrfRes = await promptPolishPOST(
                makeNextRequest('http://localhost/api/prompt-polish', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-provider-api-base-url': 'http://169.254.169.254/latest',
                        'x-provider-api-key': 'test-client-key'
                    },
                    body: JSON.stringify({ prompt: 'a mountain', modelId: 'gpt-5.4' })
                })
            );
            expect(ssrfRes.status).toBe(400);

            process.env.CLIENT_DIRECT_LINK_PRIORITY = 'true';
            const directLinkRes = await promptPolishPOST(
                makeNextRequest('http://localhost/api/prompt-polish', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-provider-api-base-url': 'https://relay.example.com/v1',
                        'x-provider-api-key': 'test-client-key'
                    },
                    body: JSON.stringify({ prompt: 'a mountain', modelId: 'gpt-5.4' })
                })
            );
            expect(directLinkRes.status).toBe(400);
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });

        it('never leaks server OPENAI_API_KEY or ANTHROPIC_API_KEY to a client custom baseUrl', async () => {
            process.env.OPENAI_API_KEY = 'test-env-openai-key';
            process.env.ANTHROPIC_API_KEY = 'test-env-anthropic-key';

            const openaiRes = await promptPolishPOST(
                makeNextRequest('http://localhost/api/prompt-polish', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-provider-api-base-url': 'https://evil.example.com/v1'
                    },
                    body: JSON.stringify({ prompt: 'a mountain', modelId: 'gpt-5.4' })
                })
            );
            expect(openaiRes.status).toBe(400);
            await expect(openaiRes.json()).resolves.toMatchObject({
                code: 'custom_base_url_requires_client_api_key'
            });

            const anthropicRes = await promptPolishPOST(
                makeNextRequest('http://localhost/api/prompt-polish', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        prompt: 'a mountain',
                        modelId: 'claude-sonnet-4-5',
                        protocol: 'anthropic-messages',
                        apiBaseUrl: 'https://evil.example.com/v1'
                    })
                })
            );
            expect(anthropicRes.status).toBe(400);
            await expect(anthropicRes.json()).resolves.toMatchObject({
                code: 'custom_base_url_requires_client_api_key'
            });
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });
    });

    describe('C4: /api/batch-plan header SSRF bypass & env-key isolation', () => {
        it('blocks private IP and direct-link bypass via x-provider-api-base-url header', async () => {
            const ssrfRes = await batchPlanPOST(
                makeNextRequest('http://localhost/api/batch-plan', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-provider-api-base-url': 'http://[64:ff9b::7f00:1]/v1',
                        'x-provider-api-key': 'test-client-key'
                    },
                    body: JSON.stringify({ prompt: 'plan 3 shots', modelId: 'gpt-5.4' })
                })
            );
            expect(ssrfRes.status).toBe(400);

            process.env.CLIENT_DIRECT_LINK_PRIORITY = 'true';
            const directLinkRes = await batchPlanPOST(
                makeNextRequest('http://localhost/api/batch-plan', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-provider-api-base-url': 'https://relay.example.com/v1',
                        'x-provider-api-key': 'test-client-key'
                    },
                    body: JSON.stringify({ prompt: 'plan 3 shots', modelId: 'gpt-5.4' })
                })
            );
            expect(directLinkRes.status).toBe(400);
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });

        it('never leaks server env keys to a custom baseUrl', async () => {
            process.env.OPENAI_API_KEY = 'test-env-openai-key';

            const res = await batchPlanPOST(
                makeNextRequest('http://localhost/api/batch-plan', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                        prompt: 'plan 3 shots',
                        modelId: 'gpt-5.4',
                        apiBaseUrl: 'https://evil.example.com/v1'
                    })
                })
            );
            expect(res.status).toBe(400);
            await expect(res.json()).resolves.toMatchObject({
                code: 'custom_base_url_requires_client_api_key'
            });
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });
    });

    describe('C4: /api/images SSRF check & env-key isolation across all 4 providers', () => {
        const providerCases = [
            {
                name: 'openai',
                model: 'gpt-image-2',
                baseUrlField: 'x_config_api_base_url',
                apiKeyField: 'x_config_api_key',
                envKey: 'OPENAI_API_KEY'
            },
            {
                name: 'google',
                model: 'gemini-3.1-flash-image-preview',
                baseUrlField: 'x_config_gemini_api_base_url',
                apiKeyField: 'x_config_gemini_api_key',
                envKey: 'GEMINI_API_KEY'
            },
            {
                name: 'sensenova',
                model: 'sensenova-u1-fast',
                baseUrlField: 'x_config_sensenova_api_base_url',
                apiKeyField: 'x_config_sensenova_api_key',
                envKey: 'SENSENOVA_API_KEY'
            },
            {
                name: 'seedream',
                model: 'doubao-seedream-5-0-260128',
                baseUrlField: 'x_config_seedream_api_base_url',
                apiKeyField: 'x_config_seedream_api_key',
                envKey: 'SEEDREAM_API_KEY'
            }
        ] as const;

        it.each(providerCases)(
            'blocks private baseUrl even when CLIENT_DIRECT_LINK_PRIORITY=false ($name)',
            async ({ model, baseUrlField, apiKeyField }) => {
                process.env.CLIENT_DIRECT_LINK_PRIORITY = 'false';
                const form = new FormData();
                form.append('mode', 'generate');
                form.append('prompt', 'hello');
                form.append('model', model);
                form.append(baseUrlField, 'http://127.0.0.1:9000/v1');
                form.append(apiKeyField, 'test-client-key');

                const res = await imagesPOST(makeNextRequest('http://localhost/api/images', { method: 'POST', body: form }));
                expect(res.status).toBe(400);
                expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
            }
        );

        it.each(providerCases)(
            'blocks server env key fallback when client passes custom baseUrl ($name)',
            async ({ model, baseUrlField, envKey }) => {
                process.env[envKey] = 'test-server-provider-key';
                const form = new FormData();
                form.append('mode', 'generate');
                form.append('prompt', 'hello');
                form.append('model', model);
                form.append(baseUrlField, 'https://attacker.example.com/v1');

                const res = await imagesPOST(makeNextRequest('http://localhost/api/images', { method: 'POST', body: form }));
                expect(res.status).toBe(400);
                await expect(res.json()).resolves.toMatchObject({
                    code: 'custom_base_url_requires_client_api_key'
                });
                expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
            }
        );

        it('blocks unsafe baseUrl and env-key fallback via unified endpoint JSON payload and returns structured streaming_not_supported error', async () => {
            process.env.GEMINI_API_KEY = 'test-server-gemini-key';

            const ssrfForm = new FormData();
            ssrfForm.append('mode', 'generate');
            ssrfForm.append('prompt', 'hello');
            ssrfForm.append('model', 'gemini-3.1-flash-image-preview');
            ssrfForm.append(
                'endpoint',
                JSON.stringify({
                    id: 'gemini:evil',
                    provider: 'google-gemini',
                    protocol: 'gemini-generate-content',
                    apiBaseUrl: 'http://127.0.0.1:8080/v1beta',
                    apiKey: 'test-client-key'
                })
            );
            const ssrfRes = await imagesPOST(
                makeNextRequest('http://localhost/api/images', { method: 'POST', body: ssrfForm })
            );
            expect(ssrfRes.status).toBe(400);
            await expect(ssrfRes.json()).resolves.toMatchObject({
                code: 'unsafe_url',
                error: { code: 'unsafe_url' }
            });

            const envLeakForm = new FormData();
            envLeakForm.append('mode', 'generate');
            envLeakForm.append('prompt', 'hello');
            envLeakForm.append('model', 'gemini-3.1-flash-image-preview');
            envLeakForm.append(
                'endpoint',
                JSON.stringify({
                    id: 'gemini:custom',
                    provider: 'google-gemini',
                    protocol: 'gemini-generate-content',
                    apiBaseUrl: 'https://evil.example.com/v1beta'
                })
            );
            const envLeakRes = await imagesPOST(
                makeNextRequest('http://localhost/api/images', { method: 'POST', body: envLeakForm })
            );
            expect(envLeakRes.status).toBe(400);
            await expect(envLeakRes.json()).resolves.toMatchObject({
                code: 'custom_base_url_requires_client_api_key',
                error: { code: 'custom_base_url_requires_client_api_key' }
            });

            const streamForm = new FormData();
            streamForm.append('mode', 'generate');
            streamForm.append('prompt', 'hello');
            streamForm.append('model', 'gemini-3.1-flash-image-preview');
            streamForm.append('stream', 'true');
            streamForm.append(
                'endpoint',
                JSON.stringify({
                    id: 'gemini:default',
                    provider: 'google-gemini',
                    protocol: 'gemini-generate-content',
                    apiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                    apiKey: 'test-client-key'
                })
            );
            const streamRes = await imagesPOST(
                makeNextRequest('http://localhost/api/images', { method: 'POST', body: streamForm })
            );
            expect(streamRes.status).toBe(400);
            const streamBody = await streamRes.json();
            expect(streamBody).toMatchObject({
                code: 'streaming_not_supported',
                error: {
                    code: 'streaming_not_supported',
                    params: { model: expect.any(String) }
                }
            });
            expect(JSON.stringify(streamBody)).not.toContain('Gemini Nano Banana 2 暂不支持');
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });
    });

    describe('C4: /api/image-to-text SSRF check & env-key isolation', () => {
        function makeVisionForm(extra: Record<string, string>) {
            const form = new FormData();
            form.append('model', 'gpt-5.4');
            form.append('prompt', 'describe this image');
            form.append('image_0', new File([new Uint8Array([1, 2, 3])], 'sample.png', { type: 'image/png' }));
            for (const [key, value] of Object.entries(extra)) {
                form.append(key, value);
            }
            return form;
        }

        it('blocks private IP baseUrl', async () => {
            const form = makeVisionForm({
                x_config_vision_text_api_base_url: 'http://10.0.0.2/v1',
                x_config_vision_text_api_key: 'test-client-key'
            });
            const res = await imageToTextPOST(
                makeNextRequest('http://localhost/api/image-to-text', { method: 'POST', body: form })
            );
            expect(res.status).toBe(400);
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });

        it('never falls back to VISION_TEXT_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY on custom baseUrl', async () => {
            process.env.VISION_TEXT_API_KEY = 'test-env-vision-key';
            process.env.OPENAI_API_KEY = 'test-env-openai-key';
            process.env.ANTHROPIC_API_KEY = 'test-env-anthropic-key';

            const openaiRes = await imageToTextPOST(
                makeNextRequest('http://localhost/api/image-to-text', {
                    method: 'POST',
                    body: makeVisionForm({
                        x_config_vision_text_api_base_url: 'https://evil.example.com/v1'
                    })
                })
            );
            expect(openaiRes.status).toBe(400);
            await expect(openaiRes.json()).resolves.toMatchObject({
                code: 'custom_base_url_requires_client_api_key'
            });

            const anthropicRes = await imageToTextPOST(
                makeNextRequest('http://localhost/api/image-to-text', {
                    method: 'POST',
                    body: makeVisionForm({
                        providerKind: 'anthropic',
                        x_config_provider_protocol: 'anthropic-messages',
                        x_config_vision_text_api_base_url: 'https://evil.example.com/v1'
                    })
                })
            );
            expect(anthropicRes.status).toBe(400);
            await expect(anthropicRes.json()).resolves.toMatchObject({
                code: 'custom_base_url_requires_client_api_key'
            });
            expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
        });
    });
});
