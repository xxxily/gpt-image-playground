import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { bulkGetMock, getMock } = vi.hoisted(() => ({
    bulkGetMock: vi.fn(),
    getMock: vi.fn()
}));

vi.mock('./db', () => ({
    db: {
        images: {
            bulkGet: bulkGetMock,
            get: getMock
        }
    }
}));

import { BlobUrlStore } from './blob-url-store';

function createDeferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe('BlobUrlStore LRU cache and bounded concurrent fallback', () => {
    let nextBlobId = 0;
    let createObjectURLSpy: ReturnType<typeof vi.spyOn>;
    let revokeObjectURLSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        nextBlobId = 0;
        bulkGetMock.mockReset();
        getMock.mockReset();
        createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
            nextBlobId += 1;
            return `blob:https://app.example/${nextBlobId}`;
        });
        revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('evicts the least-recently-used unsubscribed entries and calls URL.revokeObjectURL', () => {
        const store = new BlobUrlStore({ maxEntries: 2 });

        store.set('img-1.png', 'blob:https://app.example/1');
        store.set('img-2.png', 'blob:https://app.example/2');

        // Access img-1 so img-2 becomes the LRU candidate.
        expect(store.getCached('img-1.png')).toBe('blob:https://app.example/1');

        store.set('img-3.png', 'blob:https://app.example/3');

        expect(store.size).toBe(2);
        expect(store.getCached('img-2.png')).toBeUndefined();
        expect(store.getCached('img-1.png')).toBe('blob:https://app.example/1');
        expect(store.getCached('img-3.png')).toBe('blob:https://app.example/3');
        expect(revokeObjectURLSpy).toHaveBeenCalledTimes(1);
        expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:https://app.example/2');
    });

    it('protects actively subscribed entries from eviction and reclaims them once unsubscribed', () => {
        const store = new BlobUrlStore({ maxEntries: 2 });

        store.set('pinned-1.png', 'blob:https://app.example/p1');
        store.set('pinned-2.png', 'blob:https://app.example/p2');

        const unsub1 = store.subscribe('pinned-1.png', () => undefined);
        const unsub2 = store.subscribe('pinned-2.png', () => undefined);

        // Both entries are actively subscribed, so adding a 3rd entry must not revoke either.
        store.set('pinned-3.png', 'blob:https://app.example/p3');
        const unsub3 = store.subscribe('pinned-3.png', () => undefined);

        expect(store.size).toBe(3);
        expect(revokeObjectURLSpy).not.toHaveBeenCalled();

        // Once pinned-1 drops to 0 subscribers, it is reclaimed immediately to honor maxEntries=2.
        unsub1();
        expect(store.size).toBe(2);
        expect(store.getCached('pinned-1.png')).toBeUndefined();
        expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:https://app.example/p1');

        // Clean up remaining subscriptions.
        unsub2();
        unsub3();
    });

    it('notifies local IndexedDB hits immediately without waiting for slow fallback loaders and caps fallback concurrency to 4', async () => {
        const store = new BlobUrlStore({ maxEntries: 20, fallbackConcurrency: 4 });

        const filenames = [
            'local-1.png',
            'remote-1.png',
            'remote-2.png',
            'remote-3.png',
            'remote-4.png',
            'remote-5.png',
            'remote-6.png',
            'local-2.png'
        ];

        bulkGetMock.mockResolvedValueOnce(
            filenames.map((name) =>
                name.startsWith('local-') ? { blob: new Blob([name], { type: 'image/png' }) } : undefined
            )
        );

        let inFlight = 0;
        let maxInFlight = 0;
        const deferreds = new Map<string, ReturnType<typeof createDeferred<Blob | null>>>();

        store.setFallbackLoader(async (filename) => {
            inFlight += 1;
            maxInFlight = Math.max(maxInFlight, inFlight);
            const deferred = createDeferred<Blob | null>();
            deferreds.set(filename, deferred);
            try {
                return await deferred.promise;
            } finally {
                inFlight -= 1;
            }
        });

        const localNotified: string[] = [];
        store.subscribe('local-1.png', () => localNotified.push('local-1.png'));
        store.subscribe('local-2.png', () => localNotified.push('local-2.png'));

        store.requestMany(filenames);

        // Flush microtask + IndexedDB bulkGet resolution.
        await vi.waitFor(() => {
            expect(localNotified).toEqual(['local-1.png', 'local-2.png']);
        });

        // Local hits are already cached while all remote fallbacks are still pending.
        expect(store.getCached('local-1.png')).toMatch(/^blob:/u);
        expect(store.getCached('local-2.png')).toMatch(/^blob:/u);

        // Concurrency must be strictly bounded to 4 (first 4 remotes active, remotes 5 & 6 queued).
        await vi.waitFor(() => {
            expect(deferreds.size).toBe(4);
        });
        expect(maxInFlight).toBe(4);
        expect(deferreds.has('remote-5.png')).toBe(false);
        expect(deferreds.has('remote-6.png')).toBe(false);

        // Resolve first 4 remote items; items 5 and 6 should start automatically.
        for (const name of ['remote-1.png', 'remote-2.png', 'remote-3.png', 'remote-4.png']) {
            deferreds.get(name)!.resolve(new Blob([name], { type: 'image/png' }));
        }

        await vi.waitFor(() => {
            expect(deferreds.has('remote-5.png')).toBe(true);
            expect(deferreds.has('remote-6.png')).toBe(true);
        });
        expect(maxInFlight).toBe(4);

        deferreds.get('remote-5.png')!.resolve(new Blob(['remote-5'], { type: 'image/png' }));
        deferreds.get('remote-6.png')!.resolve(null);

        await vi.waitFor(() => {
            expect(store.getCached('remote-5.png')).toMatch(/^blob:/u);
            expect(store.hasFailed('remote-6.png')).toBe(true);
        });

        expect(createObjectURLSpy).toHaveBeenCalledTimes(7);
    });
});
