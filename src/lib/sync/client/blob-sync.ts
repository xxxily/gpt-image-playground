import { loadConfig } from '@/lib/config';
import { loadCreativeWorkspaceState, saveCreativeWorkspaceState } from '@/lib/creative-workspace-store';
import { db, type ImageRecord } from '@/lib/db';
import { invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import { loadImageHistory, saveImageHistory } from '@/lib/image-history';
import { savePromptHistoryEntries } from '@/lib/prompt-history';
import { saveUserPromptTemplates } from '@/lib/prompt-template-storage';
import {
    buildSyncedImageObjectKey,
    getHistoryAssetsByFilename,
    getScopedHistoryImageFilenames,
    mergeRestoredCreativeWorkspaceState,
    mergeRestoredImageHistory,
    normalizeRestoredImageHistoryForIndexedDb,
    normalizeRestoredVisionTextHistoryForIndexedDb
} from '@/lib/sync/client/merge';
import {
    INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS,
    MOBILE_RESTORE_IMAGE_DOWNLOAD_CONCURRENCY,
    RESTORE_IMAGE_DOWNLOAD_CONCURRENCY,
    withTimeout,
    type LocalImageCurrentCheckResult
} from '@/lib/sync/client/types';
import type { ManifestImageEntry, SnapshotManifest } from '@/lib/sync/manifest';
import type { SyncAutoSyncScopes } from '@/lib/sync/provider-config';
import { computeSHA256 } from '@/lib/sync/snapshot';
import { loadVideoHistory, mergeRestoredVideoHistory, saveVideoHistory } from '@/lib/video-history';
import {
    loadVisionTextHistory,
    mergeRestoredVisionTextHistory,
    saveVisionTextHistory
} from '@/lib/vision-text-history';
import type {
    HistoryImage,
    HistoryImageSyncStatus,
    HistoryMetadata,
    VisionTextHistoryMetadata
} from '@/types/history';
import type { PromptTemplateWithSource } from '@/types/prompt-template';

async function listImageFilenames(): Promise<string[]> {
    const keys = await db.images.toCollection().primaryKeys();
    return keys.filter((key): key is string => typeof key === 'string');
}

async function fetchImageBlob(pathOrUrl: string): Promise<Blob | null> {
    if (typeof fetch !== 'function') return null;

    try {
        const response = await fetch(pathOrUrl, { credentials: 'same-origin' });
        if (!response.ok) return null;
        return response.blob();
    } catch {
        return null;
    }
}

function isBrowserAddressableImagePath(pathOrUrl: string): boolean {
    if (typeof window === 'undefined') return false;

    try {
        const url = new URL(pathOrUrl, window.location.href);
        return ['http:', 'https:', 'blob:', 'data:', 'asset:'].includes(url.protocol);
    } catch {
        return false;
    }
}

function getImageMimeTypeFromFilename(filename: string): string {
    const extension = filename.split('.').pop()?.toLowerCase();
    if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
    if (extension === 'webp') return 'image/webp';
    if (extension === 'gif') return 'image/gif';
    return 'image/png';
}

async function readTauriLocalImageBlob(filename: string): Promise<Blob | null> {
    if (!isTauriDesktop()) return null;

    try {
        const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
            filename,
            customStoragePath: loadConfig().runtime.desktopStoragePath || undefined
        });
        return new Blob([new Uint8Array(bytes)], { type: getImageMimeTypeFromFilename(filename) });
    } catch (error) {
        console.warn('Failed to read local Tauri image for sync:', error);
        return null;
    }
}

export async function getImageBlob(
    filename: string,
    historyImage?: Pick<HistoryImage, 'filename' | 'path'>
): Promise<Blob | null> {
    const record = await db.images.get(filename);
    if (record?.blob) return record.blob;

    if (historyImage?.path) {
        if (isBrowserAddressableImagePath(historyImage.path) && !historyImage.path.startsWith('/api/image/')) {
            const blob = await fetchImageBlob(historyImage.path);
            if (blob) return blob;
        }

        const localBlob = await readTauriLocalImageBlob(filename);
        if (localBlob) return localBlob;
    }

    const localBlob = await readTauriLocalImageBlob(filename);
    if (localBlob) return localBlob;

    return null;
}

