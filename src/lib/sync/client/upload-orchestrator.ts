import type { AppConfig } from '@/lib/config';
import { loadCreativeWorkspaceState } from '@/lib/creative-workspace-store';
import { db } from '@/lib/db';
import { loadImageHistory } from '@/lib/image-history';
import { loadPromptHistory } from '@/lib/prompt-history';
import { loadUserPromptTemplates } from '@/lib/prompt-template-storage';
import {
    buildLocalImageEntries,
    getImageBlob,
    markIndexedDbImagesSyncMetadata,
    updateStoredImageHistorySyncStatus,
    updateStoredVisionTextHistorySyncStatus
} from '@/lib/sync/client/blob-sync';
import {
    applyManifestScope,
    buildManifestBackupKey,
    buildRemoteDeletionDisabledWarning,
    buildSyncedImageObjectKey,
    buildVisionTextHistoryForUploadManifest,
    createBulkDeletionPlan,
    filterImageHistoryByFilenames,
    filterVisionTextHistoryByFilenames,
    findMissingPreviousImages,
    getHistoryAssetsByFilename,
    getNextManifestRevision,
    mergeManifestImageEntries,
    mergePreviousImageEntriesForMetadata
} from '@/lib/sync/client/merge';
import {
    deleteObject,
    downloadManifestOnly,
    findLatestManifestKey,
    listSnapshots,
    normalizeS3Error,
    objectExists,
    resolveS3TransportMode,
    uploadObject
} from '@/lib/sync/client/transport';
import {
    addDebugEntry,
    applyResultContext,
    finishResult,
    getOrCreateSyncDeviceId,
    getResultContext,
    type HistoryAssetReference,
    type ImageSyncPreview,
    type S3TransportMode
} from '@/lib/sync/client/types';
import { buildBasePrefix } from '@/lib/sync/key-validation';
import type { ManifestTombstoneEntry, SnapshotManifest } from '@/lib/sync/manifest';
import type { S3SyncRequestMode, SyncAutoSyncScopes, SyncProviderConfig } from '@/lib/sync/provider-config';
import { emptySyncResult, failedSyncResult, type SyncResult, type UploadSyncMode } from '@/lib/sync/results';
import { buildManifest, createSnapshotId } from '@/lib/sync/snapshot';
import { loadVideoHistory } from '@/lib/video-history';
import { loadVisionTextHistory } from '@/lib/vision-text-history';
import type { HistoryMetadata } from '@/types/history';

async function loadPreviousManifestForUpload(
    config: SyncProviderConfig,
    latestManifestKey: string,
    transportMode: S3TransportMode,
    requestMode?: S3SyncRequestMode
): Promise<SnapshotManifest | null> {
    try {
        return await downloadManifestOnly(config, latestManifestKey, transportMode);
    } catch (error) {
        console.warn('Failed to load latest manifest pointer before upload:', error);
    }

    try {
        const listed = await listSnapshots(config, { requestMode });
        const prevManifestKey = findLatestManifestKey(listed);
        if (!prevManifestKey || prevManifestKey === latestManifestKey) return null;
        return await downloadManifestOnly(config, prevManifestKey, transportMode);
    } catch (error) {
        console.warn('Failed to load previous snapshot manifest before upload:', error);
        return null;
    }
}

