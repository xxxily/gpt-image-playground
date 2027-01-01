import type { AssetLibraryCategory, AssetLibraryItem } from '@/types/asset-library';
import type { InspirationSite } from '@/types/inspiration-sites';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AssetBatchBar } from './asset-batch-bar';
import { AssetDeleteDialogs } from './asset-delete-dialogs';
import {
    buildAssetIndexExportPayload,
    clampPreviewAssetIndex,
    filterAssetLibraryItems,
    filterVisibleInspirationSites,
    getCategoryLabel,
    getSafeSiteHostname,
    getStorageEstimateTone,
    parseCommaSeparatedTags,
    pruneSelectedAssetIds,
    sortInspirationManagerSites
} from './helpers';
import { INSPIRATION_IFRAME_SANDBOX, InspirationIframeDrawer } from './inspiration-iframe-drawer';

vi.mock('@/components/ui/drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
        open ? <div data-testid='mock-drawer'>{children}</div> : null,
    DrawerContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DrawerHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
    DrawerTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DrawerDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
    DrawerBody: ({ children }: { children: React.ReactNode }) => <section>{children}</section>
}));

vi.mock('@/components/ui/dialog', () => ({
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
        open ? <div data-testid='mock-dialog'>{children}</div> : null,
    DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DialogHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
    DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
    DialogFooter: ({ children }: { children: React.ReactNode }) => <footer>{children}</footer>
}));

function makeAsset(overrides: Partial<AssetLibraryItem> = {}): AssetLibraryItem {
    return {
        id: 'asset-1',
        displayName: 'Hero Poster',
        originalFilename: 'hero-poster.png',
        kind: 'image',
        mimeType: 'image/png',
        size: 1024,
        categoryId: 'brand',
        tags: ['poster', 'launch'],
        favorite: false,
        note: 'Primary banner',
        source: 'file-picker',
        blobKey: 'blob-key-1',
        remoteKey: 'remote-key-1',
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        ...overrides
    };
}

function makeSite(overrides: Partial<InspirationSite> = {}): InspirationSite {
    return {
        id: 'site-1',
        builtIn: false,
        title: 'Example Gallery',
        url: 'https://gallery.example.com/explore',
        categoryId: 'design',
        tags: ['ui', 'moodboard'],
        defaultOpenMode: 'drawer',
        pinned: false,
        enabled: true,
        order: 10,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        ...overrides
    };
}

const identityT = (key: string) => key;

describe('asset-library helpers', () => {
    it('filters assets by category, kind, and search terms across name, tags, note, and custom category', () => {
        const categories: AssetLibraryCategory[] = [
            { id: 'brand', builtIn: true, order: 10, labelKey: 'assets.category.brand' },
            { id: 'custom-1', builtIn: false, order: 1000, name: 'Campaign Kit' }
        ];
        const categoryById = new Map(categories.map((category) => [category.id, category]));
        const items = [
            makeAsset({ id: 'a1', displayName: 'Logo Mark', categoryId: 'brand', kind: 'image', tags: ['identity'] }),
            makeAsset({
                id: 'a2',
                displayName: 'Release Deck',
                originalFilename: 'deck.pdf',
                categoryId: 'custom-1',
                kind: 'document',
                mimeType: 'application/pdf',
                tags: ['slides'],
                note: 'Q4 roadmap'
            })
        ];

        expect(
            filterAssetLibraryItems(items, { search: 'campaign', categoryFilter: 'all', kindFilter: 'all', categoryById })
                .map((item) => item.id)
        ).toEqual(['a2']);
        expect(
            filterAssetLibraryItems(items, { search: '', categoryFilter: 'brand', kindFilter: 'image', categoryById })
                .map((item) => item.id)
        ).toEqual(['a1']);
        expect(
            filterAssetLibraryItems(items, { search: 'roadmap', categoryFilter: 'all', kindFilter: 'document', categoryById })
                .map((item) => item.id)
        ).toEqual(['a2']);
    });

    it('prunes selected ids without allocating a new set when unchanged', () => {
        const current = new Set(['a1', 'a2']);
        const same = pruneSelectedAssetIds(current, new Set(['a1', 'a2', 'a3']));
        expect(same).toBe(current);

        const pruned = pruneSelectedAssetIds(current, new Set(['a2']));
        expect(pruned).not.toBe(current);
        expect(Array.from(pruned)).toEqual(['a2']);
    });

    it('clamps preview index safely when list shrinks or empties', () => {
        expect(clampPreviewAssetIndex(null, 5)).toBeNull();
        expect(clampPreviewAssetIndex(2, 0)).toBeNull();
        expect(clampPreviewAssetIndex(4, 2)).toBe(1);
        expect(clampPreviewAssetIndex(1, 3)).toBe(1);
    });

    it('strips blobKey and remoteKey from exported index payload', () => {
        const categories: AssetLibraryCategory[] = [
            { id: 'brand', builtIn: true, order: 10, labelKey: 'assets.category.brand' }
        ];
        const payload = buildAssetIndexExportPayload(categories, [makeAsset()], 12345);
        expect(payload.version).toBe(1);
        expect(payload.exportedAt).toBe(12345);
        expect(payload.items).toHaveLength(1);
        expect('blobKey' in payload.items[0]!).toBe(false);
        expect('remoteKey' in payload.items[0]!).toBe(false);
        expect(payload.items[0]!.displayName).toBe('Hero Poster');
    });

    it('filters and sorts inspiration sites by enabled, category, search, pinned, and order', () => {
        const sites = [
            makeSite({ id: 's1', title: 'Hidden Site', enabled: false, order: 1 }),
            makeSite({ id: 's2', title: 'Regular Design', categoryId: 'design', order: 20 }),
            makeSite({ id: 's3', title: 'Pinned Design', categoryId: 'design', pinned: true, order: 50 }),
            makeSite({ id: 's4', title: 'Vector Hub', categoryId: 'illustration', tags: ['svg'], order: 5 })
        ];

        expect(filterVisibleInspirationSites(sites, 'all', '').map((site) => site.id)).toEqual(['s3', 's4', 's2']);
        expect(filterVisibleInspirationSites(sites, 'design', '').map((site) => site.id)).toEqual(['s3', 's2']);
        expect(filterVisibleInspirationSites(sites, 'all', 'svg').map((site) => site.id)).toEqual(['s4']);
        expect(sortInspirationManagerSites(sites).map((site) => site.id)).toEqual(['s3', 's2', 's4', 's1']);
    });

    it('resolves category labels, comma tags, hostnames, and storage tone safely', () => {
        expect(getCategoryLabel({ id: 'brand', builtIn: true, order: 1, labelKey: 'assets.category.brand' }, identityT)).toBe(
            'assets.category.brand'
        );
        expect(getCategoryLabel({ id: 'c1', builtIn: false, order: 1, name: 'Custom' }, identityT)).toBe('Custom');
        expect(parseCommaSeparatedTags(' one, two , , three ')).toEqual(['one', 'two', 'three']);
        expect(getSafeSiteHostname('https://gallery.example.com/explore')).toBe('gallery.example.com');
        expect(getSafeSiteHostname('javascript:alert(1)')).toBe('javascript:alert(1)');
        expect(getStorageEstimateTone(0.9)).toContain('border-red-500/40');
        expect(getStorageEstimateTone(0.75)).toContain('border-amber-500/40');
        expect(getStorageEstimateTone(0.2)).toContain('border-border');
    });
});

