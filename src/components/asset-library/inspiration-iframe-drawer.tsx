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
import { isSafeInspirationIframeUrl } from '@/lib/inspiration-sites';
import type { InspirationSite } from '@/types/inspiration-sites';
import { AlertTriangle, ExternalLink, LinkIcon, RefreshCw, X } from 'lucide-react';
import type { TranslateFn } from './types';

export const INSPIRATION_IFRAME_SANDBOX = 'allow-forms allow-popups allow-same-origin allow-scripts';

type InspirationIframeDrawerProps = {
    iframeSite: InspirationSite | null;
    iframeBusy: boolean;
    iframeTimedOut: boolean;
    iframeNoticeDismissed: boolean;
    iframeReloadKey: number;
    onClose: () => void;
    onOpenExternal: () => Promise<void>;
    onReload: () => void;
    onCopyUrl: () => Promise<void>;
    onDismissNotice: () => void;
    onIframeLoad: () => void;
    onIframeError: () => void;
    t: TranslateFn;
};

export function InspirationIframeDrawer({
    iframeSite,
    iframeBusy,
    iframeTimedOut,
    iframeNoticeDismissed,
    iframeReloadKey,
    onClose,
    onOpenExternal,
    onReload,
    onCopyUrl,
    onDismissNotice,
    onIframeLoad,
    onIframeError,
    t
}: InspirationIframeDrawerProps) {
    return (
        <Drawer
            open={Boolean(iframeSite)}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose();
            }}
            side='right'
            preferredWidth='min(860px,70vw)'>
            <DrawerContent>
                <DrawerHeader>
                    <DrawerTitle data-i18n-skip='true'>
                        {iframeSite?.title ?? t('inspiration.browser.title')}
                    </DrawerTitle>
                    <DrawerDescription data-i18n-skip='true'>{iframeSite?.url ?? ''}</DrawerDescription>
                    {iframeSite && (
                        <div className='mt-3 flex flex-wrap gap-2'>
                            <Button
                                type='button'
                                size='sm'
                                variant='outline'
                                onClick={() => void onOpenExternal()}>
                                <ExternalLink className='h-4 w-4' />
                                {t('inspiration.action.openExternal')}
                            </Button>
                            <Button type='button' size='sm' variant='outline' onClick={onReload}>
                                <RefreshCw className='h-4 w-4' />
                                {t('inspiration.action.reload')}
                            </Button>
                            <Button type='button' size='sm' variant='outline' onClick={() => void onCopyUrl()}>
                                <LinkIcon className='h-4 w-4' />
                                {t('inspiration.action.copyUrl')}
                            </Button>
                        </div>
                    )}
                </DrawerHeader>
                <DrawerBody className='p-0'>
                    {iframeSite && (
                        <div className='relative h-full min-h-[calc(100dvh-11rem)]'>
                            {(iframeBusy || iframeTimedOut) && !iframeNoticeDismissed && (
                                <div className='border-border bg-background/95 absolute inset-x-4 top-4 z-10 rounded-lg border p-3 text-sm shadow-lg'>
                                    <div className='flex items-start gap-2'>
                                        {iframeBusy ? (
                                            <RefreshCw className='text-muted-foreground mt-0.5 h-4 w-4 animate-spin' />
                                        ) : (
                                            <AlertTriangle className='text-muted-foreground mt-0.5 h-4 w-4' />
                                        )}
                                        <div className='min-w-0 flex-1'>
                                            <p className='font-medium'>
                                                {iframeTimedOut
                                                    ? t('inspiration.iframe.timeoutTitle')
                                                    : t('inspiration.iframe.loadingTitle')}
                                            </p>
                                            <p className='text-muted-foreground mt-1 text-xs'>
                                                {iframeTimedOut
                                                    ? t('inspiration.iframe.timeoutDescription')
                                                    : t('inspiration.iframe.loadingDescription')}
                                            </p>
                                        </div>
                                        <Button
                                            type='button'
                                            variant='ghost'
                                            size='icon'
                                            className='text-muted-foreground hover:text-foreground -mt-1 h-7 w-7 shrink-0 rounded-lg'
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
                                    className='h-full min-h-[calc(100dvh-11rem)] w-full border-0'
                                    sandbox={INSPIRATION_IFRAME_SANDBOX}
                                    referrerPolicy='no-referrer'
                                    onLoad={onIframeLoad}
                                    onError={onIframeError}
                                />
                            ) : null}
                        </div>
                    )}
                </DrawerBody>
            </DrawerContent>
        </Drawer>
    );
}