export async function uploadSnapshot(options: {
    config: SyncProviderConfig;
    appConfig: AppConfig;
    mode?: UploadSyncMode;
    force?: boolean;
    allowBulkDeletion?: boolean;
    since?: number;
    filenames?: readonly string[];
    syncScopes?: SyncAutoSyncScopes;
    requestMode?: S3SyncRequestMode;
    onProgress?: (result: SyncResult) => void;
}): Promise<SyncResult> {
    let result = emptySyncResult('snapshot');
    const startedAt = Date.now();

    try {
        const basePrefix = buildBasePrefix(options.config.s3.profileId, options.config.s3.prefix);
        const requestedMode = options.mode ?? 'full';
        const shouldUploadImageBlobs =
            requestedMode === 'full' &&
            (!options.syncScopes || options.syncScopes.imageBlobs || options.syncScopes.visionTextSourceImages);
        const mode: UploadSyncMode = shouldUploadImageBlobs ? requestedMode : 'metadata';
        const transportMode = resolveS3TransportMode(options.config, options.requestMode);
        const baseContext = getResultContext(options.config, { operation: 'upload', mode, startedAt });
        const deviceId = getOrCreateSyncDeviceId();
        const snapshotId = createSnapshotId();
        const snapshotPrefix = `${basePrefix}/snapshots/${snapshotId}`;
        const snapshotManifestKey = `${snapshotPrefix}/manifest.json`;
        const latestManifestKey = `${basePrefix}/manifest.json`;
        const previousManifest = await loadPreviousManifestForUpload(
            options.config,
            latestManifestKey,
            transportMode,
            options.requestMode
        );
        const previousManifestBackupKey = previousManifest
            ? buildManifestBackupKey(basePrefix, snapshotId, previousManifest.snapshotId)
            : undefined;
        const localVisionTextHistory = loadVisionTextHistory().history;
        const manifestVisionTextHistory = buildVisionTextHistoryForUploadManifest(
            localVisionTextHistory,
            previousManifest,
            {
                since: options.since,
                filenames: options.filenames,
                syncScopes: options.syncScopes
            }
        );
        const includesVideoHistory = Boolean(
            !options.syncScopes ||
                options.syncScopes.videoHistory ||
                options.syncScopes.videoSourceImages ||
                options.syncScopes.videoThumbnails ||
                options.syncScopes.videoFiles
        );
        const manifestVideoHistory = includesVideoHistory
            ? loadVideoHistory().history
            : previousManifest?.videoHistory ?? [];
        const imageEntries = shouldUploadImageBlobs
            ? await buildLocalImageEntries(basePrefix, options.since, options.filenames, options.syncScopes)
            : [];
        const uploadImageFilenames = new Set(imageEntries.map((image) => image.filename));

        const pendingManifest = buildManifest(
            snapshotId,
            `${basePrefix}/snapshots/pending`,
            options.appConfig,
            loadPromptHistory(),
            loadUserPromptTemplates().filter((t) => t.source === 'user'),
            loadImageHistory().history,
            imageEntries,
            undefined,
            mode,
            {
                revision: getNextManifestRevision(previousManifest),
                deviceId,
                parentSnapshotId: previousManifest?.snapshotId,
                previousManifestBackupKey,
                tombstones: previousManifest?.tombstones ?? [],
                visionTextHistory: manifestVisionTextHistory,
                videoHistory: manifestVideoHistory,
                creativeWorkspaceState: loadCreativeWorkspaceState()
            }
        );

        result = applyResultContext(emptySyncResult('snapshot'), baseContext);
        result = addDebugEntry(
            result,
            'upload:snapshot',
            `Prepared ${imageEntries.length} local image entr${imageEntries.length === 1 ? 'y' : 'ies'}, mode=${mode}.`,
            { startedAt }
        );
        options.onProgress?.(result);

        let manifest: SnapshotManifest = {
            ...pendingManifest,
            imageScopeSince: options.since,
            images: pendingManifest.images.map((image) => ({
                ...image,
                objectKey: buildSyncedImageObjectKey(basePrefix, image.sha256, image.filename)
            }))
        };

        if (mode === 'metadata') {
            manifest.totalLocalImages = await db.images.count();
        }

        // For metadata-only sync, try to merge previous image entries from the latest manifest
        // so that restore still sees previously-uploaded images.
        if (!shouldUploadImageBlobs) {
            manifest.images = mergePreviousImageEntriesForMetadata(manifest, previousManifest).images;
        }

        if (shouldUploadImageBlobs && (options.since !== undefined || (options.filenames?.length ?? 0) > 0)) {
            manifest.images = mergeManifestImageEntries(manifest, previousManifest).images;
        }

        manifest = applyManifestScope(manifest, previousManifest, options.syncScopes);

        const warnings: string[] = [];
        const remoteDeletionEnabled = Boolean(options.config.s3.allowRemoteDeletion || options.allowBulkDeletion);
        const missingPreviousImages = findMissingPreviousImages(previousManifest, manifest.images);
        if (!remoteDeletionEnabled && previousManifest && missingPreviousImages.length > 0) {
            manifest = mergeManifestImageEntries(manifest, previousManifest);
            warnings.push(
                buildRemoteDeletionDisabledWarning(missingPreviousImages.length, previousManifest.images.length)
            );
        }

        const manifestContext = getResultContext(options.config, {
            operation: 'upload',
            mode,
            manifest,
            manifestKey: latestManifestKey,
            startedAt
        });

        const deletionPlan = createBulkDeletionPlan({
            previousManifest,
            currentImages: manifest.images,
            deviceId,
            allowBulkDeletion: options.allowBulkDeletion ?? options.config.s3.allowRemoteDeletion
        });
        if (!deletionPlan.allowed) {
            throw new Error(deletionPlan.reason ?? 'Bulk deletion guard blocked publishing this manifest.');
        }
        manifest.tombstones = [...(previousManifest?.tombstones ?? []), ...deletionPlan.tombstones];

        const imagesToUpload = shouldUploadImageBlobs
            ? manifest.images.filter((image) => uploadImageFilenames.has(image.filename))
            : [];
        const historyAssetsByFilename = shouldUploadImageBlobs
            ? getHistoryAssetsByFilename(loadImageHistory().history, loadVisionTextHistory().history)
            : new Map<string, HistoryAssetReference>();

        result.phase = 'upload-images';
        result.manifestKey = latestManifestKey;
        result = applyResultContext(result, manifestContext);
        if (warnings.length > 0) {
            result.warnings = warnings;
        }
        result.totalImages = imagesToUpload.length;
        if (mode === 'metadata') {
            result.totalImages = manifest.totalLocalImages ?? 0;
        }
        result = addDebugEntry(
            result,
            'upload:plan',
            shouldUploadImageBlobs
                ? `${imagesToUpload.length} image(s) selected for upload.`
                : `Metadata-only sync; ${result.totalImages} local image(s) referenced.`,
            { startedAt }
        );
        options.onProgress?.(result);

        let skippedImages = 0;
        let firstImageError: string | undefined;

        if (shouldUploadImageBlobs) {
            const existingKeys = new Set<string>();

            for (const img of imagesToUpload) {
                if (
                    !options.force &&
                    (await objectExists(options.config, img.objectKey, img.size, img.sha256, transportMode, basePrefix))
                ) {
                    existingKeys.add(img.objectKey);
                    skippedImages++;
                    result.skippedImages = skippedImages;
                    result.imageStatuses[img.filename] = 'synced';
                    result.completedImages++;
                    result = addDebugEntry(result, 'image:upload:skip', 'Remote object is already current.', {
                        filename: img.filename,
                        startedAt
                    });
                    options.onProgress?.({ ...result });
                    continue;
                }
            }

            for (const img of imagesToUpload) {
                if (existingKeys.has(img.objectKey)) continue;

                const blob = await getImageBlob(img.filename, historyAssetsByFilename.get(img.filename));
                if (!blob) {
                    firstImageError ??= `本地图片 ${img.filename} 不存在，无法上传。`;
                    result.failedImages++;
                    result.imageStatuses[img.filename] = 'error';
                    continue;
                }

                result.imageStatuses[img.filename] = 'uploading';
                try {
                    result = addDebugEntry(result, 'image:upload:start', 'Uploading image object.', {
                        filename: img.filename,
                        startedAt
                    });
                    options.onProgress?.({ ...result });
                    await uploadObject(options.config, img.objectKey, blob, img.sha256, transportMode, basePrefix);
                    result.imageStatuses[img.filename] = 'uploaded';
                    result.completedImages++;
                    result = addDebugEntry(result, 'image:upload:done', 'Image object uploaded.', {
                        filename: img.filename,
                        startedAt
                    });
                } catch (error) {
                    firstImageError ??= normalizeS3Error(error, transportMode);
                    result.imageStatuses[img.filename] = 'error';
                    result.failedImages++;
                    result = addDebugEntry(result, 'image:upload:error', normalizeS3Error(error, transportMode), {
                        filename: img.filename,
                        startedAt
                    });
                }
                options.onProgress?.({ ...result });
            }
        }

        manifest.skippedImages = skippedImages || undefined;
        const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });

        if (result.failedImages === 0) {
            result.phase = 'upload-manifest';
            result = addDebugEntry(result, 'upload:manifest:start', 'Uploading snapshot manifest pointers.', {
                startedAt
            });
            options.onProgress?.(applyResultContext({ ...result }, manifestContext));
            if (previousManifest && previousManifestBackupKey) {
                const backupBlob = new Blob([JSON.stringify(previousManifest, null, 2)], { type: 'application/json' });
                await uploadObject(
                    options.config,
                    previousManifestBackupKey,
                    backupBlob,
                    undefined,
                    transportMode,
                    basePrefix
                );
            }
            await uploadObject(options.config, snapshotManifestKey, manifestBlob, undefined, transportMode, basePrefix);
            await uploadObject(options.config, latestManifestKey, manifestBlob, undefined, transportMode, basePrefix);
            await markIndexedDbImagesSyncMetadata(imagesToUpload, 'synced');
            updateStoredImageHistorySyncStatus(uploadImageFilenames, 'synced');
            updateStoredVisionTextHistorySyncStatus(uploadImageFilenames, 'synced');
            result = addDebugEntry(result, 'upload:manifest:done', 'Snapshot manifest pointers uploaded.', {
                startedAt
            });
        }

        result.skippedImages = skippedImages;
        if (result.failedImages > 0 && firstImageError) {
            result.error = firstImageError;
        }
        result.ok = result.failedImages === 0;
        return finishResult(applyResultContext(result, manifestContext));
    } catch (err: unknown) {
        const transportMode = resolveS3TransportMode(options.config, options.requestMode);
        const requestedMode = options.mode ?? 'full';
        const mode: UploadSyncMode =
            requestedMode === 'full' &&
            options.syncScopes?.imageBlobs === false &&
            !options.syncScopes.visionTextSourceImages
                ? 'metadata'
                : requestedMode;
        return finishResult({
            ...failedSyncResult('snapshot', normalizeS3Error(err, transportMode)),
            operation: 'upload',
            mode,
            startedAt
        });
    }
}

