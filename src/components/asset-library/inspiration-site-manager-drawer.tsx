'use client';

import { Button } from '@/components/ui/button';
import {
    Drawer,
    DrawerBody,
    DrawerContent,
    DrawerDescription,
    DrawerHeader,
    DrawerTitle
} from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { validateInspirationUrl } from '@/lib/inspiration-sites';
import { cn } from '@/lib/utils';
import type { InspirationSite, InspirationSiteCategory, InspirationSiteOpenMode } from '@/types/inspiration-sites';
import { Download, EyeOff, Pencil, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import * as React from 'react';
import { getCategoryLabel } from './helpers';
import type { EditableInspirationOpenMode, InspirationCategoryLookup, TranslateFn } from './types';

type InspirationSiteManagerDrawerProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    editingSiteId: string | null;
    siteTitleDraft: string;
    onSiteTitleDraftChange: (value: string) => void;
    siteUrlDraft: string;
    onSiteUrlDraftChange: (value: string) => void;
    siteCategoryDraft: string;
    onSiteCategoryDraftChange: (value: string) => void;
    siteCategoryNameDraft: string;
    onSiteCategoryNameDraftChange: (value: string) => void;
    siteTagsDraft: string;
    onSiteTagsDraftChange: (value: string) => void;
    siteOpenModeDraft: EditableInspirationOpenMode;
    onSiteOpenModeDraftChange: (mode: EditableInspirationOpenMode) => void;
    categories: readonly InspirationSiteCategory[];
    categoryById: InspirationCategoryLookup;
    managerSites: readonly InspirationSite[];
    getOpenModeLabel: (mode: InspirationSiteOpenMode) => string;
    onAddCategory: () => void;
    onSaveSite: () => void;
    onResetDrafts: () => void;
    onExportJson: () => void;
    onImportJsonFile: (file: File | null | undefined) => Promise<void>;
    onRestoreDefaults: () => void;
    onEditSite: (site: InspirationSite) => void;
    onToggleSiteEnabled: (siteId: string, enabled: boolean) => void;
    onDeleteCustomSite: (siteId: string) => void;
    t: TranslateFn;
};

