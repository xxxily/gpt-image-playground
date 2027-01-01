import { describe, it, expect } from 'vitest';
import { buildManifest, createSnapshot, verifyManifestRoundtrip, sanitizeAppConfigForSync } from '@/lib/sync/snapshot';
import { DEFAULT_MANIFEST_REVISION, validateManifest, MANIFEST_VERSION } from '@/lib/sync/manifest';
import { DEFAULT_CONFIG, type AppConfig } from '@/lib/config';
import type { HistoryMetadata } from '@/types/history';
import type { PromptTemplate } from '@/types/prompt-template';
import type { PromptHistoryEntry } from '@/lib/prompt-history';

const mockAppConfig: AppConfig = {
    ...DEFAULT_CONFIG,
    providerEndpoints: [
        {
            id: 'openai:default',
            provider: 'openai-compatible',
            name: 'OpenAI',
            apiKey: 'endpoint-secret-key',
            apiBaseUrl: 'https://api.openai.com/v1',
            protocol: 'openai-images',
            enabled: true
        }
    ],
    promptPolish: {
        ...DEFAULT_CONFIG.promptPolish,
        systemPrompt: 'You are a helpful assistant',
        presetId: 'balanced',
        thinkingEnabled: false,
        thinkingEffort: 'medium',
        thinkingEffortFormat: 'openai',
        customPrompts: [],
        pickerOrder: []
    },
    runtime: {
        ...DEFAULT_CONFIG.runtime,
        connectionMode: 'proxy',
        maxConcurrentTasks: 3,
        promptHistoryLimit: 20,
        desktopStorageMode: 'indexeddb',
        desktopStoragePath: '/Users/demo/Pictures',
        desktopProxyMode: 'manual',
        desktopProxyUrl: 'http://user:pass@127.0.0.1:7890',
        desktopPublicServiceMode: 'current',
        desktopPublicServiceUrl: '',
        desktopDebugMode: true
    }
};

const mockPromptHistory: PromptHistoryEntry[] = [
    { prompt: 'a cat', timestamp: 1700000000000 },
    { prompt: 'a dog', timestamp: 1700000001000 }
];

const mockTemplates: PromptTemplate[] = [
    { id: 't1', name: 'Logo', categoryId: 'cat1', prompt: 'Design a logo' }
];

const mockImageHistory: HistoryMetadata[] = [
    {
        timestamp: 1700000000000,
        images: [{ filename: 'test.png', size: 123456 }],
        durationMs: 5000,
        quality: 'auto',
        background: 'auto',
        moderation: 'auto',
        prompt: 'test prompt',
        mode: 'generate',
        costDetails: { estimated_cost_usd: 0.04, text_input_tokens: 100, image_input_tokens: 0, image_output_tokens: 0 }
    }
];

const validSha256 = 'a'.repeat(64);
const validSha256B = 'b'.repeat(64);
const basePrefix = 'gpt-image-playground/v1/test-profile';

describe('buildManifest', () => {
    it('strips API keys and desktop local proxy/path fields from appConfig', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            []
        );

        expect(manifest.appConfig.providerEndpoints?.[0]?.apiKey).toBe('');
        expect(manifest.appConfig.runtime?.desktopStoragePath).toBe('');
        expect(manifest.appConfig.runtime?.desktopProxyMode).toBe('disabled');
        expect(manifest.appConfig.runtime?.desktopProxyUrl).toBe('');
        expect(manifest.appConfig.runtime?.desktopDebugMode).toBe(false);
    });

    it('preserves non-secret v3 config fields', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            []
        );

        expect(manifest.appConfig.providerEndpoints?.[0]?.apiBaseUrl).toBe('https://api.openai.com/v1');
        expect(manifest.appConfig.runtime?.desktopStorageMode).toBe('indexeddb');
        expect(manifest.appConfig.runtime?.maxConcurrentTasks).toBe(3);
        expect(manifest.imageHistory[0].images[0].size).toBe(123456);
    });

    it('has v3 manifest version and snapshotId', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            []
        );

        expect(manifest.version).toBe(MANIFEST_VERSION);
        expect(manifest.version).toBe(3);
        expect(manifest.snapshotId).toBe('snap-001');
    });

    it('records producer device and monotonic manifest revision metadata', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            [],
            undefined,
            'metadata',
            {
                deviceId: 'device-alpha',
                revision: 12,
                parentSnapshotId: 'snap-000'
            }
        );

        expect(manifest.deviceId).toBe('device-alpha');
        expect(manifest.revision).toBe(12);
        expect(manifest.parentSnapshotId).toBe('snap-000');
    });

    it('stores tombstones for intentional remote deletions', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            [],
            undefined,
            'metadata',
            {
                deviceId: 'device-alpha',
                tombstones: [
                    {
                        filename: 'deleted.png',
                        objectKey: `gpt-image-playground/v1/default/images/${validSha256}/deleted.png`,
                        sha256: validSha256,
                        deletedAt: 1778310000000,
                        deviceId: 'device-alpha',
                        reason: 'local-delete'
                    }
                ]
            }
        );

        expect(manifest.tombstones).toEqual([
            {
                filename: 'deleted.png',
                objectKey: `gpt-image-playground/v1/default/images/${validSha256}/deleted.png`,
                sha256: validSha256,
                deletedAt: 1778310000000,
                deviceId: 'device-alpha',
                reason: 'local-delete'
            }
        ]);
    });

    it('serializes prompt history', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            []
        );

        expect(manifest.promptHistory).toEqual(mockPromptHistory);
    });

    it('serializes templates without source field', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            []
        );

        expect(manifest.userPromptTemplates).toHaveLength(1);
        expect(manifest.userPromptTemplates[0]).not.toHaveProperty('source');
    });
});

