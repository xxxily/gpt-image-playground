import type { AppConfig } from '@/lib/config';
import { serializeConfigForStorage } from '@/lib/config-migrations';
import { generateShortId } from '@/lib/id';
import type { PromptHistoryEntry } from '@/lib/prompt-history';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import type { CreativeWorkspaceState } from '@/types/creative-workspace';
import type { HistoryMetadata, VisionTextHistoryMetadata } from '@/types/history';
import type { PromptTemplate } from '@/types/prompt-template';
import type { ManifestImageEntry, ManifestTombstoneEntry, SnapshotManifest } from './manifest';
import { MANIFEST_VERSION, validateManifest } from './manifest';
import type { SyncResult } from './results';
import { emptySyncResult } from './results';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;

export function sanitizeAppConfigForSync(config: AppConfig): Partial<AppConfig> {
    const serialized = serializeConfigForStorage(config);
    return {
        ...serialized,
        providerEndpoints: serialized.providerEndpoints.map((endpoint) => ({
            ...endpoint,
            apiKey: ''
        })),
        runtime: {
            ...serialized.runtime,
            desktopStoragePath: '',
            desktopProxyMode: 'disabled',
            desktopProxyUrl: '',
            desktopDebugMode: false
        }
    };
}

export async function computeSHA256(blob: Blob): Promise<string> {
    const buf = await blob.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buf);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function createSnapshotId(): string {
    return `${Date.now()}-${generateShortId()}`;
}

export function buildContentAddressedImageKey(basePrefix: string, sha256: string, filename: string): string {
    return `${basePrefix}/images/${sha256}/${filename}`;
}

export function buildManifest(
    snapshotId: string,
    basePrefix: string,
    appConfig: AppConfig,
    promptHistory: PromptHistoryEntry[],
    userPromptTemplates: PromptTemplate[],
    imageHistory: HistoryMetadata[],
    images: ManifestImageEntry[],
    sourceLabel?: string,
    syncMode?: 'full' | 'metadata',
    options?: {
        revision?: number;
        deviceId?: string;
        parentSnapshotId?: string;
        previousManifestBackupKey?: string;
        tombstones?: ManifestTombstoneEntry[];
        visionTextHistory?: VisionTextHistoryMetadata[];
        videoHistory?: VideoHistoryMetadata[];
        creativeWorkspaceState?: CreativeWorkspaceState;
    }
): SnapshotManifest {
    return {
        version: MANIFEST_VERSION,
        snapshotId,
        createdAt: Date.now(),
        revision: options?.revision ?? 1,
        deviceId: options?.deviceId?.trim() || 'device-local',
        parentSnapshotId: options?.parentSnapshotId,
        previousManifestBackupKey: options?.previousManifestBackupKey,
        sourceLabel,
        syncMode,
        appConfig: sanitizeAppConfigForSync(appConfig),
        promptHistory: promptHistory.map((e) => ({ prompt: e.prompt, timestamp: e.timestamp })),
        userPromptTemplates: userPromptTemplates.map((t) => ({
            id: t.id,
            name: t.name,
            categoryId: t.categoryId,
            prompt: t.prompt,
            description: t.description
        })),
        imageHistory: imageHistory.map((history) => ({
            ...history,
            images: history.images.map((image) => ({ ...image }))
        })),
        visionTextHistory: (options?.visionTextHistory ?? []).map((history) => ({
            ...history,
            sourceImages: history.sourceImages.map((image) => ({ ...image })),
            structuredResult: history.structuredResult ? { ...history.structuredResult } : history.structuredResult
        })),
        videoHistory: (options?.videoHistory ?? []).map((history) => ({
            ...history,
            sourceAssets: history.sourceAssets.map((asset) => ({ ...asset })),
            resultAssets: history.resultAssets.map((asset) => ({ ...asset })),
            job: { ...history.job },
            parameters: { ...history.parameters }
        })),
        creativeWorkspaceState: options?.creativeWorkspaceState
            ? {
                  ...options.creativeWorkspaceState,
                  workspaces: options.creativeWorkspaceState.workspaces.map((workspace) => ({ ...workspace })),
                  tombstones: options.creativeWorkspaceState.tombstones?.map((tombstone) => ({ ...tombstone }))
              }
            : undefined,
        images: images.map((image) => ({
            ...image,
            objectKey: buildContentAddressedImageKey(basePrefix, image.sha256, image.filename)
        })),
        tombstones: options?.tombstones?.map((tombstone) => ({ ...tombstone }))
    };
}

