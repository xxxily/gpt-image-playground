import { loadConfig } from '@/lib/config';
import { desktopProxyConfigFromAppConfig } from '@/lib/desktop-config';
import { invokeDesktopCommand } from '@/lib/desktop-runtime';
import { buildBasePrefix } from '@/lib/sync/key-validation';
import type { SyncProviderConfig } from '@/lib/sync/provider-config';
import {
    RESTORE_IMAGE_DOWNLOAD_TIMEOUT_MS,
    type DesktopS3GetResponse,
    type DesktopS3HeadResponse,
    type ListResponse,
    type S3ConnectionTestResponse
} from '@/lib/sync/client/types';

function getDesktopProxyConfig() {
    return desktopProxyConfigFromAppConfig(loadConfig());
}

export async function testS3ConnectionViaServer(): Promise<S3ConnectionTestResponse> {
    const response = await fetch('/api/storage/s3/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
    });
    const payload = await response.json().catch(() => ({ ok: false, error: 'Failed to test S3 connection.' }));
    if (!response.ok) {
        return {
            ok: false,
            error: typeof payload.error === 'string' ? payload.error : `S3 test failed with status ${response.status}`
        };
    }
    return payload as S3ConnectionTestResponse;
}

export async function fetchSignedUrlThroughDesktop(url: string): Promise<Blob> {
    const response = await invokeDesktopCommand<DesktopS3GetResponse>('proxy_s3_get', {
        url,
        proxyConfig: getDesktopProxyConfig()
    });
    return new Blob([new Uint8Array(response.bytes)], { type: response.contentType || 'application/octet-stream' });
}

export async function uploadSignedUrlThroughDesktop(url: string, blob: Blob, sha256?: string): Promise<void> {
    await invokeDesktopCommand<void>('proxy_s3_put', {
        url,
        bytes: Array.from(new Uint8Array(await blob.arrayBuffer())),
        contentType: blob.type || 'application/octet-stream',
        sha256,
        proxyConfig: getDesktopProxyConfig()
    });
}

export async function deleteSignedUrlThroughDesktop(url: string): Promise<void> {
    await invokeDesktopCommand<void>('proxy_s3_delete', {
        url,
        proxyConfig: getDesktopProxyConfig()
    });
}

export async function headSignedUrlThroughDesktop(url: string): Promise<DesktopS3HeadResponse> {
    return invokeDesktopCommand<DesktopS3HeadResponse>('proxy_s3_head', {
        url,
        proxyConfig: getDesktopProxyConfig()
    });
}

export async function headObjectThroughServer(
    key: string
): Promise<{ contentLength?: number; metadata?: Record<string, string> } | null> {
    const response = await fetch('/api/storage/s3/object', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'HEAD', key })
    });

    if (response.status === 404) return null;
    const payload = (await response.json().catch(() => null)) as
        | { contentLength?: number; metadata?: Record<string, string>; error?: string }
        | null;
    if (!response.ok) {
        throw new Error(payload?.error || `S3 server relay HEAD failed with status ${response.status}`);
    }
    return { contentLength: payload?.contentLength, metadata: payload?.metadata };
}

export async function uploadObjectThroughServer(key: string, blob: Blob, sha256?: string): Promise<void> {
    const headers = new Headers({
        'Content-Type': blob.type || 'application/octet-stream',
        'x-sync-object-key': key
    });
    if (sha256) headers.set('x-amz-meta-sha256', sha256);

    const response = await fetch('/api/storage/s3/object', {
        method: 'PUT',
        headers,
        body: blob
    });
    if (!response.ok) {
        const payload = await response
            .json()
            .catch(() => ({ error: `S3 server relay PUT failed with status ${response.status}` }));
        throw new Error(
            typeof payload.error === 'string'
                ? payload.error
                : `S3 server relay PUT failed with status ${response.status}`
        );
    }
}