describe('InspirationIframeDrawer security redlines', () => {
    it('renders sandbox and no-referrer policy for safe https inspiration URLs', () => {
        const site = makeSite({ url: 'https://gallery.example.com/showcase' });
        const html = renderToStaticMarkup(
            <InspirationIframeDrawer
                iframeSite={site}
                iframeBusy={false}
                iframeTimedOut={false}
                iframeNoticeDismissed={false}
                iframeReloadKey={1}
                onClose={vi.fn()}
                onOpenExternal={vi.fn(async () => {})}
                onReload={vi.fn()}
                onCopyUrl={vi.fn(async () => {})}
                onDismissNotice={vi.fn()}
                onIframeLoad={vi.fn()}
                onIframeError={vi.fn()}
                t={identityT}
            />
        );

        expect(html).toContain('<iframe');
        expect(html).toContain(`sandbox="${INSPIRATION_IFRAME_SANDBOX}"`);
        expect(html).toContain('referrerPolicy="no-referrer"');
        expect(html).toContain('src="https://gallery.example.com/showcase"');
    });

    it('blocks unsafe non-https URLs from rendering an iframe', () => {
        const unsafeSite = makeSite({ url: 'http://insecure.example.com/' });
        const html = renderToStaticMarkup(
            <InspirationIframeDrawer
                iframeSite={unsafeSite}
                iframeBusy={false}
                iframeTimedOut={false}
                iframeNoticeDismissed={false}
                iframeReloadKey={1}
                onClose={vi.fn()}
                onOpenExternal={vi.fn(async () => {})}
                onReload={vi.fn()}
                onCopyUrl={vi.fn(async () => {})}
                onDismissNotice={vi.fn()}
                onIframeLoad={vi.fn()}
                onIframeError={vi.fn()}
                t={identityT}
            />
        );

        expect(html).not.toContain('<iframe');
    });
});

describe('AssetBatchBar semantic theme tokens', () => {
    it('renders without hard-coded white/black panel classes when items are selected', () => {
        const html = renderToStaticMarkup(
            <AssetBatchBar
                selectedCount={2}
                categories={[{ id: 'brand', builtIn: true, order: 1, labelKey: 'assets.category.brand' }]}
                batchTagInput=''
                onBatchTagInputChange={vi.fn()}
                onBatchMoveCategory={vi.fn(async () => {})}
                onBatchAddTags={vi.fn(async () => {})}
                onRequestBatchDelete={vi.fn()}
                t={identityT}
            />
        );

        expect(html).toContain('assets.batch.selected');
        expect(html).not.toContain('border-white');
        expect(html).not.toContain('bg-white');
        expect(html).not.toContain('bg-black');
    });
});

describe('AssetDeleteDialogs semantic destructive controls', () => {
    it('renders single and batch delete confirmations using destructive button variant', () => {
        const html = renderToStaticMarkup(
            <AssetDeleteDialogs
                deleteAssetId='asset-1'
                onCloseDeleteAsset={vi.fn()}
                onConfirmDeleteAsset={vi.fn(async () => {})}
                isBatchDeleteConfirmOpen={true}
                selectedFilteredAssetCount={3}
                onCloseBatchDelete={vi.fn()}
                onConfirmBatchDelete={vi.fn(async () => {})}
                t={identityT}
            />
        );

        expect(html).toContain('assets.delete.title');
        expect(html).toContain('assets.batchDelete.title');
        expect(html).toContain('bg-destructive');
        expect(html).not.toContain('from-red-500');
    });
});
