'use client';

import type { HistoryFormatDateTimeFn, HistoryTranslateFn } from '@/components/history/types';
import {
    formatVideoDuration,
    getVideoPosterResult,
    getVideoPrimaryResult,
    getVideoStatusLabel,
    getVideoTypeLabel
} from '@/components/history/video-history-section';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { useVideoAssetSrc } from '@/hooks/useVideoAssetSrc';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import { Copy, Download, Film, RotateCw, Send } from 'lucide-react';
import * as React from 'react';

export function VideoHistoryDetailsDialog({
    item,
    open,
    onOpenChange,
    onCopyPrompt,
    onCopyTaskId,
    onRegenerate,
    onRestore,
    formatDateTime,
    t
}: {
    item: VideoHistoryMetadata | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCopyPrompt?: (prompt: string) => void | Promise<void>;
    onCopyTaskId?: (taskId: string) => void | Promise<void>;
    onRegenerate?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onRestore?: (item: VideoHistoryMetadata) => void | Promise<void>;
    formatDateTime: HistoryFormatDateTimeFn;
    t: HistoryTranslateFn;
}) {
    const primaryResult = item ? getVideoPrimaryResult(item) : undefined;
    const posterResult = item ? getVideoPosterResult(item) : undefined;
    const videoAssetSrc = useVideoAssetSrc(primaryResult);
    const posterAssetSrc = useVideoAssetSrc(posterResult);
    if (!item) return null;
    const videoSrc = videoAssetSrc ?? item.job.resultRemoteUrl;
    const posterSrc = posterAssetSrc ?? item.job.thumbnailRemoteUrl;
    const downloadName = `${item.id}.mp4`;
    const details = [
        [t('video.history.detail.type'), getVideoTypeLabel(item, t)],
        [t('video.history.detail.provider'), item.providerEndpointName || item.providerKind],
        [t('video.history.detail.protocol'), item.providerProtocol],
        [t('video.history.detail.model'), item.rawModelId],
        [t('video.history.detail.status'), getVideoStatusLabel(item.job.status, t)],
        [
            t('video.history.detail.duration'),
            formatVideoDuration(item.parameters.durationSeconds) ?? t('video.form.modelDefault')
        ],
        [t('video.history.detail.aspectRatio'), item.parameters.aspectRatio ?? t('video.form.modelDefault')],
        [
            t('video.history.detail.resolution'),
            item.parameters.resolutionTier ?? item.parameters.size ?? t('video.form.modelDefault')
        ],
        [
            t('video.history.detail.createdAt'),
            formatDateTime(item.timestamp, { dateStyle: 'medium', timeStyle: 'short' })
        ],
        [t('video.history.detail.taskId'), item.id]
    ];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='border-border bg-background text-foreground fixed top-0 left-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none border-0 p-0 shadow-none sm:top-[50%] sm:left-[50%] sm:h-[92vh] sm:max-h-[92vh] sm:w-[calc(100vw-1.5rem)] sm:max-w-5xl sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-lg sm:border sm:shadow-lg [&>button:last-child]:top-[max(0.375rem,env(safe-area-inset-top))] [&>button:last-child]:z-20 sm:[&>button:last-child]:top-3 sm:[&>button:last-child]:right-3'>
                <DialogHeader className='border-border min-h-14 shrink-0 justify-center border-b px-4 py-2 pr-16 text-left sm:px-5'>
                    <DialogTitle className='text-base leading-tight sm:text-lg'>
                        {t('video.history.detailsTitle')}
                    </DialogTitle>
                    <DialogDescription className='sr-only'>{t('video.history.detailsDescription')}</DialogDescription>
                </DialogHeader>
                <div className='grid min-h-0 flex-1 grid-rows-[minmax(220px,36dvh)_minmax(0,1fr)] overflow-hidden lg:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.8fr)] lg:grid-rows-none'>
                    <div className='bg-muted/20 flex min-h-0 items-center justify-center border-b p-3 lg:border-r lg:border-b-0'>
                        {videoSrc ? (
                            <video
                                src={videoSrc}
                                poster={posterSrc}
                                controls
                                playsInline
                                preload='metadata'
                                className='max-h-full w-full rounded-lg bg-black'
                            />
                        ) : (
                            <div className='text-muted-foreground flex min-h-[240px] flex-col items-center justify-center gap-2 text-sm'>
                                <Film className='h-10 w-10 opacity-45' />
                                <span>{t('video.history.filePendingRestore')}</span>
                            </div>
                        )}
                    </div>
                    <div className='min-h-0 overflow-y-auto p-4'>
                        <div className='grid gap-2 text-sm sm:grid-cols-2'>
                            {details.map(([label, value]) => (
                                <div key={label} className='min-w-0'>
                                    <p className='text-muted-foreground text-xs'>{label}</p>
                                    <p className='truncate font-medium' data-i18n-skip='true'>
                                        {value}
                                    </p>
                                </div>
                            ))}
                        </div>
                        <div className='border-border bg-muted/35 mt-4 rounded-lg border p-3'>
                            <p className='text-foreground/75 mb-1 text-xs font-medium'>
                                {t('video.history.copyPrompt')}
                            </p>
                            <p
                                className='text-muted-foreground text-sm leading-5 whitespace-pre-wrap'
                                data-i18n-skip='true'>
                                {item.prompt}
                            </p>
                        </div>
                        {item.sourceAssets.length > 0 && (
                            <div className='mt-4'>
                                <p className='text-muted-foreground mb-2 text-xs font-medium'>
                                    {t('video.history.sourceAssets')}
                                </p>
                                <div className='grid gap-2 text-xs'>
                                    {item.sourceAssets.map((source, index) => (
                                        <div
                                            key={`${source.filename}-${index}`}
                                            className='border-border bg-background/60 flex items-center justify-between gap-2 rounded-lg border p-2'>
                                            <span className='truncate font-mono' data-i18n-skip='true'>
                                                {source.filename}
                                            </span>
                                            <span className='text-muted-foreground shrink-0'>{source.role}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
                <DialogFooter className='border-border flex shrink-0 flex-wrap gap-2 border-t p-3 sm:justify-end'>
                    {onCopyPrompt && (
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            onClick={() => void onCopyPrompt(item.prompt)}>
                            <Copy className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.copyPrompt')}
                        </Button>
                    )}
                    {onCopyTaskId && (
                        <Button type='button' variant='outline' size='sm' onClick={() => void onCopyTaskId(item.id)}>
                            {t('video.output.copyTaskId')}
                        </Button>
                    )}
                    {videoSrc && (
                        <a
                            href={videoSrc}
                            download={downloadName}
                            className='border-input bg-background hover:bg-accent hover:text-accent-foreground inline-flex h-9 items-center justify-center rounded-md border px-3 text-sm font-medium shadow-xs transition-colors'>
                            <Download className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.download')}
                        </a>
                    )}
                    {onRestore && (
                        <Button type='button' variant='outline' size='sm' onClick={() => void onRestore(item)}>
                            <Send className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.restore')}
                        </Button>
                    )}
                    {onRegenerate && (
                        <Button type='button' size='sm' onClick={() => void onRegenerate(item)}>
                            <RotateCw className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.regenerate')}
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
