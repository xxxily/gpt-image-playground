import { generateShortIdPrefixed } from '@/lib/id';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import { buildBasePrefix } from '@/lib/sync/key-validation';
import type { ManifestImageEntry, SnapshotManifest } from '@/lib/sync/manifest';
import type { SyncProviderConfig } from '@/lib/sync/provider-config';
import type { SyncResult } from '@/lib/sync/results';

export type SignOperation = {
    method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
    key: string;
    contentType?: string;
    sha256?: string;
};

export type SignResponse = {
    urls: Array<{ key: string; method: string; url: string }>;
};

export type ListResponse = {
    prefix: string;
    count: number;
    objects: Array<{ key: string; size: number; lastModified: string }>;
};

export type ImageSyncPreview = {
    operation: 'upload' | 'restore';
    totalImages: number;
    pendingImages: number;
    skippedImages: number;
    force: boolean;
    since?: number;
    manifestKey?: string;
    snapshotId?: string;
    manifestCreatedAt?: number;
};

export type S3StatusResponse = {
    configured: boolean;
    endpoint?: string;
    region?: string;
    bucket?: string;
    forcePathStyle?: boolean;
    allowRemoteDeletion?: boolean;
    rootPrefix?: string;
    profileId?: string;
    basePrefix?: string;
    message?: string;
    envVarsPresent?: Array<{ name: string; present: boolean }>;
};

export type S3ConnectionTestResponse = {
    ok: boolean;
    message?: string;
    error?: string;
    bucket?: string;
    basePrefix?: string;
    config?: Omit<SyncProviderConfig['s3'], 'accessKeyId' | 'secretAccessKey' | 'requestMode'> & { basePrefix: string };
};

export type S3RequestOptions = {
    config?: SyncProviderConfig | null;
};

export type S3TransportMode = 'direct' | 'desktop' | 'server';

export type DesktopS3HeadResponse = {
    contentLength?: number;
    metadata?: Record<string, string>;
};

export type DesktopS3GetResponse = {
    bytes: number[];
    contentType: string;
};

export type SyncResultContext = Pick<
    SyncResult,
    'operation' | 'mode' | 'manifestKey' | 'snapshotId' | 'manifestCreatedAt' | 'bucket' | 'basePrefix' | 'startedAt'
>;

export type HistoryAssetReference = {
    filename: string;
    path?: string;
    role: NonNullable<ManifestImageEntry['role']>;
    referencedBy: NonNullable<ManifestImageEntry['referencedBy']>;
};

export type LocalImageCurrentCheckResult = {
    currentFilenames: Set<string>;
    checkedImages: number;
    error?: string;
};

export const CLIENT_SIGNED_URL_EXPIRES_IN_SECONDS = 3600;
export const DEFAULT_BULK_DELETE_IMAGE_LIMIT = 50;
export const DEFAULT_BULK_DELETE_RATIO_LIMIT = 0.5;
export const RESTORE_IMAGE_DOWNLOAD_CONCURRENCY = 4;
export const MOBILE_RESTORE_IMAGE_DOWNLOAD_CONCURRENCY = 1;
export const RESTORE_IMAGE_DOWNLOAD_TIMEOUT_MS = 120000;
export const INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS = 10000;
export const INDEXEDDB_IMAGE_WRITE_TIMEOUT_MS = 45000;
export const RESTORE_IMAGE_WRITE_BATCH_SIZE = 50;
export const SYNC_DEVICE_ID_STORAGE_KEY = STORAGE_KEYS.syncDeviceId;

export function getResultContext(
    config: SyncProviderConfig,
    options?: {
        operation?: SyncResult['operation'];
        mode?: SyncResult['mode'];
        manifest?: SnapshotManifest;
        manifestKey?: string;
        startedAt?: number;
    }
): SyncResultContext {
    const basePrefix = buildBasePrefix(config.s3.profileId, config.s3.prefix);
    return {
        operation: options?.operation,
        mode: options?.mode,
        manifestKey: options?.manifestKey,
        snapshotId: options?.manifest?.snapshotId,
        manifestCreatedAt: options?.manifest?.createdAt,
        bucket: config.s3.bucket,
        basePrefix,
        startedAt: options?.startedAt
    };
}

export function applyResultContext(result: SyncResult, context: SyncResultContext): SyncResult {
    return {
        ...result,
        operation: context.operation ?? result.operation,
        mode: context.mode ?? result.mode,
        manifestKey: context.manifestKey ?? result.manifestKey,
        snapshotId: context.snapshotId ?? result.snapshotId,
        manifestCreatedAt: context.manifestCreatedAt ?? result.manifestCreatedAt,
        bucket: context.bucket ?? result.bucket,
        basePrefix: context.basePrefix ?? result.basePrefix,
        startedAt: context.startedAt ?? result.startedAt
    };
}

export function finishResult(result: SyncResult): SyncResult {
    return { ...result, completedAt: Date.now() };
}

export function addDebugEntry(
    result: SyncResult,
    step: string,
    message: string,
    options?: { filename?: string; startedAt?: number }
): SyncResult {
    const at = Date.now();
    const debug = [
        ...(result.debug ?? []),
        {
            at,
            step,
            message,
            ...(options?.filename && { filename: options.filename }),
            ...(options?.startedAt && { elapsedMs: at - options.startedAt })
        }
    ].slice(-12);
    return { ...result, debug };
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timeout: ReturnType<typeof globalThis.setTimeout> | undefined;
    try {
        return await Promise.race([
            promise,
            new Promise<never>((_, reject) => {
                timeout = globalThis.setTimeout(() => reject(new Error(message)), timeoutMs);
            })
        ]);
    } finally {
        if (timeout !== undefined) globalThis.clearTimeout(timeout);
    }
}

export async function runWithConcurrency<T>(
    items: readonly T[],
    concurrency: number,
    worker: (item: T, index: number) => Promise<void>
): Promise<void> {
    if (items.length === 0) return;

    let nextIndex = 0;
    const workerCount = Math.min(Math.max(1, concurrency), items.length);

    await Promise.all(
        Array.from({ length: workerCount }, async () => {
            while (true) {
                const currentIndex = nextIndex;
                nextIndex += 1;
                if (currentIndex >= items.length) return;
                const item = items[currentIndex];
                await worker(item, currentIndex);
            }
        })
    );
}

function createSyncDeviceId(): string {
    return generateShortIdPrefixed('device');
}

export function getOrCreateSyncDeviceId(): string {
    if (typeof window === 'undefined') return createSyncDeviceId();

    try {
        const existing = localStorage.getItem(SYNC_DEVICE_ID_STORAGE_KEY);
        if (existing) return existing;
        const next = createSyncDeviceId();
        localStorage.setItem(SYNC_DEVICE_ID_STORAGE_KEY, next);
        return next;
    } catch {
        return createSyncDeviceId();
    }
}
