import { db, type ImageRecord } from '@/lib/db';
import { loadImageHistory, saveImageHistory } from '@/lib/image-history';
import {
    checkCurrentLocalImages,
    createSyncedImageRecord,
    getRestoreImageDownloadConcurrency,
    isDownloadedImageBlobCurrent,
    markIndexedDbImagesSyncMetadata,
    restoreNonImageSnapshotSections,
    saveImageHistoryAfterImageRestore
} from '@/lib/sync/client/blob-sync';
import {
    filterManifestImagesByHistoryType,
    filterManifestImagesBySince,
    getRestorePlan,
    mergeRestoredImageHistory
} from '@/lib/sync/client/merge';
import { downloadManifestOnly, downloadObject, normalizeS3Error, resolveS3TransportMode } from '@/lib/sync/client/transport';
import {
    addDebugEntry,
    applyResultContext,
    finishResult,
    getResultContext,
    INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS,
    INDEXEDDB_IMAGE_WRITE_TIMEOUT_MS,
    RESTORE_IMAGE_WRITE_BATCH_SIZE,
    runWithConcurrency,
    withTimeout,
    type ImageSyncPreview,
    type LocalImageCurrentCheckResult,
    type SyncResultContext
} from '@/lib/sync/client/types';
import { buildBasePrefix } from '@/lib/sync/key-validation';
import type { ManifestImageEntry, SnapshotManifest } from '@/lib/sync/manifest';
import type { S3SyncRequestMode, SyncProviderConfig } from '@/lib/sync/provider-config';
import { emptySyncResult, failedSyncResult, type RestoreSyncMode, type SyncResult } from '@/lib/sync/results';

export async function restoreFromSnapshot(options: {
    manifest: SnapshotManifest;
    imageBlobs?: Map<string, Blob>;
    mode?: RestoreSyncMode;
    context?: SyncResultContext;
    skippedImageFilenames?: ReadonlySet<string>;
    onProgress?: (result: SyncResult) => void;
}): Promise<SyncResult> {
    let result = emptySyncResult('restore');
    const mode = options.mode ?? 'full';
    const context: SyncResultContext = {
        ...options.context,
        operation: 'restore',
        mode,
        snapshotId: options.manifest.snapshotId,
        manifestCreatedAt: options.manifest.createdAt,
        startedAt: options.context?.startedAt ?? Date.now()
    };
    const plan = getRestorePlan(mode, options.manifest);
    const skippedImageFilenames = options.skippedImageFilenames ?? new Set<string>();

    try {
        result.phase = plan.restoreMetadata ? 'restore-metadata' : 'restore-images';
        result.totalImages = plan.totalImages;
        if (plan.restoreImages && skippedImageFilenames.size > 0) {
            result.skippedImages = skippedImageFilenames.size;
            result.completedImages = skippedImageFilenames.size;
            for (const filename of skippedImageFilenames) {
                result.imageStatuses[filename] = 'synced';
            }
        }
        result = applyResultContext(result, context);
        options.onProgress?.(result);

        if (plan.restoreMetadata) {
            await restoreNonImageSnapshotSections(options.manifest);

            if (Array.isArray(options.manifest.imageHistory) && !plan.restoreImages) {
                saveImageHistory(mergeRestoredImageHistory(loadImageHistory().history, options.manifest.imageHistory));
            }
        }

        if (plan.restoreImages && options.imageBlobs) {
            const restoredImageFilenames = new Set<string>(skippedImageFilenames);
            result.totalImages = options.manifest.images.length;
            result.phase = 'restore-images';
            options.onProgress?.(applyResultContext({ ...result }, context));

            const recordsToRestore: ImageRecord[] = [];

            for (const img of options.manifest.images) {
                if (skippedImageFilenames.has(img.filename)) continue;

                const blob = options.imageBlobs.get(img.filename);
                if (!blob) {
                    result.failedImages++;
                    result.imageStatuses[img.filename] = 'error';
                    continue;
                }

                result.imageStatuses[img.filename] = 'restoring';
                recordsToRestore.push(createSyncedImageRecord(img, blob));
            }

            options.onProgress?.(applyResultContext({ ...result }, context));

            for (let i = 0; i < recordsToRestore.length; i += RESTORE_IMAGE_WRITE_BATCH_SIZE) {
                const batch = recordsToRestore.slice(i, i + RESTORE_IMAGE_WRITE_BATCH_SIZE);
                try {
                    await db.images.bulkPut(batch);
                    for (const record of batch) {
                        restoredImageFilenames.add(record.filename);
                        result.imageStatuses[record.filename] = 'restored';
                        result.completedImages++;
                    }
                } catch {
                    for (const record of batch) {
                        try {
                            await db.images.put(record);
                            restoredImageFilenames.add(record.filename);
                            result.imageStatuses[record.filename] = 'restored';
                            result.completedImages++;
                        } catch {
                            result.imageStatuses[record.filename] = 'error';
                            result.failedImages++;
                        }
                    }
                }
                options.onProgress?.(applyResultContext({ ...result }, context));
            }

            if (restoredImageFilenames.size > 0) {
                await withTimeout(
                    markIndexedDbImagesSyncMetadata(
                        options.manifest.images.filter((image) => restoredImageFilenames.has(image.filename)),
                        'synced'
                    ),
                    INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS,
                    `IndexedDB local image metadata update timed out after ${Math.round(INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS / 1000)}s`
                ).catch(() => undefined);
                saveImageHistoryAfterImageRestore(options.manifest, restoredImageFilenames, plan.restoreMetadata);
            }
        }

        result.ok = result.failedImages === 0;
        return finishResult(applyResultContext(result, context));
    } catch (err: unknown) {
        return finishResult(
            applyResultContext(failedSyncResult('restore', err instanceof Error ? err.message : String(err)), context)
        );
    }
}

