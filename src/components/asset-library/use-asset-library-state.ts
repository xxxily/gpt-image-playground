'use client';

import { useAssetPreviewUrls } from '@/hooks/useAssetPreviewUrls';
import {
    ASSET_LIBRARY_CHANGED_EVENT,
    DEFAULT_ASSET_LIBRARY_CATEGORIES,
    DEFAULT_ASSET_LIBRARY_CATEGORY_ID,
    deleteAssetLibraryItems,
    estimateAssetLibraryStorage,
    getAssetLibraryFile,
    importAssetFilesToLibrary,
    importAssetLibraryIndex,
    isAssetLibraryImage,
    listAssetLibraryItems,
    loadAssetLibraryCategories,
    markAssetLibraryItemUsed,
    saveCustomAssetLibraryCategory,
    updateAssetLibraryItem,
    updateAssetLibraryItems
} from '@/lib/asset-library';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import type { AssetLibraryCategory, AssetLibraryItem } from '@/types/asset-library';
import * as React from 'react';
import {
    buildAssetIndexExportPayload,
    clampPreviewAssetIndex,
    downloadJson,
    filterAssetLibraryItems,
    parseCommaSeparatedTags,
    pruneSelectedAssetIds,
    readJsonFile
} from './helpers';
import type {
    AssetImportSource,
    AssetLibraryViewMode,
    AssetMetadataDraft,
    StorageEstimateState,
    TranslateFn
} from './types';

type NoticeTone = 'info' | 'success' | 'warning' | 'error';

type UseAssetLibraryStateOptions = {
    open: boolean;
    onUseAssetFiles: (files: File[]) => void | boolean;
    addNotice: (message: string, tone?: NoticeTone) => void;
    t: TranslateFn;
};

let cachedCategoriesRaw: string | null | undefined;
let cachedCategoriesValue: AssetLibraryCategory[] | null = null;

function readCategoriesStorageRaw(): string | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage.getItem(STORAGE_KEYS.assetLibraryCustomCategories);
    } catch {
        return null;
    }
}

function getAssetCategoriesSnapshot(): AssetLibraryCategory[] {
    if (typeof window === 'undefined') return DEFAULT_ASSET_LIBRARY_CATEGORIES;
    const raw = readCategoriesStorageRaw();
    if (cachedCategoriesValue && raw === cachedCategoriesRaw) {
        return cachedCategoriesValue;
    }
    cachedCategoriesRaw = raw;
    cachedCategoriesValue = loadAssetLibraryCategories();
    return cachedCategoriesValue;
}

function getAssetCategoriesServerSnapshot(): AssetLibraryCategory[] {
    return DEFAULT_ASSET_LIBRARY_CATEGORIES;
}

function subscribeAssetCategories(onStoreChange: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handleChange = () => {
        cachedCategoriesRaw = undefined;
        onStoreChange();
    };
    const handleStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === STORAGE_KEYS.assetLibraryCustomCategories) {
            handleChange();
        }
    };
    window.addEventListener(ASSET_LIBRARY_CHANGED_EVENT, handleChange);
    window.addEventListener('storage', handleStorage);
    return () => {
        window.removeEventListener(ASSET_LIBRARY_CHANGED_EVENT, handleChange);
        window.removeEventListener('storage', handleStorage);
    };
}

