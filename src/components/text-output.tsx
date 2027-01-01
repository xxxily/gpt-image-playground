'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Spinner } from '@/components/ui/spinner';
import { WorkbenchCard } from '@/components/ui/workbench-card';
import type { ProviderUsage } from '@/lib/provider-types';
import { cn } from '@/lib/utils';
import type { ImageToTextStructuredResult } from '@/lib/vision-text-types';
import { Check, Clipboard, FileText, Plus, Replace, Send } from 'lucide-react';
import * as React from 'react';

type TextOutputProps = {
    text: string;
    structured?: ImageToTextStructuredResult | null;
    isLoading: boolean;
    taskStartedAt?: number;
    sourceLabel?: string;
    createdAt?: number;
    durationMs?: number;
    usage?: ProviderUsage;
    isHistoryReplay?: boolean;
    onSendToGenerator: (prompt: string) => void;
    onReplacePrompt: (prompt: string) => void;
    onAppendPrompt: (prompt: string) => void;
};

function formatMs(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const fraction = Math.floor((ms % 1000) / 10);
    return `${seconds}.${fraction.toString().padStart(2, '0')}s`;
}

function getReusablePrompt(text: string, structured?: ImageToTextStructuredResult | null): string {
    const prompt = structured?.prompt?.trim();
    return prompt || text.trim();
}

