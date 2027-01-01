import { lookup as dnsLookup } from 'node:dns/promises';
import {
    request as httpRequest,
    type IncomingHttpHeaders,
    type IncomingMessage,
    type RequestOptions
} from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import {
    isPublicNetworkAddress,
    normalizeHostname,
    validatePublicHttpUrl,
    type PublicHttpUrlValidationOptions
} from '@/lib/server-url-safety';

export const DEFAULT_UPSTREAM_MAX_REDIRECTS = 5;
export const DEFAULT_UPSTREAM_MAX_RESPONSE_BYTES = 100 * 1024 * 1024;
export const DEFAULT_UPSTREAM_TIMEOUT_MS = 120_000;

const SENSITIVE_REDIRECT_HEADERS = [
    'authorization',
    'proxy-authorization',
    'cookie',
    'x-api-key',
    'x-goog-api-key'
] as const;

export type UpstreamFetchErrorCode =
    | 'unsafe_url'
    | 'dns_lookup_failed'
    | 'unsafe_ip'
    | 'invalid_redirect'
    | 'too_many_redirects'
    | 'response_too_large'
    | 'timeout'
    | 'aborted'
    | 'network_error';

export class UpstreamFetchError extends Error {
    readonly code: UpstreamFetchErrorCode;
    readonly status: number;

    constructor(code: UpstreamFetchErrorCode, message: string, status: number, options?: { cause?: unknown }) {
        super(message, options);
        this.name = 'UpstreamFetchError';
        this.code = code;
        this.status = status;
    }
}

export type ResolvedPublicAddress = {
    address: string;
    family: 4 | 6;
};

export type UpstreamDnsLookup = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export type UpstreamTransportRequest = {
    url: URL;
    resolvedAddress: ResolvedPublicAddress;
    method: string;
    headers: Headers;
    body: Buffer | null;
    timeoutMs: number;
    maxResponseBytes: number;
    signal?: AbortSignal;
};

export type UpstreamTransportResponse = {
    status: number;
    statusText: string;
    headers: Headers;
    body: ReadableStream<Uint8Array> | null;
};

export type UpstreamTransport = (request: UpstreamTransportRequest) => Promise<UpstreamTransportResponse>;

export type SafeServerFetchOptions = {
    allowedProtocols?: readonly ('http:' | 'https:')[];
    allowedPorts?: readonly string[];
    maxUrlLength?: number;
    maxRedirects?: number;
    maxResponseBytes?: number;
    timeoutMs?: number;
    validateUrl?: (url: URL) => string | void;
    lookup?: UpstreamDnsLookup;
    transport?: UpstreamTransport;
};

function isRedirectStatus(status: number): boolean {
    return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function isNullBodyStatus(status: number): boolean {
    return status === 101 || status === 204 || status === 205 || status === 304;
}

function headersFromIncoming(incoming: IncomingHttpHeaders): Headers {
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
            for (const entry of value) {
                headers.append(key, entry);
            }
        } else {
            headers.set(key, value);
        }
    }
    return headers;
}

function headersToNodeRecord(headers: Headers): Record<string, string> {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => {
        record[key] = value;
    });
    return record;
}

export function createPinnedLookup(resolved: ResolvedPublicAddress): LookupFunction {
    return (_hostname, options, callback) => {
        const wantsAll = typeof options === 'object' && options !== null && Boolean(options.all);
        if (wantsAll) {
            (
                callback as (
                    err: NodeJS.ErrnoException | null,
                    addresses: Array<{ address: string; family: number }>
                ) => void
            )(null, [{ address: resolved.address, family: resolved.family }]);
            return;
        }
        (callback as (err: NodeJS.ErrnoException | null, address: string, family: number) => void)(
            null,
            resolved.address,
            resolved.family
        );
    };
}