export function InspirationSiteManagerDrawer({
    open,
    onOpenChange,
    editingSiteId,
    siteTitleDraft,
    onSiteTitleDraftChange,
    siteUrlDraft,
    onSiteUrlDraftChange,
    siteCategoryDraft,
    onSiteCategoryDraftChange,
    siteCategoryNameDraft,
    onSiteCategoryNameDraftChange,
    siteTagsDraft,
    onSiteTagsDraftChange,
    siteOpenModeDraft,
    onSiteOpenModeDraftChange,
    categories,
    categoryById,
    managerSites,
    getOpenModeLabel,
    onAddCategory,
    onSaveSite,
    onResetDrafts,
    onExportJson,
    onImportJsonFile,
    onRestoreDefaults,
    onEditSite,
    onToggleSiteEnabled,
    onDeleteCustomSite,
    t
}: InspirationSiteManagerDrawerProps) {
    const inspirationJsonInputRef = React.useRef<HTMLInputElement>(null);

    return (
        <Drawer open={open} onOpenChange={onOpenChange} side='right' preferredWidth='min(520px,92vw)'>
            <DrawerContent>
                <DrawerHeader>
                    <DrawerTitle>{t('inspiration.manager.title')}</DrawerTitle>
                    <DrawerDescription>{t('inspiration.manager.description')}</DrawerDescription>
                </DrawerHeader>
                <DrawerBody>
                    <div className='space-y-6'>
                        <section className='space-y-4'>
                            <div>
                                <h3 className='text-sm font-semibold'>
                                    {editingSiteId ? t('inspiration.edit.title') : t('inspiration.add.title')}
                                </h3>
                                <p className='text-muted-foreground mt-1 text-xs'>
                                    {t('inspiration.add.description')}
                                </p>
                            </div>
                            <div className='space-y-2'>
                                <Label htmlFor='site-title'>{t('inspiration.field.title')}</Label>
                                <Input
                                    id='site-title'
                                    value={siteTitleDraft}
                                    onChange={(event) => onSiteTitleDraftChange(event.target.value)}
                                />
                            </div>
                            <div className='space-y-2'>
                                <Label htmlFor='site-url'>{t('inspiration.field.url')}</Label>
                                <Input
                                    id='site-url'
                                    value={siteUrlDraft}
                                    onChange={(event) => onSiteUrlDraftChange(event.target.value)}
                                    placeholder='https://'
                                    aria-invalid={
                                        siteUrlDraft.trim() ? !validateInspirationUrl(siteUrlDraft) : undefined
                                    }
                                />
                            </div>
                            <div className='space-y-2'>
                                <Label>{t('inspiration.field.category')}</Label>
                                <Select value={siteCategoryDraft} onValueChange={onSiteCategoryDraftChange}>
                                    <SelectTrigger className='w-full'>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {categories.map((category) => (
                                            <SelectItem key={category.id} value={category.id}>
                                                {getCategoryLabel(category, t)}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
                                <Input
                                    value={siteCategoryNameDraft}
                                    onChange={(event) => onSiteCategoryNameDraftChange(event.target.value)}
                                    placeholder={t('inspiration.field.newCategory')}
                                />
                                <Button type='button' variant='outline' size='sm' onClick={onAddCategory}>
                                    <Plus className='h-4 w-4' />
                                    {t('common.save')}
                                </Button>
                            </div>
                            <div className='space-y-2'>
                                <Label htmlFor='site-tags'>{t('inspiration.field.tags')}</Label>
                                <Input
                                    id='site-tags'
                                    value={siteTagsDraft}
                                    onChange={(event) => onSiteTagsDraftChange(event.target.value)}
                                    placeholder={t('inspiration.field.tagsPlaceholder')}
                                />
                            </div>
                            <div className='space-y-2'>
                                <Label>{t('inspiration.field.openMode')}</Label>
                                <Select
                                    value={siteOpenModeDraft}
                                    onValueChange={(value) =>
                                        onSiteOpenModeDraftChange(value === 'drawer' ? 'drawer' : 'external-browser')
                                    }>
                                    <SelectTrigger className='w-full'>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value='external-browser'>
                                            {t('inspiration.openMode.external')}
                                        </SelectItem>
                                        <SelectItem value='drawer'>{t('inspiration.openMode.iframe')}</SelectItem>
                                    </SelectContent>
                                </Select>
                                <p className='text-muted-foreground text-xs'>
                                    {t('inspiration.field.openModeDescription')}
                                </p>
                            </div>
                            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                                <Button type='button' className='w-full' onClick={onSaveSite}>
                                    <Plus className='h-4 w-4' />
                                    {editingSiteId ? t('common.save') : t('inspiration.action.addSite')}
                                </Button>
                                {editingSiteId && (
                                    <Button type='button' variant='outline' className='w-full' onClick={onResetDrafts}>
                                        {t('common.cancel')}
                                    </Button>
                                )}
                            </div>
                        </section>

                        <section className='border-border border-t pt-4'>
                            <h3 className='mb-3 text-sm font-semibold'>{t('inspiration.manager.tools')}</h3>
                            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                                <Button type='button' variant='outline' className='justify-start' onClick={onExportJson}>
                                    <Download className='h-4 w-4' />
                                    {t('inspiration.action.exportJson')}
                                </Button>
                                <Button
                                    type='button'
                                    variant='outline'
                                    className='justify-start'
                                    onClick={() => inspirationJsonInputRef.current?.click()}>
                                    <Upload className='h-4 w-4' />
                                    {t('inspiration.action.importJson')}
                                </Button>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    className='justify-start sm:col-span-2'
                                    onClick={onRestoreDefaults}>
                                    <RefreshCw className='h-4 w-4' />
                                    {t('inspiration.action.restoreDefaults')}
                                </Button>
                            </div>
                            <input
                                ref={inspirationJsonInputRef}
                                type='file'
                                accept='application/json,.json'
                                className='hidden'
                                onChange={(event) => {
                                    const file = event.currentTarget.files?.[0];
                                    event.currentTarget.value = '';
                                    void onImportJsonFile(file);
                                }}
                            />
                        </section>

                        <section className='border-border border-t pt-4'>
                            <h3 className='mb-3 text-sm font-semibold'>{t('inspiration.manager.siteList')}</h3>
                            <div className='space-y-2'>
                                {managerSites.map((site) => {
                                    const siteCategory = categoryById.get(site.categoryId);
                                    const siteCategoryLabel = siteCategory
                                        ? getCategoryLabel(siteCategory, t)
                                        : site.categoryId;
                                    return (
                                        <div
                                            key={site.id}
                                            className={cn(
                                                'border-border bg-card/50 flex items-center gap-2 rounded-lg border p-2',
                                                !site.enabled && 'opacity-60'
                                            )}>
                                            <div className='min-w-0 flex-1'>
                                                <p className='truncate text-sm font-medium' data-i18n-skip='true'>
                                                    {site.title}
                                                </p>
                                                <p className='text-muted-foreground truncate text-xs'>
                                                    {site.enabled
                                                        ? `${siteCategoryLabel} · ${getOpenModeLabel(site.defaultOpenMode)}`
                                                        : t('inspiration.status.hidden')}
                                                </p>
                                            </div>
                                            <Button
                                                type='button'
                                                variant='ghost'
                                                size='icon'
                                                className='h-8 w-8'
                                                onClick={() => onEditSite(site)}
                                                aria-label={t('common.edit')}>
                                                <Pencil className='h-4 w-4' />
                                            </Button>
                                            {site.enabled ? (
                                                <Button
                                                    type='button'
                                                    variant='ghost'
                                                    size='icon'
                                                    className='h-8 w-8'
                                                    onClick={() => onToggleSiteEnabled(site.id, false)}
                                                    aria-label={t('inspiration.action.hide')}>
                                                    <EyeOff className='h-4 w-4' />
                                                </Button>
                                            ) : (
                                                <Button
                                                    type='button'
                                                    variant='ghost'
                                                    size='icon'
                                                    className='h-8 w-8'
                                                    onClick={() => onToggleSiteEnabled(site.id, true)}
                                                    aria-label={t('inspiration.action.restore')}>
                                                    <RefreshCw className='h-4 w-4' />
                                                </Button>
                                            )}
                                            {!site.builtIn && (
                                                <Button
                                                    type='button'
                                                    variant='ghost'
                                                    size='icon'
                                                    className='h-8 w-8'
                                                    onClick={() => onDeleteCustomSite(site.id)}
                                                    aria-label={t('assets.action.delete')}>
                                                    <Trash2 className='h-4 w-4' />
                                                </Button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    </div>
                </DrawerBody>
            </DrawerContent>
        </Drawer>
    );
}
