import { db } from './db';
import { isBlobObjectUrl } from './object-url';

type Listener = () => void;

export type BlobFallbackLoader = (filename: string) => Promise<Blob | null>;

export type BlobUrlStoreOptions = {
    maxEntries?: number;
    fallbackConcurrency?: number;
};

export const DEFAULT_DESKTOP_MAX_ENTRIES = 200;
export const DEFAULT_MOBILE_MAX_ENTRIES = 80;
export const DEFAULT_FALLBACK_CONCURRENCY = 4;

const FLUSH_BATCH_SIZE = 32;
const MOBILE_VIEWPORT_BREAKPOINT_PX = 768;

function detectDefaultMaxEntries(): number {
    if (typeof window === 'undefined') return DEFAULT_DESKTOP_MAX_ENTRIES;
    const isNarrowViewport =
        typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth <= MOBILE_VIEWPORT_BREAKPOINT_PX;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/iu.test(ua);
    return isNarrowViewport || isMobileUa ? DEFAULT_MOBILE_MAX_ENTRIES : DEFAULT_DESKTOP_MAX_ENTRIES;
}

function normalizePositiveInt(value: number | undefined, fallback: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) return fallback;
    return Math.floor(value);
}

export class BlobUrlStore {
    private readonly cache = new Map<string, string>();
    private readonly pending = new Set<string>();
    private readonly failed = new Set<string>();
    private readonly subscribers = new Map<string, Set<Listener>>();
    private readonly pendingQueue = new Set<string>();
    private readonly fallbackQueue: string[] = [];
    private readonly fallbackQueuedSet = new Set<string>();
    private flushScheduled = false;
    private activeFallbackCount = 0;
    private storeGeneration = 0;
    private fallbackLoader: BlobFallbackLoader | null = null;
    private maxEntries: number;
    private fallbackConcurrency: number;

    constructor(options: BlobUrlStoreOptions = {}) {
        this.maxEntries = normalizePositiveInt(options.maxEntries, detectDefaultMaxEntries());
        this.fallbackConcurrency = normalizePositiveInt(options.fallbackConcurrency, DEFAULT_FALLBACK_CONCURRENCY);
    }

    configure(options: BlobUrlStoreOptions): void {
        if (options.maxEntries !== undefined) {
            this.maxEntries = normalizePositiveInt(options.maxEntries, this.maxEntries);
            this.evictIfNeeded();
        }
        if (options.fallbackConcurrency !== undefined) {
            this.fallbackConcurrency = normalizePositiveInt(options.fallbackConcurrency, this.fallbackConcurrency);
            this.drainFallbackQueue();
        }
    }

    get size(): number {
        return this.cache.size;
    }

    getMaxEntries(): number {
        return this.maxEntries;
    }

    getSubscriberCount(filename: string): number {
        return this.subscribers.get(filename)?.size ?? 0;
    }

    setFallbackLoader(loader: BlobFallbackLoader | null): void {
        this.fallbackLoader = loader;
    }

    getCached(filename: string): string | undefined {
        const url = this.cache.get(filename);
        if (url === undefined) return undefined;
        // Refresh LRU recency on hit without triggering subscriber notifications.
        this.cache.delete(filename);
        this.cache.set(filename, url);
        return url;
    }

    hasFailed(filename: string): boolean {
        return this.failed.has(filename);
    }

    private setCacheEntry(filename: string, url: string): void {
        const previous = this.cache.get(filename);
        if (previous !== undefined) {
            if (previous !== url && isBlobObjectUrl(previous)) {
                URL.revokeObjectURL(previous);
            }
            this.cache.delete(filename);
        }
        this.cache.set(filename, url);
        this.evictIfNeeded(filename);
    }

    private evictIfNeeded(protectedFilename?: string): void {
        if (this.cache.size <= this.maxEntries) return;

        for (const [candidate, url] of this.cache.entries()) {
            if (this.cache.size <= this.maxEntries) break;
            if (candidate === protectedFilename) continue;
            if (this.getSubscriberCount(candidate) > 0) continue;
            this.cache.delete(candidate);
            if (isBlobObjectUrl(url)) {
                URL.revokeObjectURL(url);
            }
        }
    }

    /**
     * Insert (or replace) a URL for a filename without going through IndexedDB.
     * Used when a task completes with a directly-usable URL (Tauri path, server URL).
     * If a previous blob URL is being replaced, it is revoked.
     */
    set(filename: string, url: string): void {
        const previous = this.cache.get(filename);
        if (previous === url) {
            this.cache.delete(filename);
            this.cache.set(filename, url);
            return;
        }
        this.pending.delete(filename);
        this.failed.delete(filename);
        this.pendingQueue.delete(filename);
        this.setCacheEntry(filename, url);
        this.notify(filename);
    }

    request(filename: string): void {
        if (!filename) return;
        if (this.cache.has(filename) || this.failed.has(filename) || this.pending.has(filename)) return;
        if (this.pendingQueue.has(filename)) return;
        this.pendingQueue.add(filename);
        this.scheduleFlush();
    }

    requestMany(filenames: readonly string[]): void {
        let anyAdded = false;
        for (const filename of filenames) {
            if (!filename) continue;
            if (this.cache.has(filename) || this.failed.has(filename) || this.pending.has(filename)) continue;
            if (this.pendingQueue.has(filename)) continue;
            this.pendingQueue.add(filename);
            anyAdded = true;
        }
        if (anyAdded) this.scheduleFlush();
    }

    private scheduleFlush(): void {
        if (this.flushScheduled) return;
        this.flushScheduled = true;
        queueMicrotask(() => {
            this.flushScheduled = false;
            void this.flushPending();
        });
    }

