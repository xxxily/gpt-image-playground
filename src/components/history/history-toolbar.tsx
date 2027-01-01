'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { formatCostPrecise, formatCostShort, type HistoryPanelTab } from '@/components/history/types';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '@/components/ui/dialog';
import { getModelsWithPricing } from '@/lib/models';
import { cn } from '@/lib/utils';
import { Film, History as HistoryIcon } from 'lucide-react';
import * as React from 'react';

export type HistoryTabOption = {
    value: HistoryPanelTab;
    label: string;
    count: number;
};

type HistoryTabBarProps = {
    tabs: HistoryTabOption[];
    currentTab: HistoryPanelTab;
    onSelectTab: (tab: HistoryPanelTab) => void;
    trailingAction?: React.ReactNode;
};

export function HistoryTabBar({ tabs, currentTab, onSelectTab, trailingAction }: HistoryTabBarProps) {
    const { t } = useAppLanguage();

    return (
        <div className='border-border/60 flex shrink-0 items-center justify-between gap-2 border-b pb-2'>
            <div className='flex min-w-0 flex-1 items-center gap-2'>
                <div
                    className='flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-1 overflow-x-auto px-0.5 [&::-webkit-scrollbar]:hidden'
                    role='tablist'
                    aria-label={t('history.historyType')}>
                    {tabs.map((tab) => {
                        const selected = tab.value === currentTab;
                        return (
                            <button
                                key={tab.value}
                                type='button'
                                role='tab'
                                aria-selected={selected}
                                onClick={() => onSelectTab(tab.value)}
                                className={cn(
                                    'text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:ring-ring/50 inline-flex h-9 shrink-0 items-center gap-2 rounded-md border-b-2 border-transparent px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:outline-none',
                                    selected && 'border-primary bg-accent text-foreground'
                                )}>
                                <span>{tab.label}</span>
                                <span
                                    className={cn(
                                        'rounded-full px-1.5 py-0.5 text-[11px] leading-none',
                                        selected ? 'bg-background/70 text-foreground' : 'bg-muted text-muted-foreground'
                                    )}>
                                    {tab.count.toLocaleString()}
                                </span>
                            </button>
                        );
                    })}
                </div>
                {trailingAction}
            </div>
        </div>
    );
}

type HistoryTotalCostDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    totalCost: number;
    totalImages: number;
    averageCost: number;
};

