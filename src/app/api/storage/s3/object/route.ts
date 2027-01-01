import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { NextRequest, NextResponse } from 'next/server';
import {
    createS3Client,
    formatS3ServerRelayBlockedMessage,
    getS3ServerConfig,
    isS3ServerRelayAllowed
} from '@/lib/s3-server';
import { validateObjectKey } from '@/lib/sync/key-validation';

export const MAX_S3_OBJECT_BYTES = 100 * 1024 * 1024; // 100MB

type ObjectRequestBody = {
    operation?: 'HEAD';
    key?: string;
};

class ObjectTooLargeError extends Error {
    constructor(maxBytes: number) {
        super(`Object exceeds maximum allowed size (${maxBytes} bytes).`);
        this.name = 'ObjectTooLargeError';
    }
}

function uint8ArrayToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const body = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(body).set(bytes);
    return body;
}

function concatUint8Arrays(chunks: Uint8Array[], totalLength: number): Uint8Array {
    const merged = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}

async function readBoundedWebStream(
    stream: ReadableStream<Uint8Array>,
    maxBytes: number
): Promise<Uint8Array> {
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value || value.byteLength === 0) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => {});
                throw new ObjectTooLargeError(maxBytes);
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    return concatUint8Arrays(chunks, totalBytes);
}

