'use client';

import {
    formatPromptHistoryTime,
    type PolishPickerItem,
    type SlashCommandState,
    type TranslateFn
} from '@/components/editing-form/helpers';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AppLanguage } from '@/lib/i18n/language';
import type { PromptHistoryEntry } from '@/lib/prompt-history';
import { cn } from '@/lib/utils';
import type { PromptTemplateWithSource } from '@/types/prompt-template';
import { History, Search, Trash2 } from 'lucide-react';
import * as React from 'react';

export type PromptOverlayPopoversProps = {
    language: AppLanguage;
    t: TranslateFn;
    historyPickerOpen: boolean;
    promptHistoryPickerRef: React.RefObject<HTMLDivElement | null>;
    promptHistoryListId: string;
    historySearchQuery: string;
    setHistorySearchQuery: React.Dispatch<React.SetStateAction<string>>;
    promptHistory: PromptHistoryEntry[];
    promptHistoryMatches: PromptHistoryEntry[];
    normalizedPromptHistoryLimit: number;
    onApplyPromptHistory: (entry: PromptHistoryEntry) => void;
    onRemovePromptHistory: (prompt: string) => void;
    onClearPromptHistory: () => void;
    slashCommand: SlashCommandState | null;
    effectiveSlashActiveIndex: number;
    slashCommandListRef: React.RefObject<HTMLDivElement | null>;
    slashCommandScrollRef: React.RefObject<HTMLDivElement | null>;
    slashCommandListId: string;
    slashCommandMatches: PromptTemplateWithSource[];
    templateCategoryNameById: ReadonlyMap<string, string>;
    onSlashCommandScroll: (event: React.UIEvent<HTMLDivElement>) => void;
    onApplySlashTemplate: (template: PromptTemplateWithSource) => void;
    polishPickerOpen: boolean;
    polishPickerRef: React.RefObject<HTMLDivElement | null>;
    polishSearchQuery: string;
    setPolishSearchQuery: React.Dispatch<React.SetStateAction<string>>;
    polishCustomMode: boolean;
    setPolishCustomMode: React.Dispatch<React.SetStateAction<boolean>>;
    polishCustomPrompt: string;
    setPolishCustomPrompt: React.Dispatch<React.SetStateAction<string>>;
    polishPickerItems: PolishPickerItem[];
    onUsePolishDefault: () => void;
    onSelectSavedCustomPolishPrompt: (token: string) => void;
    onSelectPolishPreset: (presetId: string) => void;
    onEnterPolishCustomMode: () => void;
    onApplyPolishCustom: () => void;
};