export async function deleteRemoteImages(options: {
    config: SyncProviderConfig;
    filenames: string[];
    imageHistory?: HistoryMetadata[];
    requestMode?: S3SyncRequestMode;
    onProgress?: (result: SyncResult) => void;
}): Promise<SyncResult> {
    let result = emptySyncResult('upload-images');
    const startedAt = Date.now();

    try {
        const filenames = Array.from(new Set(options.filenames.map((filename) => filename.trim()).filter(Boolean)));
        if (filenames.length === 0) {
            return finishResult({
                ...result,
                operation: 'upload',
                mode: 'metadata',
                startedAt
            });
        }

        const filenameSet = new Set(filenames);
        const basePrefix = buildBasePrefix(options.config.s3.profileId, options.config.s3.prefix);
        const transportMode = resolveS3TransportMode(options.config, options.requestMode);
        if (!options.config.s3.allowRemoteDeletion) {
            throw new Error(
                '远端删除同步未开启。当前云存储配置默认只需要读取、列出和写入权限；如确认凭据具备 DeleteObject 权限并希望同步删除远端图片，请先在设置中开启“允许同步删除远端图片”。'
            );
        }
        const latestManifestKey = `${basePrefix}/manifest.json`;
        const previousManifest = await loadPreviousManifestForUpload(
            options.config,
            latestManifestKey,
            transportMode,
            options.requestMode
        );
        if (!previousManifest) {
            throw new Error('未找到可用于删除远端图片的 S3 快照清单。');
        }

        const deletedImages = previousManifest.images.filter((image) => filenameSet.has(image.filename));
        const deletedObjectKeys = Array.from(new Set(deletedImages.map((image) => image.objectKey)));
        const keepFilenames = new Set<string>();
        for (const image of previousManifest.images) {
            if (!filenameSet.has(image.filename)) keepFilenames.add(image.filename);
        }
        for (const entry of previousManifest.imageHistory) {
            for (const image of entry.images) {
                if (!filenameSet.has(image.filename)) keepFilenames.add(image.filename);
            }
        }
        for (const entry of previousManifest.visionTextHistory ?? []) {
            for (const image of entry.sourceImages) {
                if (!filenameSet.has(image.filename)) keepFilenames.add(image.filename);
            }
        }
        const snapshotId = createSnapshotId();
        const previousManifestBackupKey = buildManifestBackupKey(basePrefix, snapshotId, previousManifest.snapshotId);
        const deviceId = getOrCreateSyncDeviceId();
        const deletedAt = Date.now();
        const tombstones: ManifestTombstoneEntry[] = deletedImages.map((image) => ({
            filename: image.filename,
            objectKey: image.objectKey,
            sha256: image.sha256,
            deletedAt,
            deviceId,
            reason: 'local-delete'
        }));

        const remainingImages = previousManifest.images.filter((image) => !filenameSet.has(image.filename));
        const remainingRemoteFilenames = new Set(remainingImages.map((image) => image.filename));
        const nextImageHistory = options.imageHistory
            ? filterImageHistoryByFilenames(options.imageHistory, remainingRemoteFilenames)
            : filterImageHistoryByFilenames(previousManifest.imageHistory, keepFilenames);
        const nextVisionTextHistory = filterVisionTextHistoryByFilenames(
            previousManifest.visionTextHistory ?? [],
            keepFilenames
        );
        const manifest: SnapshotManifest = {
            ...previousManifest,
            snapshotId,
            createdAt: deletedAt,
            revision: getNextManifestRevision(previousManifest),
            deviceId,
            parentSnapshotId: previousManifest.snapshotId,
            previousManifestBackupKey,
            syncMode: 'metadata',
            imageHistory: nextImageHistory,
            visionTextHistory: nextVisionTextHistory,
            images: remainingImages,
            totalLocalImages: nextImageHistory.reduce((total, entry) => total + entry.images.length, 0),
            tombstones: [...(previousManifest.tombstones ?? []), ...tombstones]
        };

        const manifestContext = getResultContext(options.config, {
            operation: 'upload',
            mode: 'metadata',
            manifest,
            manifestKey: latestManifestKey,
            startedAt
        });
        result = applyResultContext(
            {
                ...result,
                phase: 'upload-manifest',
                totalImages: deletedObjectKeys.length
            },
            manifestContext
        );
        options.onProgress?.({ ...result });

        const previousManifestBlob = new Blob([JSON.stringify(previousManifest, null, 2)], {
            type: 'application/json'
        });
        const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
        await uploadObject(
            options.config,
            previousManifestBackupKey,
            previousManifestBlob,
            undefined,
            transportMode,
            basePrefix
        );
        await uploadObject(
            options.config,
            `${basePrefix}/snapshots/${snapshotId}/manifest.json`,
            manifestBlob,
            undefined,
            transportMode,
            basePrefix
        );
        await uploadObject(options.config, latestManifestKey, manifestBlob, undefined, transportMode, basePrefix);

        result.phase = 'upload-images';
        options.onProgress?.({ ...result });

        let firstDeleteError: string | undefined;
        for (const objectKey of deletedObjectKeys) {
            const relatedFilenames = deletedImages
                .filter((image) => image.objectKey === objectKey)
                .map((image) => image.filename);

            for (const filename of relatedFilenames) {
                result.imageStatuses[filename] = 'deleting';
            }

            try {
                await deleteObject(options.config, objectKey, transportMode, basePrefix);
                result.completedImages++;
                for (const filename of relatedFilenames) {
                    result.imageStatuses[filename] = 'deleted';
                }
            } catch (error) {
                firstDeleteError ??= normalizeS3Error(error, transportMode);
                result.failedImages++;
                for (const filename of relatedFilenames) {
                    result.imageStatuses[filename] = 'error';
                }
            }
            options.onProgress?.({ ...result });
        }

        result.ok = result.failedImages === 0;
        if (firstDeleteError) {
            result.error = firstDeleteError;
        }
        return finishResult(applyResultContext(result, manifestContext));
    } catch (err: unknown) {
        const transportMode = resolveS3TransportMode(options.config, options.requestMode);
        return finishResult({
            ...failedSyncResult('upload-images', normalizeS3Error(err, transportMode)),
            operation: 'upload',
            mode: 'metadata',
            startedAt
        });
    }
}

