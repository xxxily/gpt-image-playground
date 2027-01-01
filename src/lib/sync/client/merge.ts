import type { AppConfig } from '@/lib/config';
import { normalizeCreativeWorkspaceState } from '@/lib/creative-workspace-store';
import {
    DEFAULT_MANIFEST_REVISION,
    type ManifestImageEntry,
    type ManifestTombstoneEntry,
    type SnapshotManifest
} from '@/lib/sync/manifest';
import type { SyncAutoSyncScopes } from '@/lib/sync/provider-config';
import type { RestoreSyncMode } from '@/lib/sync/results';
import {
    DEFAULT_BULK_DELETE_IMAGE_LIMIT,
    DEFAULT_BULK_DELETE_RATIO_LIMIT,
    type HistoryAssetReference
} from '@/lib/sync/client/types';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import { mergeRestoredVisionTextHistory } from '@/lib/vision-text-history';
import type { CreativeWorkspaceState, CreativeWorkspaceTombstone } from '@/types/creative-workspace';
import type {
    HistoryImage,
    HistoryMetadata,
    VisionTextHistoryMetadata,
    VisionTextSourceImageRef
} from '@/types/history';

function addHistoryAssetReference(
    assetsByFilename: Map<string, HistoryAssetReference>,
    filename: string,
    path: string | undefined,
    role: NonNullable<ManifestImageEntry['role']>,
    reference: NonNullable<ManifestImageEntry['referencedBy']>[number]
): void {
    const existing = assetsByFilename.get(filename);
    if (!existing) {
        assetsByFilename.set(filename, {
            filename,
            ...(path ? { path } : {}),
            role,
            referencedBy: [reference]
        });
        return;
    }

    if (!existing.path && path) existing.path = path;
    if (existing.role !== role) existing.role = 'shared-history-asset';
    if (
        !existing.referencedBy.some(
            (item) => item.historyType === reference.historyType && item.historyId === reference.historyId
        )
    ) {
        existing.referencedBy.push(reference);
    }
}

export function getHistoryAssetsByFilename(
    imageHistory: HistoryMetadata[],
    visionTextHistory: VisionTextHistoryMetadata[],
    videoHistory: VideoHistoryMetadata[] = []
): Map<string, HistoryAssetReference> {
    const assetsByFilename = new Map<string, HistoryAssetReference>();

    for (const item of imageHistory) {
        for (const image of item.images ?? []) {
            addHistoryAssetReference(assetsByFilename, image.filename, image.path, 'image-output', {
                historyType: 'image',
                historyId: String(item.timestamp)
            });
        }
    }

    for (const item of visionTextHistory) {
        for (const image of item.sourceImages ?? []) {
            addHistoryAssetReference(assetsByFilename, image.filename, image.path, 'vision-text-source', {
                historyType: 'vision-text',
                historyId: item.id
            });
        }
    }

    for (const item of videoHistory) {
        for (const source of item.sourceAssets ?? []) {
            addHistoryAssetReference(assetsByFilename, source.filename, undefined, 'video-source', {
                historyType: 'video',
                historyId: item.id
            });
        }
        for (const result of item.resultAssets ?? []) {
            const role: NonNullable<ManifestImageEntry['role']> =
                result.kind === 'thumbnail'
                    ? 'video-thumbnail'
                    : result.kind === 'spritesheet'
                      ? 'video-spritesheet'
                      : 'video-output';
            addHistoryAssetReference(assetsByFilename, result.filename, undefined, role, {
                historyType: 'video',
                historyId: item.id
            });
        }
    }

    return assetsByFilename;
}

export function getScopedHistoryImageFilenames(
    manifest: Pick<SnapshotManifest, 'imageHistory' | 'visionTextHistory'>,
    since?: number,
    filenames?: readonly string[]
): Set<string> | null {
    const explicitFilenames = new Set((filenames ?? []).map((filename) => filename.trim()).filter(Boolean));
    if (since === undefined && explicitFilenames.size === 0) return null;
    if (since !== undefined && !Number.isFinite(since)) return new Set();

    const scopedFilenames = new Set<string>();
    for (const item of manifest.imageHistory) {
        if (since !== undefined && item.timestamp < since) continue;
        for (const image of item.images ?? []) {
            if (explicitFilenames.size > 0 && !explicitFilenames.has(image.filename)) continue;
            scopedFilenames.add(image.filename);
        }
    }
    for (const item of manifest.visionTextHistory ?? []) {
        if (since !== undefined && item.timestamp < since) continue;
        for (const image of item.sourceImages ?? []) {
            if (explicitFilenames.size > 0 && !explicitFilenames.has(image.filename)) continue;
            scopedFilenames.add(image.filename);
        }
    }
    return scopedFilenames;
}

