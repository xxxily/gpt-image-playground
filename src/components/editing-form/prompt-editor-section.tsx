'use client';

import { ConfigurationRequiredActions } from '@/components/configuration-required-actions';
import type { SlashCommandState, TranslateFn } from '@/components/editing-form/helpers';
import { PromptOverlayPopovers, type PromptOverlayPopoversProps } from '@/components/editing-form/prompt-overlay-popovers';
import {
    PROMPT_TOOLBAR_NEUTRAL_BUTTON,
    PromptToolbar,
    type PromptToolbarProps
} from '@/components/editing-form/prompt-toolbar';
import { LocalizedMessage } from '@/components/localized-message';
import { MemoTextarea } from '@/components/memoized-textarea';
import { PromptTemplatesDialog } from '@/components/prompt-templates-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { isBelowBreakpoint } from '@/lib/breakpoints';
import { isConfigurationRequiredMessage } from '@/lib/configuration-guidance';
import type { PromptTemplateWithSource } from '@/types/prompt-template';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import * as React from 'react';

type DraftBannerProps = {
    draft: string;
    onRecover: (draft: string) => void;
    onDiscard: () => void;
    t: TranslateFn;
};

const DraftBanner = React.memo(function DraftBanner({ draft, onRecover, onDiscard, t }: DraftBannerProps) {
    return (
        <div className='border-border bg-card flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm'>
            <span className='text-muted-foreground flex items-center gap-2'>
                <RotateCcw className='h-4 w-4 shrink-0' />
                {t('prompt.draft.banner', { count: draft.length })}
            </span>
            <div className='flex items-center gap-2'>
                <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={() => onRecover(draft)}
                    className='text-foreground hover:bg-accent h-7 px-2 text-xs'>
                    {t('prompt.draft.recover')}
                </Button>
                <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    onClick={onDiscard}
                    className='text-foreground hover:bg-accent h-7 px-2 text-xs'>
                    {t('prompt.draft.discard')}
                </Button>
            </div>
        </div>
    );
});

export type PromptEditorSectionProps = PromptToolbarProps & {
    isImageEditMode: boolean;
    editPrompt: string;
    setEditPrompt: React.Dispatch<React.SetStateAction<string>>;
    visibleRecoverableDraft: string | null;
    onRecoverDraft: (draft: string) => void;
    onDiscardDraft: () => void;
    promptTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
    slashCommand: SlashCommandState | null;
    effectiveSlashActiveIndex: number;
    activeSlashTemplate: PromptTemplateWithSource | undefined;
    slashCommandListId: string;
    onPromptChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
    onPromptSelect: (event: React.SyntheticEvent<HTMLTextAreaElement>) => void;
    onPromptKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
    promptPolishError: string | null;
    configSummaryText: string;
    configSummaryFullText: string;
    onOpenPromptPolishSettings?: () => void;
    overlayProps: PromptOverlayPopoversProps;
};

