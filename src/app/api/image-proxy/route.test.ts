import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const upstreamMock = vi.hoisted(() => ({
    safeServerFetch: vi.fn()
}));

vi.mock('@/lib/server/upstream-fetch', async () => {
    const actual = await vi.importActual<typeof import('@/lib/server/upstream-fetch')>('@/lib/server/upstream-fetch');
    return {
        ...actual,
        safeServerFetch: upstreamMock.safeServerFetch
    };
});

import { parseRemoteImageUrl } from '@/lib/server/image-proxy-policy';
import { GET } from './route';

const ENV_KEYS = [
    'CLIENT_DIRECT_LINK_PRIORITY',
    'NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY'
] as const;

const savedEnv: Record<string, string | undefined> = {};

describe('GET /api/image-proxy (H1 SSRF & SVG XSS hardening)', () => {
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

    it('rejects private IPs, NAT64 IPv6, non-80/443 ports, and credential-bearing URLs', async () => {
        const unsafeUrls = [
            'http://127.0.0.1/secret.png',
            'http://169.254.169.254/latest/meta-data/',
            'http://[64:ff9b::7f00:1]/secret.png',
            'http://[::1]/secret.png',
            'https://cdn.example.com:8443/image.png',
            'https://user:pass@cdn.example.com/image.png'
        ];

        for (const target of unsafeUrls) {
            expect(typeof parseRemoteImageUrl(target), target).toBe('string');
            const req = new NextRequest(`http://localhost/api/image-proxy?url=${encodeURIComponent(target)}`);
            const res = await GET(req);
            expect(res.status, target).toBe(400);
        }

        expect(upstreamMock.safeServerFetch).not.toHaveBeenCalled();
    });

    it('passes parseRemoteImageUrl as validateUrl to safeServerFetch so every redirect hop is re-checked', async () => {
        upstreamMock.safeServerFetch.mockResolvedValueOnce(
            new Response(new Uint8Array([137, 80, 78, 71]), {
                status: 200,
                headers: { 'content-type': 'image/png' }
            })
        );

        const req = new NextRequest('http://localhost/api/image-proxy?url=https%3A%2F%2Fcdn.example.com%2Fa.png');
        const res = await GET(req);
        expect(res.status).toBe(200);

        const [, , options] = upstreamMock.safeServerFetch.mock.calls[0] ?? [];
        expect(options.allowedPorts).toEqual(['80', '443']);
        expect(options.maxRedirects).toBe(3);
        expect(typeof options.validateUrl).toBe('function');
        expect(typeof options.validateUrl(new URL('https://cdn.example.com:8443/hop.png'))).toBe('string');
        expect(typeof options.validateUrl(new URL('https://user:pass@cdn.example.com/hop.png'))).toBe('string');
        expect(options.validateUrl(new URL('https://cdn.example.com/hop.png'))).toBeUndefined();
    });

    it('rejects image/svg+xml and SVG/HTML payloads disguised as octet-stream with 415', async () => {
        upstreamMock.safeServerFetch.mockResolvedValueOnce(
            new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
                status: 200,
                headers: { 'content-type': 'image/svg+xml; charset=utf-8' }
            })
        );

        const svgReq = new NextRequest('http://localhost/api/image-proxy?url=https%3A%2F%2Fcdn.example.com%2Fxss.svg');
        const svgRes = await GET(svgReq);
        expect(svgRes.status).toBe(415);

        upstreamMock.safeServerFetch.mockResolvedValueOnce(
            new Response('  <svg onload="alert(1)"></svg>', {
                status: 200,
                headers: { 'content-type': 'application/octet-stream' }
            })
        );
        const disguisedReq = new NextRequest(
            'http://localhost/api/image-proxy?url=https%3A%2F%2Fcdn.example.com%2Fdisguised.bin'
        );
        const disguisedRes = await GET(disguisedReq);
        expect(disguisedRes.status).toBe(415);
    });

    it('sets nosniff and sandbox CSP headers on valid proxied image responses', async () => {
        upstreamMock.safeServerFetch.mockResolvedValueOnce(
            new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), {
                status: 200,
                headers: { 'content-type': 'image/png' }
            })
        );

        const req = new NextRequest('http://localhost/api/image-proxy?url=https%3A%2F%2Fcdn.example.com%2Fok.png');
        const res = await GET(req);

        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/png');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
        expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    });
});