function cloneHistoryImage(image: HistoryImage): HistoryImage {
    return { ...image };
}

function cloneHistoryMetadata(entry: HistoryMetadata): HistoryMetadata {
    return {
        ...entry,
        images: entry.images.map(cloneHistoryImage)
    };
}

function cloneVisionTextSourceImage(image: VisionTextSourceImageRef): VisionTextSourceImageRef {
    return { ...image };
}

function cloneVisionTextHistoryMetadata(entry: VisionTextHistoryMetadata): VisionTextHistoryMetadata {
    return {
        ...entry,
        sourceImages: entry.sourceImages.map(cloneVisionTextSourceImage),
        structuredResult: entry.structuredResult ? { ...entry.structuredResult } : entry.structuredResult
    };
}

export function filterImageHistoryByFilenames(
    imageHistory: HistoryMetadata[],
    filenames?: ReadonlySet<string>
): HistoryMetadata[] {
    return imageHistory
        .map((entry): HistoryMetadata | null => {
            const images = entry.images
                .filter((image) => !filenames || filenames.has(image.filename))
                .map((image) => ({ ...image }));

            if (images.length === 0) return null;

            return {
                ...entry,
                images
            };
        })
        .filter((entry): entry is HistoryMetadata => entry !== null);
}

export function filterVisionTextHistoryByFilenames(
    visionTextHistory: VisionTextHistoryMetadata[],
    filenames?: ReadonlySet<string>
): VisionTextHistoryMetadata[] {
    if (!filenames) return visionTextHistory.map((entry) => cloneVisionTextHistoryMetadata(entry));

    return visionTextHistory
        .map((entry): VisionTextHistoryMetadata | null => {
            const sourceImages = entry.sourceImages
                .filter((image) => filenames.has(image.filename))
                .map((image) => ({ ...image }));

            if (sourceImages.length === 0) return null;

            return {
                ...entry,
                sourceImages
            };
        })
        .filter((entry): entry is VisionTextHistoryMetadata => entry !== null);
}

function filterVisionTextHistoryByUploadScope(
    visionTextHistory: VisionTextHistoryMetadata[],
    since?: number,
    filenames?: readonly string[]
): VisionTextHistoryMetadata[] {
    const filenameSet = new Set((filenames ?? []).map((filename) => filename.trim()).filter(Boolean));

    return visionTextHistory
        .map((entry): VisionTextHistoryMetadata | null => {
            if (since !== undefined && entry.timestamp < since) return null;
            const sourceImages =
                filenameSet.size > 0
                    ? entry.sourceImages.filter((image) => filenameSet.has(image.filename)).map(cloneVisionTextSourceImage)
                    : entry.sourceImages.map(cloneVisionTextSourceImage);
            if (sourceImages.length === 0) return null;
            return {
                ...entry,
                sourceImages,
                structuredResult: entry.structuredResult ? { ...entry.structuredResult } : entry.structuredResult
            };
        })
        .filter((entry): entry is VisionTextHistoryMetadata => entry !== null)
        .sort((a, b) => b.timestamp - a.timestamp);
}

export function buildVisionTextHistoryForUploadManifest(
    currentHistory: VisionTextHistoryMetadata[],
    previousManifest: SnapshotManifest | null,
    options: { since?: number; filenames?: readonly string[]; syncScopes?: SyncAutoSyncScopes }
): VisionTextHistoryMetadata[] {
    const includesVisionTextHistory = Boolean(
        !options.syncScopes || options.syncScopes.visionTextHistory || options.syncScopes.visionTextSourceImages
    );
    if (!includesVisionTextHistory) return currentHistory;

    const hasExplicitScope = options.since !== undefined || (options.filenames?.length ?? 0) > 0;
    if (!hasExplicitScope) return currentHistory.map(cloneVisionTextHistoryMetadata);

    const scopedHistory = filterVisionTextHistoryByUploadScope(currentHistory, options.since, options.filenames);
    return mergeRestoredVisionTextHistory(previousManifest?.visionTextHistory ?? [], scopedHistory);
}

export function normalizeRestoredImageHistoryForIndexedDb(
    imageHistory: HistoryMetadata[],
    restoredFilenames?: ReadonlySet<string>
): HistoryMetadata[] {
    return filterImageHistoryByFilenames(imageHistory, restoredFilenames)
        .map((entry) => ({
            ...entry,
            images: entry.images.map((image) => ({
                filename: image.filename,
                ...(typeof image.size === 'number' ? { size: image.size } : {}),
                syncStatus: 'synced' as const
            })),
            storageModeUsed: 'indexeddb' as const
        }))
        .sort((a, b) => b.timestamp - a.timestamp);
}

