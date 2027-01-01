'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatAssetLibraryFileSize } from '@/lib/asset-library';
import { cn } from '@/lib/utils';
import type { AssetLibraryCategory, AssetLibraryItem } from '@/types/asset-library';
import {
    Download,
    ExternalLink,
    FolderPlus,
    ImagePlus,
    LayoutGrid,
    List,
    MoreHorizontal,
    Search,
    Upload
} from 'lucide-react';
import * as React from 'react';
import { AssetBatchBar } from './asset-batch-bar';
import { AssetCollectionView } from './asset-collection-view';
import { AssetDetailsPanel } from './asset-details-panel';
import { getCategoryLabel } from './helpers';
import type {
    AssetImportSource,
    AssetMetadataDraft,
    CreativeWorkspaceViewMode,
    StorageEstimateState,
    TranslateFn
} from './types';

type AssetsTabProps = {
    language: string;
    currentSourceFiles: readonly File[];
    categories: readonly AssetLibraryCategory[];
    categoryById: ReadonlyMap<string, AssetLibraryCategory>;
    filteredAssets: readonly AssetLibraryItem[];
    selectedAssetId: string | null;
    selectedAsset: AssetLibraryItem | null;
    onSelectAssetId: (id: string | null) => void;
    search: string;
    onSearchChange: (value: string) => void;
    categoryFilter: string;
    onCategoryFilterChange: (value: string) => void;
    kindFilter: string;
    onKindFilterChange: (value: string) => void;
    storageEstimate: StorageEstimateState;
    storageTone: string;
    isDraggingAssets: boolean;
    onDraggingAssetsChange: (dragging: boolean) => void;
    viewMode: CreativeWorkspaceViewMode;
    onViewModeChange: (mode: CreativeWorkspaceViewMode) => void;
    selectedAssetIds: ReadonlySet<string>;
    selectedFilteredAssetCount: number;
    allFilteredAssetsSelected: boolean;
    batchTagInput: string;
    onBatchTagInputChange: (value: string) => void;
    onImportFiles: (files: readonly File[], source: AssetImportSource) => Promise<void>;
    onExportAssetIndex: () => void;
    onImportAssetIndexFile: (file: File | null | undefined) => Promise<void>;
    onOpenAssetsDrawer: () => void;
    onToggleSelectAsset: (id: string) => void;
    onToggleSelectAll: () => void;
    onInspectOrPreviewAsset: (item: AssetLibraryItem) => void;
    onToggleFavoriteSelected: () => Promise<void>;
    onToggleFavoriteForItem: (item: AssetLibraryItem) => Promise<void>;
    onCategoryChangeSelected: (categoryId: string) => Promise<void>;
    onCreateCategory: (name: string) => boolean;
    onSaveMetadata: (draft: AssetMetadataDraft) => Promise<void>;
    onUseAsset: (item: AssetLibraryItem) => Promise<void>;
    onDownloadAsset: (item: AssetLibraryItem) => Promise<void>;
    onRequestDeleteAsset: (id: string) => void;
    onBatchMoveCategory: (categoryId: string) => Promise<void>;
    onBatchAddTags: () => Promise<void>;
    onOpenBatchDeleteConfirm: () => void;
    t: TranslateFn;
};