function assertSafeTargetUrl(rawUrl: string, options: SafeServerFetchOptions): URL {
    const urlOptions: PublicHttpUrlValidationOptions = {
        allowImplicitHttps: false,
        allowedProtocols: options.allowedProtocols ?? ['https:', 'http:'],
        allowedPorts: options.allowedPorts,
        maxLength: options.maxUrlLength
    };
    const safety = validatePublicHttpUrl(rawUrl, urlOptions);
    if (!safety.ok) {
        throw new UpstreamFetchError('unsafe_url', safety.reason, 400);
    }

    const parsed = new URL(rawUrl);
    if (options.validateUrl) {
        const customError = options.validateUrl(parsed);
        if (typeof customError === 'string' && customError.trim()) {
            throw new UpstreamFetchError('unsafe_url', customError.trim(), 400);
        }
    }

    return parsed;
}

async function resolveAndValidatePublicAddress(
    url: URL,
    lookup: UpstreamDnsLookup
): Promise<ResolvedPublicAddress> {
    const hostname = normalizeHostname(url.hostname);
    const literalFamily = isIP(hostname);
    if (literalFamily === 4 || literalFamily === 6) {
        if (!isPublicNetworkAddress(hostname)) {
            throw new UpstreamFetchError('unsafe_ip', '目标 URL 不允许指向内网或保留 IP 地址。', 400);
        }
        return { address: hostname, family: literalFamily };
    }

    let records: Array<{ address: string; family: number }>;
    try {
        records = await lookup(hostname);
    } catch (error) {
        throw new UpstreamFetchError('dns_lookup_failed', '无法解析目标 URL 域名。', 502, { cause: error });
    }

    const validRecords = records.filter(
        (entry): entry is ResolvedPublicAddress => entry.family === 4 || entry.family === 6
    );
    if (
        validRecords.length === 0 ||
        validRecords.length !== records.length ||
        validRecords.some((entry) => !isPublicNetworkAddress(entry.address))
    ) {
        throw new UpstreamFetchError('unsafe_ip', '目标 URL 域名解析到了内网、保留或无效 IP 地址。', 400);
    }

    return validRecords[0]!;
}

async function normalizeRequestBody(
    body: BodyInit | null | undefined,
    headers: Headers
): Promise<Buffer | null> {
    if (body === undefined || body === null) return null;

    if (typeof body === 'string') {
        return Buffer.from(body);
    }
    if (Buffer.isBuffer(body)) {
        return body;
    }
    if (body instanceof Uint8Array) {
        return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    }
    if (body instanceof ArrayBuffer) {
        return Buffer.from(body);
    }
    if (ArrayBuffer.isView(body)) {
        return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
    }
    if (body instanceof URLSearchParams) {
        if (!headers.has('content-type')) {
            headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
        }
        return Buffer.from(body.toString());
    }

    const serialized = new Response(body);
    const inferredContentType = serialized.headers.get('content-type');
    if (inferredContentType && !headers.has('content-type')) {
        headers.set('content-type', inferredContentType);
    }
    return Buffer.from(await serialized.arrayBuffer());
}

function createBoundedReadableStream(
    source: Readable,
    maxResponseBytes: number,
    onAbort: () => void
): ReadableStream<Uint8Array> {
    let totalBytes = 0;
    let ended = false;

    return new ReadableStream<Uint8Array>({
        start(controller) {
            source.on('data', (chunk: Buffer | string) => {
                if (ended) return;
                const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                totalBytes += buffer.byteLength;
                if (totalBytes > maxResponseBytes) {
                    ended = true;
                    onAbort();
                    controller.error(
                        new UpstreamFetchError(
                            'response_too_large',
                            `上游响应体超过最大大小限制（${maxResponseBytes} 字节）。`,
                            413
                        )
                    );
                    return;
                }
                controller.enqueue(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength));
                if (controller.desiredSize !== null && controller.desiredSize <= 0) {
                    source.pause();
                }
            });

            source.once('end', () => {
                if (ended) return;
                ended = true;
                controller.close();
            });

            source.once('error', (error: Error) => {
                if (ended) return;
                ended = true;
                controller.error(error);
            });
        },
        pull() {
            if (!ended) {
                source.resume();
            }
        },
        cancel() {
            ended = true;
            onAbort();
        }
    });
}