function mergeHistoryImages(currentImages: HistoryImage[], restoredImages: HistoryImage[]): HistoryImage[] {
    const restoredFilenames = new Set(restoredImages.map((image) => image.filename));
    const localOnlyImages = currentImages.filter((image) => !restoredFilenames.has(image.filename));
    return [...restoredImages.map(cloneHistoryImage), ...localOnlyImages.map(cloneHistoryImage)];
}

function mergeHistoryMetadataEntry(current: HistoryMetadata, restored: HistoryMetadata): HistoryMetadata {
    return {
        ...current,
        ...restored,
        images: mergeHistoryImages(current.images, restored.images)
    };
}

export function mergeRestoredImageHistory(
    currentHistory: HistoryMetadata[],
    restoredHistory: HistoryMetadata[]
): HistoryMetadata[] {
    const mergedByTimestamp = new Map<number, HistoryMetadata>();

    for (const entry of currentHistory) {
        mergedByTimestamp.set(entry.timestamp, cloneHistoryMetadata(entry));
    }
    for (const entry of restoredHistory) {
        const current = mergedByTimestamp.get(entry.timestamp);
        mergedByTimestamp.set(
            entry.timestamp,
            current ? mergeHistoryMetadataEntry(current, entry) : cloneHistoryMetadata(entry)
        );
    }

    return Array.from(mergedByTimestamp.values()).sort((a, b) => b.timestamp - a.timestamp);
}

export function normalizeRestoredVisionTextHistoryForIndexedDb(
    visionTextHistory: VisionTextHistoryMetadata[],
    restoredFilenames?: ReadonlySet<string>
): VisionTextHistoryMetadata[] {
    return filterVisionTextHistoryByFilenames(visionTextHistory, restoredFilenames)
        .map((entry) => ({
            ...entry,
            sourceImages: entry.sourceImages.map((image) => ({
                ...image,
                path: undefined,
                storageModeUsed: 'indexeddb' as const,
                syncStatus: 'synced' as const
            })),
            syncStatus: entry.sourceImages.length > 0 ? ('synced' as const) : entry.syncStatus
        }))
        .sort((a, b) => b.timestamp - a.timestamp);
}

function mergeCreativeWorkspaceTombstones(
    current: readonly CreativeWorkspaceTombstone[] = [],
    restored: readonly CreativeWorkspaceTombstone[] = []
): CreativeWorkspaceTombstone[] {
    const merged = new Map<string, CreativeWorkspaceTombstone>();
    for (const tombstone of [...current, ...restored]) {
        merged.set(`${tombstone.workspaceId}:${tombstone.deletedAt}:${tombstone.deviceId ?? ''}`, { ...tombstone });
    }
    return Array.from(merged.values()).sort((a, b) => b.deletedAt - a.deletedAt);
}

export function mergeRestoredCreativeWorkspaceState(
    currentState: CreativeWorkspaceState,
    restoredState: CreativeWorkspaceState
): CreativeWorkspaceState {
    const byId = new Map(currentState.workspaces.map((workspace) => [workspace.id, { ...workspace }]));
    for (const workspace of restoredState.workspaces) {
        const current = byId.get(workspace.id);
        if (!current || workspace.updatedAt >= current.updatedAt) {
            byId.set(workspace.id, { ...workspace });
        }
    }

    const activeWorkspaceId = byId.has(currentState.activeWorkspaceId)
        ? currentState.activeWorkspaceId
        : restoredState.activeWorkspaceId;

    return normalizeCreativeWorkspaceState({
        version: 1,
        activeWorkspaceId,
        workspaces: Array.from(byId.values()),
        tombstones: mergeCreativeWorkspaceTombstones(currentState.tombstones, restoredState.tombstones),
        updatedAt: Math.max(currentState.updatedAt, restoredState.updatedAt)
    });
}

export function buildSyncedImageObjectKey(basePrefix: string, sha256: string, filename: string): string {
    return `${basePrefix}/images/${sha256}/${filename}`;
}

export function buildManifestBackupKey(basePrefix: string, snapshotId: string, previousSnapshotId: string): string {
    return `${basePrefix}/snapshots/${snapshotId}/backups/${previousSnapshotId}-manifest.json`;
}

export function findMissingPreviousImages(
    previousManifest: SnapshotManifest | null,
    currentImages: ManifestImageEntry[]
): ManifestImageEntry[] {
    if (!previousManifest || previousManifest.images.length === 0) return [];
    const currentFilenames = new Set(currentImages.map((image) => image.filename));
    return previousManifest.images.filter((image) => !currentFilenames.has(image.filename));
}

