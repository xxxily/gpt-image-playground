import { describe, expect, it, vi } from 'vitest';

import type { ModelCatalogEntry, ProviderEndpoint } from '../provider-model-catalog';
import { VideoAdapterError } from './adapter';
import {
    DEFAULT_DASHSCOPE_VIDEO_MODEL,
    buildDashScopeApiUrl,
    dashscopeVideoAdapter
} from './dashscope-video-generation';

function endpoint(overrides: Partial<ProviderEndpoint> = {}): ProviderEndpoint {
    return {
        id: 'wan-endpoint',
        provider: 'aliyun-dashscope',
        name: 'DashScope',
        apiKey: 'test-dashscope-key',
        apiBaseUrl: 'https://dashscope.aliyuncs.com',
        protocol: 'dashscope-video-generation',
        enabled: true,
        ...overrides
    };
}

function catalogEntry(rawModelId = 'wan3.0-video'): ModelCatalogEntry {
    return {
        id: `wan-endpoint::${rawModelId}`,
        rawModelId,
        providerEndpointId: 'wan-endpoint',
        provider: 'aliyun-dashscope',
        label: rawModelId,
        source: 'remote',
        enabled: true,
        capabilities: {
            tasks: ['video.generate', 'video.imageToVideo', 'video.referenceToVideo'],
            inputModalities: ['text', 'image'],
            outputModalities: ['video']
        },
        capabilityConfidence: 'high'
    };
}

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' }
    });
}

describe('dashscopeVideoAdapter URL & default model (Wan 3.0)', () => {
    it('defaults to wan3.0-video and supports workspace domains without duplicating /api/v1', () => {
        expect(DEFAULT_DASHSCOPE_VIDEO_MODEL).toBe('wan3.0-video');
        expect(
            buildDashScopeApiUrl('https://ws-demo.cn-beijing.maas.aliyuncs.com', 'services/aigc/video-generation/video-synthesis')
        ).toBe('https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis');
        expect(
            buildDashScopeApiUrl(
                'https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1/',
                '/api/v1/tasks/task-99'
            )
        ).toBe('https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1/tasks/task-99');
    });
});

