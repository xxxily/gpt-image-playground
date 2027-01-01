import type { AssetLibraryCategory } from '@/types/asset-library';
import type { InspirationSiteCategory, InspirationSiteOpenMode } from '@/types/inspiration-sites';

export type AssetLibraryDrawerTab = 'assets' | 'inspiration';

export type AssetLibraryViewMode = 'grid' | 'list';

export type AssetLibraryDrawerProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialTab?: AssetLibraryDrawerTab;
    currentSourceFiles: readonly File[];
    onUseAssetFiles: (files: File[]) => void | boolean;
};

export type StorageEstimateState = {
    usage?: number;
    quota?: number;
    ratio?: number;
};

export type AssetImportSource = 'file-picker' | 'drop' | 'current-source' | 'history';

export type EditableInspirationOpenMode = Extract<InspirationSiteOpenMode, 'drawer' | 'external-browser'>;

export type AssetMetadataDraft = {
    displayName: string;
    tags: string;
    note: string;
};

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

export type AssetLibraryCategoryLookup = ReadonlyMap<string, AssetLibraryCategory>;

export type InspirationCategoryLookup = ReadonlyMap<string, InspirationSiteCategory>;

export type AssetLibraryFilterCriteria = {
    search: string;
    categoryFilter: string;
    kindFilter: string;
    categoryById: AssetLibraryCategoryLookup;
};
