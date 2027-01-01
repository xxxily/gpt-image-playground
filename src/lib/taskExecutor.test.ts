import { executeTask, type TaskExecutionParams, type TaskProgress } from './taskExecutor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const openAIState = vi.hoisted(() => ({
    edit: vi.fn(),
    generate: vi.fn()
}));

const dbState = vi.hoisted(() => ({
    putImage: vi.fn()
}));

const configState = vi.hoisted(() => ({
    config: {}
}));

const desktopState = vi.hoisted(() => ({
    invokeDesktopCommand: vi.fn(),
    invokeDesktopStreamingCommand: vi.fn(),
    isTauriDesktop: false
}));

const originalAccountGatewayUrl = process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL;

vi.mock('openai', () => ({
    default: class MockOpenAI {
        images = {
            edit: openAIState.edit,
            generate: openAIState.generate
        };
    }
}));

vi.mock('@/lib/db', () => ({
    db: {
        images: {
            put: dbState.putImage
        }
    }
}));

vi.mock('@/lib/desktop-runtime', () => ({
    invokeDesktopCommand: desktopState.invokeDesktopCommand,
    invokeDesktopStreamingCommand: desktopState.invokeDesktopStreamingCommand,
    isTauriDesktop: () => desktopState.isTauriDesktop
}));

vi.mock('@/lib/config', async () => {
    const actual = await vi.importActual<typeof import('@/lib/config')>('@/lib/config');
    return {
        ...actual,
        loadConfig: () => ({ ...actual.DEFAULT_CONFIG, ...configState.config })
    };
});

async function* streamEvents(events: Record<string, unknown>[]) {
    for (const event of events) {
        yield event;
    }
}

function baseParams(overrides: Partial<TaskExecutionParams> = {}): TaskExecutionParams {
    return {
        connectionMode: 'direct',
        apiKey: 'sk-test',
        imageStorageMode: 'indexeddb',
        mode: 'generate',
        model: 'gpt-image-2',
        prompt: 'draw a small icon',
        n: 1,
        size: 'auto',
        quality: 'auto',
        output_format: 'png',
        background: 'auto',
        moderation: 'auto',
        enableStreaming: true,
        partialImages: 2,
        ...overrides
    };
}