export async function previewRestoreSnapshot(
    config: SyncProviderConfig,
    manifestKey: string,
    options?: {
        mode?: RestoreSyncMode;
        force?: boolean;
        since?: number;
        historyType?: 'image' | 'vision-text' | 'video';
        requestMode?: S3SyncRequestMode;
        onProgress?: (result: SyncResult) => void;
    }
): Promise<ImageSyncPreview> {
    const mode = options?.mode ?? 'full';
    const force = Boolean(options?.force);
    const transportMode = resolveS3TransportMode(config, options?.requestMode);
    const startedAt = Date.now();
    let context = getResultContext(config, { operation: 'restore', mode, manifestKey, startedAt });
    let result = applyResultContext(emptySyncResult('download-manifest'), context);
    result = addDebugEntry(result, 'preview:manifest:start', 'Downloading snapshot manifest for restore preview.', {
        startedAt
    });
    options?.onProgress?.({ ...result });

    const manifest = filterManifestImagesByHistoryType(
        filterManifestImagesBySince(await downloadManifestOnly(config, manifestKey, transportMode), options?.since),
        options?.historyType
    );
    context = getResultContext(config, { operation: 'restore', mode, manifest, manifestKey, startedAt });
    const plan = getRestorePlan(mode, manifest);
    let skippedImages = 0;

    result = applyResultContext(
        {
            ...result,
            phase: 'download-images',
            totalImages: plan.totalImages
        },
        context
    );

    if (plan.restoreImages && !force && manifest.images.length > 0) {
        result = addDebugEntry(
            result,
            'preview:local-check:start',
            `Checking ${manifest.images.length} local image record(s) for restore skip.`,
            { startedAt }
        );
        options?.onProgress?.({ ...result });

        const localCheck = await checkCurrentLocalImages(manifest.images, { updateMetadata: false });
        skippedImages = localCheck.currentFilenames.size;
        result.completedImages = localCheck.checkedImages;
        result.skippedImages = skippedImages;
        result = addDebugEntry(
            result,
            localCheck.error ? 'preview:local-check:error' : 'preview:local-check:done',
            localCheck.error
                ? `${localCheck.error}; restore preview will treat local images as needing download.`
                : `${skippedImages} local image(s) can be skipped.`,
            { startedAt }
        );
        options?.onProgress?.({ ...result });
    }

    return {
        operation: 'restore',
        totalImages: plan.totalImages,
        pendingImages: Math.max(0, plan.totalImages - skippedImages),
        skippedImages,
        force,
        since: options?.since,
        manifestKey,
        snapshotId: manifest.snapshotId,
        manifestCreatedAt: manifest.createdAt
    };
}