describe('dashscopeVideoAdapter.submit', () => {
    it('routes wan3.0-video and wan2.7 models to the unified video-generation endpoint with resolution', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({
                request_id: 'req-123',
                output: { task_id: 'task-1', task_status: 'PENDING' }
            })
        );
        const result = await dashscopeVideoAdapter.submit(
            {
                endpoint: endpoint({ apiBaseUrl: 'https://ws-abc.cn-beijing.maas.aliyuncs.com/api/v1' }),
                catalogEntry: catalogEntry('wan3.0-video'),
                taskMode: 'text-to-video',
                prompt: '一只猫在打鼓',
                parameters: {
                    resolutionTier: '1080p',
                    promptEnhanceEnabled: true,
                    nativeAudioEnabled: true,
                    seed: 7
                },
                sourceImages: []
            },
            fetcher
        );

        const [url, init] = fetcher.mock.calls[0] ?? [];
        expect(url).toBe(
            'https://ws-abc.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis'
        );
        expect((init?.headers as Record<string, string>)['X-DashScope-Async']).toBe('enable');
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body.model).toBe('wan3.0-video');
        expect(body.input.prompt).toBe('一只猫在打鼓');
        expect(body.parameters.resolution).toBe('1080P');
        expect(body.parameters.prompt_extend).toBe(true);
        expect(body.parameters.audio).toBe(true);
        expect(body.parameters.seed).toBe(7);
        expect(result.providerJobId).toBe('task-1');
        expect(result.providerRequestId).toBe('req-123');
        expect(result.status).toBe('queued');
    });

    it('routes wan3.0-video image-to-video to unified video-generation endpoint with public URL frames', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({
                request_id: 'req-456',
                output: { task_id: 'task-2', task_status: 'PENDING' }
            })
        );
        await dashscopeVideoAdapter.submit(
            {
                endpoint: endpoint(),
                catalogEntry: catalogEntry('wan3.0-video'),
                taskMode: 'image-to-video',
                prompt: 'pan up',
                parameters: { resolutionTier: '720p' },
                sourceImages: [
                    {
                        filename: 'a.jpg',
                        mimeType: 'image/jpeg',
                        role: 'start_frame',
                        publicUrl: 'https://oss.example.com/a.jpg'
                    },
                    {
                        filename: 'b.jpg',
                        mimeType: 'image/jpeg',
                        role: 'end_frame',
                        publicUrl: 'https://oss.example.com/b.jpg'
                    }
                ]
            },
            fetcher
        );

        const [url, init] = fetcher.mock.calls[0] ?? [];
        expect(url).toBe(
            'https://dashscope.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis'
        );
        const body = JSON.parse(String(init?.body ?? '{}'));
        expect(body.input.img_url).toBe('https://oss.example.com/a.jpg');
        expect(body.input.last_frame_img_url).toBe('https://oss.example.com/b.jpg');
        expect(body.parameters.resolution).toBe('720P');
    });

    it('keeps legacy wan2.6 models on their dedicated text2video/image2video/reference2video endpoints', async () => {
        const fetcher = vi.fn().mockImplementation(async () =>
            jsonResponse({ output: { task_id: 't', task_status: 'PENDING' } })
        );
        await dashscopeVideoAdapter.submit(
            {
                endpoint: endpoint(),
                catalogEntry: catalogEntry('wan2.6-t2v'),
                taskMode: 'text-to-video',
                prompt: 'legacy t2v',
                parameters: {},
                sourceImages: []
            },
            fetcher
        );
        await dashscopeVideoAdapter.submit(
            {
                endpoint: endpoint(),
                catalogEntry: catalogEntry('wan2.6-i2v'),
                taskMode: 'image-to-video',
                prompt: 'legacy i2v',
                parameters: {},
                sourceImages: [
                    {
                        filename: 'a.jpg',
                        mimeType: 'image/jpeg',
                        role: 'start_frame',
                        publicUrl: 'https://oss.example.com/a.jpg'
                    }
                ]
            },
            fetcher
        );
        await dashscopeVideoAdapter.submit(
            {
                endpoint: endpoint(),
                catalogEntry: catalogEntry('wan2.6-r2v'),
                taskMode: 'text-to-video',
                prompt: 'ref',
                parameters: {},
                sourceImages: []
            },
            fetcher
        );
        expect(fetcher.mock.calls[0]?.[0]).toBe(
            'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2video/video-synthesis'
        );
        expect(fetcher.mock.calls[1]?.[0]).toBe(
            'https://dashscope.aliyuncs.com/api/v1/services/aigc/image2video/video-synthesis'
        );
        expect(fetcher.mock.calls[2]?.[0]).toBe(
            'https://dashscope.aliyuncs.com/api/v1/services/aigc/reference2video/video-synthesis'
        );
    });

    it('throws when image-to-video lacks a public URL', async () => {
        const fetcher = vi.fn();
        await expect(
            dashscopeVideoAdapter.submit(
                {
                    endpoint: endpoint(),
                    catalogEntry: catalogEntry(),
                    taskMode: 'image-to-video',
                    prompt: 'a',
                    parameters: {},
                    sourceImages: [
                        {
                            filename: 'a.jpg',
                            mimeType: 'image/jpeg',
                            role: 'start_frame',
                            base64: 'BASE64'
                        }
                    ]
                },
                fetcher
            )
        ).rejects.toBeInstanceOf(VideoAdapterError);
        expect(fetcher).not.toHaveBeenCalled();
    });

    it('wraps non-ok responses into VideoAdapterError', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({ code: 'InvalidParameter', message: 'bad' }, 400)
        );
        await expect(
            dashscopeVideoAdapter.submit(
                {
                    endpoint: endpoint(),
                    catalogEntry: catalogEntry(),
                    taskMode: 'text-to-video',
                    prompt: 'a',
                    parameters: {},
                    sourceImages: []
                },
                fetcher
            )
        ).rejects.toMatchObject({ status: 400 });
    });
});