export function AssetsTab({
    language,
    currentSourceFiles,
    categories,
    categoryById,
    filteredAssets,
    selectedAssetId,
    selectedAsset,
    onSelectAssetId,
    search,
    onSearchChange,
    categoryFilter,
    onCategoryFilterChange,
    kindFilter,
    onKindFilterChange,
    storageEstimate,
    storageTone,
    isDraggingAssets,
    onDraggingAssetsChange,
    viewMode,
    onViewModeChange,
    selectedAssetIds,
    selectedFilteredAssetCount,
    allFilteredAssetsSelected,
    batchTagInput,
    onBatchTagInputChange,
    onImportFiles,
    onExportAssetIndex,
    onImportAssetIndexFile,
    onOpenAssetsDrawer,
    onToggleSelectAsset,
    onToggleSelectAll,
    onInspectOrPreviewAsset,
    onToggleFavoriteSelected,
    onToggleFavoriteForItem,
    onCategoryChangeSelected,
    onCreateCategory,
    onSaveMetadata,
    onUseAsset,
    onDownloadAsset,
    onRequestDeleteAsset,
    onBatchMoveCategory,
    onBatchAddTags,
    onOpenBatchDeleteConfirm,
    t
}: AssetsTabProps) {
    const fileInputRef = React.useRef<HTMLInputElement>(null);
    const assetIndexInputRef = React.useRef<HTMLInputElement>(null);

    if (selectedAsset) {
        const detailsKey = `${selectedAsset.id}:${selectedAsset.displayName}:${selectedAsset.tags.join(',')}:${selectedAsset.note ?? ''}`;
        return (
            <div className='space-y-4 p-3'>
                <AssetDetailsPanel
                    key={detailsKey}
                    asset={selectedAsset}
                    categories={categories}
                    language={language}
                    onBack={() => onSelectAssetId(null)}
                    onToggleFavorite={onToggleFavoriteSelected}
                    onCategoryChange={onCategoryChangeSelected}
                    onCreateCategory={onCreateCategory}
                    onSaveMetadata={onSaveMetadata}
                    onUseAsset={onUseAsset}
                    onDownloadAsset={onDownloadAsset}
                    onRequestDelete={onRequestDeleteAsset}
                    t={t}
                />
            </div>
        );
    }

    return (
        <div className='space-y-4 p-3'>
            <div
                className={cn(
                    'rounded-xl border px-3 py-2.5 text-xs font-semibold tracking-wide shadow-sm backdrop-blur-sm',
                    storageTone
                )}>
                {storageEstimate.usage !== undefined && storageEstimate.quota !== undefined
                    ? t('assets.storage.estimate', {
                          usage: formatAssetLibraryFileSize(storageEstimate.usage),
                          quota: formatAssetLibraryFileSize(storageEstimate.quota)
                      })
                    : t('assets.storage.localMode')}
            </div>

            <div
                className={cn(
                    'border-border/60 bg-muted/15 flex flex-col gap-3 rounded-2xl border border-dashed p-4 transition-all duration-300',
                    isDraggingAssets
                        ? 'border-primary bg-primary/5 shadow-inner'
                        : 'hover:border-border/80 hover:bg-muted/25'
                )}
                onDragEnter={(event) => {
                    event.preventDefault();
                    onDraggingAssetsChange(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragEnterCapture={(event) => event.preventDefault()}
                onDragLeave={() => onDraggingAssetsChange(false)}
                onDrop={(event) => {
                    event.preventDefault();
                    onDraggingAssetsChange(false);
                    void onImportFiles(Array.from(event.dataTransfer.files), 'drop');
                }}>
                <div className='flex flex-wrap items-center gap-2'>
                    <Button
                        type='button'
                        size='sm'
                        className='gap-1.5 rounded-xl font-semibold'
                        onClick={() => fileInputRef.current?.click()}>
                        <Upload className='h-4 w-4' />
                        {t('assets.action.importFiles')}
                    </Button>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        className='border-border/60 gap-1.5 rounded-xl font-semibold'
                        disabled={currentSourceFiles.length === 0}
                        onClick={() => void onImportFiles(currentSourceFiles, 'current-source')}>
                        <ImagePlus className='h-4 w-4' />
                        {t('assets.action.saveCurrentSources')}
                    </Button>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                type='button'
                                variant='outline'
                                size='sm'
                                className='border-border/60 gap-1 rounded-xl font-semibold'>
                                <MoreHorizontal className='h-4 w-4' />
                                {t('assets.action.manage')}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent
                            align='start'
                            className='border-border/40 bg-popover/85 w-56 rounded-xl p-1.5 shadow-xl backdrop-blur-md'>
                            <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                className='w-full justify-start gap-1.5 rounded-lg text-xs font-semibold'
                                onClick={onExportAssetIndex}>
                                <Download className='h-4 w-4' />
                                {t('assets.action.exportIndex')}
                            </Button>
                            <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                className='w-full justify-start gap-1.5 rounded-lg text-xs font-semibold'
                                onClick={() => assetIndexInputRef.current?.click()}>
                                <Upload className='h-4 w-4' />
                                {t('assets.action.importIndex')}
                            </Button>
                            <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                className='w-full justify-start gap-1.5 rounded-lg text-xs font-semibold'
                                onClick={onOpenAssetsDrawer}>
                                <ExternalLink className='h-4 w-4' />
                                {t('workspace.surface.openDrawer')}
                            </Button>
                        </PopoverContent>
                    </Popover>
                </div>
                <p className='text-muted-foreground/60 px-0.5 text-xs'>{t('assets.dropHint')}</p>
                <input
                    ref={fileInputRef}
                    type='file'
                    multiple
                    className='hidden'
                    onChange={(event) => {
                        const files = Array.from(event.currentTarget.files ?? []);
                        event.currentTarget.value = '';
                        void onImportFiles(files, 'file-picker');
                    }}
                />
                <input
                    ref={assetIndexInputRef}
                    type='file'
                    accept='application/json,.json'
                    className='hidden'
                    onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        void onImportAssetIndexFile(file);
                    }}
                />
            </div>

            <div className='grid grid-cols-1 gap-2.5'>
                <div className='relative'>
                    <Search className='text-muted-foreground/60 pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
                    <Input
                        value={search}
                        onChange={(event) => onSearchChange(event.target.value)}
                        className='border-border/60 focus-visible:ring-primary/20 h-9.5 rounded-xl pl-9 text-sm'
                        placeholder={t('assets.search.placeholder')}
                    />
                </div>
                <div className='grid grid-cols-2 gap-2'>
                    <Select value={categoryFilter} onValueChange={onCategoryFilterChange}>
                        <SelectTrigger className='border-border/60 h-9.5 w-full rounded-xl text-xs font-medium'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent className='rounded-xl'>
                            <SelectItem value='all' className='rounded-lg'>
                                {t('assets.filter.allCategories')}
                            </SelectItem>
                            {categories.map((category) => (
                                <SelectItem key={category.id} value={category.id} className='rounded-lg'>
                                    {getCategoryLabel(category, t)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select value={kindFilter} onValueChange={onKindFilterChange}>
                        <SelectTrigger className='border-border/60 h-9.5 w-full rounded-xl text-xs font-medium'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent className='rounded-xl'>
                            <SelectItem value='all' className='rounded-lg'>
                                {t('assets.filter.allTypes')}
                            </SelectItem>
                            <SelectItem value='image' className='rounded-lg'>
                                {t('assets.kind.image')}
                            </SelectItem>
                            <SelectItem value='video' className='rounded-lg'>
                                {t('assets.kind.video')}
                            </SelectItem>
                            <SelectItem value='design-file' className='rounded-lg'>
                                {t('assets.kind.designFile')}
                            </SelectItem>
                            <SelectItem value='document' className='rounded-lg'>
                                {t('assets.kind.document')}
                            </SelectItem>
                            <SelectItem value='archive' className='rounded-lg'>
                                {t('assets.kind.archive')}
                            </SelectItem>
                            <SelectItem value='unknown' className='rounded-lg'>
                                {t('assets.kind.unknown')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className='mt-1 flex items-center justify-between gap-2'>
                    <div className='bg-muted/40 border-border/20 flex items-center gap-1 rounded-lg border p-0.5'>
                        <Button
                            type='button'
                            variant='ghost'
                            size='icon'
                            className={cn(
                                'h-7 w-7 rounded-md p-0 transition-all',
                                viewMode === 'grid'
                                    ? 'bg-background text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/20'
                            )}
                            onClick={() => onViewModeChange('grid')}
                            title={t('assets.view.grid')}>
                            <LayoutGrid className='h-3.5 w-3.5' />
                        </Button>
                        <Button
                            type='button'
                            variant='ghost'
                            size='icon'
                            className={cn(
                                'h-7 w-7 rounded-md p-0 transition-all',
                                viewMode === 'list'
                                    ? 'bg-background text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground hover:bg-accent/20'
                            )}
                            onClick={() => onViewModeChange('list')}
                            title={t('assets.view.list')}>
                            <List className='h-3.5 w-3.5' />
                        </Button>
                    </div>

                    {filteredAssets.length > 0 && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            className='text-muted-foreground hover:text-foreground hover:bg-accent/40 h-7 rounded-lg px-2.5 text-[10px] font-bold shadow-none transition-all'
                            onClick={onToggleSelectAll}>
                            {allFilteredAssetsSelected ? t('assets.select.none') : t('assets.select.all')}
                        </Button>
                    )}
                </div>
            </div>

            {filteredAssets.length === 0 ? (
                <div className='border-border/50 bg-muted/20 flex min-h-52 flex-col items-center justify-center rounded-2xl border px-4 text-center'>
                    <FolderPlus className='text-muted-foreground/60 mb-3 h-8 w-8' />
                    <p className='text-sm font-semibold'>{t('assets.empty.title')}</p>
                    <p className='text-muted-foreground/75 mt-1 max-w-[200px] text-xs leading-relaxed'>
                        {t('assets.empty.description')}
                    </p>
                </div>
            ) : (
                <>
                    <AssetCollectionView
                        viewMode={viewMode}
                        items={filteredAssets}
                        categoryById={categoryById}
                        selectedAssetId={selectedAssetId}
                        selectedAssetIds={selectedAssetIds}
                        selectedFilteredAssetCount={selectedFilteredAssetCount}
                        allFilteredAssetsSelected={allFilteredAssetsSelected}
                        onToggleSelectAsset={onToggleSelectAsset}
                        onToggleSelectAll={onToggleSelectAll}
                        onInspectOrPreview={onInspectOrPreviewAsset}
                        onSelectAsset={(id) => onSelectAssetId(id)}
                        onToggleFavorite={onToggleFavoriteForItem}
                        onUseAsset={onUseAsset}
                        onDownloadAsset={onDownloadAsset}
                        onRequestDelete={onRequestDeleteAsset}
                        t={t}
                    />

                    <AssetBatchBar
                        selectedCount={selectedFilteredAssetCount}
                        categories={categories}
                        batchTagInput={batchTagInput}
                        onBatchTagInputChange={onBatchTagInputChange}
                        onBatchMoveCategory={onBatchMoveCategory}
                        onBatchAddTags={onBatchAddTags}
                        onOpenBatchDeleteConfirm={onOpenBatchDeleteConfirm}
                        t={t}
                    />
                </>
            )}
        </div>
    );
}