function defaultNodeTransport(req: UpstreamTransportRequest): Promise<UpstreamTransportResponse> {
    return new Promise((resolve, reject) => {
        if (req.signal?.aborted) {
            reject(new UpstreamFetchError('aborted', '上游请求已取消。', 499));
            return;
        }

        const hostname = normalizeHostname(req.url.hostname);
        const isHttps = req.url.protocol === 'https:';
        const headers = new Headers(req.headers);

        if (!headers.has('accept-encoding')) {
            headers.set('accept-encoding', 'identity');
        }
        if (req.body !== null && !headers.has('content-length')) {
            headers.set('content-length', String(req.body.byteLength));
        }

        const requestOptions: RequestOptions = {
            protocol: req.url.protocol,
            hostname,
            port: req.url.port || (isHttps ? '443' : '80'),
            path: `${req.url.pathname}${req.url.search}`,
            method: req.method,
            headers: headersToNodeRecord(headers),
            lookup: createPinnedLookup(req.resolvedAddress)
        };

        let settled = false;
        let activeResponse: IncomingMessage | null = null;
        let activeDecompressor: Readable | null = null;

        const destroyAll = () => {
            activeDecompressor?.destroy();
            activeResponse?.destroy();
            nodeRequest.destroy();
        };

        const cleanupAbortListener = () => {
            if (req.signal) {
                req.signal.removeEventListener('abort', onSignalAbort);
            }
        };

        const fail = (error: UpstreamFetchError) => {
            cleanupAbortListener();
            if (settled) return;
            settled = true;
            destroyAll();
            reject(error);
        };

        const onSignalAbort = () => {
            fail(new UpstreamFetchError('aborted', '上游请求已取消。', 499));
        };

        const nodeRequest = (isHttps ? httpsRequest : httpRequest)(
            requestOptions,
            (response: IncomingMessage) => {
                activeResponse = response;
                const status = response.statusCode ?? 0;
                const statusText = response.statusMessage ?? '';
                const responseHeaders = headersFromIncoming(response.headers);

                if (isRedirectStatus(status) || isNullBodyStatus(status) || req.method === 'HEAD') {
                    response.resume();
                    cleanupAbortListener();
                    if (settled) return;
                    settled = true;
                    resolve({ status, statusText, headers: responseHeaders, body: null });
                    return;
                }

                const declaredLengthHeader = responseHeaders.get('content-length');
                if (declaredLengthHeader !== null) {
                    const declaredLength = Number(declaredLengthHeader);
                    if (Number.isFinite(declaredLength) && declaredLength > req.maxResponseBytes) {
                        fail(
                            new UpstreamFetchError(
                                'response_too_large',
                                `上游响应体超过最大大小限制（${req.maxResponseBytes} 字节）。`,
                                413
                            )
                        );
                        return;
                    }
                }

                const contentEncoding = responseHeaders.get('content-encoding')?.trim().toLowerCase();
                let outputStream: Readable = response;
                if (contentEncoding === 'gzip' || contentEncoding === 'x-gzip') {
                    const gunzip = createGunzip();
                    activeDecompressor = gunzip;
                    response.pipe(gunzip);
                    outputStream = gunzip;
                    responseHeaders.delete('content-encoding');
                    responseHeaders.delete('content-length');
                } else if (contentEncoding === 'deflate') {
                    const inflate = createInflate();
                    activeDecompressor = inflate;
                    response.pipe(inflate);
                    outputStream = inflate;
                    responseHeaders.delete('content-encoding');
                    responseHeaders.delete('content-length');
                } else if (contentEncoding === 'br') {
                    const brotli = createBrotliDecompress();
                    activeDecompressor = brotli;
                    response.pipe(brotli);
                    outputStream = brotli;
                    responseHeaders.delete('content-encoding');
                    responseHeaders.delete('content-length');
                }

                if (activeDecompressor) {
                    let rawBytes = 0;
                    response.on('data', (chunk: Buffer | string) => {
                        const len = Buffer.isBuffer(chunk) ? chunk.byteLength : Buffer.byteLength(chunk);
                        rawBytes += len;
                        if (rawBytes > req.maxResponseBytes) {
                            const tooLarge = new UpstreamFetchError(
                                'response_too_large',
                                `上游压缩响应体超过最大大小限制（${req.maxResponseBytes} 字节）。`,
                                413
                            );
                            response.destroy(tooLarge);
                            activeDecompressor?.destroy(tooLarge);
                            nodeRequest.destroy(tooLarge);
                        }
                    });
                    response.once('error', (error: Error) => {
                        activeDecompressor?.destroy(error);
                    });
                }

                const bodyStream = createBoundedReadableStream(outputStream, req.maxResponseBytes, () => {
                    cleanupAbortListener();
                    destroyAll();
                });

                response.once('end', cleanupAbortListener);
                response.once('close', cleanupAbortListener);

                if (settled) return;
                settled = true;
                resolve({
                    status,
                    statusText,
                    headers: responseHeaders,
                    body: bodyStream
                });
            }
        );

        if (req.signal) {
            req.signal.addEventListener('abort', onSignalAbort, { once: true });
        }

        if (req.timeoutMs > 0) {
            nodeRequest.setTimeout(req.timeoutMs, () => {
                fail(new UpstreamFetchError('timeout', '上游请求超时。', 504));
            });
        }

        nodeRequest.once('error', (error: Error) => {
            if (error instanceof UpstreamFetchError) {
                fail(error);
                return;
            }
            fail(new UpstreamFetchError('network_error', `上游请求失败：${error.message}`, 502, { cause: error }));
        });

        if (req.body && req.body.byteLength > 0) {
            nodeRequest.end(req.body);
        } else {
            nodeRequest.end();
        }
    });
}

