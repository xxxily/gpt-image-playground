'use client';

import { InspirationSiteAvatar } from '@/components/inspiration-site-avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { InspirationSite, InspirationSiteCategory } from '@/types/inspiration-sites';
import { Compass, ExternalLink, MoreHorizontal, Search, Star } from 'lucide-react';
import { getCategoryLabel, getSafeSiteHostname } from './helpers';
import { InspirationIframeView } from './inspiration-iframe-view';
import type { TranslateFn } from './types';

type InspirationTabProps = {
    inspirationSearch: string;
    onInspirationSearchChange: (value: string) => void;
    activeInspirationCategoryId: string;
    onActiveInspirationCategoryChange: (categoryId: string) => void;
    inspirationCategories: readonly InspirationSiteCategory[];
    inspirationCategoryById: ReadonlyMap<string, InspirationSiteCategory>;
    visibleSites: readonly InspirationSite[];
    iframeSite: InspirationSite | null;
    iframeBusy: boolean;
    iframeTimedOut: boolean;
    iframeNoticeDismissed: boolean;
    iframeReloadKey: number;
    onOpenInspirationDrawer: () => void;
    onOpenSite: (site: InspirationSite) => Promise<void>;
    onTogglePinSite: (site: InspirationSite) => void;
    onOpenExternalUrl: (url: string) => Promise<void>;
    onCopySiteUrl: (url: string) => Promise<void>;
    onCloseIframe: () => void;
    onReloadIframe: () => void;
    onDismissIframeNotice: () => void;
    onIframeLoad: () => void;
    onIframeError: () => void;
    t: TranslateFn;
};

