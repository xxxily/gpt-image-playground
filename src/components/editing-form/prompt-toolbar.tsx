'use client';

import type { WorkbenchTaskMode } from '@/components/editing-form/editing-form.types';
import type { TranslateFn } from '@/components/editing-form/helpers';
import { LocalizedMessage } from '@/components/localized-message';
import { ShareDialog } from '@/components/share-dialog';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { normalizeHiddenPromptToolbarButtons, type AppConfig, type PromptToolbarButtonId } from '@/lib/config';
import type { GptImageModel } from '@/lib/cost-utils';
import type { ModelCatalogEntry } from '@/lib/provider-model-catalog';
import { cn } from '@/lib/utils';
import { Film, History, Layers3, ScanEye, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import * as React from 'react';

export const PROMPT_TOOLBAR_ICON_ONLY_BUTTON =
    'h-9 w-9 min-w-0 cursor-pointer rounded-md p-0 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-violet-400/50 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent active:scale-[0.98] sm:h-8 sm:w-auto sm:px-2.5 sm:text-xs disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-45';
export const PROMPT_TOOLBAR_NEUTRAL_BUTTON = `${PROMPT_TOOLBAR_ICON_ONLY_BUTTON} text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70`;

export type PromptToolbarProps = {
    appConfig: AppConfig;
    taskMode: WorkbenchTaskMode;
    effectiveTaskMode: WorkbenchTaskMode;
    isVisionTextMode: boolean;
    isTextToVideoMode: boolean;
    isImageToVideoMode: boolean;
    isAnyVideoMode: boolean;
    editModel: GptImageModel;
    selectedVideoCatalogEntry: ModelCatalogEntry | null;
    deferredEditPrompt: string;
    trimmedEditPrompt: string;
    promptToolbarRef: React.RefObject<HTMLDivElement | null>;
    canClearPromptAndSourceImages: boolean;
    onClearPrompt: () => void;
    isPolishingPrompt: boolean;
    onOpenPolishPicker: () => void;
    batchDisabledByShare: boolean;
    onOpenBatchPlannerClick: () => void;
    onToggleVisionTextMode: () => void;
    onToggleVideoMode: () => void;
    shareApiKey: string;
    shareApiBaseUrl: string;
    shareProviderInstanceId: string;
    shareProviderLabel: string;
    promoProfileId?: string | null;
    onOpenPromptSearch: () => void;
    onOpenPromptHistory: () => void;
    historyPickerOpen: boolean;
    promptHistoryListId: string;
    promptHistoryCount: number;
    advancedOptionsOpen: boolean;
    onOpenAdvancedOptions: () => void;
    configSummaryNeedsAttention: boolean;
    t: TranslateFn;
};

export const PromptToolbar = React.memo(function PromptToolbar({
    appConfig,
    taskMode,
    effectiveTaskMode,
    isVisionTextMode,
    isTextToVideoMode,
    isImageToVideoMode,
    isAnyVideoMode,
    editModel,
    selectedVideoCatalogEntry,
    deferredEditPrompt,
    trimmedEditPrompt,
    promptToolbarRef,
    canClearPromptAndSourceImages,
    onClearPrompt,
    isPolishingPrompt,
    onOpenPolishPicker,
    batchDisabledByShare,
    onOpenBatchPlannerClick,
    onToggleVisionTextMode,
    onToggleVideoMode,
    shareApiKey,
    shareApiBaseUrl,
    shareProviderInstanceId,
    shareProviderLabel,
    promoProfileId,
    onOpenPromptSearch,
    onOpenPromptHistory,
    historyPickerOpen,
    promptHistoryListId,
    promptHistoryCount,
    advancedOptionsOpen,
    onOpenAdvancedOptions,
    configSummaryNeedsAttention,
    t
}: PromptToolbarProps) {
    const [promptToolbarReady, setPromptToolbarReady] = React.useState(false);

    const hiddenPromptToolbarButtonSet = React.useMemo(
        () =>
            new Set<PromptToolbarButtonId>(
                normalizeHiddenPromptToolbarButtons(appConfig.runtime.hiddenPromptToolbarButtons)
            ),
        [appConfig.runtime.hiddenPromptToolbarButtons]
    );
    const showPromptToolbarButton = React.useCallback(
        (buttonId: PromptToolbarButtonId) => !hiddenPromptToolbarButtonSet.has(buttonId),
        [hiddenPromptToolbarButtonSet]
    );

    React.useLayoutEffect(() => {
        const toolbar = promptToolbarRef.current;
        const frame = window.requestAnimationFrame(() => {
            if (toolbar) toolbar.scrollLeft = toolbar.scrollWidth;
            setPromptToolbarReady(true);
        });
        if (toolbar) toolbar.scrollLeft = toolbar.scrollWidth;
        return () => window.cancelAnimationFrame(frame);
    }, [appConfig.runtime.hiddenPromptToolbarButtons, batchDisabledByShare, promptToolbarRef, taskMode]);

    const canOpenBatchPlanner =
        !batchDisabledByShare &&
        !isVisionTextMode &&
        !isAnyVideoMode &&
        !isPolishingPrompt &&
        !configSummaryNeedsAttention;
    const batchToolbarTitle = batchDisabledByShare
        ? t('batch.disabled.shareTitle')
        : isVisionTextMode || isAnyVideoMode
          ? t('batch.disabled.modeTitle')
          : trimmedEditPrompt
            ? t('batch.openTitle')
            : t('batch.openEmptyTitle');

    return (
        <div
            ref={promptToolbarRef}
            role='toolbar'
            aria-label={t('editingForm.promptQuickActions')}
            className={cn(
                'mt-2 min-w-0 [scrollbar-width:none] overflow-x-auto overscroll-x-contain pb-1 [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden',
                !promptToolbarReady && 'opacity-0'
            )}>
            <div className='ml-auto flex w-max min-w-full flex-nowrap items-center justify-end gap-1'>
                {showPromptToolbarButton('clear') && (
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={onClearPrompt}
                        disabled={!canClearPromptAndSourceImages}
                        className={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            canClearPromptAndSourceImages
                                ? 'dark:hover:text-foreground border border-violet-200/80 bg-violet-50 text-violet-700 shadow-sm shadow-violet-500/10 hover:bg-violet-100 hover:text-violet-800 active:bg-violet-200 dark:border-violet-400/20 dark:bg-violet-500/10 dark:text-violet-100 dark:shadow-none dark:hover:bg-violet-500/20 dark:active:bg-violet-500/30'
                                : 'dark:text-on-panel-faint dark:hover:text-on-panel-faint cursor-not-allowed text-slate-400 hover:bg-transparent hover:text-slate-400'
                        )}
                        aria-label={t('editingForm.clearPromptAndSourceImages')}
                        title={t('editingForm.clearPromptAndSourceImages')}>
                        <X className='h-3 w-3' aria-hidden='true' />
                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                            <LocalizedMessage id='tasks.clearFailed' />
                        </span>
                    </Button>
                )}
                {showPromptToolbarButton('polish') && (
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={onOpenPolishPicker}
                        disabled={!trimmedEditPrompt || isPolishingPrompt}
                        className={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            trimmedEditPrompt && !isPolishingPrompt
                                ? 'dark:hover:text-foreground border border-sky-200/70 bg-sky-50 text-sky-700 shadow-sm shadow-sky-500/10 hover:bg-sky-100 hover:text-sky-800 active:bg-sky-200 dark:border-sky-400/20 dark:bg-sky-500/10 dark:text-sky-100 dark:shadow-none dark:hover:bg-sky-500/20 dark:active:bg-sky-500/30'
                                : 'dark:text-on-panel-faint dark:hover:text-on-panel-faint cursor-not-allowed text-slate-400 hover:bg-transparent hover:text-slate-400'
                        )}
                        aria-busy={isPolishingPrompt}
                        aria-label={
                            isPolishingPrompt ? t('editingForm.polishingPrompt') : t('editingForm.openPolishPresetPicker')
                        }
                        title={isPolishingPrompt ? t('editingForm.polishingPrompt') : t('editingForm.polishPrompt')}>
                        <Sparkles className='h-3 w-3' aria-hidden='true' />
                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                            {isPolishingPrompt ? t('editingForm.polishing') : t('editingForm.polish')}
                        </span>
                    </Button>
                )}
                {showPromptToolbarButton('batch') && (
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={onOpenBatchPlannerClick}
                        disabled={!canOpenBatchPlanner}
                        className={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            canOpenBatchPlanner && trimmedEditPrompt
                                ? 'dark:hover:text-foreground border border-amber-200/80 bg-amber-50 text-amber-700 shadow-sm shadow-amber-500/10 hover:bg-amber-100 hover:text-amber-800 active:bg-amber-200 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100 dark:shadow-none dark:hover:bg-amber-500/20 dark:active:bg-amber-500/30'
                                : canOpenBatchPlanner
                                  ? PROMPT_TOOLBAR_NEUTRAL_BUTTON
                                  : 'dark:text-on-panel-faint dark:hover:text-on-panel-faint cursor-not-allowed text-slate-400 hover:bg-transparent hover:text-slate-400'
                        )}
                        aria-label={batchToolbarTitle}
                        title={batchToolbarTitle}>
                        <Layers3 className='h-3 w-3' aria-hidden='true' />
                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>{t('batch.open')}</span>
                    </Button>
                )}
                {showPromptToolbarButton('visionText') && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className='inline-flex'>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    size='sm'
                                    onClick={onToggleVisionTextMode}
                                    aria-pressed={isVisionTextMode}
                                    className={cn(
                                        PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                                        isVisionTextMode
                                            ? 'dark:hover:text-foreground border border-emerald-300/70 bg-emerald-500/15 text-emerald-700 shadow-sm shadow-emerald-500/10 hover:bg-emerald-500/20 hover:text-emerald-800 dark:border-emerald-300/25 dark:text-emerald-100'
                                            : 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                    )}
                                    aria-label={
                                        isVisionTextMode
                                            ? t('editingForm.exitVisionTextMode')
                                            : t('editingForm.switchToVisionTextMode')
                                    }
                                    title={t('settings.promptToolbar.visionText')}>
                                    <ScanEye className='h-3 w-3' aria-hidden='true' />
                                    <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                                        <LocalizedMessage id='settings.promptToolbar.visionText' />
                                    </span>
                                </Button>
                            </span>
                        </TooltipTrigger>
                        <TooltipContent>
                            <LocalizedMessage id='editingForm.generateTextDescriptionsOrPromptsFromSourceImages' />
                        </TooltipContent>
                    </Tooltip>
                )}
                {showPromptToolbarButton('video') && (
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <span className='inline-flex'>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    size='sm'
                                    onClick={onToggleVideoMode}
                                    aria-pressed={isAnyVideoMode}
                                    className={cn(
                                        PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                                        isAnyVideoMode
                                            ? 'dark:hover:text-foreground border border-violet-300/70 bg-violet-500/15 text-violet-700 shadow-sm shadow-violet-500/10 hover:bg-violet-500/20 hover:text-violet-800 dark:border-violet-300/25 dark:text-violet-100'
                                            : 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                    )}
                                    aria-label={t(
                                        isImageToVideoMode
                                            ? 'video.toolbar.unified.activeImageToVideo'
                                            : isTextToVideoMode
                                              ? 'video.toolbar.unified.activeTextToVideo'
                                              : 'video.toolbar.unified.label'
                                    )}
                                    title={t(
                                        isImageToVideoMode
                                            ? 'video.toolbar.unified.activeImageToVideo'
                                            : isTextToVideoMode
                                              ? 'video.toolbar.unified.activeTextToVideo'
                                              : 'video.toolbar.unified.label'
                                    )}>
                                    <Film className='h-3 w-3' aria-hidden='true' />
                                    <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline' data-i18n-skip='true'>
                                        {t('video.toolbar.unified.label')}
                                    </span>
                                </Button>
                            </span>
                        </TooltipTrigger>
                        <TooltipContent>{t('video.toolbar.unified.tooltip')}</TooltipContent>
                    </Tooltip>
                )}
                {showPromptToolbarButton('share') && (
                    <ShareDialog
                        currentPrompt={deferredEditPrompt}
                        currentModel={editModel}
                        currentVideoTaskMode={isAnyVideoMode ? effectiveTaskMode : undefined}
                        currentVideoCatalogEntryId={selectedVideoCatalogEntry?.id ?? undefined}
                        currentVideoRawModelId={selectedVideoCatalogEntry?.rawModelId ?? undefined}
                        apiKey={shareApiKey}
                        apiBaseUrl={shareApiBaseUrl}
                        providerInstanceId={shareProviderInstanceId}
                        providerLabel={shareProviderLabel}
                        promoProfileId={promoProfileId}
                        triggerClassName={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                        )}
                    />
                )}
                {showPromptToolbarButton('templates') && (
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={onOpenPromptSearch}
                        className={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70 max-[640px]:hidden lg:inline-flex'
                        )}
                        aria-label={t('editingForm.searchPromptTemplates')}
                        title={t('editingForm.searchPromptTemplates')}>
                        <Search className='h-3 w-3' aria-hidden='true' />
                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                            <LocalizedMessage id='settings.promptToolbar.templates' />
                        </span>
                    </Button>
                )}
                {showPromptToolbarButton('history') && (
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={onOpenPromptHistory}
                        className={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            historyPickerOpen
                                ? 'dark:text-foreground bg-violet-500/10 text-violet-700 hover:bg-violet-500/15 active:bg-violet-500/20 dark:bg-violet-500/20 dark:hover:bg-violet-500/25 dark:active:bg-violet-500/30'
                                : promptHistoryCount > 0
                                  ? 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                                  : 'text-on-panel-faint hover:bg-accent hover:text-on-panel-muted active:bg-accent/70'
                        )}
                        aria-expanded={historyPickerOpen}
                        aria-haspopup='dialog'
                        aria-controls={historyPickerOpen ? promptHistoryListId : undefined}
                        aria-label={t('editingForm.openPromptHistory')}
                        title={t('editingForm.promptHistory')}>
                        <History className='h-3 w-3' aria-hidden='true' />
                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                            <LocalizedMessage id='settings.promptToolbar.history' />
                        </span>
                    </Button>
                )}
                {showPromptToolbarButton('advanced') && (
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={onOpenAdvancedOptions}
                        className={cn(
                            PROMPT_TOOLBAR_ICON_ONLY_BUTTON,
                            advancedOptionsOpen
                                ? 'dark:text-foreground bg-violet-500/10 text-violet-700 hover:bg-violet-500/15 active:bg-violet-500/20 dark:bg-violet-500/20 dark:hover:bg-violet-500/25 dark:active:bg-violet-500/30'
                                : 'text-on-panel-muted hover:bg-accent hover:text-foreground active:bg-accent/70'
                        )}
                        aria-expanded={advancedOptionsOpen}
                        aria-haspopup='dialog'
                        aria-controls={advancedOptionsOpen ? 'advanced-image-options' : undefined}
                        aria-label={t('editingForm.openAdvancedOptions')}
                        title={t('editingForm.advancedOptions')}>
                        <SlidersHorizontal className='h-3 w-3' aria-hidden='true' />
                        <span className='sr-only sm:not-sr-only sm:ml-1 sm:inline'>
                            <LocalizedMessage id='settings.promptToolbar.advanced' />
                        </span>
                    </Button>
                )}
            </div>
        </div>
    );
});
