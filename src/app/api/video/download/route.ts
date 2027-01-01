import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { createServerLogger } from '@/lib/server/server-logger';
import {
    VIDEO_DOWNLOAD_MAX_BYTES,
    VIDEO_DOWNLOAD_TIMEOUT_MS,
    buildSafeVideoDownloadFetcher,
    buildServerFetcher,
    ensureAdapter,
    isAllowedVideoDownloadContentType,
    parseJsonBody,
    parseProviderEndpoint,
    validateEndpointUrl,
    validateVideoRemoteDownloadUrl,
    videoErrorResponse
} from '@/lib/video-route-helpers';

const logger = createServerLogger('api.video.download');

export async function POST(request: NextRequest) {
    try {
        const body = await parseJsonBody(request);

        const endpoint = parseProviderEndpoint(body.endpoint);
        if (!endpoint) {
            return NextResponse.json({ error: 'Missing or invalid provider endpoint.' }, { status: 400 });
        }
        const safetyError = validateEndpointUrl(endpoint);
        if (safetyError) return safetyError;

        const providerJobId = typeof body.providerJobId === 'string' ? body.providerJobId.trim() : '';
        const resultRemoteUrl = typeof body.resultRemoteUrl === 'string' ? body.resultRemoteUrl.trim() : '';
        if (!providerJobId && !resultRemoteUrl) {
            return NextResponse.json(
                { error: 'Missing required parameter: providerJobId or resultRemoteUrl.' },
                { status: 400 }
            );
        }

        if (resultRemoteUrl) {
            const remoteUrlError = validateVideoRemoteDownloadUrl(resultRemoteUrl);
            if (remoteUrlError) return remoteUrlError;
        }

        const { adapter, error } = ensureAdapter(endpoint);
        if (error) return error;

        const fetcher = resultRemoteUrl
            ? buildSafeVideoDownloadFetcher(request.signal)
            : buildServerFetcher(endpoint, request.signal, {
                  maxResponseBytes: VIDEO_DOWNLOAD_MAX_BYTES,
                  timeoutMs: VIDEO_DOWNLOAD_TIMEOUT_MS
              });

        const upstream = await adapter!.download(
            {
                endpoint,
                ...(providerJobId ? { providerJobId } : {}),
                ...(resultRemoteUrl ? { resultRemoteUrl } : {})
            },
            fetcher
        );

        if (!upstream.ok) {
            const text = await upstream.text().catch(() => '');
            return NextResponse.json(
                { error: text.slice(0, 1024) || `Upstream download failed with status ${upstream.status}` },
                { status: upstream.status }
            );
        }

        const rawContentType = upstream.headers.get('content-type') || '';
        if (!isAllowedVideoDownloadContentType(rawContentType)) {
            await upstream.body?.cancel().catch(() => {});
            return NextResponse.json(
                { error: 'Upstream video download returned a disallowed media Content-Type.' },
                { status: 415 }
            );
        }

        const normalizedContentType = rawContentType.split(';')[0]?.trim().toLowerCase() || 'application/octet-stream';
        const headers = new Headers({
            'Content-Type': normalizedContentType,
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
            'Content-Disposition': 'attachment',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'Cache-Control': 'no-store'
        });
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) headers.set('content-length', contentLength);
        return new NextResponse(upstream.body, { status: 200, headers });
    } catch (error) {
        logger.error('video download proxy failed', { error });
        return videoErrorResponse(error, 'Failed to download video result.');
    }
}
