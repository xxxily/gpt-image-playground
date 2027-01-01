'use client';

import { Button } from '@/components/ui/button';
import { formatAssetLibraryFileSize, isAssetLibraryImage } from '@/lib/asset-library';
import { cn } from '@/lib/utils';
import type { AssetLibraryItem } from '@/types/asset-library';
import { Download, FolderPlus, Heart, Pencil, Send, Trash2 } from 'lucide-react';
import { AssetThumbnail } from './asset-thumbnail';
import { formatAssetDate, getCategoryLabel } from './helpers';
import type { AssetLibraryCategoryLookup, AssetLibraryViewMode, TranslateFn } from './types';

type AssetCollectionViewProps = {
    items: readonly AssetLibraryItem[];
    viewMode: AssetLibraryViewMode;
    selectedAssetId: string | null;
    selectedAssetIds: ReadonlySet<string>;
    selectedFilteredAssetCount: number;
    allFilteredAssetsSelected: boolean;
    categoryById: AssetLibraryCategoryLookup;
    language: string;
    onToggleSelectAsset: (id: string) => void;
    onToggleSelectAll: () => void;
    onOpenAssetOrPreview: (item: AssetLibraryItem) => void;
    onSelectAsset: (id: string) => void;
    onToggleFavorite: (item: AssetLibraryItem) => Promise<void>;
    onUseAsset: (item: AssetLibraryItem) => Promise<void>;
    onDownloadAsset: (item: AssetLibraryItem) => Promise<void>;
    onRequestDelete: (id: string) => void;
    t: TranslateFn;
};

