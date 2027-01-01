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
        createSafeServerFetch: (options?: Parameters<typeof actual.createSafeServerFetch>[0]) =>
            (input: RequestInfo | URL, init?: RequestInit) =>
                upstreamMock.safeServerFetch(input, init, options)
    };
});

import { POST as videoCancelPOST } from '@/app/api/video/cancel/route';
import { POST as videoCreatePOST } from '@/app/api/video/create/route';
import { POST as videoDownloadPOST } from '@/app/api/video/download/route';
import { POST as videoPollPOST } from '@/app/api/video/poll/route';
import { UpstreamFetchError } from '@/lib/server/upstream-fetch';

const ENV_KEYS = [
    'CLIENT_DIRECT_LINK_PRIORITY',
    'NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY'
] as const;

const savedEnv: Record<string, string | undefined> = {};

function makeNextRequest(url: string, body: Record<string, unknown>): NextRequest {
    return new Request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
    }) as unknown as NextRequest;
}

const dashscopeEndpoint = {
    id: 'wan-endpoint',
    provider: 'aliyun-dashscope',
    name: 'DashScope',
    apiKey: 'test-user-dashscope-key',
    apiBaseUrl: 'https://dashscope.aliyuncs.com',
    protocol: 'dashscope-video-generation',
    enabled: true
};

const openAIVideosEndpoint = {
    id: 'openai-videos-endpoint',
    provider: 'openai',
    name: 'OpenAI-Compatible Videos',
    apiKey: 'test-user-openai-key',
    apiBaseUrl: 'https://api.openai.com/v1',
    protocol: 'openai-videos',
    enabled: true
};