export function getRestoreImageDownloadConcurrency(): number {
    if (typeof navigator === 'undefined') return RESTORE_IMAGE_DOWNLOAD_CONCURRENCY;
    const userAgent = navigator.userAgent || '';
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
    const lowCoreCount = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
    return isMobile || lowCoreCount ? MOBILE_RESTORE_IMAGE_DOWNLOAD_CONCURRENCY : RESTORE_IMAGE_DOWNLOAD_CONCURRENCY;
}

function isContentAddressedImageEntry(image: Pick<ManifestImageEntry, 'filename' | 'sha256' | 'objectKey'>): boolean {
    return image.objectKey.endsWith(`/images/${image.sha256}/${image.filename}`);
}

export function isIndexedDbImageRecordCurrent(
    record: Pick<ImageRecord, 'sha256' | 'size' | 'remoteKey' | 'blob'> | null | undefined,
    image: ManifestImageEntry
): boolean {
    if (!record?.blob) return false;
    if (record.sha256 !== image.sha256) return false;
    if (record.size !== undefined && record.size !== image.size) return false;
    if (record.remoteKey && record.remoteKey !== image.objectKey) return false;
    return true;
}

export function isIndexedDbImageRecordProbablyCurrent(
    record: Pick<ImageRecord, 'sha256' | 'size' | 'remoteKey' | 'blob'> | null | undefined,
    image: ManifestImageEntry
): boolean {
    if (!record?.blob) return false;
    if (isIndexedDbImageRecordCurrent(record, image)) return true;
    if (record.sha256 !== undefined && record.sha256 !== image.sha256) return false;
    if (record.remoteKey !== undefined && record.remoteKey !== image.objectKey) return false;
    if (record.size !== undefined && record.size !== image.size) return false;

    const localSize = record.size ?? record.blob.size;
    if (localSize !== image.size) return false;

    // Important mobile-performance guard:
    // Restore skip checks must never read Blob bytes or compute SHA-256 here. That
    // caused Chrome on mobile to stall before downloading or while writing IndexedDB.
    // Cached sha256/remoteKey mismatches are rejected above. For legacy records that
    // predate cached identity metadata, filename (the IndexedDB primary key) plus
    // byte size is the deliberately cheap fallback. New uploads/restores populate
    // sha256/remoteKey, so future checks become exact.
    return true;
}

export function createSyncedImageRecord(image: ManifestImageEntry, blob: Blob): ImageRecord {
    return {
        filename: image.filename,
        blob,
        sha256: image.sha256,
        size: image.size,
        remoteKey: image.objectKey,
        mimeType: image.mimeType,
        syncStatus: 'synced',
        lastModifiedLocal: Date.now()
    };
}

export async function isDownloadedImageBlobCurrent(image: ManifestImageEntry, blob: Blob): Promise<boolean> {
    if (blob.size !== image.size) return false;
    // v3 sync strictly uses content-addressed object keys: /images/{sha256}/{filename}.
    // Reject non-content-addressed legacy keys immediately without scanning Blob bytes.
    return isContentAddressedImageEntry(image);
}

export async function markIndexedDbImagesSyncMetadata(
    images: Iterable<ManifestImageEntry>,
    syncStatus: HistoryImageSyncStatus
): Promise<void> {
    const imagesByFilename = new Map<string, ManifestImageEntry>();
    for (const image of images) {
        if (image.filename.trim()) imagesByFilename.set(image.filename, image);
    }
    if (imagesByFilename.size === 0) return;

    await Promise.all(
        Array.from(imagesByFilename.values()).map((image) =>
            db.images
                .update(image.filename, {
                    sha256: image.sha256,
                    size: image.size,
                    remoteKey: image.objectKey,
                    mimeType: image.mimeType,
                    syncStatus
                })
                .catch(() => 0)
        )
    );
}

export function updateStoredImageHistorySyncStatus(
    filenames: Iterable<string>,
    syncStatus: HistoryImageSyncStatus
): HistoryMetadata[] {
    const filenameSet = new Set(Array.from(filenames).map((filename) => filename.trim()).filter(Boolean));
    if (filenameSet.size === 0) return loadImageHistory().history;

    const currentHistory = loadImageHistory().history;
    const nextHistory = currentHistory.map((entry) => ({
        ...entry,
        images: entry.images.map((image) => (filenameSet.has(image.filename) ? { ...image, syncStatus } : { ...image }))
    }));
    saveImageHistory(nextHistory);
    return nextHistory;
}

