import { appendDesktopAppGuidance, isLikelyWebDirectAccessError } from '@/lib/desktop-guidance';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import {
    deleteObjectThroughServer,
    deleteSignedUrlThroughDesktop,
    downloadFromSignedUrl,
    downloadObjectThroughServer,
    fetchSignedUrlThroughDesktop,
    headObjectThroughServer,
    headSignedUrlThroughDesktop,
    listObjectsThroughDesktop,
    listObjectsThroughServer,
    testS3ConnectionViaServer,
    uploadObjectThroughServer,
    uploadSignedUrlThroughDesktop,
    uploadToSignedUrl
} from '@/lib/sync/client/s3-relay';
import {
    CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS,
    type ListResponse,
    type S3ConnectionTestResponse,
    type S3RequestOptions,
    type S3StatusResponse,
    type S3TransportMode,
    type SignOperation,
    type SignResponse
} from '@/lib/sync/client/types';
import { buildBasePrefix, validateObjectKey } from '@/lib/sync/key-validation';
import type { SnapshotManifest } from '@/lib/sync/manifest';
import {
    isS3SyncConfigConfigured,
    loadSyncConfig,
    type S3SyncRequestMode,
    type SyncProviderConfig
} from '@/lib/sync/provider-config';
import { verifyManifestRoundtrip } from '@/lib/sync/snapshot';
import type { StorageObjectMetadata, StorageProvider } from '@/lib/sync/storage-provider';
import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadBucketCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    PutObjectCommand,
    S3Client
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

function resolveRequestConfig(config?: SyncProviderConfig | null): SyncProviderConfig | null {
    return config ?? loadSyncConfig();
}

function getS3ConfigPayload(config?: SyncProviderConfig | null): SyncProviderConfig['s3'] | undefined {
    const resolved = resolveRequestConfig(config);
    if (!resolved || !isS3SyncConfigConfigured(resolved.s3)) return undefined;
    return resolved.s3;
}

function createBrowserS3Client(config: SyncProviderConfig): S3Client {
    return new S3Client({
        endpoint: config.s3.endpoint,
        region: config.s3.region || 'us-east-1',
        credentials: {
            accessKeyId: config.s3.accessKeyId,
            secretAccessKey: config.s3.secretAccessKey
        },
        forcePathStyle: config.s3.forcePathStyle
    });
}

export function resolveS3TransportMode(
    config: SyncProviderConfig,
    requestMode?: S3SyncRequestMode
): S3TransportMode {
    if (isTauriDesktop()) return 'desktop';
    return (requestMode ?? config.s3.requestMode) === 'server' ? 'server' : 'direct';
}

function buildS3DirectAccessError(message: string): string {
    const guidance =
        '如当前 Web 部署未开启 CLIENT_DIRECT_LINK_PRIORITY，且服务端已配置 S3 环境变量，也可以在系统设置的云存储同步中手动切换为“服务器中转”后重试。';
    return appendDesktopAppGuidance(
        `云存储直连失败：对象存储端点可能不支持当前站点的 CORS 跨域访问。原始错误: ${message} ${guidance}`
    );
}

export function normalizeS3Error(error: unknown, transportMode: S3TransportMode): string {
    const message = error instanceof Error ? error.message : String(error);
    if (transportMode === 'direct' && isLikelyWebDirectAccessError(message)) {
        return buildS3DirectAccessError(message);
    }
    return message;
}

export async function fetchS3Status(options?: S3RequestOptions): Promise<S3StatusResponse> {
    const resolvedConfig = resolveRequestConfig(options?.config);
    const s3Config = resolvedConfig && isS3SyncConfigConfigured(resolvedConfig.s3) ? resolvedConfig.s3 : undefined;

    if (resolvedConfig && s3Config && resolvedConfig.s3.requestMode !== 'server') {
        return {
            configured: true,
            endpoint: s3Config.endpoint,
            region: s3Config.region,
            bucket: s3Config.bucket,
            forcePathStyle: s3Config.forcePathStyle,
            allowRemoteDeletion: s3Config.allowRemoteDeletion,
            rootPrefix: s3Config.prefix,
            profileId: s3Config.profileId,
            basePrefix: buildBasePrefix(s3Config.profileId, s3Config.prefix)
        };
    }

    const response = await fetch('/api/storage/s3/status');
    if (!response.ok) {
        const payload = await response.json().catch(() => ({ error: 'Failed to load S3 status.' }));
        const message = typeof payload.error === 'string' ? payload.error : 'Failed to load S3 status.';
        throw new Error(message);
    }
    return response.json() as Promise<S3StatusResponse>;
}