describe('dashscopeVideoAdapter.poll', () => {
    it('returns succeeded with video URL when task is done', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({
                request_id: 'req-1',
                output: {
                    task_id: 'task-1',
                    task_status: 'SUCCEEDED',
                    progress: 1,
                    video_url: 'https://cdn.aliyun.com/x.mp4',
                    cover_url: 'https://cdn.aliyun.com/x.jpg'
                }
            })
        );
        const result = await dashscopeVideoAdapter.poll(
            { endpoint: endpoint(), providerJobId: 'task-1' },
            fetcher
        );
        expect(fetcher.mock.calls[0]?.[0]).toBe(
            'https://dashscope.aliyuncs.com/api/v1/tasks/task-1'
        );
        expect(result.status).toBe('succeeded');
        expect(result.resultRemoteUrl).toBe('https://cdn.aliyun.com/x.mp4');
        expect(result.thumbnailRemoteUrl).toBe('https://cdn.aliyun.com/x.jpg');
    });

    it('returns running for PENDING/RUNNING', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({ output: { task_id: 't', task_status: 'RUNNING', progress: 0.3 } })
        );
        const result = await dashscopeVideoAdapter.poll(
            { endpoint: endpoint(), providerJobId: 't' },
            fetcher
        );
        expect(result.status).toBe('running');
        expect(result.progress).toBeCloseTo(0.3);
    });

    it('surfaces error code and message on FAILED', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({
                output: {
                    task_status: 'FAILED',
                    error_code: 'ContentRisk',
                    error_message: 'Blocked'
                }
            })
        );
        const result = await dashscopeVideoAdapter.poll(
            { endpoint: endpoint(), providerJobId: 't' },
            fetcher
        );
        expect(result.status).toBe('failed');
        expect(result.errorCode).toBe('ContentRisk');
        expect(result.errorMessage).toBe('Blocked');
    });

    it('falls back to results[].url and results[].cover_url when top-level video_url is absent', async () => {
        const fetcher = vi.fn().mockResolvedValueOnce(
            jsonResponse({
                output: {
                    task_status: 'SUCCEEDED',
                    results: [
                        {
                            url: 'https://cdn.aliyun.com/y.mp4',
                            cover_url: 'https://cdn.aliyun.com/y.jpg'
                        }
                    ]
                }
            })
        );
        const result = await dashscopeVideoAdapter.poll(
            { endpoint: endpoint(), providerJobId: 't' },
            fetcher
        );
        expect(result.resultRemoteUrl).toBe('https://cdn.aliyun.com/y.mp4');
        expect(result.thumbnailRemoteUrl).toBe('https://cdn.aliyun.com/y.jpg');
    });
});

describe('dashscopeVideoAdapter.download', () => {
    it('returns the upstream Response for the resultRemoteUrl', async () => {
        const upstream = new Response('bytes', { status: 200 });
        const fetcher = vi.fn().mockResolvedValueOnce(upstream);
        const response = await dashscopeVideoAdapter.download(
            { endpoint: endpoint(), resultRemoteUrl: 'https://cdn.aliyun.com/z.mp4' },
            fetcher
        );
        expect(response).toBe(upstream);
        expect(fetcher.mock.calls[0]?.[0]).toBe('https://cdn.aliyun.com/z.mp4');
    });

    it('throws when no resultRemoteUrl is provided', async () => {
        const fetcher = vi.fn();
        await expect(
            dashscopeVideoAdapter.download({ endpoint: endpoint() }, fetcher)
        ).rejects.toBeInstanceOf(VideoAdapterError);
    });
});