export function updateStoredVisionTextHistorySyncStatus(
    filenames: Iterable<string>,
    syncStatus: HistoryImageSyncStatus
): VisionTextHistoryMetadata[] {
    const filenameSet = new Set(Array.from(filenames).map((filename) => filename.trim()).filter(Boolean));
    if (filenameSet.size === 0) return loadVisionTextHistory().history;

    const currentHistory = loadVisionTextHistory().history;
    const nextHistory = currentHistory.map((entry) => {
        const sourceImages = entry.sourceImages.map((image) =>
            filenameSet.has(image.filename) ? { ...image, syncStatus } : { ...image }
        );
        const allSynced = sourceImages.length > 0 && sourceImages.every((image) => image.syncStatus === 'synced');
        const hasConflict = sourceImages.some((image) => image.syncStatus === 'conflict');
        return {
            ...entry,
            sourceImages,
            syncStatus: allSynced ? ('synced' as const) : hasConflict ? ('partial' as const) : entry.syncStatus
        };
    });
    saveVisionTextHistory(nextHistory);
    return nextHistory;
}

function saveRestoredImageHistoryForIndexedDb(
    manifest: SnapshotManifest,
    restoredFilenames: ReadonlySet<string>
): void {
    const restoredHistory = normalizeRestoredImageHistoryForIndexedDb(manifest.imageHistory, restoredFilenames);
    if (restoredHistory.length === 0) return;

    const nextHistory = mergeRestoredImageHistory(loadImageHistory().history, restoredHistory);
    saveImageHistory(nextHistory);
}

function saveRestoredVisionTextHistoryForIndexedDb(
    manifest: SnapshotManifest,
    restoredFilenames: ReadonlySet<string>
): void {
    const restoredHistory = normalizeRestoredVisionTextHistoryForIndexedDb(
        manifest.visionTextHistory ?? [],
        restoredFilenames
    );
    if (restoredHistory.length === 0) return;

    const nextHistory = mergeRestoredVisionTextHistory(loadVisionTextHistory().history, restoredHistory);
    saveVisionTextHistory(nextHistory);
}

export async function restoreNonImageSnapshotSections(manifest: SnapshotManifest): Promise<void> {
    if (manifest.appConfig) {
        const { saveConfig } = await import('@/lib/config');
        saveConfig(manifest.appConfig);
    }

    if (Array.isArray(manifest.promptHistory)) {
        savePromptHistoryEntries([...manifest.promptHistory].sort((a, b) => b.timestamp - a.timestamp));
    }

    if (Array.isArray(manifest.userPromptTemplates)) {
        const restored: PromptTemplateWithSource[] = manifest.userPromptTemplates.map((template) => ({
            ...template,
            source: 'user'
        }));
        saveUserPromptTemplates(restored);
    }

    if (Array.isArray(manifest.visionTextHistory)) {
        saveVisionTextHistory(
            mergeRestoredVisionTextHistory(loadVisionTextHistory().history, manifest.visionTextHistory)
        );
    }

    if (Array.isArray(manifest.videoHistory)) {
        saveVideoHistory(mergeRestoredVideoHistory(loadVideoHistory().history, manifest.videoHistory));
    }

    if (manifest.creativeWorkspaceState) {
        saveCreativeWorkspaceState(
            mergeRestoredCreativeWorkspaceState(loadCreativeWorkspaceState(), manifest.creativeWorkspaceState)
        );
    }
}

export function saveImageHistoryAfterImageRestore(
    manifest: SnapshotManifest,
    restoredFilenames: ReadonlySet<string>,
    restoreMetadata: boolean
): void {
    if (restoredFilenames.size === 0) return;

    if (restoreMetadata) {
        saveImageHistory(
            mergeRestoredImageHistory(
                loadImageHistory().history,
                normalizeRestoredImageHistoryForIndexedDb(manifest.imageHistory, restoredFilenames)
            )
        );
        saveVisionTextHistory(
            mergeRestoredVisionTextHistory(
                loadVisionTextHistory().history,
                normalizeRestoredVisionTextHistoryForIndexedDb(manifest.visionTextHistory ?? [], restoredFilenames)
            )
        );
    } else {
        saveRestoredImageHistoryForIndexedDb(manifest, restoredFilenames);
        saveRestoredVisionTextHistoryForIndexedDb(manifest, restoredFilenames);
    }
}