export function AssetCollectionView({
    items,
    viewMode,
    selectedAssetId,
    selectedAssetIds,
    selectedFilteredAssetCount,
    allFilteredAssetsSelected,
    categoryById,
    language,
    onToggleSelectAsset,
    onToggleSelectAll,
    onOpenAssetOrPreview,
    onSelectAsset,
    onToggleFavorite,
    onUseAsset,
    onDownloadAsset,
    onRequestDelete,
    t
}: AssetCollectionViewProps) {
    if (items.length === 0) {
        return (
            <div className='border-border/50 bg-muted/20 flex min-h-56 flex-col items-center justify-center rounded-2xl border p-4 text-center'>
                <FolderPlus className='text-muted-foreground/60 mb-3 h-8 w-8' />
                <p className='text-sm font-semibold'>{t('assets.empty.title')}</p>
                <p className='text-muted-foreground/75 mt-1 max-w-xs text-xs leading-relaxed'>
                    {t('assets.empty.description')}
                </p>
            </div>
        );
    }

    if (viewMode === 'grid') {
        return (
            <div className='grid grid-cols-2 gap-3 pb-4 sm:grid-cols-3 xl:grid-cols-4'>
                {items.map((item) => {
                    const isSelected = selectedAssetIds.has(item.id);
                    return (
                        <div
                            key={item.id}
                            className={cn(
                                'group bg-card/25 hover:bg-muted/15 hover:border-border/10 relative rounded-2xl border border-transparent p-1.5 text-left transition-all duration-300',
                                selectedAssetId === item.id &&
                                    'bg-muted/30 border-primary/20 shadow-primary/5 ring-primary/20 shadow-md ring-1'
                            )}>
                            <div
                                className={cn(
                                    'pointer-events-auto absolute top-2.5 left-2.5 z-20 transition-opacity duration-200',
                                    selectedFilteredAssetCount > 0
                                        ? 'opacity-100'
                                        : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                                )}>
                                <input
                                    type='checkbox'
                                    className='border-border/80 text-primary focus:ring-primary/20 bg-background/80 accent-primary h-4 w-4 cursor-pointer rounded-md'
                                    checked={isSelected}
                                    onChange={(event) => {
                                        event.stopPropagation();
                                        onToggleSelectAsset(item.id);
                                    }}
                                />
                            </div>

                            <div
                                className='relative cursor-pointer overflow-hidden rounded-xl'
                                onClick={() => onOpenAssetOrPreview(item)}>
                                <AssetThumbnail item={item} selected={selectedAssetId === item.id} />

                                <div className='pointer-events-none absolute inset-0 z-10 flex flex-col justify-between rounded-xl bg-black/45 p-2 opacity-0 transition-opacity duration-200 group-hover:opacity-100'>
                                    <div className='flex justify-end'>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className={cn(
                                                'pointer-events-auto h-7 w-7 rounded-lg border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-sm transition-all hover:bg-black/75',
                                                item.favorite && 'text-red-500 hover:text-red-600'
                                            )}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                void onToggleFavorite(item);
                                            }}
                                            title={t('assets.action.favorite')}>
                                            <Heart className={cn('h-3.5 w-3.5', item.favorite && 'fill-current')} />
                                        </Button>
                                    </div>
                                    <div className='flex items-center justify-center gap-1'>
                                        {isAssetLibraryImage(item) && (
                                            <Button
                                                type='button'
                                                variant='ghost'
                                                size='icon'
                                                className='pointer-events-auto h-7 w-7 rounded-lg border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-sm transition-all hover:bg-violet-600'
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    void onUseAsset(item);
                                                }}
                                                title={t('assets.action.sendToEdit')}>
                                                <Send className='h-3.5 w-3.5' />
                                            </Button>
                                        )}
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='pointer-events-auto h-7 w-7 rounded-lg border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-sm transition-all hover:bg-black/75'
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                void onDownloadAsset(item);
                                            }}
                                            title={t('assets.action.download')}>
                                            <Download className='h-3.5 w-3.5' />
                                        </Button>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='pointer-events-auto h-7 w-7 rounded-lg border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-sm transition-all hover:bg-black/75'
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                onSelectAsset(item.id);
                                            }}
                                            title={t('common.edit')}>
                                            <Pencil className='h-3.5 w-3.5' />
                                        </Button>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='pointer-events-auto h-7 w-7 rounded-lg border border-white/10 bg-black/50 text-white shadow-sm backdrop-blur-sm transition-all hover:bg-red-600 hover:text-white'
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                onRequestDelete(item.id);
                                            }}
                                            title={t('assets.action.delete')}>
                                            <Trash2 className='h-3.5 w-3.5' />
                                        </Button>
                                    </div>
                                </div>
                            </div>

                            <div className='mt-2 min-w-0 px-1'>
                                <p
                                    className='text-foreground/90 group-hover:text-foreground truncate text-xs font-semibold transition-colors'
                                    data-i18n-skip='true'>
                                    {item.displayName}
                                </p>
                                <p className='text-muted-foreground/60 mt-0.5 truncate text-[10px] font-medium'>
                                    {formatAssetLibraryFileSize(item.size)}
                                    {item.favorite ? ` · ${t('assets.favorite.short')}` : ''}
                                </p>
                            </div>
                        </div>
                    );
                })}
            </div>
        );
    }

    return (
        <div className='border-border/20 bg-card/10 mb-4 overflow-hidden rounded-2xl border shadow-sm'>
            <table className='w-full border-collapse text-left text-xs'>
                <thead>
                    <tr className='border-border/20 bg-muted/20 text-muted-foreground border-b text-[10px] font-bold tracking-wider uppercase select-none'>
                        <th className='w-8 p-3 text-center'>
                            <input
                                type='checkbox'
                                className='border-border/80 text-primary accent-primary h-3.5 w-3.5 cursor-pointer rounded'
                                checked={allFilteredAssetsSelected}
                                onChange={onToggleSelectAll}
                            />
                        </th>
                        <th className='w-12 p-3'>{t('assets.list.preview')}</th>
                        <th className='p-3 font-semibold'>{t('assets.list.name')}</th>
                        <th className='hidden p-3 font-semibold sm:table-cell'>{t('assets.list.category')}</th>
                        <th className='hidden p-3 font-semibold md:table-cell'>{t('assets.list.size')}</th>
                        <th className='hidden p-3 font-semibold lg:table-cell'>{t('assets.list.date')}</th>
                        <th className='p-3 text-right font-semibold'>{t('assets.list.actions')}</th>
                    </tr>
                </thead>
                <tbody className='divide-border/10 divide-y'>
                    {items.map((item) => {
                        const isSelected = selectedAssetIds.has(item.id);
                        const category = categoryById.get(item.categoryId);
                        return (
                            <tr
                                key={item.id}
                                className={cn(
                                    'group hover:bg-muted/10 cursor-pointer transition-colors',
                                    isSelected && 'bg-primary/5 hover:bg-primary/10'
                                )}
                                onClick={() => onOpenAssetOrPreview(item)}>
                                <td className='p-3 text-center' onClick={(event) => event.stopPropagation()}>
                                    <input
                                        type='checkbox'
                                        className='border-border/80 text-primary accent-primary h-3.5 w-3.5 cursor-pointer rounded'
                                        checked={isSelected}
                                        onChange={() => onToggleSelectAsset(item.id)}
                                    />
                                </td>
                                <td className='p-2'>
                                    <div className='border-border/30 bg-muted/40 relative h-8 w-8 overflow-hidden rounded-lg border'>
                                        <AssetThumbnail item={item} selected={false} />
                                    </div>
                                </td>
                                <td className='min-w-0 p-3 font-medium'>
                                    <p
                                        className='text-foreground/90 max-w-[120px] truncate font-bold sm:max-w-[200px]'
                                        data-i18n-skip='true'>
                                        {item.displayName}
                                    </p>
                                    <p className='text-muted-foreground/60 mt-0.5 text-[10px] sm:hidden'>
                                        {formatAssetLibraryFileSize(item.size)}
                                    </p>
                                </td>
                                <td className='text-muted-foreground/80 hidden p-3 font-medium sm:table-cell'>
                                    <span className='bg-accent/60 text-foreground/80 border-border/20 inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold'>
                                        {category ? getCategoryLabel(category, t) : item.categoryId}
                                    </span>
                                </td>
                                <td className='text-muted-foreground/80 hidden p-3 font-medium md:table-cell'>
                                    {formatAssetLibraryFileSize(item.size)}
                                </td>
                                <td className='text-muted-foreground/60 hidden p-3 lg:table-cell'>
                                    {formatAssetDate(item.createdAt, language)}
                                </td>
                                <td className='p-2 text-right' onClick={(event) => event.stopPropagation()}>
                                    <div className='inline-flex items-center gap-1'>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className={cn(
                                                'text-muted-foreground/60 hover:text-foreground hover:bg-accent/40 h-7 w-7 rounded-lg',
                                                item.favorite && 'text-red-500 hover:text-red-600'
                                            )}
                                            onClick={() => void onToggleFavorite(item)}
                                            title={t('assets.action.favorite')}>
                                            <Heart className={cn('h-3.5 w-3.5', item.favorite && 'fill-current')} />
                                        </Button>
                                        {isAssetLibraryImage(item) && (
                                            <Button
                                                type='button'
                                                variant='ghost'
                                                size='icon'
                                                className='text-muted-foreground/60 hover:text-foreground hover:bg-accent/40 h-7 w-7 rounded-lg'
                                                onClick={() => void onUseAsset(item)}
                                                title={t('assets.action.sendToEdit')}>
                                                <Send className='h-3.5 w-3.5' />
                                            </Button>
                                        )}
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='text-muted-foreground/60 hover:text-foreground hover:bg-accent/40 h-7 w-7 rounded-lg'
                                            onClick={() => void onDownloadAsset(item)}
                                            title={t('assets.action.download')}>
                                            <Download className='h-3.5 w-3.5' />
                                        </Button>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='text-muted-foreground/60 hover:text-foreground hover:bg-accent/40 h-7 w-7 rounded-lg'
                                            onClick={() => onSelectAsset(item.id)}
                                            title={t('common.edit')}>
                                            <Pencil className='h-3.5 w-3.5' />
                                        </Button>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='h-7 w-7 rounded-lg text-red-500 hover:bg-red-50/10 hover:text-red-600 dark:hover:bg-red-500/10'
                                            onClick={() => onRequestDelete(item.id)}
                                            title={t('assets.action.delete')}>
                                            <Trash2 className='h-3.5 w-3.5' />
                                        </Button>
                                    </div>
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