describe('executeTask image streaming', () => {
    beforeEach(() => {
        configState.config = {};
        desktopState.isTauriDesktop = false;
        desktopState.invokeDesktopCommand.mockReset();
        desktopState.invokeDesktopStreamingCommand.mockReset();
        openAIState.edit.mockReset();
        openAIState.generate.mockReset();
        dbState.putImage.mockReset();
        dbState.putImage.mockResolvedValue(undefined);
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:streamed-image');
    });

    afterEach(() => {
        if (originalAccountGatewayUrl === undefined) delete process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL;
        else process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL = originalAccountGatewayUrl;
        vi.restoreAllMocks();
    });

    it('uses the latest generation partial image when the stream has no completed event', async () => {
        const b64 = Buffer.from('partial-generate').toString('base64');
        const progress: TaskProgress[] = [];
        openAIState.generate.mockResolvedValue(
            streamEvents([
                {
                    type: 'image_generation.partial_image',
                    partial_image_index: 0,
                    b64_json: b64,
                    output_format: 'png'
                }
            ])
        );

        const result = await executeTask(
            baseParams({
                onProgress: (event) => progress.push(event)
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        expect(result.images).toEqual([
            {
                path: 'blob:streamed-image',
                filename: expect.stringMatching(/\.png$/),
                size: Buffer.byteLength('partial-generate')
            }
        ]);
        expect(dbState.putImage).toHaveBeenCalledWith(
            expect.objectContaining({ filename: expect.stringMatching(/\.png$/) })
        );
        expect(progress).toEqual([{ type: 'streaming_partial', index: 0, b64_json: b64 }]);
    });

    it('uses the latest edit partial image when the stream has no completed event', async () => {
        const b64 = Buffer.from('partial-edit').toString('base64');
        openAIState.edit.mockResolvedValue(
            streamEvents([
                {
                    type: 'image_edit.partial_image',
                    partial_image_index: 0,
                    b64_json: b64,
                    output_format: 'png'
                }
            ])
        );

        const result = await executeTask(
            baseParams({
                mode: 'edit',
                editImages: [new File(['input'], 'input.png', { type: 'image/png' })]
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        expect(result.images).toEqual([
            {
                path: 'blob:streamed-image',
                filename: expect.stringMatching(/\.png$/),
                size: Buffer.byteLength('partial-edit')
            }
        ]);
        expect(dbState.putImage).toHaveBeenCalledWith(
            expect.objectContaining({ filename: expect.stringMatching(/\.png$/) })
        );
    });
});

describe('executeTask account-managed provider', () => {
    beforeEach(() => {
        configState.config = {};
        desktopState.isTauriDesktop = false;
        desktopState.invokeDesktopCommand.mockReset();
        desktopState.invokeDesktopStreamingCommand.mockReset();
        dbState.putImage.mockReset();
        dbState.putImage.mockResolvedValue(undefined);
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:account-image');
    });

    afterEach(() => {
        desktopState.isTauriDesktop = false;
        if (originalAccountGatewayUrl === undefined) delete process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL;
        else process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL = originalAccountGatewayUrl;
        vi.restoreAllMocks();
    });

    it('submits account-managed credentials without an API Key and falls back to the Account Gateway relay', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            if (input === '/api/managed-tasks/submit') {
                return new Response(
                    JSON.stringify({ accepted: false, resolution: { mode: 'proxy', reason: 'policy_not_matched' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            if (input === '/api/account/images') {
                return new Response(
                    JSON.stringify({
                        images: [
                            {
                                filename: 'account.png',
                                b64_json: Buffer.from('account-image').toString('base64'),
                                output_format: 'png'
                            }
                        ]
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            throw new Error(`Unexpected fetch: ${String(input)}`);
        });

        const result = await executeTask(
            baseParams({
                connectionMode: 'proxy',
                enableStreaming: false,
                providerInstanceId: 'account-managed:integration-a:3',
                providerEndpointSource: 'account-managed',
                providerEndpointName: 'Workspace Account',
                providerEndpointProvider: 'openai-compatible',
                providerEndpointProtocol: 'openai-images',
                apiKey: undefined,
                apiBaseUrl: undefined,
                clientTaskId: 'account-task'
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        const submitCall = fetchMock.mock.calls.find((call) => call[0] === '/api/managed-tasks/submit');
        const submitBody = JSON.parse(String(submitCall?.[1]?.body)) as Record<string, unknown>;
        expect(submitBody.credential).toEqual({ mode: 'account-managed' });
        expect(JSON.stringify(submitBody)).not.toContain('sk-test');
        expect(fetchMock).not.toHaveBeenCalledWith('/api/managed-tasks/resolve', expect.anything());
        const relayCall = fetchMock.mock.calls.find((call) => call[0] === '/api/account/images');
        const relayBody = relayCall?.[1]?.body as FormData;
        expect(relayBody.get('x_config_api_key')).toBeNull();
        expect(result.images[0]?.filename).toBe('account.png');
    });

    it('uses the remote Account Gateway from Tauri instead of the Rust provider proxy', async () => {
        desktopState.isTauriDesktop = true;
        process.env.NEXT_PUBLIC_ACCOUNT_GATEWAY_URL = 'https://gateway.example.test';
        desktopState.invokeDesktopCommand.mockResolvedValue('device-session-token');
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            if (input === 'https://gateway.example.test/api/managed-tasks/submit') {
                return new Response(
                    JSON.stringify({ accepted: false, resolution: { mode: 'proxy', reason: 'policy_not_matched' } }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            if (input === 'https://gateway.example.test/api/account/images') {
                return new Response(
                    JSON.stringify({
                        images: [
                            {
                                filename: 'tauri-account.png',
                                b64_json: Buffer.from('tauri-account').toString('base64'),
                                output_format: 'png'
                            }
                        ]
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            throw new Error(`Unexpected fetch: ${String(input)}`);
        });

        const result = await executeTask(
            baseParams({
                connectionMode: 'proxy',
                enableStreaming: false,
                providerInstanceId: 'account-managed:integration-a:3',
                providerEndpointSource: 'account-managed',
                apiKey: undefined,
                clientTaskId: 'tauri-account-task'
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        expect(result.images[0]?.filename).toBe('tauri-account.png');
        expect(desktopState.invokeDesktopCommand).not.toHaveBeenCalledWith('proxy_images', expect.anything());
        const accountCalls = fetchMock.mock.calls.filter((call) => String(call[0]).includes('/api/account'));
        expect(accountCalls[0]?.[1]?.headers).toEqual(expect.any(Headers));
        expect((accountCalls[0]?.[1]?.headers as Headers).get('x-account-session')).toBe('device-session-token');
    });
});

describe('executeTask web proxy provider credentials', () => {
    beforeEach(() => {
        configState.config = {};
        desktopState.isTauriDesktop = false;
        desktopState.invokeDesktopCommand.mockReset();
        desktopState.invokeDesktopStreamingCommand.mockReset();
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            if (input === '/api/managed-tasks/resolve') {
                return new Response(JSON.stringify({ mode: 'proxy', reason: 'policy_not_matched' }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' }
                });
            }
            return new Response(
                JSON.stringify({
                    images: [
                        {
                            filename: 'seedream.jpg',
                            path: 'https://cdn.example.com/seedream.jpg',
                            output_format: 'jpeg'
                        }
                    ]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('passes the selected Seedream provider instance credentials to the Web proxy', async () => {
        configState.config = {
            providerEndpoints: [
                {
                    id: 'seedream:default',
                    provider: 'volcengine-ark',
                    name: 'Default Seedream',
                    apiKey: 'default-key',
                    apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
                    protocol: 'ark-openai-compatible',
                    enabled: true,
                    isDefault: true
                },
                {
                    id: 'seedream:coding-plan',
                    provider: 'volcengine-ark',
                    name: 'Coding Plan Seedream',
                    apiKey: 'instance-key',
                    apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
                    protocol: 'ark-openai-compatible',
                    modelIds: ['doubao-seedream-5-0-260128'],
                    enabled: true
                }
            ],
            modelCatalog: [],
            runtime: {
                connectionMode: 'proxy',
                desktopStorageMode: 'indexeddb'
            }
        };

        const result = await executeTask(
            baseParams({
                connectionMode: 'proxy',
                providerInstanceId: 'seedream:coding-plan',
                model: 'doubao-seedream-5-0-260128',
                enableStreaming: false
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        expect(globalThis.fetch).toHaveBeenCalledWith(
            '/api/images',
            expect.objectContaining({
                method: 'POST',
                body: expect.any(FormData)
            })
        );
        const imageCall = vi.mocked(globalThis.fetch).mock.calls.find((call) => call[0] === '/api/images');
        const body = imageCall?.[1]?.body as FormData;
        expect(body.get('providerInstanceId')).toBe('seedream:coding-plan');
        const endpointRaw = body.get('endpoint');
        expect(typeof endpointRaw).toBe('string');
        expect(JSON.parse(String(endpointRaw))).toMatchObject({
            id: 'seedream:coding-plan',
            endpointId: 'seedream:coding-plan',
            provider: 'volcengine-ark',
            protocol: 'ark-images',
            apiKey: 'instance-key',
            apiBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
            rawModelId: 'doubao-seedream-5-0-260128',
            capability: 'image.generate'
        });
        expect(body.get('x_config_seedream_api_key')).toBeNull();
        expect(body.get('x_config_seedream_api_base_url')).toBeNull();
        expect(body.get('x_config_api_key')).toBeNull();
        expect(body.get('x_config_custom_image_models')).toBeNull();
    });

    it('falls back to the Web proxy when the matched task service is unavailable', async () => {
        vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
            if (input === '/api/managed-tasks/resolve') {
                return new Response(
                    JSON.stringify({
                        mode: 'proxy',
                        reason: 'task_service_unavailable',
                        policyId: 'policy-unavailable',
                        taskServiceId: 'svc-unavailable'
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            if (input === '/api/managed-tasks/submit') {
                return new Response(JSON.stringify({ error: 'submit should not be called' }), { status: 500 });
            }
            return new Response(
                JSON.stringify({
                    images: [
                        {
                            filename: 'fallback.png',
                            path: 'https://cdn.example.com/fallback.png',
                            output_format: 'png'
                        }
                    ]
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            );
        });

        const result = await executeTask(
            baseParams({
                connectionMode: 'proxy',
                enableStreaming: false,
                clientTaskId: 'fallback-task'
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        expect(result.images[0]?.filename).toBe('fallback.png');
        expect(globalThis.fetch).toHaveBeenCalledWith('/api/managed-tasks/resolve', expect.anything());
        expect(globalThis.fetch).not.toHaveBeenCalledWith('/api/managed-tasks/submit', expect.anything());
        expect(globalThis.fetch).toHaveBeenCalledWith(
            '/api/images',
            expect.objectContaining({
                method: 'POST',
                body: expect.any(FormData)
            })
        );
    });

    it('appends edit images to the Web proxy request in the current source image order', async () => {
        const result = await executeTask(
            baseParams({
                connectionMode: 'proxy',
                mode: 'edit',
                enableStreaming: false,
                editImages: [
                    new File(['second'], 'second.png', { type: 'image/png' }),
                    new File(['first'], 'first.png', { type: 'image/png' }),
                    new File(['third'], 'third.png', { type: 'image/png' })
                ]
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        const imageCall = vi.mocked(globalThis.fetch).mock.calls.find((call) => call[0] === '/api/images');
        const body = imageCall?.[1]?.body as FormData;
        expect((body.get('image_0') as File | null)?.name).toBe('second.png');
        expect((body.get('image_1') as File | null)?.name).toBe('first.png');
        expect((body.get('image_2') as File | null)?.name).toBe('third.png');
    });
});

describe('executeTask desktop proxy source image order', () => {
    beforeEach(() => {
        configState.config = {};
        desktopState.isTauriDesktop = true;
        desktopState.invokeDesktopCommand.mockReset();
        desktopState.invokeDesktopCommand.mockResolvedValue({
            images: [{ filename: 'desktop.png', path: 'https://cdn.example.com/desktop.png', output_format: 'png' }]
        });
        desktopState.invokeDesktopStreamingCommand.mockReset();
    });

    afterEach(() => {
        desktopState.isTauriDesktop = false;
        vi.restoreAllMocks();
    });

    it('passes edit images to the Rust proxy in the current source image order', async () => {
        const result = await executeTask(
            baseParams({
                connectionMode: 'proxy',
                mode: 'edit',
                enableStreaming: false,
                editImages: [
                    new File(['second'], 'second.png', { type: 'image/png' }),
                    new File(['first'], 'first.png', { type: 'image/png' }),
                    new File(['third'], 'third.png', { type: 'image/png' })
                ]
            })
        );

        expect(typeof result).toBe('object');
        if (typeof result === 'string') throw new Error(result);
        expect(desktopState.invokeDesktopCommand).toHaveBeenCalledWith(
            'proxy_images',
            expect.objectContaining({
                request: expect.objectContaining({
                    protocol: 'openai-images',
                    provider: 'openai',
                    endpoint: expect.objectContaining({
                        protocol: 'openai-images',
                        rawModelId: 'gpt-image-2',
                        capability: 'image.edit'
                    }),
                    editImages: [
                        expect.objectContaining({ name: 'second.png' }),
                        expect.objectContaining({ name: 'first.png' }),
                        expect.objectContaining({ name: 'third.png' })
                    ]
                })
            })
        );
    });
});
