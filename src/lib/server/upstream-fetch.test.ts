import { describe, expect, it, vi } from 'vitest';
import {
    createPinnedLookup,
    safeServerFetch,
    UpstreamFetchError,
    type UpstreamTransportRequest,
    type UpstreamTransportResponse
} from './upstream-fetch';

function makeStream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(chunk);
            }
            controller.close();
        }
    });
}

describe('safeServerFetch', () => {
    it('blocks literal private IPv4 and reserved IPv6 addresses including NAT64 64:ff9b::/96 before dialing', async () => {
        const transport = vi.fn();
        const blockedUrls = [
            'http://127.0.0.1/secret',
            'http://169.254.169.254/latest/meta-data/',
            'http://10.0.0.1/internal',
            'http://192.168.1.10/v1',
            'http://[::1]/secret',
            'http://[64:ff9b::7f00:1]/secret',
            'http://[64:ff9b:1::1]/secret',
            'http://[::ffff:127.0.0.1]/secret',
            'http://[fec0::1]/secret',
            'http://[fe80::1]/secret',
            'http://[ff02::1]/secret',
            'http://[2002:7f00:1::]/secret',
            'http://[2001:db8::1]/secret'
        ];

        for (const url of blockedUrls) {
            await expect(safeServerFetch(url, {}, { transport })).rejects.toMatchObject({
                name: 'UpstreamFetchError',
                code: 'unsafe_url',
                status: 400
            });
        }

        expect(transport).not.toHaveBeenCalled();
    });

    it('rejects hostnames whose DNS records contain any private or reserved IP', async () => {
        const transport = vi.fn();
        const lookup = vi.fn(async () => [
            { address: '93.184.216.34', family: 4 },
            { address: '64:ff9b::7f00:1', family: 6 }
        ]);

        await expect(
            safeServerFetch('https://dual.example.com/v1', {}, { lookup, transport })
        ).rejects.toMatchObject({
            name: 'UpstreamFetchError',
            code: 'unsafe_ip',
            status: 400
        });
        expect(transport).not.toHaveBeenCalled();
    });

    it('pins the validated DNS IP to the connection transport to prevent DNS rebinding TOCTOU', async () => {
        const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
        const seenRequests: UpstreamTransportRequest[] = [];
        const transport = vi.fn(async (req: UpstreamTransportRequest): Promise<UpstreamTransportResponse> => {
            seenRequests.push(req);
            return {
                status: 200,
                statusText: 'OK',
                headers: new Headers({ 'content-type': 'application/json' }),
                body: makeStream([new TextEncoder().encode('{"ok":true}')])
            };
        });

        const response = await safeServerFetch('https://api.example.com/v1/test', {}, { lookup, transport });

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({ ok: true });
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(seenRequests[0]?.resolvedAddress).toEqual({ address: '93.184.216.34', family: 4 });
    });

    it('createPinnedLookup handles both single-address and all:true Node lookup modes', async () => {
        const pinned = createPinnedLookup({ address: '93.184.216.34', family: 4 });

        const single = await new Promise<{ address: string; family: number | undefined }>((resolve, reject) => {
            pinned('api.example.com', {}, (err, address, family) => {
                if (err) reject(err);
                else resolve({ address: String(address), family });
            });
        });
        expect(single).toEqual({ address: '93.184.216.34', family: 4 });

        const all = await new Promise<unknown>((resolve, reject) => {
            pinned('api.example.com', { all: true }, (err, addresses) => {
                if (err) reject(err);
                else resolve(addresses);
            });
        });
        expect(all).toEqual([{ address: '93.184.216.34', family: 4 }]);
    });

    it('blocks 302 redirects pointing to internal IP addresses or private DNS targets', async () => {
        const lookup = vi.fn(async (hostname: string) => {
            if (hostname === 'public.example.com') return [{ address: '93.184.216.34', family: 4 }];
            if (hostname === 'rebind.example.com') return [{ address: '127.0.0.1', family: 4 }];
            throw new Error(`Unexpected hostname: ${hostname}`);
        });

        const transportToLiteral = vi.fn(async (): Promise<UpstreamTransportResponse> => ({
            status: 302,
            statusText: 'Found',
            headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data/' }),
            body: null
        }));

        await expect(
            safeServerFetch('https://public.example.com/start', {}, { lookup, transport: transportToLiteral })
        ).rejects.toMatchObject({
            name: 'UpstreamFetchError',
            code: 'unsafe_url',
            status: 400
        });
        expect(transportToLiteral).toHaveBeenCalledTimes(1);

        const transportToPrivateDns = vi.fn(async (): Promise<UpstreamTransportResponse> => ({
            status: 302,
            statusText: 'Found',
            headers: new Headers({ location: 'https://rebind.example.com/internal' }),
            body: null
        }));

        await expect(
            safeServerFetch('https://public.example.com/start', {}, { lookup, transport: transportToPrivateDns })
        ).rejects.toMatchObject({
            name: 'UpstreamFetchError',
            code: 'unsafe_ip',
            status: 400
        });
        expect(transportToPrivateDns).toHaveBeenCalledTimes(1);
    });

    it('re-validates port, credentials, and custom validateUrl on every redirect hop and strips sensitive headers cross-origin', async () => {
        const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
        const seenHeaders: Headers[] = [];
        let call = 0;
        const transport = vi.fn(async (req: UpstreamTransportRequest): Promise<UpstreamTransportResponse> => {
            call += 1;
            seenHeaders.push(req.headers);
            if (call === 1) {
                return {
                    status: 302,
                    statusText: 'Found',
                    headers: new Headers({ location: 'https://cdn.other-domain.example/asset.bin' }),
                    body: null
                };
            }
            return {
                status: 200,
                statusText: 'OK',
                headers: new Headers({ 'content-type': 'application/octet-stream' }),
                body: makeStream([new Uint8Array([1, 2, 3])])
            };
        });

        const response = await safeServerFetch(
            'https://api.example.com/download',
            {
                headers: {
                    Authorization: 'Bearer test-user-token',
                    'x-goog-api-key': 'goog-secret',
                    'x-api-key': 'ant-secret',
                    'x-trace-id': 'trace-1'
                }
            },
            { lookup, transport, allowedPorts: ['443'] }
        );

        expect(response.status).toBe(200);
        expect(seenHeaders[0]?.get('authorization')).toBe('Bearer test-user-token');
        expect(seenHeaders[1]?.get('authorization')).toBeNull();
        expect(seenHeaders[1]?.get('x-goog-api-key')).toBeNull();
        expect(seenHeaders[1]?.get('x-api-key')).toBeNull();
        expect(seenHeaders[1]?.get('x-trace-id')).toBe('trace-1');

        const portBypassTransport = vi.fn(async (): Promise<UpstreamTransportResponse> => ({
            status: 302,
            statusText: 'Found',
            headers: new Headers({ location: 'https://cdn.other-domain.example:8443/asset.bin' }),
            body: null
        }));
        await expect(
            safeServerFetch(
                'https://api.example.com/download',
                {},
                { lookup, transport: portBypassTransport, allowedPorts: ['443'] }
            )
        ).rejects.toMatchObject({ code: 'unsafe_url', status: 400 });
    });

    it('rejects redirect chains exceeding maxRedirects (default 5 hops)', async () => {
        const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
        let hop = 0;
        const transport = vi.fn(async (): Promise<UpstreamTransportResponse> => {
            hop += 1;
            return {
                status: 302,
                statusText: 'Found',
                headers: new Headers({ location: `https://api.example.com/hop-${hop}` }),
                body: null
            };
        });

        await expect(safeServerFetch('https://api.example.com/hop-0', {}, { lookup, transport })).rejects.toMatchObject({
            name: 'UpstreamFetchError',
            code: 'too_many_redirects',
            status: 400
        });
        expect(transport).toHaveBeenCalledTimes(6);
    });

    it('aborts when Content-Length or streamed response bytes exceed maxResponseBytes', async () => {
        const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);

        const declaredTooLargeTransport = vi.fn(async (): Promise<UpstreamTransportResponse> => ({
            status: 200,
            statusText: 'OK',
            headers: new Headers({ 'content-length': '2048' }),
            body: makeStream([new Uint8Array(10)])
        }));
        await expect(
            safeServerFetch(
                'https://api.example.com/large',
                {},
                { lookup, transport: declaredTooLargeTransport, maxResponseBytes: 1024 }
            )
        ).rejects.toMatchObject({
            name: 'UpstreamFetchError',
            code: 'response_too_large',
            status: 413
        });

        const chunkedTooLargeTransport = vi.fn(async (): Promise<UpstreamTransportResponse> => ({
            status: 200,
            statusText: 'OK',
            headers: new Headers({ 'content-type': 'application/octet-stream' }),
            body: makeStream([new Uint8Array(600), new Uint8Array(600)])
        }));
        const streamedResponse = await safeServerFetch(
            'https://api.example.com/stream',
            {},
            { lookup, transport: chunkedTooLargeTransport, maxResponseBytes: 1000 }
        );
        await expect(streamedResponse.arrayBuffer()).rejects.toBeInstanceOf(UpstreamFetchError);
    });
});
