'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { HistoryFormatDateTimeFn, HistoryTranslateFn } from '@/components/history/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { useVideoAssetSrc } from '@/hooks/useVideoAssetSrc';
import { cn } from '@/lib/utils';
import type { VideoHistoryMetadata, VideoResultAssetRef } from '@/lib/video-types';
import { CloudUpload, Copy, Film, FolderInput, Play, RotateCw, Send, Trash2 } from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

export function formatVideoDuration(seconds: number | undefined): string | null {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
    return `${Math.round(seconds)}s`;
}

export function getVideoTypeLabel(item: VideoHistoryMetadata, t: HistoryTranslateFn): string {
    return item.type === 'image-to-video'
        ? t('video.history.cardType.imageToVideo')
        : t('video.history.cardType.textToVideo');
}

export function getVideoStatusLabel(status: VideoHistoryMetadata['job']['status'], t: HistoryTranslateFn): string {
    switch (status) {
        case 'queued':
            return t('video.status.queued');
        case 'running':
            return t('video.status.running');
        case 'polling':
            return t('video.status.polling');
        case 'succeeded':
            return t('video.status.succeeded');
        case 'failed':
            return t('video.status.failed');
        case 'cancelled':
            return t('video.status.cancelled');
        case 'expired':
            return t('video.status.expired');
        default:
            return status;
    }
}

export function getVideoSyncLabel(status: VideoHistoryMetadata['syncStatus'], t: HistoryTranslateFn): string {
    switch (status) {
        case 'synced':
            return t('video.history.syncStatus.synced');
        case 'pending_upload':
            return t('video.history.syncStatus.pending_upload');
        case 'partial':
            return t('video.history.syncStatus.partial');
        case 'conflict':
            return t('video.history.syncStatus.conflict');
        case 'local_only':
        default:
            return t('video.history.syncStatus.local_only');
    }
}

export function getVideoPrimaryResult(item: VideoHistoryMetadata): VideoResultAssetRef | undefined {
    return item.resultAssets.find((asset) => asset.kind === 'video') ?? item.resultAssets[0];
}

export function getVideoPosterResult(item: VideoHistoryMetadata): VideoResultAssetRef | undefined {
    return item.resultAssets.find((asset) => asset.kind === 'thumbnail');
}

