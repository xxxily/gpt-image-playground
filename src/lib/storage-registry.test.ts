import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
    LEGACY_V2_CONFIG_STORAGE_KEY,
    STORAGE_KEYS,
    STORAGE_REGISTRY,
    clearLocalStorageByRegistry,
    createLocalStorageBackup,
    getClearableLocalStorageKeys,
    getStorageRegistryEntries,
    isRegisteredBrowserStorageKey
} from './storage-registry';

function createStorage(initial: Record<string, string>) {
    const store = new Map(Object.entries(initial));
    return {
        get length() {
            return store.size;
        },
        key: (index: number) => Array.from(store.keys())[index] ?? null,
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
            store.set(key, value);
        },
        removeItem: (key: string) => {
            store.delete(key);
        }
    };
}

function walkNonTestSourceFiles(dir: string): string[] {
    const results: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
            results.push(...walkNonTestSourceFiles(fullPath));
            continue;
        }
        if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) continue;
        if (entry.name.endsWith('.test.ts') || entry.name.endsWith('.test.tsx')) continue;
        results.push(fullPath);
    }
    return results;
}

describe('storage registry v3', () => {
    it('documents sensitive browser storage separately from user content using gip.v3.* keys', () => {
        expect(STORAGE_REGISTRY).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ id: 'app-config', key: STORAGE_KEYS.config, sensitivity: 'secret' }),
                expect.objectContaining({ id: 'sync-config', key: STORAGE_KEYS.syncConfig, sensitivity: 'secret' }),
                expect.objectContaining({ id: 'image-blobs', key: 'ImageDB.images', medium: 'indexedDB' })
            ])
        );

        for (const entry of STORAGE_REGISTRY) {
            if (entry.medium === 'localStorage' || entry.medium === 'sessionStorage') {
                expect(entry.key.startsWith('gip.v3.')).toBe(true);
            }
        }
    });

    it('matches every Dexie ImageDB table 1-to-1 with indexedDB registry entries', () => {
        const runtimeTableKeys = db.tables.map((table) => `${db.name}.${table.name}`).sort();
        const registryIndexedDbKeys = STORAGE_REGISTRY.filter((entry) => entry.medium === 'indexedDB')
            .map((entry) => entry.key)
            .sort();

        expect(db.name).toBe('ImageDB');
        expect(registryIndexedDbKeys).toEqual(runtimeTableKeys);
    });

    it('registers every static localStorage and sessionStorage key referenced across src/', () => {
        const srcRoot = path.resolve(process.cwd(), 'src');
        const sourceFiles = walkNonTestSourceFiles(srcRoot);
        const directCallRegex =
            /\b(localStorage|sessionStorage)\.(?:getItem|setItem|removeItem)\(\s*(['"`])([^'"`$]+)\2/gu;
        const unregistered: Array<{ file: string; medium: string; key: string }> = [];

        for (const file of sourceFiles) {
            const rel = path.relative(process.cwd(), file);
            const content = fs.readFileSync(file, 'utf-8');

            for (const match of content.matchAll(directCallRegex)) {
                const medium = match[1] as 'localStorage' | 'sessionStorage';
                const key = match[3];
                if (key === LEGACY_V2_CONFIG_STORAGE_KEY && rel === 'src/lib/config-store.ts') continue;
                if (!isRegisteredBrowserStorageKey(medium, key)) {
                    unregistered.push({ file: rel, medium, key });
                }
            }
        }

        expect(unregistered).toEqual([]);

        // Every constant in STORAGE_KEYS must also be backed by STORAGE_REGISTRY
        for (const [name, keyValue] of Object.entries(STORAGE_KEYS)) {
            const sampleKey = keyValue.endsWith('.') ? `${keyValue}sample` : keyValue;
            const registered =
                isRegisteredBrowserStorageKey('localStorage', sampleKey) ||
                isRegisteredBrowserStorageKey('sessionStorage', sampleKey);
            expect(registered, `STORAGE_KEYS.${name} (${keyValue}) is not registered`).toBe(true);
        }
    });

    it('returns clearable localStorage keys by data group', () => {
        expect(getClearableLocalStorageKeys(['config'])).toEqual(
            expect.arrayContaining([
                STORAGE_KEYS.config,
                STORAGE_KEYS.configLegacyBackup,
                `${STORAGE_KEYS.configBackupPrefix}*`,
                STORAGE_KEYS.configBackupIndex
            ])
        );
        expect(getStorageRegistryEntries('history').every((entry) => entry.group === 'history')).toBe(true);
    });

    it('backs up and clears only registry-matched localStorage groups', () => {
        const now = vi.spyOn(Date, 'now').mockReturnValue(1234);
        const storage = createStorage({
            [STORAGE_KEYS.config]: '{"schemaVersion":3}',
            [`${STORAGE_KEYS.configBackupPrefix}1`]: '{}',
            [STORAGE_KEYS.syncConfig]: '{"s3":{}}',
            unrelated: 'keep'
        });

        const backup = createLocalStorageBackup(storage, ['config']);
        const cleared = clearLocalStorageByRegistry(storage, ['config']);

        expect(backup).toEqual({
            createdAt: 1234,
            entries: {
                [STORAGE_KEYS.config]: '{"schemaVersion":3}',
                [`${STORAGE_KEYS.configBackupPrefix}1`]: '{}'
            }
        });
        expect(cleared).toEqual([STORAGE_KEYS.config, `${STORAGE_KEYS.configBackupPrefix}1`]);
        expect(storage.getItem(STORAGE_KEYS.syncConfig)).toBe('{"s3":{}}');
        expect(storage.getItem('unrelated')).toBe('keep');
        now.mockRestore();
    });
});