export function HistoryTotalCostDialog({
    open,
    onOpenChange,
    totalCost,
    totalImages,
    averageCost
}: HistoryTotalCostDialogProps) {
    const { t } = useAppLanguage();
    const pricedImageModels = React.useMemo(
        () => getModelsWithPricing().filter((spec) => Boolean(spec.image)),
        []
    );

    const formatRate = (rate: number) => (Number.isInteger(rate) ? `$${rate}` : `$${rate.toFixed(2)}`);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogTrigger asChild>
                <button
                    className='mt-0.5 flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-[12px] text-emerald-700 transition-colors hover:bg-emerald-500/18 dark:bg-emerald-600/20 dark:text-emerald-300 dark:hover:bg-emerald-600/30'
                    title={t('history.totalCostLabel', {
                        cost: `$${formatCostPrecise(totalCost)}`
                    })}
                    aria-label={t('history.totalCostSummaryAria', {
                        cost: `$${formatCostPrecise(totalCost)}`
                    })}>
                    <LocalizedMessage id='history.cost.totalUsdPrefix' />
                    {formatCostShort(totalCost)}
                </button>
            </DialogTrigger>
            <DialogContent className='border-border bg-background text-foreground sm:max-w-[450px]'>
                <DialogHeader>
                    <DialogTitle>
                        <LocalizedMessage id='history.costTotal' />
                    </DialogTitle>
                    <DialogDescription className='sr-only'>
                        <LocalizedMessage id='history.estimatedTotalCostForAllGeneratedImagesIn' />
                    </DialogDescription>
                </DialogHeader>
                <div className='text-muted-foreground max-h-56 space-y-2.5 overflow-y-auto pt-1 pr-1 text-xs'>
                    {pricedImageModels.map((spec) => {
                        const textIn = spec.pricing.textInputPerMillion ?? 0;
                        const imageIn = spec.pricing.imageInputPerMillion ?? 0;
                        const imageOut = spec.pricing.imageOutputPerMillion ?? 0;
                        const hasTokenRates = textIn > 0 || imageIn > 0 || imageOut > 0;
                        return (
                            <div key={spec.id} className='space-y-0.5'>
                                <p className='text-foreground flex flex-wrap items-center gap-1.5 font-medium'>
                                    <span data-i18n-skip='true'>{spec.label}</span>
                                    <span className='bg-muted text-muted-foreground rounded-full px-1.5 py-0.5 text-[10px] font-normal'>
                                        {t(`models.tier.${spec.tier}`)}
                                    </span>
                                    <span className='text-muted-foreground font-mono text-[10px] font-normal' data-i18n-skip='true'>
                                        {spec.id}
                                    </span>
                                </p>
                                {hasTokenRates && (
                                    <ul className='list-disc pl-4'>
                                        <li>{t('history.textInputTokenPrice', { price: formatRate(textIn) })}</li>
                                        <li>{t('history.imageInputTokenPrice', { price: formatRate(imageIn) })}</li>
                                        <li>{t('history.imageOutputTokenPrice', { price: formatRate(imageOut) })}</li>
                                    </ul>
                                )}
                                {spec.pricing.noteKey && (
                                    <p className='text-muted-foreground/85 pl-1 leading-relaxed'>
                                        {t(spec.pricing.noteKey)}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                    <p className='border-border text-muted-foreground/90 border-t pt-2 leading-relaxed'>
                        <LocalizedMessage id='models.pricing.dynamicNote' />
                    </p>
                </div>
                <div className='text-muted-foreground space-y-2 py-4 text-sm'>
                    <div className='flex justify-between'>
                        <span>
                            <LocalizedMessage id='history.totalGeneratedImages' />
                        </span>{' '}
                        <span>{totalImages.toLocaleString()}</span>
                    </div>
                    <div className='flex justify-between'>
                        <span>
                            <LocalizedMessage id='history.averageCostPerImage' />
                        </span>{' '}
                        <span>${formatCostPrecise(averageCost)}</span>
                    </div>
                    <hr className='border-border my-2' />
                    <div className='text-foreground flex justify-between font-medium'>
                        <span>
                            <LocalizedMessage id='history.estimatedTotalCost' />
                        </span>
                        <span>${formatCostPrecise(totalCost)}</span>
                    </div>
                </div>
                <DialogFooter>
                    <DialogClose asChild>
                        <Button
                            type='button'
                            variant='secondary'
                            size='sm'
                            className='bg-secondary text-secondary-foreground hover:bg-secondary/80'>
                            <LocalizedMessage id='tasks.dismiss' />
                        </Button>
                    </DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

type HistoryCardHeaderProps = {
    currentTab: HistoryPanelTab;
    activeHistoryCount: number;
    activeSelectionMode: boolean;
    activeSelectedCount: number;
    totalCost: number;
    totalImages: number;
    averageCost: number;
    isTotalCostDialogOpen: boolean;
    onTotalCostDialogOpenChange: (open: boolean) => void;
    onToggleMultiSelect: () => void;
    onToggleSelectAll: () => void;
    onClearActiveHistory?: () => void;
};

export function HistoryCardHeader({
    currentTab,
    activeHistoryCount,
    activeSelectionMode,
    activeSelectedCount,
    totalCost,
    totalImages,
    averageCost,
    isTotalCostDialogOpen,
    onTotalCostDialogOpenChange,
    onToggleMultiSelect,
    onToggleSelectAll,
    onClearActiveHistory
}: HistoryCardHeaderProps) {
    const { t } = useAppLanguage();
    const isVideoTab = currentTab === 'video';
    const isVisionTextTab = currentTab === 'vision-text';
    const titleLabel = isVideoTab
        ? t('history.videoHistory')
        : isVisionTextTab
          ? t('history.visionTextHistory')
          : t('history.imageHistory');

    return (
        <CardHeader className='border-panel-divider flex flex-row items-center justify-between gap-3 border-b px-4 py-3'>
            <div className={cn('flex min-w-0 items-center gap-2', activeSelectionMode && 'hidden sm:flex')}>
                <CardTitle
                    className='text-muted-foreground hover:text-foreground inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg'
                    title={titleLabel}
                    aria-label={titleLabel}>
                    {isVideoTab ? <Film size={18} aria-hidden='true' /> : <HistoryIcon size={18} aria-hidden='true' />}
                </CardTitle>
                {totalCost > 0 && !isVisionTextTab && !isVideoTab && (
                    <HistoryTotalCostDialog
                        open={isTotalCostDialogOpen}
                        onOpenChange={onTotalCostDialogOpenChange}
                        totalCost={totalCost}
                        totalImages={totalImages}
                        averageCost={averageCost}
                    />
                )}
            </div>
            {activeHistoryCount > 0 && (
                <div className='flex items-center gap-1.5'>
                    {activeHistoryCount >= 2 && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={onToggleMultiSelect}
                            className={cn(
                                'text-muted-foreground hover:bg-accent hover:text-foreground h-auto rounded-lg px-2.5 py-1 transition-colors',
                                activeSelectionMode ? 'bg-accent text-foreground' : ''
                            )}>
                            {activeSelectionMode ? t('history.exitMultiSelect') : t('history.multiSelect')}
                        </Button>
                    )}
                    {activeSelectionMode && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={onToggleSelectAll}
                            className='text-muted-foreground hover:bg-accent hover:text-foreground h-auto rounded-lg px-2.5 py-1 transition-colors'>
                            {activeSelectedCount === activeHistoryCount
                                ? t('history.clearSelected')
                                : t('assets.select.all')}
                        </Button>
                    )}
                    {activeHistoryCount > 0 && (
                        <Button
                            variant='ghost'
                            size='sm'
                            onClick={onClearActiveHistory}
                            className='text-muted-foreground hover:bg-accent hover:text-foreground h-auto rounded-lg px-2.5 py-1 transition-colors'>
                            <LocalizedMessage id='tasks.clearFailed' />
                        </Button>
                    )}
                </div>
            )}
        </CardHeader>
    );
}