describe('verifyManifestRoundtrip', () => {
    it('rejects manifest with non-empty providerEndpoints apiKey', () => {
        const manifest = buildManifest('snap-001', basePrefix, mockAppConfig, [], [], [], []);
        const badManifest = {
            ...manifest,
            appConfig: {
                ...manifest.appConfig,
                providerEndpoints: [
                    {
                        ...mockAppConfig.providerEndpoints[0],
                        apiKey: 'leaked-endpoint-key'
                    }
                ]
            }
        };
        expect(verifyManifestRoundtrip(badManifest)).toBeNull();
    });

    it('rejects manifest with non-empty runtime.desktopProxyUrl', () => {
        const manifest = buildManifest('snap-001', basePrefix, mockAppConfig, [], [], [], []);
        const badManifest = {
            ...manifest,
            appConfig: {
                ...manifest.appConfig,
                runtime: {
                    ...manifest.appConfig.runtime,
                    desktopProxyUrl: 'http://user:pass@proxy.local:7890'
                }
            }
        };
        expect(verifyManifestRoundtrip(badManifest)).toBeNull();
    });

    it('rejects manifest with duplicate filenames', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            [],
            [],
            [],
            [
                { filename: 'a.png', sha256: validSha256, objectKey: 'k1', mimeType: 'image/png', size: 100 },
                { filename: 'a.png', sha256: validSha256B, objectKey: 'k2', mimeType: 'image/png', size: 200 }
            ]
        );
        expect(verifyManifestRoundtrip(manifest)).toBeNull();
    });

    it('rejects invalid filename pattern', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            [],
            [],
            [],
            [{ filename: '../../etc/passwd', sha256: validSha256, objectKey: 'k', mimeType: 'text/plain', size: 10 }]
        );
        expect(verifyManifestRoundtrip(manifest)).toBeNull();
    });

    it('rejects non-content-addressed legacy /images/{filename} object keys', () => {
        const manifest = buildManifest('snap-001', basePrefix, mockAppConfig, [], [], [], []);
        const legacyManifest = {
            ...manifest,
            images: [
                {
                    filename: 'photo-001.png',
                    sha256: validSha256,
                    objectKey: `${basePrefix}/images/photo-001.png`,
                    mimeType: 'image/png',
                    size: 1024
                }
            ]
        };
        expect(verifyManifestRoundtrip(legacyManifest)).toBeNull();
    });

    it('accepts valid content-addressed manifest', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            mockPromptHistory,
            mockTemplates,
            mockImageHistory,
            [
                {
                    filename: 'photo-001.png',
                    sha256: validSha256,
                    objectKey: `${basePrefix}/images/${validSha256}/photo-001.png`,
                    mimeType: 'image/png',
                    size: 1024
                }
            ]
        );
        const verified = verifyManifestRoundtrip(manifest);
        expect(verified).not.toBeNull();
        expect(verified?.snapshotId).toBe('snap-001');
        expect(verified?.images).toHaveLength(1);
        expect(verified?.images[0]?.objectKey).toBe(`${basePrefix}/images/${validSha256}/photo-001.png`);
    });

    it('rejects manifest with legacy v1 or wrong version', () => {
        const manifest = buildManifest('snap-001', basePrefix, mockAppConfig, [], [], [], []);
        expect(verifyManifestRoundtrip({ ...manifest, version: 1 })).toBeNull();
        expect(verifyManifestRoundtrip({ ...manifest, version: 999 })).toBeNull();
    });

    it('rejects tombstones with unsafe object keys', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            [],
            [],
            [],
            [],
            undefined,
            'full',
            {
                deviceId: 'device-alpha',
                tombstones: [
                    {
                        filename: 'deleted.png',
                        objectKey: '../outside/deleted.png',
                        sha256: validSha256,
                        deletedAt: 1778310000000,
                        deviceId: 'device-alpha',
                        reason: 'local-delete'
                    }
                ]
            }
        );

        expect(verifyManifestRoundtrip(manifest)).toBeNull();
    });

    it('rejects null and array input', () => {
        expect(verifyManifestRoundtrip(null)).toBeNull();
        expect(verifyManifestRoundtrip([])).toBeNull();
    });
});