async function signListObjectsUrl(
    config: SyncProviderConfig,
    prefix: string,
    continuationToken?: string
): Promise<string> {
    const s3Config = getS3ConfigPayload(config);
    if (!s3Config) {
        throw new Error('Network object storage is not configured. Configure S3-compatible storage in Settings first.');
    }

    const client = createBrowserS3Client(config);
    return getSignedUrl(
        client,
        new ListObjectsV2Command({
            Bucket: s3Config.bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken
        }),
        { expiresIn: CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS }
    );
}

export async function testS3Connection(options?: S3RequestOptions): Promise<S3ConnectionTestResponse> {
    const resolvedConfig = resolveRequestConfig(options?.config);
    const s3Config = resolvedConfig && isS3SyncConfigConfigured(resolvedConfig.s3) ? resolvedConfig.s3 : undefined;
    if (s3Config && resolvedConfig) {
        try {
            const transportMode = resolveS3TransportMode(resolvedConfig);
            if (transportMode === 'server') {
                return testS3ConnectionViaServer();
            }
            if (transportMode === 'desktop') {
                const listUrl = await signListObjectsUrl(
                    resolvedConfig,
                    `${buildBasePrefix(s3Config.profileId, s3Config.prefix)}/`
                );
                await fetchSignedUrlThroughDesktop(listUrl);
            } else {
                const client = createBrowserS3Client(resolvedConfig);
                await client.send(new HeadBucketCommand({ Bucket: s3Config.bucket }));
            }
            return {
                ok: true,
                message: 'S3 connection successful.',
                bucket: s3Config.bucket,
                basePrefix: buildBasePrefix(s3Config.profileId, s3Config.prefix),
                config: {
                    endpoint: s3Config.endpoint,
                    region: s3Config.region,
                    bucket: s3Config.bucket,
                    forcePathStyle: s3Config.forcePathStyle,
                    allowRemoteDeletion: s3Config.allowRemoteDeletion,
                    prefix: s3Config.prefix,
                    profileId: s3Config.profileId,
                    basePrefix: buildBasePrefix(s3Config.profileId, s3Config.prefix)
                }
            };
        } catch (err: unknown) {
            return { ok: false, error: normalizeS3Error(err, resolveS3TransportMode(resolvedConfig)) };
        }
    }

    return testS3ConnectionViaServer();
}

export async function signOperations(
    ops: SignOperation[],
    basePrefix: string,
    config: SyncProviderConfig
): Promise<SignResponse> {
    const s3Config = getS3ConfigPayload(config);
    const urls: SignResponse['urls'] = [];

    if (!s3Config) {
        throw new Error('Network object storage is not configured. Configure S3-compatible storage in Settings first.');
    }

    const client = createBrowserS3Client(config);

    for (const op of ops) {
        if (op.method !== 'PUT' && op.method !== 'GET' && op.method !== 'HEAD' && op.method !== 'DELETE') {
            throw new Error(`Unsupported operation method: ${op.method}`);
        }
        const keyValidation = validateObjectKey(op.key, basePrefix);
        if (!keyValidation.valid) {
            throw new Error(`Invalid object key "${op.key}": ${keyValidation.reason}`);
        }

        let url: string;
        if (op.method === 'PUT') {
            url = await getSignedUrl(
                client,
                new PutObjectCommand({
                    Bucket: s3Config.bucket,
                    Key: op.key,
                    ContentType: op.contentType || 'application/octet-stream',
                    Metadata: op.sha256 ? { sha256: op.sha256 } : undefined
                }),
                { expiresIn: CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS }
            );
        } else if (op.method === 'GET') {
            url = await getSignedUrl(
                client,
                new GetObjectCommand({ Bucket: s3Config.bucket, Key: op.key }),
                { expiresIn: CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS }
            );
        } else if (op.method === 'HEAD') {
            url = await getSignedUrl(
                client,
                new HeadObjectCommand({ Bucket: s3Config.bucket, Key: op.key }),
                { expiresIn: CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS }
            );
        } else {
            url = await getSignedUrl(
                client,
                new DeleteObjectCommand({ Bucket: s3Config.bucket, Key: op.key }),
                { expiresIn: CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS }
            );
        }
        urls.push({ key: op.key, method: op.method, url });
    }

    return { urls };
}