export async function previewUploadSnapshot(options: {
    config: SyncProviderConfig;
    force?: boolean;
    since?: number;
    filenames?: readonly string[];
    syncScopes?: SyncAutoSyncScopes;
    requestMode?: S3SyncRequestMode;
}): Promise<ImageSyncPreview> {
    const basePrefix = buildBasePrefix(options.config.s3.profileId, options.config.s3.prefix);
    const imageEntries = await buildLocalImageEntries(basePrefix, options.since, options.filenames, options.syncScopes);
    const force = Boolean(options.force);
    const transportMode = resolveS3TransportMode(options.config, options.requestMode);

    if (force || imageEntries.length === 0) {
        return {
            operation: 'upload',
            totalImages: imageEntries.length,
            pendingImages: imageEntries.length,
            skippedImages: 0,
            force,
            since: options.since
        };
    }

    let skippedImages = 0;

    for (const image of imageEntries) {
        const objectKey = buildSyncedImageObjectKey(basePrefix, image.sha256, image.filename);
        if (await objectExists(options.config, objectKey, image.size, image.sha256, transportMode, basePrefix)) {
            skippedImages++;
        }
    }

    return {
        operation: 'upload',
        totalImages: imageEntries.length,
        pendingImages: imageEntries.length - skippedImages,
        skippedImages,
        force,
        since: options.since
    };
}