describe('validateManifest', () => {
    it('rejects empty images array entries with missing fields', () => {
        const result = validateManifest({
            version: MANIFEST_VERSION,
            snapshotId: 's1',
            createdAt: Date.now(),
            deviceId: 'device-alpha',
            appConfig: {},
            promptHistory: [],
            userPromptTemplates: [],
            imageHistory: [],
            images: [{ filename: 'a.png' }]
        });
        expect(result).toBeNull();
    });

    it('accepts minimal valid v3 manifest with deviceId', () => {
        const result = validateManifest({
            version: MANIFEST_VERSION,
            snapshotId: 's1',
            createdAt: Date.now(),
            deviceId: 'device-alpha',
            appConfig: {},
            promptHistory: [],
            userPromptTemplates: [],
            imageHistory: [],
            images: []
        });
        expect(result).not.toBeNull();
        expect(result?.revision).toBe(DEFAULT_MANIFEST_REVISION);
        expect(result?.deviceId).toBe('device-alpha');
        expect(result?.tombstones).toEqual([]);
    });

    it('rejects manifests missing deviceId (no legacy-device fallback)', () => {
        const result = validateManifest({
            version: MANIFEST_VERSION,
            snapshotId: 'legacy-snapshot',
            createdAt: Date.now(),
            appConfig: {},
            promptHistory: [],
            userPromptTemplates: [],
            imageHistory: [],
            images: []
        });

        expect(result).toBeNull();
    });

    it('rejects tombstones with invalid deletion metadata', () => {
        const result = validateManifest({
            version: MANIFEST_VERSION,
            snapshotId: 's1',
            createdAt: Date.now(),
            revision: 2,
            deviceId: 'device-alpha',
            appConfig: {},
            promptHistory: [],
            userPromptTemplates: [],
            imageHistory: [],
            images: [],
            tombstones: [{ filename: 'deleted.png', deletedAt: 0 }]
        });

        expect(result).toBeNull();
    });
});

describe('buildManifest syncMode', () => {
    it('includes syncMode field when provided', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            [],
            [],
            [],
            [],
            undefined,
            'metadata'
        );
        expect(manifest.syncMode).toBe('metadata');
    });

    it('omits syncMode when not provided', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            [],
            [],
            [],
            []
        );
        expect(manifest.syncMode).toBeUndefined();
    });

    it('accepts metadata-mode manifest with empty images via validateManifest', () => {
        const manifest = buildManifest(
            'snap-001',
            basePrefix,
            mockAppConfig,
            [],
            [],
            [],
            [],
            undefined,
            'metadata'
        );
        const raw = JSON.parse(JSON.stringify(manifest));
        const validated = validateManifest(raw);
        expect(validated).not.toBeNull();
        expect(validated?.images).toHaveLength(0);
    });
});

describe('createSnapshot modes', () => {
    it('metadata mode keeps lightweight data but omits image blob entries', async () => {
        const { manifest } = await createSnapshot({
            appConfig: mockAppConfig,
            promptHistory: mockPromptHistory,
            userPromptTemplates: mockTemplates,
            imageHistory: mockImageHistory,
            imageBlobs: new Map([['photo-001.png', new Blob(['image-bytes'], { type: 'image/png' })]]),
            basePrefix,
            mode: 'metadata'
        });

        expect(manifest.syncMode).toBe('metadata');
        expect(manifest.promptHistory).toEqual(mockPromptHistory);
        expect(manifest.userPromptTemplates).toHaveLength(1);
        expect(manifest.imageHistory).toHaveLength(1);
        expect(manifest.images).toHaveLength(0);
        expect(manifest.totalLocalImages).toBe(1);
    });
});

describe('sanitizeAppConfigForSync', () => {
    it('clears desktopStoragePath, desktopProxyUrl, desktopDebugMode and API keys', () => {
        const sanitized = sanitizeAppConfigForSync(mockAppConfig);
        expect(sanitized.providerEndpoints?.[0]?.apiKey).toBe('');
        expect(sanitized.runtime?.desktopStoragePath).toBe('');
        expect(sanitized.runtime?.desktopProxyMode).toBe('disabled');
        expect(sanitized.runtime?.desktopProxyUrl).toBe('');
        expect(sanitized.runtime?.desktopDebugMode).toBe(false);
    });
});