export function useAssetLibraryState({ open, onUseAssetFiles, addNotice, t }: UseAssetLibraryStateOptions) {
    const categories = React.useSyncExternalStore(
        subscribeAssetCategories,
        getAssetCategoriesSnapshot,
        getAssetCategoriesServerSnapshot
    );
    const [items, setItems] = React.useState<AssetLibraryItem[]>([]);
    const [selectedAssetId, setSelectedAssetId] = React.useState<string | null>(null);
    const [search, setSearchState] = React.useState('');
    const [categoryFilter, setCategoryFilterState] = React.useState('all');
    const [kindFilter, setKindFilterState] = React.useState('all');
    const [customCategoryDraft, setCustomCategoryDraft] = React.useState('');
    const [storageEstimate, setStorageEstimate] = React.useState<StorageEstimateState>({});
    const [deleteAssetId, setDeleteAssetId] = React.useState<string | null>(null);
    const [isDraggingAssets, setIsDraggingAssets] = React.useState(false);

    const [viewMode, setViewMode] = React.useState<AssetLibraryViewMode>('grid');
    const [selectedAssetIds, setSelectedAssetIds] = React.useState<Set<string>>(() => new Set());
    const [previewAssetIndex, setPreviewAssetIndex] = React.useState<number | null>(null);
    const [batchTagInput, setBatchTagInput] = React.useState('');
    const [isBatchDeleteConfirmOpen, setIsBatchDeleteConfirmOpen] = React.useState(false);

    const categoryById = React.useMemo(() => {
        const map = new Map<string, AssetLibraryCategory>();
        categories.forEach((category) => map.set(category.id, category));
        return map;
    }, [categories]);

    const applyRefreshedAssets = React.useCallback(
        (nextItems: AssetLibraryItem[], nextEstimate: StorageEstimateState) => {
            setItems(nextItems);
            setStorageEstimate(nextEstimate);
            const nextIdSet = new Set(nextItems.map((item) => item.id));
            setSelectedAssetIds((prev) => pruneSelectedAssetIds(prev, nextIdSet));
            const nextPreviewCount = nextItems.filter((item) => isAssetLibraryImage(item)).length;
            setPreviewAssetIndex((prev) => clampPreviewAssetIndex(prev, nextPreviewCount));
        },
        []
    );

    const refreshAssets = React.useCallback(async () => {
        const [nextItems, nextEstimate] = await Promise.all([listAssetLibraryItems(), estimateAssetLibraryStorage()]);
        applyRefreshedAssets(nextItems, nextEstimate);
    }, [applyRefreshedAssets]);

    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        void Promise.all([listAssetLibraryItems(), estimateAssetLibraryStorage()]).then(
            ([nextItems, nextEstimate]) => {
                if (cancelled) return;
                applyRefreshedAssets(nextItems, nextEstimate);
            }
        );
        return () => {
            cancelled = true;
        };
    }, [applyRefreshedAssets, open]);

    React.useEffect(() => {
        const handleChanged = () => {
            void refreshAssets();
        };
        window.addEventListener(ASSET_LIBRARY_CHANGED_EVENT, handleChanged);
        return () => window.removeEventListener(ASSET_LIBRARY_CHANGED_EVENT, handleChanged);
    }, [refreshAssets]);

    const filteredAssets = React.useMemo(
        () =>
            filterAssetLibraryItems(items, {
                search,
                categoryFilter,
                kindFilter,
                categoryById
            }),
        [categoryById, categoryFilter, items, kindFilter, search]
    );

    const pruneSelectionForCriteria = React.useCallback(
        (nextSearch: string, nextCategoryFilter: string, nextKindFilter: string) => {
            const nextFiltered = filterAssetLibraryItems(items, {
                search: nextSearch,
                categoryFilter: nextCategoryFilter,
                kindFilter: nextKindFilter,
                categoryById
            });
            const allowedIds = new Set(nextFiltered.map((item) => item.id));
            setSelectedAssetIds((prev) => pruneSelectedAssetIds(prev, allowedIds));
            const nextPreviewCount = nextFiltered.filter((item) => isAssetLibraryImage(item)).length;
            setPreviewAssetIndex((prev) => clampPreviewAssetIndex(prev, nextPreviewCount));
        },
        [categoryById, items]
    );

    const setSearch = React.useCallback(
        (nextSearch: string) => {
            setSearchState(nextSearch);
            pruneSelectionForCriteria(nextSearch, categoryFilter, kindFilter);
        },
        [categoryFilter, kindFilter, pruneSelectionForCriteria]
    );

    const setCategoryFilter = React.useCallback(
        (nextCategoryFilter: string) => {
            setCategoryFilterState(nextCategoryFilter);
            pruneSelectionForCriteria(search, nextCategoryFilter, kindFilter);
        },
        [kindFilter, pruneSelectionForCriteria, search]
    );

    const setKindFilter = React.useCallback(
        (nextKindFilter: string) => {
            setKindFilterState(nextKindFilter);
            pruneSelectionForCriteria(search, categoryFilter, nextKindFilter);
        },
        [categoryFilter, pruneSelectionForCriteria, search]
    );

    const selectedAsset = React.useMemo(
        () => items.find((item) => item.id === selectedAssetId) ?? null,
        [items, selectedAssetId]
    );

    const previewableAssets = React.useMemo(
        () => filteredAssets.filter((item) => isAssetLibraryImage(item)),
        [filteredAssets]
    );

    const resolvedPreviewAssetIndex = React.useMemo(
        () => clampPreviewAssetIndex(previewAssetIndex, previewableAssets.length),
        [previewAssetIndex, previewableAssets.length]
    );

    const previewUrls = useAssetPreviewUrls(previewableAssets, resolvedPreviewAssetIndex);

    const zoomImages = React.useMemo(
        () =>
            previewableAssets.map((asset) => ({
                src: previewUrls[asset.id] || '',
                filename: asset.displayName || asset.originalFilename,
                width: asset.width,
                height: asset.height,
                sizeBytes: asset.size
            })),
        [previewUrls, previewableAssets]
    );

    const selectedFilteredAssetIds = React.useMemo(
        () => filteredAssets.filter((item) => selectedAssetIds.has(item.id)).map((item) => item.id),
        [filteredAssets, selectedAssetIds]
    );
    const selectedFilteredAssetCount = selectedFilteredAssetIds.length;
    const allFilteredAssetsSelected = filteredAssets.length > 0 && selectedFilteredAssetCount === filteredAssets.length;

    const handleImportFiles = React.useCallback(
        async (files: readonly File[], source: AssetImportSource) => {
            if (files.length === 0) return;
            const totalBytes = files.reduce((total, file) => total + file.size, 0);
            if (files.length > 100 || totalBytes > 500 * 1024 * 1024) {
                addNotice(t('assets.notice.largeImport'), 'warning');
            }
            const result = await importAssetFilesToLibrary(files, {
                source,
                categoryId: categoryFilter === 'all' ? DEFAULT_ASSET_LIBRARY_CATEGORY_ID : categoryFilter,
                skipDuplicates: true
            });
            if (result.added.length > 0) {
                addNotice(t('assets.notice.imported', { count: result.added.length }), 'success');
            }
            if (result.skippedDuplicates.length > 0) {
                addNotice(t('assets.notice.duplicatesSkipped', { count: result.skippedDuplicates.length }), 'info');
            }
            if (result.rejected.length > 0) {
                addNotice(t('assets.notice.rejected', { count: result.rejected.length }), 'warning');
            }
            await refreshAssets();
        },
        [addNotice, categoryFilter, refreshAssets, t]
    );

    const handleUseAsset = React.useCallback(
        async (item: AssetLibraryItem) => {
            if (!isAssetLibraryImage(item)) {
                addNotice(t('assets.notice.imageOnlyUse'), 'warning');
                return;
            }
            const file = await getAssetLibraryFile(item);
            if (!file) {
                addNotice(t('assets.notice.missingBlob'), 'warning');
                return;
            }
            await markAssetLibraryItemUsed(item.id);
            onUseAssetFiles([file]);
            addNotice(t('assets.notice.sentToEdit'), 'success');
            await refreshAssets();
        },
        [addNotice, onUseAssetFiles, refreshAssets, t]
    );

    const handleSaveMetadata = React.useCallback(
        async (draft: AssetMetadataDraft) => {
            if (!selectedAsset) return;
            await updateAssetLibraryItem(selectedAsset.id, {
                displayName: draft.displayName,
                tags: draft.tags.split(','),
                note: draft.note
            });
            addNotice(t('assets.notice.saved'), 'success');
            await refreshAssets();
        },
        [addNotice, refreshAssets, selectedAsset, t]
    );

    const handleCategoryChange = React.useCallback(
        async (categoryId: string) => {
            if (!selectedAsset) return;
            await updateAssetLibraryItem(selectedAsset.id, { categoryId });
            await refreshAssets();
        },
        [refreshAssets, selectedAsset]
    );

    const handleToggleFavorite = React.useCallback(async () => {
        if (!selectedAsset) return;
        await updateAssetLibraryItem(selectedAsset.id, { favorite: !selectedAsset.favorite });
        await refreshAssets();
    }, [refreshAssets, selectedAsset]);

    const handleToggleFavoriteForItem = React.useCallback(
        async (item: AssetLibraryItem) => {
            await updateAssetLibraryItem(item.id, { favorite: !item.favorite });
            await refreshAssets();
        },
        [refreshAssets]
    );

    const handleToggleSelectAsset = React.useCallback((id: string) => {
        setSelectedAssetIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    }, []);

    const handleToggleSelectAll = React.useCallback(() => {
        setSelectedAssetIds((prev) => {
            const next = new Set(prev);
            if (filteredAssets.length > 0 && filteredAssets.every((item) => next.has(item.id))) {
                filteredAssets.forEach((item) => next.delete(item.id));
                return next;
            }
            filteredAssets.forEach((item) => next.add(item.id));
            return next;
        });
    }, [filteredAssets]);

    const handleBatchMoveCategory = React.useCallback(
        async (categoryId: string) => {
            const ids = selectedFilteredAssetIds;
            if (ids.length === 0) return;
            const result = await updateAssetLibraryItems(ids, { categoryId });
            addNotice(t('assets.notice.batchMoved', { count: result.updated }), 'success');
            setSelectedAssetIds(new Set());
        },
        [addNotice, selectedFilteredAssetIds, t]
    );

    const handleBatchAddTags = React.useCallback(async () => {
        const ids = selectedFilteredAssetIds;
        if (ids.length === 0) return;
        const inputTags = parseCommaSeparatedTags(batchTagInput);
        if (inputTags.length === 0) return;

        const result = await updateAssetLibraryItems(ids, (item) => ({
            tags: [...(item.tags || []), ...inputTags]
        }));

        addNotice(t('assets.notice.batchTagsAdded', { count: result.updated }), 'success');
        setBatchTagInput('');
        setSelectedAssetIds(new Set());
    }, [addNotice, batchTagInput, selectedFilteredAssetIds, t]);

    const handleBatchDelete = React.useCallback(async () => {
        const ids = selectedFilteredAssetIds;
        if (ids.length === 0) return;

        await deleteAssetLibraryItems(ids);
        const deletedSet = new Set(ids);
        const remainingPreviewCount = previewableAssets.filter((item) => !deletedSet.has(item.id)).length;
        setPreviewAssetIndex((prev) => clampPreviewAssetIndex(prev, remainingPreviewCount));
        setIsBatchDeleteConfirmOpen(false);
        setSelectedAssetIds(new Set());
        if (selectedAssetId && ids.includes(selectedAssetId)) {
            setSelectedAssetId(null);
        }
        addNotice(t('assets.notice.batchDeleted', { count: ids.length }), 'success');
    }, [addNotice, previewableAssets, selectedAssetId, selectedFilteredAssetIds, t]);

    const handleDeleteSelected = React.useCallback(async () => {
        if (!deleteAssetId) return;
        const targetId = deleteAssetId;
        await deleteAssetLibraryItems([targetId]);
        const remainingPreviewCount = previewableAssets.filter((item) => item.id !== targetId).length;
        setPreviewAssetIndex((prev) => clampPreviewAssetIndex(prev, remainingPreviewCount));
        setDeleteAssetId(null);
        setSelectedAssetId(null);
        addNotice(t('assets.notice.deleted'), 'success');
        await refreshAssets();
    }, [addNotice, deleteAssetId, previewableAssets, refreshAssets, t]);

    const handleDownloadAsset = React.useCallback(async (item: AssetLibraryItem) => {
        const file = await getAssetLibraryFile(item);
        if (!file) return;
        const url = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = item.displayName || item.originalFilename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
    }, []);

    const handleExportAssetIndex = React.useCallback(() => {
        downloadJson(
            'gpt-image-playground-asset-library-index.json',
            buildAssetIndexExportPayload(categories, items)
        );
    }, [categories, items]);

    const handleImportAssetIndexFile = React.useCallback(
        async (file: File | null | undefined) => {
            if (!file) return;
            try {
                const result = await importAssetLibraryIndex(await readJsonFile(file));
                addNotice(
                    t('assets.notice.indexImported', {
                        count: result.itemsAdded + result.itemsUpdated,
                        categories: result.categoriesAdded + result.categoriesUpdated
                    }),
                    'success'
                );
                if (result.rejected > 0) {
                    addNotice(t('assets.notice.indexRejected', { count: result.rejected }), 'warning');
                }
                await refreshAssets();
            } catch (error) {
                console.warn('Failed to import asset library index:', error);
                addNotice(t('assets.notice.invalidIndex'), 'warning');
            }
        },
        [addNotice, refreshAssets, t]
    );

    const handleCreateCategory = React.useCallback(() => {
        const category = saveCustomAssetLibraryCategory(customCategoryDraft);
        if (!category) return;
        setCustomCategoryDraft('');
        setCategoryFilter(category.id);
    }, [customCategoryDraft, setCategoryFilter]);

    const handleOpenAssetOrPreview = React.useCallback(
        (item: AssetLibraryItem) => {
            const idx = previewableAssets.findIndex((candidate) => candidate.id === item.id);
            if (idx !== -1) {
                setPreviewAssetIndex(idx);
            } else {
                setSelectedAssetId(item.id);
            }
        },
        [previewableAssets]
    );

    return {
        categories,
        categoryById,
        filteredAssets,
        selectedAsset,
        selectedAssetId,
        setSelectedAssetId,
        search,
        setSearch,
        categoryFilter,
        setCategoryFilter,
        kindFilter,
        setKindFilter,
        customCategoryDraft,
        setCustomCategoryDraft,
        storageEstimate,
        deleteAssetId,
        setDeleteAssetId,
        isDraggingAssets,
        setIsDraggingAssets,
        viewMode,
        setViewMode,
        selectedAssetIds,
        selectedFilteredAssetCount,
        allFilteredAssetsSelected,
        batchTagInput,
        setBatchTagInput,
        isBatchDeleteConfirmOpen,
        setIsBatchDeleteConfirmOpen,
        previewableAssets,
        previewAssetIndex: resolvedPreviewAssetIndex,
        setPreviewAssetIndex,
        previewUrls,
        zoomImages,
        handleImportFiles,
        handleUseAsset,
        handleSaveMetadata,
        handleCategoryChange,
        handleToggleFavorite,
        handleToggleFavoriteForItem,
        handleToggleSelectAsset,
        handleToggleSelectAll,
        handleBatchMoveCategory,
        handleBatchAddTags,
        handleBatchDelete,
        handleDeleteSelected,
        handleDownloadAsset,
        handleExportAssetIndex,
        handleImportAssetIndexFile,
        handleCreateCategory,
        handleOpenAssetOrPreview
    };
}
