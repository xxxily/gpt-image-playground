import { filterManifestImagesByHistoryType, normalizeRestoredVisionTextHistoryForIndexedDb } from '@/lib/sync/client/merge';
import { createS3StorageProvider } from '@/lib/sync/client/transport';
import { runWithConcurrency } from '@/lib/sync/client/types';
import { MANIFEST_VERSION, type SnapshotManifest } from '@/lib/sync/manifest';
import { DEFAULT_SYNC_CONFIG, type SyncProviderConfig } from '@/lib/sync/provider-config';
import { afterEach, describe, expect, it, vi } from 'vitest';

function makeManifest(): SnapshotManifest {
    return {
        version: MANIFEST_VERSION,
        snapshotId: 'snap-1',
        createdAt: 1700000000000,
        appConfig: {},
        promptHistory: [],
        userPromptTemplates: [],
        imageHistory: [
            {
                timestamp: 1000,
                images: [{ filename: 'img-a.png', syncStatus: 'synced' }],
                storageModeUsed: 'indexeddb',
                durationMs: 100,
                quality: 'auto',
                background: 'auto',
                moderation: 'auto',
                output_format: 'png',
                prompt: 'a',
                mode: 'generate',
                costDetails: null,
                model: 'gpt-image-2'
            }
        ],
        visionTextHistory: [
            {
                id: 'vt-1',
                type: 'image-to-text',
                timestamp: 2000,
                durationMs: 50,
                prompt: 'describe',
                taskType: 'image_description',
                detail: 'auto',
                responseFormat: 'text',
                structuredOutputEnabled: false,
                maxOutputTokens: 256,
                sourceImages: [
                    {
                        filename: 'vt-src.png',
                        path: '/local/old.png',
                        source: 'uploaded',
                        storageModeUsed: 'fs',
                        syncStatus: 'local_only'
                    }
                ],
                resultText: 'ok',
                structuredResult: null,
                providerKind: 'openai',
                providerInstanceId: 'openai:default',
                model: 'gpt-5.4',
                apiCompatibility: 'chat-completions',
                syncStatus: 'local_only'
            }
        ],
        videoHistory: [
            {
                id: 'vid-1',
                type: 'text-to-video',
                timestamp: 3000,
                prompt: 'waves',
                providerEndpointId: 'openai:default',
                providerKind: 'openai',
                providerProtocol: 'openai-videos',
                rawModelId: 'sora-2',
                sourceAssets: [],
                resultAssets: [
                    {
                        filename: 'vid-out.mp4',
                        kind: 'video',
                        mimeType: 'video/mp4',
                        storageModeUsed: 'indexeddb',
                        size: 512
                    }
                ],
                job: {
                    id: 'job-1',
                    status: 'succeeded',
                    createdAt: 3000,
                    updatedAt: 3000
                },
                parameters: { aspectRatio: '16:9', durationSeconds: 4 },
                syncStatus: 'synced'
            }
        ],
        images: [
            {
                filename: 'img-a.png',
                sha256: 'a'.repeat(64),
                objectKey: `gpt-image-playground/v1/default/images/${'a'.repeat(64)}/img-a.png`,
                mimeType: 'image/png',
                size: 10
            },
            {
                filename: 'vt-src.png',
                sha256: 'b'.repeat(64),
                objectKey: `gpt-image-playground/v1/default/images/${'b'.repeat(64)}/vt-src.png`,
                mimeType: 'image/png',
                size: 20
            },
            {
                filename: 'vid-out.mp4',
                sha256: 'c'.repeat(64),
                objectKey: `gpt-image-playground/v1/default/images/${'c'.repeat(64)}/vid-out.mp4`,
                mimeType: 'video/mp4',
                size: 30
            }
        ]
    };
}

describe('sync client modular helpers', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('filters manifest assets cleanly by historyType (image, vision-text, video)', () => {
        const manifest = makeManifest();

        const imageOnly = filterManifestImagesByHistoryType(manifest, 'image');
        expect(imageOnly.images.map((item) => item.filename)).toEqual(['img-a.png']);
        expect(imageOnly.visionTextHistory).toEqual([]);
        expect(imageOnly.videoHistory).toEqual([]);

        const visionOnly = filterManifestImagesByHistoryType(manifest, 'vision-text');
        expect(visionOnly.images.map((item) => item.filename)).toEqual(['vt-src.png']);
        expect(visionOnly.imageHistory).toEqual([]);
        expect(visionOnly.videoHistory).toEqual([]);

        const videoOnly = filterManifestImagesByHistoryType(manifest, 'video');
        expect(videoOnly.images.map((item) => item.filename)).toEqual(['vid-out.mp4']);
        expect(videoOnly.imageHistory).toEqual([]);
        expect(videoOnly.visionTextHistory).toEqual([]);
    });

    it('normalizes restored vision-text source image refs to IndexedDB synced metadata', () => {
        const manifest = makeManifest();
        const normalized = normalizeRestoredVisionTextHistoryForIndexedDb(
            manifest.visionTextHistory ?? [],
            new Set(['vt-src.png'])
        );

        expect(normalized).toHaveLength(1);
        expect(normalized[0]?.syncStatus).toBe('synced');
        expect(normalized[0]?.sourceImages[0]).toMatchObject({
            filename: 'vt-src.png',
            path: undefined,
            storageModeUsed: 'indexeddb',
            syncStatus: 'synced'
        });
    });

    it('enforces bounded concurrency in runWithConcurrency', async () => {
        let active = 0;
        let maxActive = 0;
        const completed: number[] = [];

        await runWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (item) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            completed.push(item);
            active -= 1;
        });

        expect(maxActive).toBeLessThanOrEqual(2);
        expect(completed.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('routes createS3StorageProvider operations via server relay when requestMode=server', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const url = String(input);
            if (url === '/api/storage/s3/list') {
                return new Response(
                    JSON.stringify({
                        prefix: 'gpt-image-playground/v1/default/',
                        count: 1,
                        objects: [{ key: 'gpt-image-playground/v1/default/manifest.json', size: 42, lastModified: '2026-01-01T00:00:00Z' }]
                    }),
                    { status: 200, headers: { 'content-type': 'application/json' } }
                );
            }
            if (url === '/api/storage/s3/object' && init?.method === 'POST') {
                return new Response(JSON.stringify({ contentLength: 42, metadata: { sha256: 'abc' } }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' }
                });
            }
            return new Response(null, { status: 200 });
        });

        const cfg: SyncProviderConfig = {
            ...DEFAULT_SYNC_CONFIG,
            s3: {
                ...DEFAULT_SYNC_CONFIG.s3,
                endpoint: 'https://s3.example.com',
                bucket: 'test-bucket',
                accessKeyId: 'test-access-key',
                secretAccessKey: 'test-secret-key',
                requestMode: 'server'
            }
        };

        const provider = createS3StorageProvider(cfg, { requestMode: 'server' });
        const objects = await provider.listObjects('gpt-image-playground/v1/default/');
        expect(objects).toHaveLength(1);
        const head = await provider.headObject('gpt-image-playground/v1/default/manifest.json');
        expect(head).toEqual({ contentLength: 42, metadata: { sha256: 'abc' } });
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});