describe('C3: Video API routes SSRF protection, direct-link policy & credential isolation', () => {
    beforeEach(() => {
        for (const key of ENV_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        upstreamMock.safeServerFetch.mockReset();
    });

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    it('blocks non-official video apiBaseUrl across all 4 routes when CLIENT_DIRECT_LINK_PRIORITY=true', async () => {
        process.env.CLIENT_DIRECT_LINK_PRIORITY = 'true';
        const relayEndpoint = {
            ...openAIVideosEndpoint,
            apiBaseUrl: 'https://relay.example.com/v1'
        };

        const createRes = await videoCreatePOST(
            makeNextRequest('http://localhost/api/video/create', {
                endpoint: relayEndpoint,
                catalogEntryId: 'openai-videos-endpoint::video-model-1',
                prompt: 'a rocket'
            })
        );
        expect(createRes.status).toBe(400);

        const pollRes = await videoPollPOST(
            makeNextRequest('http://localhost/api/video/poll', {
                endpoint: relayEndpoint,
                providerJobId: 'job-1'
            })
        );
        expect(pollRes.status).toBe(400);

        const downloadRes = await videoDownloadPOST(
            makeNextRequest('http://localhost/api/video/download', {
                endpoint: relayEndpoint,
                providerJobId: 'job-1'
            })
        );
        expect(downloadRes.status).toBe(400);

        const cancelRes = await videoCancelPOST(
            makeNextRequest('http://localhost/api/video/cancel', {
                endpoint: relayEndpoint,
                providerJobId: 'job-1'
            })
        );
        expect(cancelRes.status).toBe(400);

        expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
    });

    it('rejects private IP, IPv6 NAT64, non-HTTPS, and non-443 resultRemoteUrl in POST /api/video/download', async () => {
        const unsafeUrls = [
            'http://169.254.169.254/latest/meta-data/',
            'https://127.0.0.1/secret.mp4',
            'https://[64:ff9b::7f00:1]/secret.mp4',
            'http://cdn.example.com/video.mp4',
            'https://cdn.example.com:8443/video.mp4',
            'https://user:pass@cdn.example.com/video.mp4'
        ];

        for (const resultRemoteUrl of unsafeUrls) {
            const res = await videoDownloadPOST(
                makeNextRequest('http://localhost/api/video/download', {
                    endpoint: dashscopeEndpoint,
                    resultRemoteUrl
                })
            );
            expect(res.status, resultRemoteUrl).toBe(400);
        }

        expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
    });

    it('downloads third-party resultRemoteUrl WITHOUT leaking endpoint.apiKey and sets nosniff + sandbox CSP headers', async () => {
        upstreamMock.safeServerFetch.mockResolvedValueOnce(
            new Response(new Uint8Array([0, 0, 0, 24]), {
                status: 200,
                headers: { 'content-type': 'video/mp4; codecs=avc1', 'content-length': '4' }
            })
        );

        const res = await videoDownloadPOST(
            makeNextRequest('http://localhost/api/video/download', {
                endpoint: dashscopeEndpoint,
                resultRemoteUrl: 'https://oss-cdn.example.com/signed/video.mp4?signature=abc'
            })
        );

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('video/mp4');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
        expect(res.headers.get('content-disposition')).toBe('attachment');

        expect(upstreamMock.safeServerFetch).toHaveBeenCalledTimes(1);
        const [calledUrl, calledInit, calledOptions] = upstreamMock.safeServerFetch.mock.calls[0] ?? [];
        expect(calledUrl).toBe('https://oss-cdn.example.com/signed/video.mp4?signature=abc');
        const sentHeaders = new Headers(calledInit?.headers);
        expect(sentHeaders.get('authorization')).toBeNull();
        expect(sentHeaders.get('x-goog-api-key')).toBeNull();
        expect(sentHeaders.get('x-api-key')).toBeNull();
        expect(calledOptions).toMatchObject({
            allowedProtocols: ['https:'],
            allowedPorts: ['443'],
            maxRedirects: 5
        });
    });

    it('does not leak openai-videos endpoint.apiKey when downloading resultRemoteUrl', async () => {
        upstreamMock.safeServerFetch.mockResolvedValueOnce(
            new Response(new Uint8Array([1, 2, 3, 4]), {
                status: 200,
                headers: { 'content-type': 'video/mp4' }
            })
        );

        const res = await videoDownloadPOST(
            makeNextRequest('http://localhost/api/video/download', {
                endpoint: openAIVideosEndpoint,
                resultRemoteUrl: 'https://cdn.videos.example/videos/out.mp4'
            })
        );

        expect(res.status).toBe(200);
        const [, calledInit] = upstreamMock.safeServerFetch.mock.calls[0] ?? [];
        const sentHeaders = new Headers(calledInit?.headers);
        expect(sentHeaders.get('authorization')).toBeNull();
        expect(sentHeaders.get('x-goog-api-key')).toBeNull();
    });

    it('rejects non-video HTML or SVG MIME responses in POST /api/video/download with 415', async () => {
        for (const badMime of ['text/html; charset=utf-8', 'image/svg+xml', 'application/javascript', 'text/plain']) {
            upstreamMock.safeServerFetch.mockResolvedValueOnce(
                new Response('<html><script>alert(1)</script></html>', {
                    status: 200,
                    headers: { 'content-type': badMime }
                })
            );

            const res = await videoDownloadPOST(
                makeNextRequest('http://localhost/api/video/download', {
                    endpoint: dashscopeEndpoint,
                    resultRemoteUrl: 'https://oss-cdn.example.com/not-a-video'
                })
            );
            expect(res.status, badMime).toBe(415);
        }
    });

    it('surfaces SSRF redirect errors from safeServerFetch cleanly as 400', async () => {
        upstreamMock.safeServerFetch.mockRejectedValueOnce(
            new UpstreamFetchError('unsafe_ip', '目标 URL 域名解析到了内网、保留或无效 IP 地址。', 400)
        );

        const res = await videoDownloadPOST(
            makeNextRequest('http://localhost/api/video/download', {
                endpoint: dashscopeEndpoint,
                resultRemoteUrl: 'https://redirect.example.com/video.mp4'
            })
        );
        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toMatchObject({ code: 'unsafe_ip' });
    });
});