export async function deleteObjectThroughServer(key: string): Promise<void> {
    const response = await fetch('/api/storage/s3/object', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key })
    });
    if (!response.ok) {
        const payload = await response
            .json()
            .catch(() => ({ error: `S3 server relay DELETE failed with status ${response.status}` }));
        throw new Error(
            typeof payload.error === 'string'
                ? payload.error
                : `S3 server relay DELETE failed with status ${response.status}`
        );
    }
}

export async function downloadObjectThroughServer(key: string): Promise<Blob> {
    const params = new URLSearchParams({ key });

    const response = await fetch(`/api/storage/s3/object?${params.toString()}`);
    if (!response.ok) {
        const payload = await response
            .json()
            .catch(() => ({ error: `S3 server relay GET failed with status ${response.status}` }));
        throw new Error(
            typeof payload.error === 'string'
                ? payload.error
                : `S3 server relay GET failed with status ${response.status}`
        );
    }
    return response.blob();
}

export function parseListObjectsXml(
    xmlText: string
): { objects: ListResponse['objects']; nextContinuationToken?: string } {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const contents = Array.from(doc.getElementsByTagName('Contents'));
    const objects = contents.flatMap((node): ListResponse['objects'] => {
        const key = node.getElementsByTagName('Key')[0]?.textContent || '';
        const sizeText = node.getElementsByTagName('Size')[0]?.textContent || '';
        const lastModified = node.getElementsByTagName('LastModified')[0]?.textContent || '';
        const size = Number(sizeText);
        if (!key || !Number.isFinite(size) || !lastModified) return [];
        return [{ key, size, lastModified }];
    });
    const nextContinuationToken = doc.getElementsByTagName('NextContinuationToken')[0]?.textContent || undefined;
    return { objects, nextContinuationToken };
}

export async function listObjectsThroughDesktop(
    config: SyncProviderConfig,
    prefix: string,
    signListUrl: (config: SyncProviderConfig, prefix: string, continuationToken?: string) => Promise<string>
): Promise<ListResponse> {
    const objects: ListResponse['objects'] = [];
    let continuationToken: string | undefined;

    do {
        const url = await signListUrl(config, prefix, continuationToken);
        const text = await (await fetchSignedUrlThroughDesktop(url)).text();
        const parsed = parseListObjectsXml(text);
        objects.push(...parsed.objects);
        continuationToken = parsed.nextContinuationToken;
    } while (continuationToken);

    return { prefix: buildBasePrefix(config.s3.profileId, config.s3.prefix), count: objects.length, objects };
}

export async function listObjectsThroughServer(prefix: string): Promise<ListResponse> {
    const response = await fetch('/api/storage/s3/list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefix })
    });
    const payload = await response
        .json()
        .catch(() => ({ error: `S3 server relay list failed with status ${response.status}` }));
    if (!response.ok) {
        throw new Error(
            typeof payload.error === 'string'
                ? payload.error
                : `S3 server relay list failed with status ${response.status}`
        );
    }
    return payload as ListResponse;
}

export async function uploadToSignedUrl(url: string, blob: Blob, sha256?: string): Promise<void> {
    const headers = new Headers({ 'Content-Type': blob.type || 'application/octet-stream' });
    if (sha256) headers.set('x-amz-meta-sha256', sha256);

    const res = await fetch(url, { method: 'PUT', body: blob, headers });
    if (!res.ok) {
        throw new Error(`Upload failed with status ${res.status}`);
    }
}

export async function downloadFromSignedUrl(url: string): Promise<Blob> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timeout = controller
        ? globalThis.setTimeout(() => controller.abort(), RESTORE_IMAGE_DOWNLOAD_TIMEOUT_MS)
        : undefined;

    try {
        const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
        if (!res.ok) {
            throw new Error(`Download failed with status ${res.status}`);
        }
        return await res.blob();
    } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
            throw new Error(`Download timed out after ${Math.round(RESTORE_IMAGE_DOWNLOAD_TIMEOUT_MS / 1000)}s`);
        }
        throw error;
    } finally {
        if (timeout !== undefined) globalThis.clearTimeout(timeout);
    }
}