export function buildRemoteDeletionDisabledWarning(missingCount: number, previousCount: number): string {
    return `远端删除同步未开启：本次检测到 ${missingCount}/${previousCount} 个历史图片只存在于远端，已保留它们的远端引用并继续同步新文件。对象存储凭据无需 DeleteObject 权限；如需让本地删除同步到云端，请在云存储同步设置中显式开启远端删除。`;
}

export function createBulkDeletionPlan(options: {
    previousManifest: SnapshotManifest | null;
    currentImages: ManifestImageEntry[];
    deviceId: string;
    deletedAt?: number;
    allowBulkDeletion?: boolean;
    maxDeletedImages?: number;
    maxDeletedRatio?: number;
}): {
    allowed: boolean;
    tombstones: ManifestTombstoneEntry[];
    reason?: string;
} {
    if (!options.previousManifest || options.previousManifest.images.length === 0) {
        return { allowed: true, tombstones: [] };
    }

    const missingImages = findMissingPreviousImages(options.previousManifest, options.currentImages);
    const deletedAt = options.deletedAt ?? Date.now();
    const tombstones: ManifestTombstoneEntry[] = missingImages.map((image) => ({
        filename: image.filename,
        objectKey: image.objectKey,
        sha256: image.sha256,
        deletedAt,
        deviceId: options.deviceId,
        reason: 'local-delete'
    }));

    if (missingImages.length === 0) {
        return { allowed: true, tombstones };
    }

    const maxDeletedImages = options.maxDeletedImages ?? DEFAULT_BULK_DELETE_IMAGE_LIMIT;
    const maxDeletedRatio = options.maxDeletedRatio ?? DEFAULT_BULK_DELETE_RATIO_LIMIT;
    const deletedRatio = missingImages.length / options.previousManifest.images.length;
    const exceedsLimit = missingImages.length > maxDeletedImages || deletedRatio > maxDeletedRatio;

    if (exceedsLimit && !options.allowBulkDeletion) {
        return {
            allowed: false,
            tombstones,
            reason: `Bulk deletion guard blocked publishing ${missingImages.length} tombstone(s) from ${options.previousManifest.images.length} previous image(s). Set allowBulkDeletion to true to allow intentional deletion sync.`
        };
    }

    return { allowed: true, tombstones };
}

export function mergePreviousImageEntriesForMetadata(
    manifest: SnapshotManifest,
    previousManifest: SnapshotManifest | null
): SnapshotManifest {
    if (!previousManifest || previousManifest.images.length === 0) return manifest;
    return mergeManifestImageEntries({ ...manifest, images: [] }, previousManifest);
}

export function mergeManifestImageEntries(
    manifest: SnapshotManifest,
    previousManifest: SnapshotManifest | null
): SnapshotManifest {
    if (!previousManifest || previousManifest.images.length === 0) return manifest;

    const merged = new Map<string, ManifestImageEntry>();
    for (const image of previousManifest.images) {
        merged.set(image.filename, { ...image });
    }
    for (const image of manifest.images) {
        merged.set(image.filename, { ...image });
    }

    return { ...manifest, images: Array.from(merged.values()) };
}

export function filterManifestImagesBySince(manifest: SnapshotManifest, since?: number): SnapshotManifest {
    const recentFilenames = getScopedHistoryImageFilenames(manifest, since);
    if (!recentFilenames) return manifest;
    const filteredImages = manifest.images.filter((image) => recentFilenames.has(image.filename));
    const filteredImageFilenames = new Set(filteredImages.map((image) => image.filename));

    return {
        ...manifest,
        images: filteredImages,
        imageHistory: filterImageHistoryByFilenames(manifest.imageHistory, filteredImageFilenames),
        visionTextHistory: filterVisionTextHistoryByFilenames(manifest.visionTextHistory ?? [], filteredImageFilenames),
        imageScopeSince: since
    };
}

