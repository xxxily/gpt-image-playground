'use client';

import { Button } from '@/components/ui/button';
import { isSafeInspirationIframeUrl } from '@/lib/inspiration-sites';
import type { InspirationSite } from '@/types/inspiration-sites';
import { AlertTriangle, ExternalLink, LinkIcon, RefreshCw, X } from 'lucide-react';
import { INSPIRATION_IFRAME_SANDBOX } from './helpers';
import type { TranslateFn } from './types';

type InspirationIframeViewProps = {
    iframeSite: InspirationSite;
    iframeBusy: boolean;
    iframeTimedOut: boolean;
    iframeNoticeDismissed: boolean;
    iframeReloadKey: number;
    onBack: () => void;
    onOpenExternal: (url: string) => Promise<void>;
    onReload: () => void;
    onCopyUrl: (url: string) => Promise<void>;
    onDismissNotice: () => void;
    onIframeLoad: () => void;
    onIframeError: () => void;
    t: TranslateFn;
};

export function InspirationIframeView({
    iframeSite,
    iframeBusy,
    iframeTimedOut,
    iframeNoticeDismissed,
    iframeReloadKey,
    onBack,
    onOpenExternal,
    onReload,
    onCopyUrl,
    onDismissNotice,
    onIframeLoad,
    onIframeError,
    t
}: InspirationIframeViewProps) {
    return (
        <div className='flex h-full min-h-[640px] flex-col'>
            <div className='border-border/60 bg-background/95 flex shrink-0 flex-wrap items-center gap-2 border-b p-2.5 backdrop-blur'>
                <Button type='button' variant='outline' size='sm' className='rounded-xl font-semibold' onClick={onBack}>
                    {t('workspace.inspiration.backToSites')}
                </Button>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    className='border-border/60 gap-1.5 rounded-xl font-semibold'
                    onClick={() => void onOpenExternal(iframeSite.url)}>
                    <ExternalLink className='h-4 w-4' />
                    {t('inspiration.action.openExternal')}
                </Button>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    className='border-border/60 gap-1.5 rounded-xl font-semibold'
                    onClick={onReload}>
                    <RefreshCw className='h-4 w-4' />
                    {t('inspiration.action.reload')}
                </Button>
                <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    className='border-border/60 gap-1.5 rounded-xl font-semibold'
                    onClick={() => void onCopyUrl(iframeSite.url)}>
                    <LinkIcon className='h-4 w-4' />
                    {t('inspiration.action.copyUrl')}
                </Button>
            </div>
            <div className='relative min-h-0 flex-1'>
                {(iframeBusy || iframeTimedOut) && !iframeNoticeDismissed && (
                    <div className='border-border/50 bg-background/95 absolute inset-x-3 top-3 z-10 rounded-xl border p-3.5 text-sm shadow-lg backdrop-blur-md'>
                        <div className='flex items-start gap-2.5'>
                            {iframeBusy ? (
                                <RefreshCw className='text-muted-foreground/60 mt-0.5 h-4 w-4 animate-spin' />
                            ) : (
                                <AlertTriangle className='text-muted-foreground/60 mt-0.5 h-4 w-4' />
                            )}
                            <div className='min-w-0 flex-1'>
                                <p className='font-semibold'>
                                    {iframeTimedOut
                                        ? t('inspiration.iframe.timeoutTitle')
                                        : t('inspiration.iframe.loadingTitle')}
                                </p>
                                <p className='text-muted-foreground/75 mt-1 text-xs leading-relaxed'>
                                    {iframeTimedOut
                                        ? t('inspiration.iframe.timeoutDescription')
                                        : t('inspiration.iframe.loadingDescription')}
                                </p>
                            </div>
                            <Button
                                type='button'
                                variant='ghost'
                                size='icon'
                                className='text-muted-foreground/70 hover:text-foreground -mt-1 h-7 w-7 shrink-0 rounded-lg'
                                onClick={onDismissNotice}
                                aria-label={t('inspiration.iframe.dismiss')}>
                                <X className='h-3.5 w-3.5' />
                            </Button>
                        </div>
                    </div>
                )}
                {isSafeInspirationIframeUrl(iframeSite.url) ? (
                    <iframe
                        key={`${iframeSite.id}-${iframeReloadKey}`}
                        src={iframeSite.url}
                        title={iframeSite.title}
                        className='h-full min-h-[560px] w-full overscroll-contain border-0'
                        sandbox={INSPIRATION_IFRAME_SANDBOX}
                        referrerPolicy='no-referrer'
                        onLoad={onIframeLoad}
                        onError={onIframeError}
                    />
                ) : null}
            </div>
        </div>
    );
}
