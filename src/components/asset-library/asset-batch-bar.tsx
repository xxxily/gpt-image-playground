'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { AssetLibraryCategory } from '@/types/asset-library';
import { FolderPlus, Star, Trash2 } from 'lucide-react';
import { getCategoryLabel } from './helpers';
import type { TranslateFn } from './types';

type AssetBatchBarProps = {
    selectedCount: number;
    categories: readonly AssetLibraryCategory[];
    batchTagInput: string;
    onBatchTagInputChange: (value: string) => void;
    onBatchMoveCategory: (categoryId: string) => Promise<void>;
    onBatchAddTags: () => Promise<void>;
    onRequestBatchDelete: () => void;
    t: TranslateFn;
};

export function AssetBatchBar({
    selectedCount,
    categories,
    batchTagInput,
    onBatchTagInputChange,
    onBatchMoveCategory,
    onBatchAddTags,
    onRequestBatchDelete,
    t
}: AssetBatchBarProps) {
    if (selectedCount <= 0) return null;

    return (
        <div className='bg-background/80 dark:bg-muted/30 border-primary/20 dark:border-border/60 animate-in fade-in slide-in-from-bottom-3 absolute bottom-5 left-1/2 z-40 flex w-[min(90%,28rem)] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 shadow-2xl backdrop-blur-xl duration-300'>
            <div className='flex min-w-0 flex-col'>
                <span className='text-muted-foreground text-[10px] font-bold tracking-wider uppercase'>
                    {t('assets.batch.selected')}
                </span>
                <span className='text-foreground mt-0.5 text-xs font-black tabular-nums'>
                    {selectedCount} {t('assets.batch.itemsCount')}
                </span>
            </div>
            <div className='flex shrink-0 items-center gap-1.5'>
                <Popover>
                    <PopoverTrigger asChild>
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            className='border-border/60 hover:bg-accent/40 h-8.5 gap-1.5 rounded-xl text-xs font-semibold shadow-none'>
                            <FolderPlus className='text-primary h-3.5 w-3.5' />
                            <span className='hidden sm:inline'>{t('assets.batch.move')}</span>
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        align='end'
                        className='border-border/40 bg-popover/90 w-48 rounded-xl p-1.5 shadow-xl backdrop-blur-md'>
                        <p className='text-muted-foreground/60 mb-1 px-2 py-1 text-[10px] font-bold tracking-wider uppercase'>
                            {t('assets.batch.moveTo')}
                        </p>
                        <div className='scrollbar-none max-h-40 space-y-0.5 overflow-y-auto'>
                            {categories.map((category) => (
                                <Button
                                    key={category.id}
                                    type='button'
                                    variant='ghost'
                                    size='sm'
                                    className='w-full justify-start rounded-lg px-2 py-1 text-xs font-semibold'
                                    onClick={() => void onBatchMoveCategory(category.id)}>
                                    {getCategoryLabel(category, t)}
                                </Button>
                            ))}
                        </div>
                    </PopoverContent>
                </Popover>

                <Popover>
                    <PopoverTrigger asChild>
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            className='border-border/60 hover:bg-accent/40 h-8.5 gap-1.5 rounded-xl text-xs font-semibold shadow-none'>
                            <Star className='h-3.5 w-3.5 text-amber-500' />
                            <span className='hidden sm:inline'>{t('assets.batch.tag')}</span>
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        align='end'
                        className='border-border/40 bg-popover/90 w-56 space-y-2.5 rounded-xl p-3 shadow-xl backdrop-blur-md'>
                        <p className='text-muted-foreground/60 text-[10px] font-bold tracking-wider uppercase'>
                            {t('assets.batch.addTags')}
                        </p>
                        <Input
                            value={batchTagInput}
                            onChange={(event) => onBatchTagInputChange(event.target.value)}
                            placeholder={t('assets.batch.tagsPlaceholder')}
                            className='border-border/60 focus-visible:ring-primary/20 h-9 rounded-xl text-xs'
                        />
                        <div className='flex justify-end gap-1.5'>
                            <Button
                                type='button'
                                className='from-primary to-primary/95 text-primary-foreground h-8 rounded-xl bg-gradient-to-r text-xs font-semibold shadow-md'
                                onClick={() => void onBatchAddTags()}>
                                {t('common.save')}
                            </Button>
                        </div>
                    </PopoverContent>
                </Popover>

                <Button
                    type='button'
                    variant='ghost'
                    className='h-8.5 gap-1.5 rounded-xl text-xs font-semibold text-red-500 hover:bg-red-50/10 hover:text-red-600 dark:hover:bg-red-500/10'
                    onClick={onRequestBatchDelete}>
                    <Trash2 className='h-3.5 w-3.5' />
                    <span className='hidden sm:inline'>{t('assets.batch.delete')}</span>
                </Button>
            </div>
        </div>
    );
}