export function VideoHistoryCard({
    item,
    selectionMode,
    isSelected,
    onSelectItem,
    onSelectHistory,
    onOpenDetails,
    onDeleteItem,
    onCopyPrompt,
    onCopyTaskId,
    onRegenerate,
    onRestore,
    onSyncItem,
    isSyncing,
    workspaceLabel,
    formatDateTime,
    t
}: {
    item: VideoHistoryMetadata;
    selectionMode: boolean;
    isSelected: boolean;
    onSelectItem: (id: string) => void;
    onSelectHistory?: (item: VideoHistoryMetadata) => void;
    onOpenDetails: (item: VideoHistoryMetadata) => void;
    onDeleteItem?: (item: VideoHistoryMetadata) => void;
    onCopyPrompt?: (prompt: string) => void | Promise<void>;
    onCopyTaskId?: (taskId: string) => void | Promise<void>;
    onRegenerate?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onRestore?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onSyncItem?: (item: VideoHistoryMetadata) => void | Promise<void>;
    isSyncing?: boolean;
    workspaceLabel?: string;
    formatDateTime: HistoryFormatDateTimeFn;
    t: HistoryTranslateFn;
}) {
    const primaryResult = getVideoPrimaryResult(item);
    const posterResult = getVideoPosterResult(item);
    const videoSrc = useVideoAssetSrc(primaryResult) ?? item.job.resultRemoteUrl;
    const posterSrc = useVideoAssetSrc(posterResult) ?? item.job.thumbnailRemoteUrl;
    const durationLabel = formatVideoDuration(item.parameters.durationSeconds);
    const metadata = [
        item.providerEndpointName || item.providerKind,
        item.rawModelId,
        durationLabel,
        item.parameters.resolutionTier || item.parameters.size || item.parameters.aspectRatio,
        getVideoStatusLabel(item.job.status, t)
    ].filter(Boolean);

    return (
        <article
            className={cn(
                'app-panel-subtle hover:border-panel-divider flex min-w-0 flex-col overflow-hidden rounded-xl border transition-[border-color,box-shadow] hover:shadow-lg hover:shadow-black/10',
                selectionMode && isSelected ? 'border-blue-500/35 ring-2 ring-blue-500/60' : ''
            )}>
            <div className='bg-muted/35 relative'>
                <button
                    type='button'
                    onClick={() => {
                        if (selectionMode) {
                            onSelectItem(item.id);
                            return;
                        }
                        onSelectHistory?.(item);
                        onOpenDetails(item);
                    }}
                    className='focus:ring-primary relative block aspect-video w-full overflow-hidden focus:ring-2 focus:outline-none'
                    aria-label={t('video.history.viewDetails')}>
                    {posterSrc ? (
                        <Image
                            src={posterSrc}
                            alt=''
                            width={480}
                            height={270}
                            className='h-full w-full object-cover'
                            unoptimized
                        />
                    ) : videoSrc ? (
                        <video
                            src={videoSrc}
                            muted
                            playsInline
                            preload='metadata'
                            className='h-full w-full object-cover'
                        />
                    ) : (
                        <div className='text-muted-foreground flex h-full min-h-28 flex-col items-center justify-center gap-2 text-xs'>
                            <Film className='h-7 w-7 opacity-50' />
                            <span>{t('video.history.pendingRestore')}</span>
                        </div>
                    )}
                </button>
                {selectionMode && (
                    <div className='absolute top-2 left-2 z-20'>
                        <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => onSelectItem(item.id)}
                            className='data-[state=checked]:text-foreground h-5 w-5 rounded-full border-2 border-white/70 shadow-lg data-[state=checked]:border-blue-500 data-[state=checked]:bg-blue-500'
                        />
                    </div>
                )}
                <span className='dark:text-foreground pointer-events-none absolute top-2 right-2 rounded-md bg-neutral-950/80 px-1.5 py-0.5 text-[11px] font-medium text-neutral-50 dark:bg-black/75'>
                    {getVideoTypeLabel(item, t)}
                </span>
                {item.sourceAssets.length > 0 && (
                    <span className='dark:text-foreground pointer-events-none absolute bottom-2 left-2 rounded-md bg-neutral-950/80 px-1.5 py-0.5 text-[11px] font-medium text-neutral-50 dark:bg-black/75'>
                        {t('video.history.metadata.sourceCount', { count: item.sourceAssets.length })}
                    </span>
                )}
                {durationLabel && (
                    <span className='dark:text-foreground pointer-events-none absolute right-2 bottom-2 rounded-md bg-neutral-950/80 px-1.5 py-0.5 text-[11px] font-medium text-neutral-50 dark:bg-black/75'>
                        {durationLabel}
                    </span>
                )}
            </div>
            <div className='flex min-h-0 flex-1 flex-col gap-2 p-3'>
                <div className='min-w-0'>
                    <p className='line-clamp-2 min-h-[2.5rem] text-sm leading-5 font-medium' data-i18n-skip='true'>
                        {item.prompt}
                    </p>
                    {workspaceLabel && (
                        <span
                            className='bg-primary/10 text-primary mt-1 inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium'
                            title={t('creativeWorkspaces.historyWorkspaceLabel', { name: workspaceLabel })}
                            data-i18n-skip='true'>
                            {workspaceLabel}
                        </span>
                    )}
                    <p className='text-muted-foreground mt-1 truncate text-xs'>{metadata.join(' · ')}</p>
                    <p className='text-muted-foreground mt-0.5 text-xs'>
                        {formatDateTime(item.timestamp, { dateStyle: 'medium', timeStyle: 'short' })} ·{' '}
                        {getVideoSyncLabel(item.syncStatus, t)}
                    </p>
                </div>
                <div className='mt-auto flex flex-wrap items-center gap-1'>
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={() => {
                            onSelectHistory?.(item);
                            onOpenDetails(item);
                        }}
                        className='text-muted-foreground hover:text-foreground h-8 rounded-lg px-2 text-xs'>
                        <Play className='mr-1 h-3.5 w-3.5' />
                        {t('video.history.play')}
                    </Button>
                    {onRestore && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            onClick={() => void onRestore(item)}
                            className='text-muted-foreground hover:text-foreground h-8 rounded-lg px-2 text-xs'>
                            <Send className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.restore')}
                        </Button>
                    )}
                    {onRegenerate && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            onClick={() => void onRegenerate(item)}
                            className='text-muted-foreground hover:text-foreground h-8 rounded-lg px-2 text-xs'>
                            <RotateCw className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.rerun')}
                        </Button>
                    )}
                    {onCopyPrompt && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            onClick={() => void onCopyPrompt(item.prompt)}
                            className='text-muted-foreground hover:text-foreground h-8 rounded-lg px-2 text-xs'>
                            <Copy className='mr-1 h-3.5 w-3.5' />
                            {t('video.history.copyPrompt')}
                        </Button>
                    )}
                    {onCopyTaskId && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            onClick={() => void onCopyTaskId(item.id)}
                            className='text-muted-foreground hover:text-foreground h-8 rounded-lg px-2 text-xs'>
                            ID
                        </Button>
                    )}
                    {onSyncItem && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            disabled={isSyncing}
                            onClick={() => void onSyncItem(item)}
                            className='text-muted-foreground hover:text-foreground h-8 rounded-lg px-2 text-xs'>
                            {isSyncing ? (
                                <Spinner size='xs' className='mr-1' />
                            ) : (
                                <CloudUpload className='mr-1 h-3.5 w-3.5' />
                            )}
                            {t('video.history.sync')}
                        </Button>
                    )}
                    {onDeleteItem && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            onClick={() => onDeleteItem(item)}
                            className='ml-auto h-8 rounded-lg px-2 text-xs text-red-500 hover:bg-red-500/10 hover:text-red-600'>
                            <Trash2 className='h-3.5 w-3.5' />
                        </Button>
                    )}
                </div>
            </div>
        </article>
    );
}

