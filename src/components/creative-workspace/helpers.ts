import { validateInspirationUrl } from '@/lib/inspiration-sites';
import type { AssetLibraryCategory, AssetLibraryItem } from '@/types/asset-library';
import type { InspirationSite, InspirationSiteCategory } from '@/types/inspiration-sites';
import type { TranslateFn } from './types';

export const INSPIRATION_IFRAME_SANDBOX = 'allow-forms allow-popups allow-same-origin allow-scripts';

export function normalizeSearch(value: string): string {
    return value.trim().toLocaleLowerCase();
}

export function formatDate(value: number, language: string): string {
    return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function getCategoryLabel(
    category: AssetLibraryCategory | InspirationSiteCategory,
    t: TranslateFn
): string {
    if ('labelKey' in category && category.labelKey) return t(category.labelKey);
    if ('name' in category && category.name) return category.name;
    if ('customName' in category && category.customName) return category.customName;
    return category.id;
}

export function downloadJson(filename: string, value: unknown): void {
    const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
}

export async function readJsonFile(file: File): Promise<unknown> {
    return JSON.parse(await file.text());
}

export function parseCommaSeparatedTags(value: string): string[] {
    return value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);
}

export function filterWorkspaceAssets(
    items: readonly AssetLibraryItem[],
    options: {
        search: string;
        categoryFilter: string;
        kindFilter: string;
        categoryById: ReadonlyMap<string, AssetLibraryCategory>;
    }
): AssetLibraryItem[] {
    const term = normalizeSearch(options.search);
    return items.filter((item) => {
        if (options.categoryFilter !== 'all' && item.categoryId !== options.categoryFilter) return false;
        if (options.kindFilter !== 'all' && item.kind !== options.kindFilter) return false;
        if (!term) return true;
        const haystack = [
            item.displayName,
            item.originalFilename,
            item.note ?? '',
            item.kind,
            options.categoryById.get(item.categoryId)?.name ?? '',
            ...(item.tags ?? [])
        ]
            .join(' ')
            .toLocaleLowerCase();
        return haystack.includes(term);
    });
}

export function filterVisibleInspirationSites(
    sites: readonly InspirationSite[],
    activeCategoryId: string,
    search: string
): InspirationSite[] {
    const term = normalizeSearch(search);
    return sites
        .filter((site) => site.enabled)
        .filter((site) => activeCategoryId === 'all' || site.categoryId === activeCategoryId)
        .filter((site) => {
            if (!term) return true;
            return [site.title, site.url, site.description ?? '', ...(site.tags ?? [])]
                .join(' ')
                .toLocaleLowerCase()
                .includes(term);
        })
        .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return a.order - b.order;
        });
}

export function pruneSelectedAssetIds(
    selectedIds: Set<string>,
    allowedIds: ReadonlySet<string>
): Set<string> {
    let changed = false;
    const next = new Set<string>();
    selectedIds.forEach((id) => {
        if (allowedIds.has(id)) {
            next.add(id);
        } else {
            changed = true;
        }
    });
    return changed ? next : selectedIds;
}

export function clampPreviewAssetIndex(index: number | null, length: number): number | null {
    if (index === null) return null;
    if (length <= 0) return null;
    return index < length ? index : length - 1;
}

export function buildAssetIndexExportPayload(
    categories: readonly AssetLibraryCategory[],
    items: readonly AssetLibraryItem[],
    exportedAt = Date.now()
) {
    return {
        version: 1,
        exportedAt,
        categories,
        items: items.map((item) => {
            const { blobKey, remoteKey, ...indexItem } = item;
            void blobKey;
            void remoteKey;
            return indexItem;
        })
    };
}

export function getStorageEstimateTone(ratio?: number): string {
    if (ratio !== undefined && ratio > 0.85) {
        return 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200';
    }
    if (ratio !== undefined && ratio > 0.7) {
        return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-200';
    }
    return 'border-border bg-muted/40 text-muted-foreground';
}

export function getSafeSiteHostname(url: string): string {
    if (!validateInspirationUrl(url)) return url;
    try {
        return new URL(url).hostname;
    } catch {
        return url;
    }
}
