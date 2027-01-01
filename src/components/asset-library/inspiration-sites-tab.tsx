'use client';

import { InspirationSiteAvatar } from '@/components/inspiration-site-avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { InspirationSite, InspirationSiteCategory } from '@/types/inspiration-sites';
import { Compass, ExternalLink, MoreHorizontal, Search, Star } from 'lucide-react';
import { getCategoryLabel, getSafeSiteHostname } from './helpers';
import type { InspirationCategoryLookup, TranslateFn } from './types';

type InspirationSitesTabProps = {
    categories: readonly InspirationSiteCategory[];
    categoryById: InspirationCategoryLookup;
    activeCategoryId: string;
    onActiveCategoryChange: (categoryId: string) => void;
    search: string;
    onSearchChange: (value: string) => void;
    visibleSites: readonly InspirationSite[];
    onOpenSiteManager: () => void;
    onOpenSite: (site: InspirationSite, mode?: 'drawer' | 'external') => Promise<void>;
    onTogglePinSite: (site: InspirationSite) => void;
    t: TranslateFn;
};

export function InspirationSitesTab({
    categories,
    categoryById,
    activeCategoryId,
    onActiveCategoryChange,
    search,
    onSearchChange,
    visibleSites,
    onOpenSiteManager,
    onOpenSite,
    onTogglePinSite,
    t
}: InspirationSitesTabProps) {
    return (
        <div className='grid h-[calc(100dvh-7.5rem)] grid-cols-1 gap-4 overflow-y-auto p-4 sm:p-5 lg:grid-cols-[14rem_minmax(0,1fr)] lg:overflow-hidden'>
            <aside className='scrollbar-none h-full min-w-0 overflow-y-auto'>
                <div className='scrollbar-none flex gap-1.5 overflow-x-auto pb-2 lg:block lg:space-y-1.5 lg:overflow-visible lg:pb-0'>
                    <Button
                        type='button'
                        variant={activeCategoryId === 'all' ? 'secondary' : 'ghost'}
                        className={cn(
                            'h-9 shrink-0 justify-start gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-200 lg:w-full',
                            activeCategoryId === 'all'
                                ? 'bg-primary text-primary-foreground shadow-primary/10 shadow-sm'
                                : 'hover:bg-accent/60 text-muted-foreground hover:text-foreground'
                        )}
                        onClick={() => onActiveCategoryChange('all')}>
                        {t('inspiration.category.all')}
                    </Button>
                    {categories.map((category) => (
                        <Button
                            key={category.id}
                            type='button'
                            variant={activeCategoryId === category.id ? 'secondary' : 'ghost'}
                            className={cn(
                                'h-9 shrink-0 justify-start gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-200 lg:w-full',
                                activeCategoryId === category.id
                                    ? 'bg-primary text-primary-foreground shadow-primary/10 shadow-sm'
                                    : 'hover:bg-accent/60 text-muted-foreground hover:text-foreground'
                            )}
                            onClick={() => onActiveCategoryChange(category.id)}>
                            {getCategoryLabel(category, t)}
                        </Button>
                    ))}
                </div>
            </aside>
            <section className='scrollbar-none h-full min-w-0 overflow-y-auto pb-8'>
                <div className='mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'>
                    <div className='relative min-w-0 flex-1'>
                        <Search className='text-muted-foreground/60 pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
                        <Input
                            value={search}
                            onChange={(event) => onSearchChange(event.target.value)}
                            className='border-border/60 focus-visible:ring-primary/20 h-9.5 rounded-xl pl-9 text-sm'
                            placeholder={t('inspiration.search.placeholder')}
                        />
                    </div>
                    <Button
                        type='button'
                        variant='outline'
                        className='border-border/60 h-9 shrink-0 gap-1.5 rounded-xl text-xs font-semibold'
                        onClick={onOpenSiteManager}>
                        <MoreHorizontal className='h-4 w-4' />
                        {t('inspiration.action.manageSites')}
                    </Button>
                </div>
                {visibleSites.length === 0 ? (
                    <div className='border-border/50 bg-muted/20 flex min-h-56 flex-col items-center justify-center rounded-2xl border p-4 text-center'>
                        <Compass className='text-muted-foreground/60 mb-3 h-8 w-8' />
                        <p className='text-sm font-semibold'>{t('inspiration.empty.title')}</p>
                        <p className='text-muted-foreground/75 mt-1 max-w-xs text-xs leading-relaxed'>
                            {t('inspiration.empty.description')}
                        </p>
                    </div>
                ) : (
                    <div className='grid gap-3 pb-4 sm:grid-cols-2 xl:grid-cols-3'>
                        {visibleSites.map((site) => {
                            const siteCategory = categoryById.get(site.categoryId);
                            const siteCategoryLabel = siteCategory ? getCategoryLabel(siteCategory, t) : site.categoryId;
                            return (
                                <div
                                    key={site.id}
                                    role='button'
                                    tabIndex={0}
                                    onClick={() => void onOpenSite(site, 'drawer')}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            void onOpenSite(site, 'drawer');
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
                                                void onOpenSite(site, 'external');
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
            </section>
        </div>
    );
}