export async function uploadObject(
    config: SyncProviderConfig,
    key: string,
    blob: Blob,
    sha256: string | undefined,
    transportMode: S3TransportMode,
    basePrefix: string
): Promise<void> {
    try {
        if (transportMode === 'server') {
            await uploadObjectThroughServer(key, blob, sha256);
            return;
        }

        const signResponse = await signOperations(
            [{ method: 'PUT', key, contentType: blob.type || 'application/octet-stream', sha256 }],
            basePrefix,
            config
        );
        const url = signResponse.urls[0]?.url;
        if (!url) throw new Error('Missing signed URL for object upload.');
        if (transportMode === 'desktop') {
            await uploadSignedUrlThroughDesktop(url, blob, sha256);
            return;
        }
        await uploadToSignedUrl(url, blob, sha256);
    } catch (error) {
        throw new Error(normalizeS3Error(error, transportMode));
    }
}

export async function headObject(
    config: SyncProviderConfig,
    key: string,
    transportMode: S3TransportMode,
    basePrefix: string
): Promise<{ contentLength?: number; metadata?: StorageObjectMetadata } | null> {
    try {
        if (transportMode === 'server') {
            return headObjectThroughServer(key);
        }
        if (transportMode === 'desktop') {
            const signResponse = await signOperations([{ method: 'HEAD', key }], basePrefix, config);
            const url = signResponse.urls[0]?.url;
            if (!url) return null;
            return headSignedUrlThroughDesktop(url);
        }

        const client = createBrowserS3Client(config);
        const s3Config = getS3ConfigPayload(config);
        if (!s3Config) return null;
        const response = await client.send(new HeadObjectCommand({ Bucket: s3Config.bucket, Key: key }));
        return { contentLength: response.ContentLength, metadata: response.Metadata };
    } catch {
        return null;
    }
}

export async function downloadObject(
    config: SyncProviderConfig,
    key: string,
    transportMode: S3TransportMode,
    basePrefix: string
): Promise<Blob> {
    try {
        if (transportMode === 'server') {
            return downloadObjectThroughServer(key);
        }

        const signResponse = await signOperations([{ method: 'GET', key }], basePrefix, config);
        const url = signResponse.urls[0]?.url;
        if (!url) throw new Error('Missing signed URL for object download.');
        return transportMode === 'desktop' ? fetchSignedUrlThroughDesktop(url) : downloadFromSignedUrl(url);
    } catch (error) {
        throw new Error(normalizeS3Error(error, transportMode));
    }
}

export async function deleteObject(
    config: SyncProviderConfig,
    key: string,
    transportMode: S3TransportMode,
    basePrefix: string
): Promise<void> {
    try {
        if (transportMode === 'server') {
            await deleteObjectThroughServer(key);
            return;
        }

        const signResponse = await signOperations([{ method: 'DELETE', key }], basePrefix, config);
        const url = signResponse.urls[0]?.url;
        if (!url) throw new Error('Missing signed URL for object deletion.');
        if (transportMode === 'desktop') {
            await deleteSignedUrlThroughDesktop(url);
            return;
        }

        const response = await fetch(url, { method: 'DELETE' });
        if (!response.ok && response.status !== 404) {
            throw new Error(`Delete failed with status ${response.status}`);
        }
    } catch (error) {
        throw new Error(normalizeS3Error(error, transportMode));
    }
}

export async function listObjects(
    config: SyncProviderConfig,
    prefix: string,
    transportMode: S3TransportMode
): Promise<ListResponse> {
    if (transportMode === 'server') {
        return listObjectsThroughServer(prefix);
    }
    if (transportMode === 'desktop') {
        return listObjectsThroughDesktop(config, prefix, signListObjectsUrl);
    }

    const s3Config = getS3ConfigPayload(config);
    if (!s3Config) {
        throw new Error('Network object storage is not configured. Configure S3-compatible storage in Settings first.');
    }

    const client = createBrowserS3Client(config);
    const objects: ListResponse['objects'] = [];
    let continuationToken: string | undefined;

    try {
        do {
            const response = await client.send(
                new ListObjectsV2Command({
                    Bucket: s3Config.bucket,
                    Prefix: prefix,
                    ContinuationToken: continuationToken
                })
            );

            for (const object of response.Contents || []) {
                if (!object.Key || object.Size === undefined || !object.LastModified) continue;
                objects.push({
                    key: object.Key,
                    size: object.Size,
                    lastModified: object.LastModified.toISOString()
                });
            }

            continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
        } while (continuationToken);
    } catch (error) {
        throw new Error(normalizeS3Error(error, transportMode));
    }

    return { prefix, count: objects.length, objects };
}