export async function buildLocalImageEntries(
    basePrefix: string,
    since?: number,
    filenames?: readonly string[],
    syncScopes?: SyncAutoSyncScopes
): Promise<ManifestImageEntry[]> {
    const includeImageHistoryAssets = !syncScopes || syncScopes.imageBlobs;
    const includeVisionTextAssets = Boolean(syncScopes?.visionTextSourceImages);
    const localHistory = includeImageHistoryAssets ? loadImageHistory().history : [];
    const localVisionTextHistory = includeVisionTextAssets ? loadVisionTextHistory().history : [];
    const scopedFilenames = getScopedHistoryImageFilenames(
        { imageHistory: localHistory, visionTextHistory: localVisionTextHistory },
        since,
        filenames
    );
    const historyAssetsByFilename = getHistoryAssetsByFilename(localHistory, localVisionTextHistory);
    const orderedFilenames = Array.from(historyAssetsByFilename.keys());
    const seen = new Set(orderedFilenames);

    if (!syncScopes) {
        for (const filename of await listImageFilenames()) {
            if (!seen.has(filename)) {
                orderedFilenames.push(filename);
                seen.add(filename);
            }
        }
    }

    const imageEntries: ManifestImageEntry[] = [];

    for (const filename of orderedFilenames) {
        if (scopedFilenames && !scopedFilenames.has(filename)) continue;

        const assetReference = historyAssetsByFilename.get(filename);
        const blob = await getImageBlob(filename, assetReference);
        if (!blob) continue;
        const sha256 = await computeSHA256(blob);
        await db.images
            .update(filename, {
                sha256,
                size: blob.size,
                mimeType: blob.type || 'application/octet-stream'
            })
            .catch(() => 0);
        imageEntries.push({
            filename,
            sha256,
            objectKey: buildSyncedImageObjectKey(basePrefix, sha256, filename),
            mimeType: blob.type || 'application/octet-stream',
            size: blob.size,
            role: assetReference?.role,
            referencedBy: assetReference?.referencedBy
        });
    }

    return imageEntries;
}

export async function checkCurrentLocalImages(
    images: readonly ManifestImageEntry[],
    options?: { updateMetadata?: boolean }
): Promise<LocalImageCurrentCheckResult> {
    const currentFilenames = new Set<string>();
    const uniqueImages = new Map<string, ManifestImageEntry>();
    for (const image of images) {
        if (image.filename.trim()) uniqueImages.set(image.filename, image);
    }

    const imageEntries = Array.from(uniqueImages.values());
    if (imageEntries.length === 0) {
        return { currentFilenames, checkedImages: 0 };
    }

    let records: Array<ImageRecord | undefined>;
    try {
        // Keep restore skip checks bounded and primary-key scoped. Do not add Blob
        // indexes, scan db.images.toArray(), read Blob bytes, or hash here: those
        // paths previously caused mobile Chrome to stall before restore progress.
        records = await withTimeout(
            db.images.bulkGet(imageEntries.map((image) => image.filename)),
            INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS,
            `IndexedDB local image check timed out after ${Math.round(INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS / 1000)}s`
        );
    } catch (error) {
        return {
            currentFilenames,
            checkedImages: imageEntries.length,
            error: error instanceof Error ? error.message : String(error)
        };
    }

    for (let i = 0; i < imageEntries.length; i++) {
        const image = imageEntries[i];
        if (isIndexedDbImageRecordProbablyCurrent(records[i], image)) {
            currentFilenames.add(image.filename);
        }
    }

    if (options?.updateMetadata !== false && currentFilenames.size > 0) {
        await withTimeout(
            markIndexedDbImagesSyncMetadata(
                imageEntries.filter((image) => currentFilenames.has(image.filename)),
                'synced'
            ),
            INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS,
            `IndexedDB local image metadata update timed out after ${Math.round(INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS / 1000)}s`
        ).catch(() => undefined);
    }

    return { currentFilenames, checkedImages: imageEntries.length };
}