type VideoHistorySectionProps = {
    items: VideoHistoryMetadata[];
    selectionEnabled: boolean;
    selectedIds: Set<string>;
    canBatchMove: boolean;
    showWorkspaceBadges: boolean;
    getWorkspaceLabel?: (entry: { workspaceId?: string; workspaceNameSnapshot?: string }) => string | undefined;
    isSyncing?: boolean;
    onSelectItem: (id: string) => void;
    onOpenBatchMove: () => void;
    onDeleteSelected: () => void;
    onCancelSelection: () => void;
    onSelectHistory?: (item: VideoHistoryMetadata) => void;
    onOpenDetails: (item: VideoHistoryMetadata) => void;
    onDeleteItem?: (item: VideoHistoryMetadata) => void;
    onCopyPrompt?: (prompt: string) => void | Promise<void>;
    onCopyTaskId?: (taskId: string) => void | Promise<void>;
    onRegenerate?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onRestore?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onSyncItem?: (item: VideoHistoryMetadata) => void | Promise<void>;
};

export function VideoHistorySection({
    items,
    selectionEnabled,
    selectedIds,
    canBatchMove,
    showWorkspaceBadges,
    getWorkspaceLabel,
    isSyncing,
    onSelectItem,
    onOpenBatchMove,
    onDeleteSelected,
    onCancelSelection,
    onSelectHistory,
    onOpenDetails,
    onDeleteItem,
    onCopyPrompt,
    onCopyTaskId,
    onRegenerate,
    onRestore,
    onSyncItem
}: VideoHistorySectionProps) {
    const { t, formatDateTime } = useAppLanguage();

    return (
        <>
            {selectionEnabled && selectedIds.size > 0 && (
                <div
                    aria-live='polite'
                    className='app-panel-subtle mb-3 flex flex-col gap-2 rounded-xl border px-3 py-2 sm:flex-row sm:items-center sm:justify-between'>
                    <span className='text-foreground text-sm font-medium'>
                        {t('video.history.bulkDelete.description', {
                            count: selectedIds.size
                        })}
                    </span>
                    <div className='flex flex-wrap items-center gap-1.5'>
                        {canBatchMove && (
                            <Button
                                variant='outline'
                                size='sm'
                                onClick={onOpenBatchMove}
                                className='text-foreground h-7 rounded-lg px-3 text-xs'
                                aria-label={t('history.batchMove.buttonAria')}>
                                <FolderInput size={13} className='mr-1' />
                                {t('history.batchMove.button')}
                            </Button>
                        )}
                        <Button
                            size='sm'
                            variant='destructive'
                            onClick={onDeleteSelected}
                            className='h-7 rounded-lg px-3 text-xs'>
                            <Trash2 size={13} className='mr-1' />
                            {t('video.history.delete')}
                        </Button>
                        <Button
                            variant='outline'
                            size='sm'
                            onClick={onCancelSelection}
                            className='text-muted-foreground hidden h-7 rounded-lg px-3 text-xs min-[420px]:inline-flex'>
                            {t('common.cancel')}
                        </Button>
                    </div>
                </div>
            )}
            {items.length === 0 ? (
                <div className='text-on-panel-faint flex h-full min-h-[220px] items-center justify-center'>
                    <p>{t('video.history.empty')}</p>
                </div>
            ) : (
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
                    {items.map((item) => (
                        <VideoHistoryCard
                            key={item.id}
                            item={item}
                            selectionMode={selectionEnabled}
                            isSelected={selectedIds.has(item.id)}
                            onSelectItem={onSelectItem}
                            onSelectHistory={onSelectHistory}
                            onOpenDetails={onOpenDetails}
                            onDeleteItem={onDeleteItem}
                            onCopyPrompt={onCopyPrompt}
                            onCopyTaskId={onCopyTaskId}
                            onRegenerate={onRegenerate}
                            onRestore={onRestore}
                            onSyncItem={onSyncItem}
                            isSyncing={isSyncing}
                            workspaceLabel={showWorkspaceBadges ? getWorkspaceLabel?.(item) : undefined}
                            formatDateTime={formatDateTime}
                            t={t}
                        />
                    ))}
                </div>
            )}
        </>
    );
}