export function TextOutput({
    text,
    structured,
    isLoading,
    taskStartedAt,
    sourceLabel,
    createdAt,
    durationMs,
    usage,
    isHistoryReplay,
    onSendToGenerator,
    onReplacePrompt,
    onAppendPrompt
}: TextOutputProps) {
    const { formatDateTime, formatNumber, t } = useAppLanguage();
    const elapsedSessionKey = isLoading ? `${taskStartedAt ?? 'active'}` : '';
    const [elapsedState, setElapsedState] = React.useState<{ key: string; ms: number }>({ key: '', ms: 0 });
    const [copied, setCopied] = React.useState(false);
    const reusablePrompt = getReusablePrompt(text, structured);
    const hasText = text.trim().length > 0;
    const displayDurationMs = isHistoryReplay ? durationMs : undefined;
    const tokenCount = [
        usage?.input_tokens_details?.text_tokens,
        usage?.input_tokens_details?.image_tokens,
        usage?.output_tokens
    ]
        .filter((value): value is number => typeof value === 'number')
        .reduce((sum, value) => sum + value, 0);

    React.useEffect(() => {
        if (!isLoading) return;

        const start = taskStartedAt || Date.now();
        const tick = () => {
            setElapsedState({ key: elapsedSessionKey, ms: Math.max(0, Date.now() - start) });
        };
        const frame = window.requestAnimationFrame(tick);
        const interval = window.setInterval(tick, 250);
        return () => {
            window.cancelAnimationFrame(frame);
            window.clearInterval(interval);
        };
    }, [elapsedSessionKey, isLoading, taskStartedAt]);

    const elapsedMs = isLoading && elapsedState.key === elapsedSessionKey ? elapsedState.ms : 0;

    const copyText = React.useCallback(async () => {
        if (!hasText) return;
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1200);
    }, [hasText, text]);

    return (
        <WorkbenchCard className='min-h-[300px]'>
            <div className='flex min-h-0 flex-1 flex-col overflow-hidden p-4'>
                <div className='mb-3 flex shrink-0 items-center justify-between gap-3'>
                    <div className='flex min-w-0 items-center gap-2'>
                        <FileText
                            className='h-4 w-4 shrink-0 text-violet-600 dark:text-violet-200/80'
                            aria-hidden='true'
                        />
                        <span className='text-foreground/80 truncate text-sm font-medium'>
                            <LocalizedMessage id='workbench.output.imageToTextResult' />
                        </span>
                    </div>
                    <div className='text-muted-foreground flex shrink-0 items-center gap-2 text-xs'>
                        {sourceLabel && (
                            <span className='border-panel-divider rounded-md border px-1.5 py-0.5'>{sourceLabel}</span>
                        )}
                        {createdAt && (
                            <span className='hidden sm:inline'>
                                {formatDateTime(createdAt, {
                                    month: 'numeric',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                })}
                            </span>
                        )}
                        {displayDurationMs !== undefined && (
                            <span className='font-mono tabular-nums'>{formatMs(displayDurationMs)}</span>
                        )}
                        {tokenCount > 0 && (
                            <span className='font-mono tabular-nums'>{formatNumber(tokenCount)} tok</span>
                        )}
                        {isLoading && (
                            <span className='flex items-center gap-2 font-mono tabular-nums'>
                                <Spinner size='sm' aria-hidden='true' />
                                {formatMs(elapsedMs)}
                            </span>
                        )}
                    </div>
                </div>

                <div className='border-border bg-background/70 dark:border-panel-divider dark:bg-panel-ghost min-h-0 flex-1 overflow-auto rounded-xl border p-4'>
                    {hasText ? (
                        <pre className='text-foreground/90 text-sm leading-6 break-words whitespace-pre-wrap'>
                            {text}
                        </pre>
                    ) : isLoading ? (
                        <div className='text-muted-foreground flex h-full min-h-[220px] flex-col items-center justify-center gap-2'>
                            <Spinner size='xl' />
                            <p>
                                <LocalizedMessage id='workbench.output.generatingText' />
                            </p>
                        </div>
                    ) : (
                        <EmptyState
                            icon={<FileText />}
                            description={t('common.imageToTextResultsWillAppearHere')}
                            className='min-h-[220px]'
                        />
                    )}
                </div>

                {structured && (
                    <div className='mt-3 grid shrink-0 gap-2 text-xs sm:grid-cols-2'>
                        {structured.summary && (
                            <div className='border-border bg-background/60 dark:border-panel-divider dark:bg-panel-soft rounded-xl border p-3'>
                                <p className='text-foreground/75 mb-1 font-medium'>
                                    <LocalizedMessage id='workbench.output.summary' />
                                </p>
                                <p className='text-muted-foreground line-clamp-3' data-i18n-skip='true'>
                                    {structured.summary}
                                </p>
                            </div>
                        )}
                        {structured.negativePrompt && (
                            <div className='border-border bg-background/60 dark:border-panel-divider dark:bg-panel-soft rounded-xl border p-3'>
                                <p className='text-foreground/75 mb-1 font-medium'>
                                    <LocalizedMessage id='video.params.negativePrompt.label' />
                                </p>
                                <p className='text-muted-foreground line-clamp-3' data-i18n-skip='true'>
                                    {structured.negativePrompt}
                                </p>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div className='border-border dark:border-panel-divider flex min-h-12 shrink-0 flex-wrap items-center justify-center gap-2 border-t px-3 py-2'>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={copyText}
                    disabled={!hasText}
                    className='text-muted-foreground hover:bg-accent hover:text-foreground dark:border-panel-divider dark:text-on-panel-muted dark:hover:bg-accent dark:hover:text-foreground rounded-xl px-3 disabled:pointer-events-none disabled:opacity-30'>
                    {copied ? <Check className='mr-2 h-4 w-4' /> : <Clipboard className='mr-2 h-4 w-4' />}
                    {copied ? t('share.shortLink.copied') : t('common.copy')}
                </Button>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={() => onReplacePrompt(reusablePrompt)}
                    disabled={!reusablePrompt}
                    className='text-muted-foreground hover:bg-accent hover:text-foreground dark:border-panel-divider dark:text-on-panel-muted dark:hover:bg-accent dark:hover:text-foreground rounded-xl px-3 disabled:pointer-events-none disabled:opacity-30'>
                    <Replace className='mr-2 h-4 w-4' />
                    <LocalizedMessage id='workbench.output.replace' />
                </Button>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    onClick={() => onAppendPrompt(reusablePrompt)}
                    disabled={!reusablePrompt}
                    className='text-muted-foreground hover:bg-accent hover:text-foreground dark:border-panel-divider dark:text-on-panel-muted dark:hover:bg-accent dark:hover:text-foreground rounded-xl px-3 disabled:pointer-events-none disabled:opacity-30'>
                    <Plus className='mr-2 h-4 w-4' />
                    <LocalizedMessage id='workbench.output.append' />
                </Button>
                <Button
                    type='button'
                    size='sm'
                    onClick={() => onSendToGenerator(reusablePrompt)}
                    disabled={!reusablePrompt}
                    className={cn(
                        'rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-3 text-violet-50 shadow-violet-600/20 hover:brightness-110 disabled:pointer-events-none disabled:opacity-30'
                    )}>
                    <Send className='mr-2 h-4 w-4' />
                    <LocalizedMessage id='common.sendToGenerator' />
                </Button>
            </div>
        </WorkbenchCard>
    );
}