export async function createSnapshot(options: {
    appConfig: AppConfig;
    promptHistory: PromptHistoryEntry[];
    userPromptTemplates: PromptTemplate[];
    imageHistory: HistoryMetadata[];
    imageBlobs: Map<string, Blob>;
    basePrefix: string;
    mode?: 'full' | 'metadata';
    deviceId?: string;
}): Promise<{ manifest: SnapshotManifest; result: SyncResult }> {
    const snapshotId = createSnapshotId();
    const mode = options.mode ?? 'full';
    const imageEntries: ManifestImageEntry[] = [];

    if (mode === 'full') {
        for (const [filename, blob] of options.imageBlobs) {
            const sha256 = await computeSHA256(blob);
            imageEntries.push({
                filename,
                sha256,
                objectKey: buildContentAddressedImageKey(options.basePrefix, sha256, filename),
                mimeType: blob.type || 'application/octet-stream',
                size: blob.size
            });
        }
    }

    const manifest = buildManifest(
        snapshotId,
        options.basePrefix,
        options.appConfig,
        options.promptHistory,
        options.userPromptTemplates,
        options.imageHistory,
        imageEntries,
        undefined,
        mode,
        { deviceId: options.deviceId }
    );

    if (mode === 'metadata') {
        manifest.totalLocalImages = options.imageBlobs.size;
    }

    return { manifest, result: emptySyncResult('snapshot') };
}

export function verifyManifestRoundtrip(raw: unknown): SnapshotManifest | null {
    const manifest = validateManifest(raw);
    if (!manifest) return null;

    const seenFilenames = new Set<string>();
    for (const img of manifest.images) {
        if (seenFilenames.has(img.filename)) return null;
        seenFilenames.add(img.filename);
        if (!isSafeManifestImageReference(img)) return null;
    }

    for (const tombstone of manifest.tombstones ?? []) {
        if (!isSafeManifestImageReference(tombstone)) return null;
    }

    const appConfigRecord = manifest.appConfig as Record<string, unknown>;
    if (Array.isArray(appConfigRecord.providerEndpoints)) {
        for (const endpoint of appConfigRecord.providerEndpoints) {
            if (isRecord(endpoint) && typeof endpoint.apiKey === 'string' && endpoint.apiKey.trim()) {
                return null;
            }
        }
    }

    if (isRecord(appConfigRecord.runtime)) {
        const proxyUrl = appConfigRecord.runtime.desktopProxyUrl;
        if (typeof proxyUrl === 'string' && proxyUrl.trim()) {
            return null;
        }
    }

    return manifest;
}

function isSafeManifestImageReference(entry: Pick<ManifestImageEntry, 'filename' | 'sha256' | 'objectKey'>): boolean {
    if (!/^[a-zA-Z0-9._-]+\.([a-z]+)$/.test(entry.filename)) return false;
    if (!SHA256_HEX_PATTERN.test(entry.sha256)) return false;
    if (entry.objectKey.startsWith('/') || entry.objectKey.startsWith('\\')) return false;
    if (entry.objectKey.includes('..') || entry.objectKey.includes('\\') || entry.objectKey.includes('\0')) return false;
    const contentAddressedImageSuffix = `/images/${entry.sha256}/${entry.filename}`;
    return entry.objectKey.endsWith(contentAddressedImageSuffix);
}