export const PromptOverlayPopovers = React.memo(function PromptOverlayPopovers({
    language,
    t,
    historyPickerOpen,
    promptHistoryPickerRef,
    promptHistoryListId,
    historySearchQuery,
    setHistorySearchQuery,
    promptHistory,
    promptHistoryMatches,
    normalizedPromptHistoryLimit,
    onApplyPromptHistory,
    onRemovePromptHistory,
    onClearPromptHistory,
    slashCommand,
    effectiveSlashActiveIndex,
    slashCommandListRef,
    slashCommandScrollRef,
    slashCommandListId,
    slashCommandMatches,
    templateCategoryNameById,
    onSlashCommandScroll,
    onApplySlashTemplate,
    polishPickerOpen,
    polishPickerRef,
    polishSearchQuery,
    setPolishSearchQuery,
    polishCustomMode,
    setPolishCustomMode,
    polishCustomPrompt,
    setPolishCustomPrompt,
    polishPickerItems,
    onUsePolishDefault,
    onSelectSavedCustomPolishPrompt,
    onSelectPolishPreset,
    onEnterPolishCustomMode,
    onApplyPolishCustom
}: PromptOverlayPopoversProps) {
    return (
        <>
            {historyPickerOpen && (
                <div
                    ref={promptHistoryPickerRef}
                    id={promptHistoryListId}
                    role='dialog'
                    aria-label={t('editingForm.promptHistory')}
                    className='border-border bg-popover shadow-foreground/10 absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl dark:border-violet-400/20'>
                    <div className='border-border border-b p-2.5'>
                        <div className='relative'>
                            <Search
                                className='pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-violet-500 dark:text-violet-200/60'
                                aria-hidden='true'
                            />
                            <Input
                                value={historySearchQuery}
                                onChange={(event) => setHistorySearchQuery(event.target.value)}
                                placeholder={t('editingForm.searchRecentlyUsedPrompts')}
                                aria-label={t('editingForm.searchPromptHistory')}
                                autoComplete='off'
                                className='border-border bg-card text-foreground placeholder:text-on-panel-faint h-8 rounded-lg pl-8 text-sm focus-visible:border-violet-500/50 focus-visible:ring-violet-500/20'
                            />
                        </div>
                    </div>
                    {promptHistoryMatches.length > 0 ? (
                        <div className='max-h-72 overflow-y-auto p-1.5'>
                            {promptHistoryMatches.map((entry) => (
                                <div
                                    key={`${entry.timestamp}-${entry.prompt}`}
                                    className='group dark:text-on-panel-muted dark:hover:border-panel-divider dark:hover:bg-panel-subtle dark:hover:text-foreground flex items-start gap-2 rounded-xl border border-transparent px-2 py-1.5 text-slate-700 transition hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950'>
                                    <button
                                        type='button'
                                        onMouseDown={(event) => {
                                            event.preventDefault();
                                            onApplyPromptHistory(entry);
                                        }}
                                        className='flex min-w-0 flex-1 items-start gap-3 rounded-lg px-1 py-0.5 text-left focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none'>
                                        <History
                                            className='mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-500 dark:text-violet-200/65'
                                            aria-hidden='true'
                                        />
                                        <span className='min-w-0 flex-1'>
                                            <span className='line-clamp-2 text-sm leading-5'>{entry.prompt}</span>
                                            <span className='dark:text-on-panel-faint mt-1 block text-[11px] text-slate-500'>
                                                {formatPromptHistoryTime(entry.timestamp, language)}
                                            </span>
                                        </span>
                                    </button>
                                    <Button
                                        type='button'
                                        variant='ghost'
                                        size='icon'
                                        onMouseDown={(event) => {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            onRemovePromptHistory(entry.prompt);
                                        }}
                                        className='dark:text-on-panel-faint h-7 w-7 shrink-0 rounded-md text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 dark:hover:bg-red-500/10 dark:hover:text-red-200'
                                        aria-label={t('editingForm.deleteThisPromptHistoryItem')}
                                        title={t('editingForm.deleteThisHistoryItem')}>
                                        <Trash2 className='h-3.5 w-3.5' aria-hidden='true' />
                                    </Button>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className='dark:text-on-panel-faint px-4 py-5 text-center text-sm text-slate-500'>
                            <LocalizedMessage id='editingForm.recentlyUsedPromptsAppearHereAfterYouSubmit' />
                        </div>
                    )}
                    {promptHistory.length > 0 && (
                        <div className='dark:border-panel-divider flex items-center justify-between gap-3 border-t border-slate-200 px-3 py-2'>
                            <p className='dark:text-on-panel-faint text-xs text-slate-500'>
                                <LocalizedMessage id='editingForm.keepUpTo' /> {normalizedPromptHistoryLimit}{' '}
                                <LocalizedMessage id='editingForm.itemsYouCanChangeThisInSystemSettings' />
                            </p>
                            <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                onClick={onClearPromptHistory}
                                className='dark:text-on-panel-faint h-7 rounded-md px-2 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-200'>
                                <LocalizedMessage id='common.clearHistory' />
                            </Button>
                        </div>
                    )}
                </div>
            )}
            {slashCommand && (
                <div
                    ref={slashCommandListRef}
                    id={slashCommandListId}
                    role='listbox'
                    aria-label={t('editingForm.promptTemplateQuickCommand')}
                    className='border-border bg-popover shadow-foreground/10 absolute top-full right-0 left-0 z-40 mt-2 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl dark:border-violet-400/20'>
                    <div className='dark:border-panel-divider dark:text-on-panel-faint flex items-center gap-2 border-b border-slate-200 px-3 py-2 text-xs text-slate-500'>
                        <Search className='h-3.5 w-3.5 text-violet-500 dark:text-violet-200/70' />
                        <span>
                            <LocalizedMessage id='editingForm.typeToSearchTemplatesUseUpDownTo' />
                        </span>
                    </div>
                    {slashCommandMatches.length > 0 ? (
                        <div
                            ref={slashCommandScrollRef}
                            onScroll={onSlashCommandScroll}
                            className='max-h-72 overflow-y-auto p-1.5'>
                            {slashCommandMatches.map((template, index) => {
                                const selected = index === effectiveSlashActiveIndex;
                                const categoryName =
                                    templateCategoryNameById.get(template.categoryId) || template.categoryId;
                                return (
                                    <button
                                        key={`${template.source}:${template.id}`}
                                        id={`${slashCommandListId}-option-${index}`}
                                        type='button'
                                        role='option'
                                        aria-selected={selected}
                                        onMouseDown={(event) => {
                                            event.preventDefault();
                                            onApplySlashTemplate(template);
                                        }}
                                        className={`w-full rounded-xl border px-3 py-2 text-left transition ${selected ? 'dark:text-foreground border-violet-300 bg-violet-50 text-violet-950 dark:border-violet-400/40 dark:bg-violet-500/18' : 'dark:text-on-panel-muted dark:hover:border-panel-divider dark:hover:bg-panel-subtle dark:hover:text-foreground border-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-950'}`}>
                                        <div className='flex items-start justify-between gap-3'>
                                            <div className='min-w-0'>
                                                <p className='truncate text-sm font-medium' data-i18n-skip='true'>
                                                    {template.name}
                                                </p>
                                                <p
                                                    className='dark:text-on-panel-faint mt-0.5 truncate text-xs text-slate-500'
                                                    data-i18n-skip='true'>
                                                    {categoryName}
                                                </p>
                                            </div>
                                            <span
                                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${template.source === 'default' ? 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/20 dark:text-violet-100 dark:ring-violet-300/25' : 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-100 dark:ring-emerald-300/25'}`}>
                                                {template.source === 'default'
                                                    ? t('editingForm.preconfigured')
                                                    : t('editingForm.custom')}
                                            </span>
                                        </div>
                                        <p
                                            className='dark:text-on-panel-faint mt-1 line-clamp-1 text-xs leading-5 text-slate-500'
                                            data-i18n-skip='true'>
                                            {template.prompt}
                                        </p>
                                    </button>
                                );
                            })}
                        </div>
                    ) : (
                        <div className='dark:text-on-panel-faint px-4 py-5 text-center text-sm text-slate-500'>
                            <LocalizedMessage id='editingForm.noMatchingTemplatesContinueTypingToUseIt' />
                        </div>
                    )}
                </div>
            )}
            {polishPickerOpen && (
                <div
                    ref={polishPickerRef}
                    role='dialog'
                    aria-label={t('editingForm.polishPresetSelection')}
                    className='border-border bg-popover shadow-foreground/10 absolute top-full right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl dark:border-violet-400/20'>
                    <div className='border-border border-b p-2.5'>
                        <div className='relative'>
                            <Search
                                className='pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-violet-500 dark:text-violet-200/60'
                                aria-hidden='true'
                            />
                            <Input
                                value={polishSearchQuery}
                                onChange={(event) => setPolishSearchQuery(event.target.value)}
                                placeholder={t('editingForm.searchPolishPresets')}
                                aria-label={t('editingForm.polish.searchPresetsLabel')}
                                autoComplete='off'
                                className='border-border bg-card text-foreground placeholder:text-on-panel-faint h-8 rounded-lg pl-8 text-sm focus-visible:border-violet-500/50 focus-visible:ring-violet-500/20'
                            />
                        </div>
                    </div>
                    {!polishCustomMode && polishPickerItems.length === 0 && (
                        <div className='dark:text-on-panel-faint px-4 py-5 text-center text-sm text-slate-500'>
                            <LocalizedMessage id='editingForm.noMatchingPolishPresets' />
                        </div>
                    )}
                    {!polishCustomMode && polishPickerItems.length > 0 && (
                        <div className='max-h-72 overflow-y-auto p-1.5'>
                            {polishPickerItems.map((item) => (
                                <button
                                    key={item.id}
                                    type='button'
                                    onMouseDown={(event) => {
                                        event.preventDefault();
                                        if (item.type === 'default') {
                                            onUsePolishDefault();
                                        } else if (item.type === 'custom') {
                                            onSelectSavedCustomPolishPrompt(item.token);
                                        } else if (item.type === 'preset') {
                                            onSelectPolishPreset(item.token);
                                        } else if (item.type === 'temporary') {
                                            onEnterPolishCustomMode();
                                        }
                                    }}
                                    className='group dark:hover:border-panel-divider dark:hover:bg-panel-subtle flex w-full flex-col rounded-xl border border-transparent px-3 py-2 text-left transition hover:border-slate-200 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none'>
                                    <div className='flex items-start justify-between gap-2'>
                                        <div className='min-w-0'>
                                            <p
                                                className='dark:text-foreground/85 dark:group-hover:text-foreground text-sm font-medium text-slate-800 group-hover:text-slate-950'
                                                data-i18n-skip={item.type === 'custom' ? 'true' : undefined}>
                                                {item.label}
                                            </p>
                                            <p
                                                className='dark:text-on-panel-faint mt-0.5 text-xs text-slate-500'
                                                data-i18n-skip={item.type === 'custom' ? 'true' : undefined}>
                                                {item.description}
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1',
                                                item.type === 'default' &&
                                                    'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/20 dark:text-violet-100 dark:ring-violet-300/25',
                                                item.type === 'custom' &&
                                                    'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-100 dark:ring-emerald-300/25',
                                                item.type === 'preset' &&
                                                    'bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/20 dark:text-sky-100 dark:ring-sky-300/25',
                                                item.type === 'temporary' &&
                                                    'bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/20 dark:text-amber-100 dark:ring-amber-300/25'
                                            )}>
                                            {item.type === 'default' ? t('common.default') : ''}
                                            {item.type === 'custom' ? t('editingForm.custom') : ''}
                                            {item.type === 'preset' ? t('editingForm.builtIn') : ''}
                                            {item.type === 'temporary' ? t('editingForm.temporary') : ''}
                                        </span>
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                    {polishCustomMode && (
                        <div className='p-3'>
                            <div className='flex items-center justify-between gap-2'>
                                <div>
                                    <p className='dark:text-on-panel-muted text-sm font-medium text-slate-700'>
                                        <LocalizedMessage id='editingForm.temporaryCustomPolishSystemPrompt' />
                                    </p>
                                    <p className='dark:text-on-panel-faint mt-0.5 text-xs text-slate-500'>
                                        <LocalizedMessage id='editingForm.usedOnlyForThisPolishRunItWill' />
                                    </p>
                                </div>
                                <button
                                    type='button'
                                    onClick={() => {
                                        setPolishCustomMode(false);
                                        setPolishCustomPrompt('');
                                    }}
                                    className='dark:text-on-panel-faint dark:hover:bg-panel-subtle dark:hover:text-on-panel-muted rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-800'>
                                    <LocalizedMessage id='editingForm.backToPresets' />
                                </button>
                            </div>
                            <textarea
                                value={polishCustomPrompt}
                                onChange={(event) => setPolishCustomPrompt(event.target.value)}
                                placeholder={t('editingForm.enterTheSystemPromptForThisPolishRun')}
                                aria-label={t('editingForm.customPolishSystemPrompt')}
                                className='border-border bg-card dark:border-panel-divider dark:bg-panel-ghost dark:text-foreground dark:placeholder:text-on-panel-faint mt-2 min-h-[120px] w-full rounded-lg border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus-visible:border-violet-500/50 focus-visible:ring-1 focus-visible:ring-violet-500/20'
                            />
                            <div className='mt-2 flex gap-2'>
                                <button
                                    type='button'
                                    onClick={onApplyPolishCustom}
                                    disabled={!polishCustomPrompt.trim()}
                                    aria-label={t('editingForm.polishWithATemporaryCustomPromptForThis')}
                                    className='bg-primary text-primary-foreground hover:bg-primary/90 h-8 rounded-lg border border-violet-300 px-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 dark:border-violet-400/40 dark:bg-violet-500/20 dark:text-violet-200 dark:hover:bg-violet-500/30'>
                                    <LocalizedMessage id='settings.promptToolbar.polish' />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </>
    );
});