export function isRemoteObjectCurrent(
    remote: { contentLength?: number; metadata?: Record<string, string> },
    expected: { size?: number; sha256?: string }
): boolean {
    if (expected.size !== undefined && remote.contentLength !== expected.size) return false;
    if (!expected.sha256) return true;

    const remoteSha256 = Object.entries(remote.metadata ?? {}).find(([key]) => key.toLowerCase() === 'sha256')?.[1];

    return remoteSha256 ? remoteSha256 === expected.sha256 : true;
}

export async function objectExists(
    config: SyncProviderConfig,
    key: string,
    expectedSize: number | undefined,
    expectedSha256: string | undefined,
    transportMode: S3TransportMode,
    basePrefix: string
): Promise<boolean> {
    const response = await headObject(config, key, transportMode, basePrefix);
    if (!response) return false;
    return isRemoteObjectCurrent(
        { contentLength: response.contentLength, metadata: response.metadata },
        { size: expectedSize, sha256: expectedSha256 }
    );
}

export function createS3StorageProvider(
    config: SyncProviderConfig,
    options?: { requestMode?: S3SyncRequestMode }
): StorageProvider {
    const basePrefix = buildBasePrefix(config.s3.profileId, config.s3.prefix);
    const transportMode = resolveS3TransportMode(config, options?.requestMode);
    return {
        kind: 's3-compatible',
        displayName: 'S3-compatible object storage',
        putObject: (key, blob, metadata) => uploadObject(config, key, blob, metadata?.sha256, transportMode, basePrefix),
        getObject: (key) => downloadObject(config, key, transportMode, basePrefix),
        headObject: (key) => headObject(config, key, transportMode, basePrefix),
        listObjects: async (prefix) => (await listObjects(config, prefix, transportMode)).objects,
        deleteObject: (key) => deleteObject(config, key, transportMode, basePrefix)
    };
}

export async function listSnapshots(
    config: SyncProviderConfig,
    options?: { requestMode?: S3SyncRequestMode }
): Promise<ListResponse> {
    const basePrefix = buildBasePrefix(config.s3.profileId, config.s3.prefix);
    const transportMode = resolveS3TransportMode(config, options?.requestMode);
    const listed = await listObjects(config, `${basePrefix}/`, transportMode);
    return { prefix: basePrefix, count: listed.count, objects: listed.objects };
}

export function findLatestManifestKey(listResponse: ListResponse): string | null {
    const manifests = listResponse.objects
        .filter((object) => object.key.endsWith('/manifest.json'))
        .sort((a, b) => Date.parse(b.lastModified) - Date.parse(a.lastModified));
    return manifests[0]?.key ?? null;
}

export async function downloadManifestOnly(
    config: SyncProviderConfig,
    manifestKey: string,
    transportMode = resolveS3TransportMode(config)
): Promise<SnapshotManifest> {
    const manifestBlob = await downloadObject(
        config,
        manifestKey,
        transportMode,
        buildBasePrefix(config.s3.profileId, config.s3.prefix)
    );
    const manifestText = await manifestBlob.text();
    const manifest = verifyManifestRoundtrip(JSON.parse(manifestText));
    if (!manifest) {
        throw new Error('Manifest validation failed');
    }
    return manifest;
}

export async function downloadLatestSnapshot(
    config: SyncProviderConfig,
    manifestKey: string
): Promise<{
    manifest: SnapshotManifest;
    imageUrls: Map<string, string>;
}> {
    const transportMode = resolveS3TransportMode(config);
    const manifest = await downloadManifestOnly(config, manifestKey, transportMode);

    if (manifest.images.length === 0 || transportMode === 'server') {
        return { manifest, imageUrls: new Map() };
    }

    const imageSignOps = manifest.images.map((img) => ({
        method: 'GET' as const,
        key: img.objectKey
    }));

    const imageSignResponse = await signOperations(
        imageSignOps,
        buildBasePrefix(config.s3.profileId, config.s3.prefix),
        config
    );

    const imageUrls = new Map<string, string>();
    for (const u of imageSignResponse.urls) {
        imageUrls.set(u.key, u.url);
    }

    return { manifest, imageUrls };
}
