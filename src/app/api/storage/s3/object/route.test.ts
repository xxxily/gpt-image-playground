import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const s3Mock = vi.hoisted(() => ({
    send: vi.fn()
}));

vi.mock('@/lib/s3-server', async () => {
    const actual = await vi.importActual<typeof import('@/lib/s3-server')>('@/lib/s3-server');
    return {
        ...actual,
        createS3Client: () => ({ send: s3Mock.send })
    };
});

import { GET, PUT } from './route';

const MAX_S3_OBJECT_BYTES = 100 * 1024 * 1024;

const ENV_KEYS = [
    'CLIENT_DIRECT_LINK_PRIORITY',
    'NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY',
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'S3_PREFIX',
    'S3_PROFILE_ID'
] as const;

const savedEnv: Record<string, string | undefined> = {};

const VALID_KEY = 'gpt-image-playground/default/images/test.png';

describe('S3 object proxy streaming byte limits (M6)', () => {
    beforeEach(() => {
        for (const key of ENV_KEYS) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
        process.env.S3_ENDPOINT = 'https://s3.example.com';
        process.env.S3_REGION = 'us-east-1';
        process.env.S3_BUCKET = 'test-bucket';
        process.env.S3_ACCESS_KEY_ID = 'ak';
        process.env.S3_SECRET_ACCESS_KEY = 'sk';
        process.env.S3_PREFIX = 'gpt-image-playground';
        process.env.S3_PROFILE_ID = 'default';
        s3Mock.send.mockReset();
    });

    afterEach(() => {
        for (const key of ENV_KEYS) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });

    it('rejects PUT when Content-Length exceeds 100MB before reading body or calling S3', async () => {
        const req = new Request('http://localhost/api/storage/s3/object', {
            method: 'PUT',
            headers: {
                'x-sync-object-key': VALID_KEY,
                'content-length': String(MAX_S3_OBJECT_BYTES + 1),
                'content-type': 'image/png'
            },
            body: new Uint8Array([1, 2, 3])
        }) as unknown as NextRequest;

        const res = await PUT(req);
        expect(res.status).toBe(413);
        expect(s3Mock.send).not.toHaveBeenCalled();
    });

    it('aborts streamed PUT when chunked body exceeds 100MB without Content-Length', async () => {
        const chunkSize = 10 * 1024 * 1024; // 10MB
        const reusableChunk = new Uint8Array(chunkSize);
        let chunksEmitted = 0;
        let cancelled = false;

        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                if (chunksEmitted >= 12) {
                    controller.close();
                    return;
                }
                chunksEmitted += 1;
                controller.enqueue(reusableChunk);
            },
            cancel() {
                cancelled = true;
            }
        });

        const fakeRequest = {
            headers: new Headers({
                'x-sync-object-key': VALID_KEY,
                'content-type': 'application/octet-stream'
            }),
            body
        } as unknown as NextRequest;

        const res = await PUT(fakeRequest);
        expect(res.status).toBe(413);
        expect(cancelled).toBe(true);
        expect(chunksEmitted).toBe(11);
        expect(s3Mock.send).not.toHaveBeenCalled();
    });

    it('rejects GET when S3 ContentLength exceeds 100MB and aborts upstream stream', async () => {
        const destroy = vi.fn();
        s3Mock.send.mockResolvedValueOnce({
            ContentLength: MAX_S3_OBJECT_BYTES + 1024,
            ContentType: 'application/octet-stream',
            Body: { destroy }
        });

        const req = new Request(
            `http://localhost/api/storage/s3/object?key=${encodeURIComponent(VALID_KEY)}`
        ) as unknown as NextRequest;

        const res = await GET(req);
        expect(res.status).toBe(413);
        expect(destroy).toHaveBeenCalledTimes(1);
    });

    it('rejects GET when streamed S3 body exceeds 100MB without ContentLength', async () => {
        const chunkSize = 10 * 1024 * 1024;
        const reusableChunk = new Uint8Array(chunkSize);
        let chunksEmitted = 0;
        let cancelled = false;

        s3Mock.send.mockResolvedValueOnce({
            ContentType: 'application/octet-stream',
            Body: {
                transformToWebStream: () =>
                    new ReadableStream<Uint8Array>({
                        pull(controller) {
                            if (chunksEmitted >= 12) {
                                controller.close();
                                return;
                            }
                            chunksEmitted += 1;
                            controller.enqueue(reusableChunk);
                        },
                        cancel() {
                            cancelled = true;
                        }
                    })
            }
        });

        const req = new Request(
            `http://localhost/api/storage/s3/object?key=${encodeURIComponent(VALID_KEY)}`
        ) as unknown as NextRequest;

        const res = await GET(req);
        expect(res.status).toBe(413);
        expect(cancelled).toBe(true);
        expect(chunksEmitted).toBe(11);
    });

    it('succeeds for valid small objects and sets nosniff on GET', async () => {
        s3Mock.send.mockResolvedValueOnce({});
        const putReq = new Request('http://localhost/api/storage/s3/object', {
            method: 'PUT',
            headers: {
                'x-sync-object-key': VALID_KEY,
                'content-type': 'image/png'
            },
            body: new Uint8Array([1, 2, 3, 4])
        }) as unknown as NextRequest;
        const putRes = await PUT(putReq);
        expect(putRes.status).toBe(200);

        s3Mock.send.mockResolvedValueOnce({
            ContentLength: 4,
            ContentType: 'image/png',
            Body: {
                transformToWebStream: () =>
                    new ReadableStream<Uint8Array>({
                        start(controller) {
                            controller.enqueue(new Uint8Array([1, 2, 3, 4]));
                            controller.close();
                        }
                    })
            }
        });
        const getReq = new Request(
            `http://localhost/api/storage/s3/object?key=${encodeURIComponent(VALID_KEY)}`
        ) as unknown as NextRequest;
        const getRes = await GET(getReq);
        expect(getRes.status).toBe(200);
        expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
        expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    });
});