type S3ResponseBodyLike = {
    transformToWebStream?: () => ReadableStream<Uint8Array>;
    transformToByteArray?: () => Promise<Uint8Array>;
    destroy?: () => void;
    [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | Buffer | string>;
};

async function abortS3Body(body: S3ResponseBodyLike | undefined): Promise<void> {
    if (!body) return;
    if (typeof body.destroy === 'function') {
        body.destroy();
        return;
    }
    if (typeof body.transformToWebStream === 'function') {
        await body.transformToWebStream().cancel().catch(() => {});
    }
}

async function readBoundedS3Body(
    body: S3ResponseBodyLike | undefined,
    maxBytes: number
): Promise<Uint8Array | null> {
    if (!body) return null;

    if (typeof body.transformToWebStream === 'function') {
        return readBoundedWebStream(body.transformToWebStream(), maxBytes);
    }

    if (typeof body[Symbol.asyncIterator] === 'function') {
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        for await (const rawChunk of body as AsyncIterable<Uint8Array | Buffer | string>) {
            const chunk =
                rawChunk instanceof Uint8Array
                    ? rawChunk
                    : typeof rawChunk === 'string'
                      ? new TextEncoder().encode(rawChunk)
                      : new Uint8Array(rawChunk);
            totalBytes += chunk.byteLength;
            if (totalBytes > maxBytes) {
                await abortS3Body(body);
                throw new ObjectTooLargeError(maxBytes);
            }
            chunks.push(chunk);
        }
        return concatUint8Arrays(chunks, totalBytes);
    }

    if (typeof body.transformToByteArray === 'function') {
        const bytes = await body.transformToByteArray();
        if (bytes.byteLength > maxBytes) {
            throw new ObjectTooLargeError(maxBytes);
        }
        return bytes;
    }

    return null;
}

function validateServerObjectRequest(key: string | null | undefined): Response | { key: string } {
    if (!isS3ServerRelayAllowed()) {
        return NextResponse.json({ error: formatS3ServerRelayBlockedMessage() }, { status: 400 });
    }

    const config = getS3ServerConfig();
    if (!config) {
        return NextResponse.json({ error: 'Server-side S3 fallback is not configured.' }, { status: 400 });
    }

    if (!key) {
        return NextResponse.json({ error: 'Object key is required.' }, { status: 400 });
    }

    const keyValidation = validateObjectKey(key, config.basePrefix);
    if (!keyValidation.valid) {
        return NextResponse.json({ error: `Invalid key "${key}": ${keyValidation.reason}` }, { status: 400 });
    }

    return { key };
}

export async function POST(request: NextRequest) {
    let body: ObjectRequestBody;
    try {
        body = (await request.json()) as ObjectRequestBody;
    } catch {
        return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    if (body.operation !== 'HEAD') {
        return NextResponse.json({ error: 'Unsupported operation.' }, { status: 400 });
    }

    const checked = validateServerObjectRequest(body.key);
    if (checked instanceof Response) return checked;

    const config = getS3ServerConfig();
    if (!config) return NextResponse.json({ error: 'Server-side S3 fallback is not configured.' }, { status: 400 });

    try {
        const response = await createS3Client(config).send(
            new HeadObjectCommand({
                Bucket: config.bucket,
                Key: checked.key
            })
        );

        return NextResponse.json({
            contentLength: response.ContentLength,
            metadata: response.Metadata ?? {}
        });
    } catch {
        return NextResponse.json({ exists: false }, { status: 404 });
    }
}

export async function GET(request: NextRequest) {
    const url = new URL(request.url);
    const checked = validateServerObjectRequest(url.searchParams.get('key'));
    if (checked instanceof Response) return checked;

    const config = getS3ServerConfig();
    if (!config) return NextResponse.json({ error: 'Server-side S3 fallback is not configured.' }, { status: 400 });

    try {
        const response = await createS3Client(config).send(
            new GetObjectCommand({
                Bucket: config.bucket,
                Key: checked.key
            })
        );

        const bodyLike = response.Body as S3ResponseBodyLike | undefined;
        if (typeof response.ContentLength === 'number' && response.ContentLength > MAX_S3_OBJECT_BYTES) {
            await abortS3Body(bodyLike);
            return NextResponse.json(
                { error: `Object exceeds maximum allowed size (${MAX_S3_OBJECT_BYTES} bytes).` },
                { status: 413 }
            );
        }

        const body = await readBoundedS3Body(bodyLike, MAX_S3_OBJECT_BYTES);
        if (!body) {
            return NextResponse.json({ error: 'Object body is empty.' }, { status: 502 });
        }

        return new Response(uint8ArrayToArrayBuffer(body), {
            headers: {
                'Content-Type': response.ContentType || 'application/octet-stream',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    } catch (err: unknown) {
        if (err instanceof ObjectTooLargeError) {
            return NextResponse.json({ error: err.message }, { status: 413 });
        }
        const message = err instanceof Error ? err.message : 'Failed to download object.';
        return NextResponse.json({ error: message }, { status: 502 });
    }
}

export async function PUT(request: NextRequest) {
    const key = request.headers.get('x-sync-object-key');
    const checked = validateServerObjectRequest(key);
    if (checked instanceof Response) return checked;

    const config = getS3ServerConfig();
    if (!config) return NextResponse.json({ error: 'Server-side S3 fallback is not configured.' }, { status: 400 });

    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader !== null) {
        const declaredLength = Number(contentLengthHeader);
        if (Number.isFinite(declaredLength) && declaredLength > MAX_S3_OBJECT_BYTES) {
            return NextResponse.json(
                { error: `Object exceeds maximum allowed size (${MAX_S3_OBJECT_BYTES} bytes).` },
                { status: 413 }
            );
        }
    }

    try {
        let body: Uint8Array;
        if (request.body) {
            body = await readBoundedWebStream(request.body, MAX_S3_OBJECT_BYTES);
        } else {
            body = new Uint8Array(await request.arrayBuffer());
            if (body.byteLength > MAX_S3_OBJECT_BYTES) {
                throw new ObjectTooLargeError(MAX_S3_OBJECT_BYTES);
            }
        }

        await createS3Client(config).send(
            new PutObjectCommand({
                Bucket: config.bucket,
                Key: checked.key,
                Body: body,
                ContentType: request.headers.get('content-type') || 'application/octet-stream',
                Metadata: request.headers.get('x-amz-meta-sha256')
                    ? { sha256: request.headers.get('x-amz-meta-sha256')! }
                    : undefined
            })
        );

        return NextResponse.json({ ok: true });
    } catch (err: unknown) {
        if (err instanceof ObjectTooLargeError) {
            return NextResponse.json({ error: err.message }, { status: 413 });
        }
        const message = err instanceof Error ? err.message : 'Failed to upload object.';
        return NextResponse.json({ error: message }, { status: 502 });
    }
}

export async function DELETE(request: NextRequest) {
    let body: { key?: string };
    try {
        body = (await request.json()) as { key?: string };
    } catch {
        return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }

    const checked = validateServerObjectRequest(body.key);
    if (checked instanceof Response) return checked;

    const config = getS3ServerConfig();
    if (!config) return NextResponse.json({ error: 'Server-side S3 fallback is not configured.' }, { status: 400 });

    try {
        await createS3Client(config).send(
            new DeleteObjectCommand({
                Bucket: config.bucket,
                Key: checked.key
            })
        );

        return NextResponse.json({ ok: true });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to delete object.';
        return NextResponse.json({ error: message }, { status: 502 });
    }
}
