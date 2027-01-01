import { NextRequest, NextResponse } from 'next/server';
import { isEnabledEnvFlag } from '@/lib/connection-policy';
import { safeServerFetch, UpstreamFetchError } from '@/lib/server/upstream-fetch';
import { validatePublicHttpUrl } from '@/lib/server-url-safety';

export const runtime = 'nodejs';

export const MAX_IMAGE_PROXY_BYTES = 30 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 20_000;

const ALLOWED_IMAGE_CONTENT_TYPES = new Set([
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'image/avif',
    'image/bmp',
    'image/x-icon',
    'image/vnd.microsoft.icon',
    'application/octet-stream'
]);

const ACTIVE_MARKUP_SNIFF_PATTERN = /^(?:\ufeff)?\s*(?:<\?xml\b|<svg\b|<!doctype\s+html\b|<html\b|<script\b)/iu;

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
    const body = new ArrayBuffer(buffer.byteLength);
    new Uint8Array(body).set(buffer);
    return body;
}

export function parseRemoteImageUrl(rawUrl: string | null): URL | string {
    if (!rawUrl || rawUrl.length > 8192) return '缺少或无效的图片 URL。';

    const safety = validatePublicHttpUrl(rawUrl, {
        allowImplicitHttps: false,
        allowedProtocols: ['https:', 'http:'],
        allowedPorts: ['80', '443'],
        maxLength: 8192
    });
    if (!safety.ok) {
        return safety.reason;
    }

    try {
        return new URL(rawUrl);
    } catch {
        return '图片 URL 格式无效。';
    }
}

function looksLikeActiveMarkup(buffer: Buffer): boolean {
    const head = buffer.subarray(0, 256).toString('utf8');
    return ACTIVE_MARKUP_SNIFF_PATTERN.test(head);
}

export async function GET(request: NextRequest) {
    if (
        isEnabledEnvFlag(
            process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
        )
    ) {
        return NextResponse.json({ error: '当前部署启用了客户端直链优先，服务器图片代理不可用。' }, { status: 400 });
    }

    const parsed = parseRemoteImageUrl(request.nextUrl.searchParams.get('url'));
    if (typeof parsed === 'string') {
        return NextResponse.json({ error: parsed }, { status: 400 });
    }

    let upstream: Response;
    try {
        upstream = await safeServerFetch(
            parsed.toString(),
            {
                method: 'GET',
                headers: {
                    Accept: 'image/png,image/jpeg,image/webp,image/gif,image/avif,*/*;q=0.5',
                    'User-Agent': 'gpt-image-playground-image-proxy/1.0'
                },
                signal: request.signal
            },
            {
                allowedProtocols: ['https:', 'http:'],
                allowedPorts: ['80', '443'],
                maxUrlLength: 8192,
                maxRedirects: MAX_REDIRECTS,
                maxResponseBytes: MAX_IMAGE_PROXY_BYTES,
                timeoutMs: FETCH_TIMEOUT_MS,
                validateUrl: (hopUrl) => {
                    const checked = parseRemoteImageUrl(hopUrl.toString());
                    return typeof checked === 'string' ? checked : undefined;
                }
            }
        );
    } catch (error) {
        if (error instanceof UpstreamFetchError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        return NextResponse.json(
            { error: `远程图片请求失败：${error instanceof Error ? error.message : String(error)}` },
            { status: 502 }
        );
    }

    if (upstream.status < 200 || upstream.status >= 300) {
        await upstream.body?.cancel().catch(() => {});
        return NextResponse.json({ error: `远程图片请求失败：HTTP ${upstream.status}` }, { status: 502 });
    }

    const contentType = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || '';
    if (contentType === 'image/svg+xml') {
        await upstream.body?.cancel().catch(() => {});
        return NextResponse.json({ error: '出于安全原因，禁止代理 SVG 图片内容。' }, { status: 415 });
    }
    if (contentType && !ALLOWED_IMAGE_CONTENT_TYPES.has(contentType)) {
        await upstream.body?.cancel().catch(() => {});
        return NextResponse.json({ error: '远程 URL 返回的不是受支持的图片内容。' }, { status: 415 });
    }

    let bodyBuffer: Buffer;
    try {
        bodyBuffer = Buffer.from(await upstream.arrayBuffer());
    } catch (error) {
        if (error instanceof UpstreamFetchError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        return NextResponse.json(
            { error: `远程图片响应失败：${error instanceof Error ? error.message : String(error)}` },
            { status: 502 }
        );
    }

    if (bodyBuffer.byteLength > MAX_IMAGE_PROXY_BYTES) {
        return NextResponse.json({ error: '远程图片超过大小限制。' }, { status: 413 });
    }

    if ((!contentType || contentType === 'application/octet-stream') && looksLikeActiveMarkup(bodyBuffer)) {
        return NextResponse.json({ error: '出于安全原因，禁止代理 SVG 或 HTML 内容。' }, { status: 415 });
    }

    return new NextResponse(bufferToArrayBuffer(bodyBuffer), {
        status: 200,
        headers: {
            'Cache-Control': 'private, max-age=300',
            'Content-Length': bodyBuffer.byteLength.toString(),
            'Content-Type': contentType || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
            'Cross-Origin-Resource-Policy': 'same-origin'
        }
    });
}