export function filterManifestImagesByHistoryType(
    manifest: SnapshotManifest,
    historyType?: 'image' | 'vision-text' | 'video'
): SnapshotManifest {
    if (!historyType) return manifest;

    const filenames = new Set<string>();
    if (historyType === 'image') {
        for (const entry of manifest.imageHistory) {
            for (const image of entry.images) filenames.add(image.filename);
        }
        return {
            ...manifest,
            images: manifest.images.filter((image) => filenames.has(image.filename)),
            visionTextHistory: [],
            videoHistory: []
        };
    }

    if (historyType === 'video') {
        for (const entry of manifest.videoHistory ?? []) {
            for (const asset of entry.sourceAssets ?? []) filenames.add(asset.filename);
            for (const asset of entry.resultAssets ?? []) filenames.add(asset.filename);
        }
        return {
            ...manifest,
            images: manifest.images.filter((image) => filenames.has(image.filename)),
            imageHistory: [],
            visionTextHistory: []
        };
    }

    for (const entry of manifest.visionTextHistory ?? []) {
        for (const image of entry.sourceImages) filenames.add(image.filename);
    }

    return {
        ...manifest,
        images: manifest.images.filter((image) => filenames.has(image.filename)),
        imageHistory: [],
        videoHistory: []
    };
}

function applyAppConfigScope(
    current: Partial<AppConfig>,
    previous: Partial<AppConfig> | undefined,
    scopes: SyncAutoSyncScopes
): Partial<AppConfig> {
    const next: Partial<AppConfig> = { ...(previous ?? {}) };

    if (scopes.appConfig) {
        for (const [key, value] of Object.entries(current)) {
            if (key === 'promptPolish') continue;
            (next as Record<string, unknown>)[key] = value;
        }
    }

    if (current.promptPolish || previous?.promptPolish) {
        const prevPolish = previous?.promptPolish;
        const currPolish = current.promptPolish;
        if (scopes.appConfig && scopes.polishingPrompts) {
            if (currPolish) next.promptPolish = { ...currPolish };
        } else if (scopes.appConfig && !scopes.polishingPrompts) {
            if (prevPolish && currPolish) {
                next.promptPolish = {
                    ...prevPolish,
                    thinkingEnabled: currPolish.thinkingEnabled,
                    thinkingEffort: currPolish.thinkingEffort,
                    thinkingEffortFormat: currPolish.thinkingEffortFormat
                };
            } else if (prevPolish) {
                next.promptPolish = { ...prevPolish };
            }
        } else if (!scopes.appConfig && scopes.polishingPrompts && currPolish) {
            next.promptPolish = {
                ...(prevPolish ?? currPolish),
                systemPrompt: currPolish.systemPrompt,
                presetId: currPolish.presetId,
                customPrompts: currPolish.customPrompts,
                pickerOrder: currPolish.pickerOrder
            };
        }
    }

    return next;
}

export function applyManifestScope(
    manifest: SnapshotManifest,
    previousManifest: SnapshotManifest | null,
    scopes?: SyncAutoSyncScopes
): SnapshotManifest {
    if (!scopes) return manifest;

    return {
        ...manifest,
        appConfig: applyAppConfigScope(manifest.appConfig, previousManifest?.appConfig, scopes),
        promptHistory: scopes.promptHistory ? manifest.promptHistory : previousManifest?.promptHistory ?? [],
        userPromptTemplates: scopes.promptTemplates
            ? manifest.userPromptTemplates
            : previousManifest?.userPromptTemplates ?? [],
        imageHistory:
            scopes.imageHistory || scopes.imageBlobs ? manifest.imageHistory : previousManifest?.imageHistory ?? [],
        visionTextHistory:
            scopes.visionTextHistory || scopes.visionTextSourceImages
                ? manifest.visionTextHistory ?? []
                : previousManifest?.visionTextHistory ?? [],
        videoHistory:
            scopes.videoHistory || scopes.videoSourceImages || scopes.videoThumbnails || scopes.videoFiles
                ? manifest.videoHistory ?? []
                : previousManifest?.videoHistory ?? [],
        creativeWorkspaceState: manifest.creativeWorkspaceState ?? previousManifest?.creativeWorkspaceState,
        images:
            scopes.imageBlobs ||
            scopes.visionTextSourceImages ||
            scopes.videoSourceImages ||
            scopes.videoThumbnails ||
            scopes.videoFiles
                ? mergeManifestImageEntries(manifest, previousManifest).images
                : previousManifest?.images ?? []
    };
}

export function getRestorePlan(
    mode: RestoreSyncMode,
    manifest: SnapshotManifest
): {
    restoreMetadata: boolean;
    restoreImages: boolean;
    totalImages: number;
} {
    const restoreMetadata = mode === 'full' || mode === 'metadata';
    const restoreImages = (mode === 'full' || mode === 'images') && manifest.images.length > 0;
    return {
        restoreMetadata,
        restoreImages,
        totalImages: restoreImages ? manifest.images.length : 0
    };
}

export function getNextManifestRevision(previousManifest: SnapshotManifest | null): number {
    return previousManifest?.revision ? previousManifest.revision + 1 : DEFAULT_MANIFEST_REVISION;
}
