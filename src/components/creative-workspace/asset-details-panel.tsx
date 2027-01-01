'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { formatAssetLibraryFileSize } from '@/lib/asset-library';
import { cn } from '@/lib/utils';
import type { AssetLibraryCategory, AssetLibraryItem } from '@/types/asset-library';
import { ChevronLeft, Download, Heart, Plus, Send, Trash2 } from 'lucide-react';
import * as React from 'react';
import { formatDate, getCategoryLabel } from './helpers';
import type { AssetMetadataDraft, TranslateFn } from './types';

type AssetDetailsPanelProps = {
    asset: AssetLibraryItem;
    categories: readonly AssetLibraryCategory[];
    language: string;
    onBack: () => void;
    onToggleFavorite: () => Promise<void>;
    onCategoryChange: (categoryId: string) => Promise<void>;
    onCreateCategory: (name: string) => boolean;
    onSaveMetadata: (draft: AssetMetadataDraft) => Promise<void>;
    onUseAsset: (asset: AssetLibraryItem) => Promise<void>;
    onDownloadAsset: (asset: AssetLibraryItem) => Promise<void>;
    onRequestDelete: (assetId: string) => void;
    t: TranslateFn;
};

export function AssetDetailsPanel({
    asset,
    categories,
    language,
    onBack,
    onToggleFavorite,
    onCategoryChange,
    onCreateCategory,
    onSaveMetadata,
    onUseAsset,
    onDownloadAsset,
    onRequestDelete,
    t
}: AssetDetailsPanelProps) {
    const [nameDraft, setNameDraft] = React.useState(asset.displayName);
    const [tagDraft, setTagDraft] = React.useState(asset.tags.join(', '));
    const [noteDraft, setNoteDraft] = React.useState(asset.note ?? '');
    const [customCategoryDraft, setCustomCategoryDraft] = React.useState('');

    const handleCreateCategoryClick = () => {
        if (onCreateCategory(customCategoryDraft)) {
            setCustomCategoryDraft('');
        }
    };

    return (
        <div className='animate-in fade-in slide-in-from-right-3 space-y-4 duration-200'>
            <div className='border-border/10 mb-1 flex items-center justify-between border-b pb-3'>
                <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    className='text-muted-foreground hover:text-foreground hover:bg-accent/60 h-8.5 gap-1.5 rounded-xl px-3 text-xs font-bold shadow-none transition-all duration-200'
                    onClick={onBack}>
                    <ChevronLeft className='h-4 w-4' />
                    {t('common.back')}
                </Button>
                <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    className='hover:bg-accent/60 text-muted-foreground/60 hover:text-foreground h-8.5 w-8.5 rounded-xl transition-all duration-200'
                    onClick={() => void onToggleFavorite()}
                    aria-label={t('assets.action.favorite')}>
                    <Heart
                        className={cn(
                            'h-4 w-4 transition-transform duration-300 hover:scale-110',
                            asset.favorite && 'fill-current text-red-500 hover:text-red-600'
                        )}
                    />
                </Button>
            </div>
            <section className='border-border/50 bg-muted/20 dark:bg-muted/5 space-y-4 rounded-2xl border p-4 shadow-sm'>
                <div className='border-border/10 flex items-start justify-between gap-2 border-b pb-3'>
                    <div className='min-w-0'>
                        <p className='text-muted-foreground/60 text-xs font-bold tracking-wider uppercase'>
                            {t('assets.details.title')}
                        </p>
                        <p className='text-foreground mt-1 truncate text-sm font-semibold' data-i18n-skip='true'>
                            {asset.originalFilename}
                        </p>
                    </div>
                </div>
                <div className='space-y-3.5'>
                    <div className='space-y-1.5'>
                        <Label
                            htmlFor='workspace-asset-name'
                            className='text-muted-foreground/70 px-0.5 text-[10px] font-bold tracking-wider uppercase'>
                            {t('assets.field.name')}
                        </Label>
                        <Input
                            id='workspace-asset-name'
                            value={nameDraft}
                            onChange={(event) => setNameDraft(event.target.value)}
                            className='border-border/60 focus-visible:ring-primary/20 h-9.5 rounded-xl text-sm font-medium'
                        />
                    </div>
                    <div className='space-y-1.5'>
                        <Label className='text-muted-foreground/70 px-0.5 text-[10px] font-bold tracking-wider uppercase'>
                            {t('assets.field.category')}
                        </Label>
                        <Select value={asset.categoryId} onValueChange={(value) => void onCategoryChange(value)}>
                            <SelectTrigger className='border-border/60 h-9.5 w-full rounded-xl text-xs font-medium'>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent className='rounded-xl'>
                                {categories.map((category) => (
                                    <SelectItem key={category.id} value={category.id} className='rounded-lg'>
                                        {getCategoryLabel(category, t)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2'>
                        <Input
                            value={customCategoryDraft}
                            onChange={(event) => setCustomCategoryDraft(event.target.value)}
                            placeholder={t('assets.field.newCategory')}
                            className='border-border/60 focus-visible:ring-primary/20 h-9 rounded-xl text-xs'
                        />
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            className='border-border/60 h-9 gap-1 rounded-xl text-xs font-semibold'
                            onClick={handleCreateCategoryClick}>
                            <Plus className='h-3.5 w-3.5' />
                            {t('common.save')}
                        </Button>
                    </div>
                    <div className='space-y-1.5'>
                        <Label
                            htmlFor='workspace-asset-tags'
                            className='text-muted-foreground/70 px-0.5 text-[10px] font-bold tracking-wider uppercase'>
                            {t('assets.field.tags')}
                        </Label>
                        <Input
                            id='workspace-asset-tags'
                            value={tagDraft}
                            onChange={(event) => setTagDraft(event.target.value)}
                            placeholder={t('assets.field.tagsPlaceholder')}
                            className='border-border/60 focus-visible:ring-primary/20 h-9.5 rounded-xl text-xs font-medium'
                        />
                    </div>
                    <div className='space-y-1.5'>
                        <Label
                            htmlFor='workspace-asset-note'
                            className='text-muted-foreground/70 px-0.5 text-[10px] font-bold tracking-wider uppercase'>
                            {t('assets.field.note')}
                        </Label>
                        <Textarea
                            id='workspace-asset-note'
                            value={noteDraft}
                            onChange={(event) => setNoteDraft(event.target.value)}
                            placeholder={t('assets.field.notePlaceholder')}
                            className='border-border/60 focus-visible:ring-primary/20 min-h-20 resize-none rounded-xl p-3 text-xs font-medium'
                        />
                    </div>
                    <div className='bg-muted/15 dark:bg-muted/5 border-border/10 grid grid-cols-2 gap-2 rounded-xl border p-3 text-xs'>
                        <div className='flex min-w-0 flex-col gap-0.5'>
                            <span className='text-muted-foreground/60 text-[10px] font-bold tracking-wider uppercase'>
                                {t('assets.meta.type')}
                            </span>
                            <span className='text-foreground/80 truncate font-semibold'>
                                {t(`assets.kind.${asset.kind === 'design-file' ? 'designFile' : asset.kind}`)}
                            </span>
                        </div>
                        <div className='flex min-w-0 flex-col gap-0.5'>
                            <span className='text-muted-foreground/60 text-[10px] font-bold tracking-wider uppercase'>
                                {t('assets.meta.size')}
                            </span>
                            <span className='text-foreground/80 truncate font-semibold'>
                                {formatAssetLibraryFileSize(asset.size)}
                            </span>
                        </div>
                        <div className='border-border/10 col-span-2 mt-1 flex min-w-0 flex-col gap-0.5 border-t pt-2'>
                            <span className='text-muted-foreground/60 text-[10px] font-bold tracking-wider uppercase'>
                                {t('assets.meta.created')}
                            </span>
                            <span className='text-foreground/80 truncate font-semibold'>
                                {formatDate(asset.createdAt, language)}
                            </span>
                        </div>
                        <div className='border-border/10 mt-1 flex min-w-0 flex-col gap-0.5 border-t pt-2'>
                            <span className='text-muted-foreground/60 text-[10px] font-bold tracking-wider uppercase'>
                                {t('assets.meta.used')}
                            </span>
                            <span className='text-foreground/80 truncate font-semibold'>{asset.usageCount ?? 0}</span>
                        </div>
                    </div>
                    <div className='flex flex-col gap-2 pt-2'>
                        <Button
                            type='button'
                            className='from-primary to-primary/90 text-primary-foreground shadow-primary/10 h-10 w-full gap-2 rounded-xl bg-gradient-to-r font-semibold shadow-md transition-all duration-200 hover:scale-[1.01] active:scale-95'
                            onClick={() => void onUseAsset(asset)}>
                            <Send className='h-4 w-4' />
                            {t('assets.action.sendToEdit')}
                        </Button>
                        <div className='grid grid-cols-3 gap-2'>
                            <Button
                                type='button'
                                variant='outline'
                                className='border-border/60 hover:bg-accent/50 rounded-xl text-xs font-semibold'
                                onClick={() =>
                                    void onSaveMetadata({
                                        displayName: nameDraft,
                                        tags: tagDraft,
                                        note: noteDraft
                                    })
                                }>
                                {t('common.save')}
                            </Button>
                            <Button
                                type='button'
                                variant='outline'
                                className='border-border/60 hover:bg-accent/50 gap-1 rounded-xl text-xs font-semibold'
                                onClick={() => void onDownloadAsset(asset)}>
                                <Download className='h-3.5 w-3.5' />
                                {t('assets.action.download')}
                            </Button>
                            <Button
                                type='button'
                                variant='ghost'
                                className='gap-1 rounded-xl text-xs font-semibold text-red-500 hover:bg-red-50/10 hover:text-red-600 dark:hover:bg-red-500/10'
                                onClick={() => onRequestDelete(asset.id)}>
                                <Trash2 className='h-3.5 w-3.5' />
                                {t('assets.action.delete')}
                            </Button>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