function wrapWebStreamWithByteLimit(
    stream: ReadableStream<Uint8Array>,
    maxResponseBytes: number
): ReadableStream<Uint8Array> {
    const reader = stream.getReader();
    let totalBytes = 0;

    return new ReadableStream<Uint8Array>({
        async pull(controller) {
            try {
                const { done, value } = await reader.read();
                if (done) {
                    controller.close();
                    return;
                }
                totalBytes += value.byteLength;
                if (totalBytes > maxResponseBytes) {
                    await reader.cancel().catch(() => {});
                    controller.error(
                        new UpstreamFetchError(
                            'response_too_large',
                            `上游响应体超过最大大小限制（${maxResponseBytes} 字节）。`,
                            413
                        )
                    );
                    return;
                }
                controller.enqueue(value);
            } catch (error) {
                controller.error(error);
            }
        },
        async cancel(reason) {
            await reader.cancel(reason).catch(() => {});
        }
    });
}

function stripSensitiveHeadersForCrossOriginRedirect(headers: Headers): void {
    for (const headerName of SENSITIVE_REDIRECT_HEADERS) {
        headers.delete(headerName);
    }
}

export async function safeServerFetch(
    input: RequestInfo | URL,
    init: RequestInit = {},
    options: SafeServerFetchOptions = {}
): Promise<Response> {
    const lookup: UpstreamDnsLookup =
        options.lookup ?? ((hostname: string) => dnsLookup(hostname, { all: true, verbatim: true }));
    const transport: UpstreamTransport = options.transport ?? defaultNodeTransport;
    const maxRedirects = options.maxRedirects ?? DEFAULT_UPSTREAM_MAX_REDIRECTS;
    const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_UPSTREAM_MAX_RESPONSE_BYTES;
    const timeoutMs = options.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;

    let rawUrl: string;
    let method: string;
    let headers: Headers;
    let bodyInit: BodyInit | null | undefined = init.body;
    let signal: AbortSignal | undefined = init.signal ?? undefined;

    if (input instanceof Request) {
        rawUrl = input.url;
        method = (init.method ?? input.method ?? 'GET').toUpperCase();
        headers = new Headers(input.headers);
        if (init.headers) {
            new Headers(init.headers).forEach((value, key) => headers.set(key, value));
        }
        if (bodyInit === undefined && method !== 'GET' && method !== 'HEAD') {
            bodyInit = input.body;
        }
        if (!signal && input.signal) {
            signal = input.signal;
        }
    } else {
        rawUrl = input instanceof URL ? input.toString() : String(input);
        method = (init.method ?? 'GET').toUpperCase();
        headers = new Headers(init.headers);
    }

    let currentUrl = assertSafeTargetUrl(rawUrl, options);
    let currentMethod = method;
    let currentHeaders = headers;
    let currentBody = await normalizeRequestBody(bodyInit, currentHeaders);

    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
        if (signal?.aborted) {
            throw new UpstreamFetchError('aborted', '上游请求已取消。', 499);
        }

        const resolvedAddress = await resolveAndValidatePublicAddress(currentUrl, lookup);
        const transportResponse = await transport({
            url: currentUrl,
            resolvedAddress,
            method: currentMethod,
            headers: new Headers(currentHeaders),
            body: currentBody,
            timeoutMs,
            maxResponseBytes,
            signal
        });

        if (isRedirectStatus(transportResponse.status)) {
            if (transportResponse.body) {
                await transportResponse.body.cancel().catch(() => {});
            }

            if (init.redirect === 'manual') {
                const manualResponse = new Response(null, {
                    status: transportResponse.status,
                    statusText: transportResponse.statusText,
                    headers: transportResponse.headers
                });
                Object.defineProperty(manualResponse, 'url', { value: currentUrl.toString() });
                return manualResponse;
            }

            if (init.redirect === 'error') {
                throw new UpstreamFetchError('invalid_redirect', '上游请求不允许重定向。', 400);
            }

            if (redirectCount === maxRedirects) {
                throw new UpstreamFetchError('too_many_redirects', '上游请求重定向次数过多。', 400);
            }

            const location = transportResponse.headers.get('location');
            if (!location) {
                throw new UpstreamFetchError('invalid_redirect', '上游重定向缺少目标地址。', 502);
            }

            let nextUrlRaw: string;
            try {
                nextUrlRaw = new URL(location, currentUrl).toString();
            } catch {
                throw new UpstreamFetchError('invalid_redirect', '上游重定向目标地址无效。', 400);
            }

            const nextUrl = assertSafeTargetUrl(nextUrlRaw, options);
            const nextHeaders = new Headers(currentHeaders);
            if (nextUrl.origin !== currentUrl.origin) {
                stripSensitiveHeadersForCrossOriginRedirect(nextHeaders);
            }

            if (
                transportResponse.status === 303 ||
                ((transportResponse.status === 301 || transportResponse.status === 302) && currentMethod === 'POST')
            ) {
                currentMethod = 'GET';
                currentBody = null;
                nextHeaders.delete('content-length');
                nextHeaders.delete('content-type');
                nextHeaders.delete('transfer-encoding');
            }

            currentUrl = nextUrl;
            currentHeaders = nextHeaders;
            continue;
        }

        const declaredLengthHeader = transportResponse.headers.get('content-length');
        if (declaredLengthHeader !== null) {
            const declaredLength = Number(declaredLengthHeader);
            if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
                if (transportResponse.body) {
                    await transportResponse.body.cancel().catch(() => {});
                }
                throw new UpstreamFetchError(
                    'response_too_large',
                    `上游响应体超过最大大小限制（${maxResponseBytes} 字节）。`,
                    413
                );
            }
        }

        const rawBody =
            isNullBodyStatus(transportResponse.status) || currentMethod === 'HEAD'
                ? null
                : transportResponse.body;
        const finalBody =
            rawBody && options.transport
                ? wrapWebStreamWithByteLimit(rawBody, maxResponseBytes)
                : rawBody;

        const webResponse = new Response(finalBody, {
            status: transportResponse.status,
            statusText: transportResponse.statusText,
            headers: transportResponse.headers
        });
        Object.defineProperty(webResponse, 'url', { value: currentUrl.toString() });
        return webResponse;
    }

    throw new UpstreamFetchError('too_many_redirects', '上游请求重定向次数过多。', 400);
}

export function createSafeServerFetch(options: SafeServerFetchOptions = {}): typeof fetch {
    return (input: RequestInfo | URL, init?: RequestInit) => safeServerFetch(input, init, options);
}