    private async flushPending(): Promise<void> {
        if (this.pendingQueue.size === 0) return;

        const generation = this.storeGeneration;
        const toLoad = Array.from(this.pendingQueue).filter(
            (filename) => !this.cache.has(filename) && !this.failed.has(filename) && !this.pending.has(filename)
        );
        this.pendingQueue.clear();
        if (toLoad.length === 0) return;

        for (const filename of toLoad) this.pending.add(filename);

        for (let start = 0; start < toLoad.length; start += FLUSH_BATCH_SIZE) {
            if (this.storeGeneration !== generation) return;
            const batch = toLoad.slice(start, start + FLUSH_BATCH_SIZE);
            await this.loadBatch(batch, generation);
        }
    }

    private async loadBatch(filenames: string[], generation: number): Promise<void> {
        let records: Array<{ blob?: Blob } | undefined> = [];
        try {
            records = await db.images.bulkGet(filenames);
        } catch (error) {
            console.warn('blobUrlStore: bulkGet failed, falling back per-item', error);
            records = await Promise.all(
                filenames.map((filename) =>
                    db.images
                        .get(filename)
                        .then((record) => record as { blob?: Blob } | undefined)
                        .catch(() => undefined)
                )
            );
        }

        if (this.storeGeneration !== generation) return;

        const missingForFallback: string[] = [];

        // Fast-path: resolve and notify all IndexedDB hits immediately without waiting for slow fallbacks.
        for (let i = 0; i < filenames.length; i += 1) {
            const filename = filenames[i];
            if (!this.pending.has(filename)) continue;

            const blob = records[i]?.blob;
            if (blob) {
                this.pending.delete(filename);
                if (!this.cache.has(filename)) {
                    const url = URL.createObjectURL(blob);
                    this.setCacheEntry(filename, url);
                }
                this.notify(filename);
                continue;
            }

            if (this.fallbackLoader) {
                missingForFallback.push(filename);
            } else {
                this.pending.delete(filename);
                this.failed.add(filename);
                this.notify(filename);
            }
        }

        if (missingForFallback.length > 0) {
            for (const filename of missingForFallback) {
                if (this.fallbackQueuedSet.has(filename)) continue;
                this.fallbackQueuedSet.add(filename);
                this.fallbackQueue.push(filename);
            }
            this.drainFallbackQueue();
        }
    }

    private drainFallbackQueue(): void {
        while (this.activeFallbackCount < this.fallbackConcurrency && this.fallbackQueue.length > 0) {
            const filename = this.fallbackQueue.shift();
            if (!filename) continue;
            this.fallbackQueuedSet.delete(filename);

            if (!this.pending.has(filename)) continue;

            const loader = this.fallbackLoader;
            if (!loader) {
                this.pending.delete(filename);
                this.failed.add(filename);
                this.notify(filename);
                continue;
            }

            const generation = this.storeGeneration;
            this.activeFallbackCount += 1;
            void this.runFallbackLoad(filename, loader, generation).finally(() => {
                this.activeFallbackCount -= 1;
                this.drainFallbackQueue();
            });
        }
    }

    private async runFallbackLoad(
        filename: string,
        loader: BlobFallbackLoader,
        generation: number
    ): Promise<void> {
        let blob: Blob | null = null;
        try {
            blob = await loader(filename);
        } catch (error) {
            console.warn(`blobUrlStore: fallback loader failed for ${filename}:`, error);
            blob = null;
        }

        if (this.storeGeneration !== generation || !this.pending.has(filename)) {
            return;
        }

        this.pending.delete(filename);

        if (!blob) {
            this.failed.add(filename);
            this.notify(filename);
            return;
        }

        if (!this.cache.has(filename)) {
            const url = URL.createObjectURL(blob);
            this.setCacheEntry(filename, url);
        }
        this.notify(filename);
    }

    subscribe(filename: string, listener: Listener): () => void {
        let listeners = this.subscribers.get(filename);
        if (!listeners) {
            listeners = new Set();
            this.subscribers.set(filename, listeners);
        }
        listeners.add(listener);
        return () => {
            const current = this.subscribers.get(filename);
            if (!current) return;
            current.delete(listener);
            if (current.size === 0) {
                this.subscribers.delete(filename);
                this.evictIfNeeded();
            }
        };
    }

    private notify(filename: string): void {
        const listeners = this.subscribers.get(filename);
        if (!listeners) return;
        listeners.forEach((listener) => listener());
    }

    delete(filename: string): string | undefined {
        const url = this.cache.get(filename);
        if (url && isBlobObjectUrl(url)) URL.revokeObjectURL(url);
        this.cache.delete(filename);
        this.pending.delete(filename);
        this.failed.delete(filename);
        this.pendingQueue.delete(filename);
        this.notify(filename);
        return url;
    }

    clearFailed(): void {
        if (this.failed.size === 0) return;
        const failed = Array.from(this.failed);
        this.failed.clear();
        failed.forEach((filename) => this.notify(filename));
    }

    clearAll(): void {
        this.storeGeneration += 1;
        const filenames = Array.from(this.cache.keys());
        this.cache.forEach((url) => {
            if (isBlobObjectUrl(url)) URL.revokeObjectURL(url);
        });
        this.cache.clear();
        this.pending.clear();
        this.failed.clear();
        this.pendingQueue.clear();
        this.fallbackQueue.length = 0;
        this.fallbackQueuedSet.clear();
        filenames.forEach((filename) => this.notify(filename));
        this.subscribers.forEach((listeners) => listeners.forEach((l) => l()));
    }
}

export const blobUrlStore = new BlobUrlStore();