export async function downloadAndRestoreSnapshot(
    config: SyncProviderConfig,
    manifestKey: string,
    options?: {
        mode?: RestoreSyncMode;
        force?: boolean;
        since?: number;
        historyType?: 'image' | 'vision-text' | 'video';
        requestMode?: S3SyncRequestMode;
        onProgress?: (result: SyncResult) => void;
    }
): Promise<SyncResult> {
    const mode = options?.mode ?? 'full';
    const transportMode = resolveS3TransportMode(config, options?.requestMode);
    const startedAt = Date.now();
    let context = getResultContext(config, { operation: 'restore', mode, manifestKey, startedAt });
    options?.onProgress?.(applyResultContext(emptySyncResult('download-manifest'), context));

    const manifest = filterManifestImagesByHistoryType(
        filterManifestImagesBySince(await downloadManifestOnly(config, manifestKey, transportMode), options?.since),
        options?.historyType
    );
    context = getResultContext(config, { operation: 'restore', mode, manifest, manifestKey, startedAt });
    const plan = getRestorePlan(mode, manifest);

    if (!plan.restoreImages) {
        return restoreFromSnapshot({ manifest, mode, context, onProgress: options?.onProgress });
    }

    const skippedImageFilenames = new Set<string>();
    const restoredImageFilenames = new Set<string>();
    const imagesToDownload: ManifestImageEntry[] = [];
    let result = applyResultContext(emptySyncResult('download-images'), context);
    let firstImageError: string | undefined;
    result.totalImages = manifest.images.length;
    result = addDebugEntry(
        result,
        'restore:manifest',
        `Manifest loaded with ${manifest.images.length} image(s), mode=${mode}, force=${Boolean(options?.force)}.`,
        { startedAt }
    );

    let localCheck: LocalImageCurrentCheckResult = {
        currentFilenames: new Set<string>(),
        checkedImages: 0
    };
    if (!options?.force && manifest.images.length > 0) {
        result = addDebugEntry(
            result,
            'restore:local-check:start',
            `Checking ${manifest.images.length} local image record(s) for restore skip.`,
            { startedAt }
        );
        options?.onProgress?.({ ...result });
        localCheck = await checkCurrentLocalImages(manifest.images);
        result = addDebugEntry(
            result,
            localCheck.error ? 'restore:local-check:error' : 'restore:local-check:done',
            localCheck.error
                ? `${localCheck.error}; continuing without local skips.`
                : `${localCheck.currentFilenames.size} local image(s) already current.`,
            { startedAt }
        );
    }

    for (const img of manifest.images) {
        if (localCheck.currentFilenames.has(img.filename)) {
            skippedImageFilenames.add(img.filename);
            restoredImageFilenames.add(img.filename);
            result.skippedImages = skippedImageFilenames.size;
            result.completedImages++;
            result.imageStatuses[img.filename] = 'synced';
            continue;
        }
        imagesToDownload.push(img);
    }
    result = addDebugEntry(
        result,
        'restore:plan',
        `${imagesToDownload.length} image(s) queued, ${skippedImageFilenames.size} already current.`,
        { startedAt }
    );

    options?.onProgress?.({ ...result });

    await runWithConcurrency(imagesToDownload, getRestoreImageDownloadConcurrency(), async (img) => {
        result.phase = 'download-images';
        result.imageStatuses[img.filename] = 'downloading';
        result = addDebugEntry(result, 'image:download:start', 'Starting image download.', {
            filename: img.filename,
            startedAt
        });
        options?.onProgress?.({ ...result });
        try {
            const blob = await downloadObject(
                config,
                img.objectKey,
                transportMode,
                buildBasePrefix(config.s3.profileId, config.s3.prefix)
            );
            result = addDebugEntry(result, 'image:download:done', `Downloaded ${blob.size} byte(s).`, {
                filename: img.filename,
                startedAt
            });
            options?.onProgress?.({ ...result });
            if (!(await isDownloadedImageBlobCurrent(img, blob))) {
                firstImageError ??= `远端图片 ${img.filename} 校验失败。`;
                result.failedImages++;
                result.imageStatuses[img.filename] = 'error';
                result = addDebugEntry(result, 'image:verify:failed', 'Downloaded image failed identity check.', {
                    filename: img.filename,
                    startedAt
                });
                return;
            }
            result.phase = 'restore-images';
            result.imageStatuses[img.filename] = 'restoring';
            result = addDebugEntry(result, 'image:indexeddb:start', 'Writing image to IndexedDB.', {
                filename: img.filename,
                startedAt
            });
            options?.onProgress?.({ ...result });
            await withTimeout(
                db.images.put(createSyncedImageRecord(img, blob)),
                INDEXEDDB_IMAGE_WRITE_TIMEOUT_MS,
                `IndexedDB write timed out after ${Math.round(INDEXEDDB_IMAGE_WRITE_TIMEOUT_MS / 1000)}s. Close other tabs for this app or clear browser storage if it persists.`
            );
            restoredImageFilenames.add(img.filename);
            result.imageStatuses[img.filename] = 'restored';
            result.completedImages++;
            result = addDebugEntry(result, 'image:indexeddb:done', 'Image written to IndexedDB.', {
                filename: img.filename,
                startedAt
            });
        } catch (error) {
            firstImageError ??= normalizeS3Error(error, transportMode);
            result.failedImages++;
            result.imageStatuses[img.filename] = 'error';
            result = addDebugEntry(result, 'image:error', error instanceof Error ? error.message : String(error), {
                filename: img.filename,
                startedAt
            });
        }
        options?.onProgress?.({ ...result });
    });

    if (result.failedImages > 0) {
        return finishResult(
            applyResultContext(
                {
                    ...result,
                    ok: false,
                    error: firstImageError ?? '部分图片下载失败。'
                },
                context
            )
        );
    }

    if (restoredImageFilenames.size > 0) {
        result = addDebugEntry(result, 'restore:metadata:start', 'Updating local sync metadata.', { startedAt });
        options?.onProgress?.({ ...result });
        await withTimeout(
            markIndexedDbImagesSyncMetadata(
                manifest.images.filter((image) => restoredImageFilenames.has(image.filename)),
                'synced'
            ),
            INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS,
            `IndexedDB local image metadata update timed out after ${Math.round(INDEXEDDB_IMAGE_LOOKUP_TIMEOUT_MS / 1000)}s`
        )
            .then(() => {
                result = addDebugEntry(result, 'restore:metadata:done', 'Local sync metadata updated.', { startedAt });
            })
            .catch((error) => {
                result = addDebugEntry(
                    result,
                    'restore:metadata:error',
                    error instanceof Error ? error.message : String(error),
                    { startedAt }
                );
            });
        options?.onProgress?.({ ...result });
    }

    if (plan.restoreMetadata) {
        result.phase = 'restore-metadata';
        result = addDebugEntry(result, 'restore:sections:start', 'Restoring config/history/template sections.', {
            startedAt
        });
        options?.onProgress?.(applyResultContext({ ...result }, context));
        await restoreNonImageSnapshotSections(manifest);
        result = addDebugEntry(result, 'restore:sections:done', 'Config/history/template sections restored.', {
            startedAt
        });
    }

    saveImageHistoryAfterImageRestore(manifest, restoredImageFilenames, plan.restoreMetadata);

    return finishResult(applyResultContext({ ...result, ok: true }, context));
}