export const PromptEditorSection = React.memo(function PromptEditorSection({
    isImageEditMode,
    editPrompt,
    setEditPrompt,
    visibleRecoverableDraft,
    onRecoverDraft,
    onDiscardDraft,
    promptTextareaRef,
    slashCommand,
    effectiveSlashActiveIndex,
    activeSlashTemplate,
    slashCommandListId,
    onPromptChange,
    onPromptSelect,
    onPromptKeyDown,
    promptPolishError,
    configSummaryText,
    configSummaryFullText,
    onOpenPromptPolishSettings,
    overlayProps,
    ...toolbarProps
}: PromptEditorSectionProps) {
    const {
        isVisionTextMode,
        deferredEditPrompt,
        advancedOptionsOpen,
        onOpenAdvancedOptions,
        configSummaryNeedsAttention,
        t
    } = toolbarProps;

    const [configSummaryFits, setConfigSummaryFits] = React.useState(false);
    const promptControlsRef = React.useRef<HTMLDivElement>(null);
    const configSummaryMeasureRef = React.useRef<HTMLSpanElement>(null);

    React.useEffect(() => {
        const container = promptControlsRef.current;
        const measure = configSummaryMeasureRef.current;
        if (!container || !measure) {
            const frame = window.requestAnimationFrame(() => setConfigSummaryFits(false));
            return () => window.cancelAnimationFrame(frame);
        }

        const updateFit = () => {
            if (isBelowBreakpoint('sm')) {
                setConfigSummaryFits(false);
                return;
            }
            setConfigSummaryFits(measure.scrollWidth <= container.clientWidth);
        };

        const frame = window.requestAnimationFrame(updateFit);

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', updateFit);
            return () => {
                window.cancelAnimationFrame(frame);
                window.removeEventListener('resize', updateFit);
            };
        }

        const resizeObserver = new ResizeObserver(updateFit);
        resizeObserver.observe(container);
        return () => {
            window.cancelAnimationFrame(frame);
            resizeObserver.disconnect();
        };
    }, [configSummaryFullText]);

    return (
        <div className='space-y-2'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
                <Label htmlFor='edit-prompt' className='text-foreground'>
                    <LocalizedMessage id='video.history.prompt' />
                </Label>
                <div className='flex items-center gap-2'>
                    <span className='text-on-panel-faint text-xs'>
                        <LocalizedMessage id='editingForm.ctrlEnterToSubmit' />
                    </span>
                    <PromptTemplatesDialog
                        currentPrompt={deferredEditPrompt}
                        onApplyTemplate={setEditPrompt}
                        triggerClassName={PROMPT_TOOLBAR_NEUTRAL_BUTTON}
                    />
                </div>
            </div>
            {visibleRecoverableDraft && (
                <DraftBanner
                    draft={visibleRecoverableDraft}
                    onRecover={onRecoverDraft}
                    onDiscard={onDiscardDraft}
                    t={t}
                />
            )}
            <div ref={promptControlsRef} className='relative'>
                <MemoTextarea
                    ref={promptTextareaRef}
                    id='edit-prompt'
                    placeholder={
                        isVisionTextMode
                            ? t('editingForm.visionTextPromptPlaceholder')
                            : isImageEditMode
                              ? t('editingForm.editPromptPlaceholder')
                              : t('editingForm.generatePromptWithTemplatePlaceholder')
                    }
                    value={editPrompt}
                    valueSetter={setEditPrompt}
                    required={!isVisionTextMode}
                    role='combobox'
                    aria-autocomplete='list'
                    aria-expanded={slashCommand ? true : undefined}
                    aria-controls={slashCommand ? slashCommandListId : undefined}
                    aria-activedescendant={
                        slashCommand && activeSlashTemplate
                            ? `${slashCommandListId}-option-${effectiveSlashActiveIndex}`
                            : undefined
                    }
                    onChange={onPromptChange}
                    onSelect={onPromptSelect}
                    onClick={onPromptSelect}
                    onKeyDown={onPromptKeyDown}
                    className='border-panel-divider bg-panel-ghost focus:bg-panel-subtle dark:text-foreground dark:placeholder:text-on-panel-faint min-h-[208px] rounded-xl border text-slate-900 transition-[background-color,border-color,box-shadow] duration-200 placeholder:text-slate-400 focus:border-violet-500/50 focus:ring-violet-500/30'
                />
                <PromptToolbar {...toolbarProps} />
                <span
                    ref={configSummaryMeasureRef}
                    className='pointer-events-none invisible absolute max-w-none text-[11px] font-medium whitespace-nowrap'
                    aria-hidden='true'>
                    {configSummaryFullText}
                </span>
                {configSummaryFits && (
                    <button
                        type='button'
                        onClick={onOpenAdvancedOptions}
                        className='text-on-panel-faint hover:text-on-panel-muted mt-2 hidden max-w-full items-center gap-1.5 px-1.5 text-right text-[11px] font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-violet-400/45 focus-visible:outline-none sm:ml-auto sm:flex'
                        aria-label={t('editingForm.currentConfigOpenAdvanced', { summary: configSummaryFullText })}
                        title={t('editingForm.openAdvancedOptions')}>
                        <span className='text-right'>{configSummaryText}</span>
                        {configSummaryNeedsAttention && (
                            <span className='inline-flex items-center gap-1 text-red-600 dark:text-red-300'>
                                <AlertTriangle className='h-3 w-3' aria-hidden='true' />
                                <LocalizedMessage id='editingForm.needsFixes' />
                            </span>
                        )}
                    </button>
                )}
                <button
                    type='button'
                    onClick={onOpenAdvancedOptions}
                    className='text-on-panel-faint hover:text-on-panel-muted mt-1 flex w-full max-w-full items-center justify-end gap-1.5 px-1.5 text-right text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-violet-400/45 focus-visible:outline-none sm:hidden'
                    aria-label={t('editingForm.currentConfigOpenAdvanced', { summary: configSummaryFullText })}
                    title={t('editingForm.openAdvancedOptions')}>
                    <span className='min-w-0 truncate text-right'>{configSummaryText}</span>
                    {configSummaryNeedsAttention && (
                        <span className='inline-flex shrink-0 items-center gap-1 text-red-600 dark:text-red-300'>
                            <AlertTriangle className='h-3 w-3' aria-hidden='true' />
                            <LocalizedMessage id='editingForm.needsFixes' />
                        </span>
                    )}
                </button>
                {configSummaryNeedsAttention && !advancedOptionsOpen && (
                    <p
                        className='mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-100/90'
                        role='alert'>
                        <LocalizedMessage id='editingForm.customParametersAreInvalidOpenAdvancedOptionsAnd' />
                    </p>
                )}
                {promptPolishError && (
                    <p
                        role='alert'
                        className='mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 break-words text-red-700 dark:border-red-400/20 dark:bg-red-500/10 dark:text-red-100/90'>
                        {isConfigurationRequiredMessage(promptPolishError) ? (
                            <ConfigurationRequiredActions
                                onConfigure={onOpenPromptPolishSettings}
                                actionClassName='hover:text-red-900 dark:hover:text-red-100'
                            />
                        ) : (
                            <span>{promptPolishError}</span>
                        )}
                    </p>
                )}
                <PromptOverlayPopovers {...overlayProps} />
            </div>
        </div>
    );
});