export function InspirationTab({
    inspirationSearch,
    onInspirationSearchChange,
    activeInspirationCategoryId,
    onActiveInspirationCategoryChange,
    inspirationCategories,
    inspirationCategoryById,
    visibleSites,
    iframeSite,
    iframeBusy,
    iframeTimedOut,
    iframeNoticeDismissed,
    iframeReloadKey,
    onOpenInspirationDrawer,
    onOpenSite,
    onTogglePinSite,
    onOpenExternalUrl,
    onCopySiteUrl,
    onCloseIframe,
    onReloadIframe,
    onDismissIframeNotice,
    onIframeLoad,
    onIframeError,
    t
}: InspirationTabProps) {
    if (iframeSite) {
        return (
            <InspirationIframeView
                iframeSite={iframeSite}
                iframeBusy={iframeBusy}
                iframeTimedOut={iframeTimedOut}
                iframeNoticeDismissed={iframeNoticeDismissed}
                iframeReloadKey={iframeReloadKey}
                onBack={onCloseIframe}
                onOpenExternal={onOpenExternalUrl}
                onReload={onReloadIframe}
                onCopyUrl={onCopySiteUrl}
                onDismissNotice={onDismissIframeNotice}
                onIframeLoad={onIframeLoad}
                onIframeError={onIframeError}
                t={t}
            />
        );
    }

    return (
        <div className='space-y-4 p-3'>
            <div className='flex flex-col gap-2.5'>
                <div className='relative'>
                    <Search className='text-muted-foreground/60 pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
                    <Input
                        value={inspirationSearch}
                        onChange={(event) => onInspirationSearchChange(event.target.value)}
                        className='border-border/60 focus-visible:ring-primary/20 h-9.5 rounded-xl pl-9 text-sm'
                        placeholder={t('inspiration.search.placeholder')}
                    />
                </div>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    className='border-border/60 h-9 gap-1.5 rounded-xl text-xs font-semibold'
                    onClick={onOpenInspirationDrawer}>
                    <MoreHorizontal className='h-4 w-4' />
                    {t('inspiration.action.manageSites')}
                </Button>
            </div>
            <div className='scrollbar-none flex gap-1.5 overflow-x-auto pb-2'>
                <Button
                    type='button'
                    variant={activeInspirationCategoryId === 'all' ? 'secondary' : 'ghost'}
                    className={cn(
                        'h-7.5 shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-300',
                        activeInspirationCategoryId === 'all'
                            ? 'bg-primary text-primary-foreground shadow-primary/10 shadow-sm'
                            : 'bg-muted/40 hover:bg-muted/70 text-muted-foreground hover:text-foreground'
                    )}
                    onClick={() => onActiveInspirationCategoryChange('all')}>
                    {t('inspiration.category.all')}
                </Button>
                {inspirationCategories.map((category) => (
                    <Button
                        key={category.id}
                        type='button'
                        variant={activeInspirationCategoryId === category.id ? 'secondary' : 'ghost'}
                        className={cn(
                            'h-7.5 shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all duration-300',
                            activeInspirationCategoryId === category.id
                                ? 'bg-primary text-primary-foreground shadow-primary/10 shadow-sm'
                                : 'bg-muted/40 hover:bg-muted/70 text-muted-foreground hover:text-foreground'
                        )}
                        onClick={() => onActiveInspirationCategoryChange(category.id)}>
                        {getCategoryLabel(category, t)}
                    </Button>
                ))}
            </div>
            {visibleSites.length === 0 ? (
                <div className='border-border/50 bg-muted/20 flex min-h-52 flex-col items-center justify-center rounded-2xl border px-4 text-center'>
                    <Compass className='text-muted-foreground/60 mb-3 h-8 w-8' />
                    <p className='text-sm font-semibold'>{t('inspiration.empty.title')}</p>
                    <p className='text-muted-foreground/75 mt-1 max-w-[200px] text-xs leading-relaxed'>
                        {t('inspiration.empty.description')}
                    </p>
                </div>
            ) : (
                <div className='flex flex-col gap-2'>
                    {visibleSites.map((site) => {
                        const siteCategory = inspirationCategoryById.get(site.categoryId);
                        const siteCategoryLabel = siteCategory ? getCategoryLabel(siteCategory, t) : site.categoryId;
                        return (
                            <div
                                key={site.id}
                                role='button'
                                tabIndex={0}
                                onClick={() => void onOpenSite(site)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        void onOpenSite(site);
                                    }
                                }}
                                className='group bg-card/25 hover:bg-card/75 dark:bg-muted/3 dark:hover:bg-muted/12 border-border/40 hover:border-primary/20 relative flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-2.5 shadow-sm transition-all duration-300 select-none hover:shadow-md'>
                                <InspirationSiteAvatar site={site} />
                                <div className='flex min-w-0 flex-1 flex-col justify-center py-0.5 text-left'>
                                    <div className='flex min-w-0 items-baseline gap-1.5'>
                                        <h3
                                            className='text-foreground/90 group-hover:text-foreground truncate text-sm font-bold transition-all duration-300 group-hover:translate-x-0.5'
                                            data-i18n-skip='true'>
                                            {site.title}
                                        </h3>
                                        <span
                                            className='text-muted-foreground/45 hidden truncate text-[10px] font-medium tracking-wide uppercase transition-all duration-300 group-hover:translate-x-0.5 sm:inline'
                                            data-i18n-skip='true'>
                                            {getSafeSiteHostname(site.url)}
                                        </span>
                                    </div>
                                    <p
                                        className='text-muted-foreground/60 mt-1 line-clamp-1 text-[10px] font-semibold tracking-wider uppercase transition-all duration-300 group-hover:translate-x-0.5'
                                        data-i18n-skip='true'>
                                        {siteCategoryLabel}
                                        {site.tags.length > 0 ? ` · ${site.tags.join(', ')}` : ''}
                                    </p>
                                </div>
                                <div className='flex shrink-0 items-center gap-1'>
                                    <Button
                                        type='button'
                                        variant='ghost'
                                        size='icon'
                                        className='hover:bg-accent text-muted-foreground/60 hover:text-foreground h-8 w-8 rounded-lg transition-all duration-200'
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            onTogglePinSite(site);
                                        }}
                                        aria-label={t('inspiration.action.pin')}>
                                        <Star
                                            className={cn(
                                                'h-3.5 w-3.5 transition-transform duration-300 hover:scale-110',
                                                site.pinned && 'fill-current text-amber-500 hover:text-amber-600'
                                            )}
                                        />
                                    </Button>
                                    <Button
                                        type='button'
                                        variant='ghost'
                                        size='icon'
                                        className='hover:bg-accent text-muted-foreground/60 hover:text-foreground h-8 w-8 rounded-lg transition-all duration-200'
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void onOpenExternalUrl(site.url);
                                        }}
                                        aria-label={t('inspiration.action.openExternal')}>
                                        <ExternalLink className='h-3.5 w-3.5' />
                                    </Button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
