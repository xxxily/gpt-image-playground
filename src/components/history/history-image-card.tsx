'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import {
    HistoryItemCostDialog,
    HistoryItemDeleteDialog,
    HistoryItemPromptDialog
} from '@/components/history/history-image-card-dialogs';
import {
    formatHistoryDuration,
    getDesktopDisplayImagePath,
    isBrowserAddressableImagePath
} from '@/components/history/types';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { useImageSrc } from '@/hooks/useImageSrc';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import { isExampleHistoryImage, isExampleHistoryItem, type ExampleHistoryMetadata } from '@/lib/example-history';
import type { AppLanguage } from '@/lib/i18n/language';
import { translateMessage } from '@/lib/i18n/translator';
import { DEFAULT_IMAGE_MODEL } from '@/lib/model-registry';
import { cn } from '@/lib/utils';
import type { HistoryImage, HistoryMetadata, ImageStorageMode } from '@/types/history';
import { Cloud, CloudUpload, Download, FileImage, Layers, Pencil, Sparkles as SparklesIcon, Trash2 } from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

const HISTORY_THUMBNAIL_EAGER_COUNT = 10;

const formatHistoryFileSize = (bytes: number): string => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
};

const formatHistoryDateLabel = (timestamp: number, language: AppLanguage): string => {
    const date = new Date(timestamp);
    const now = Date.now();
    const diffMs = now - timestamp;
    const diffMin = Math.floor(diffMs / 60000);
    const relativeFormatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
    const shortDateFormatter = new Intl.DateTimeFormat(language, {
        month: 'numeric',
        day: 'numeric'
    });

    if (diffMin < 1) return translateMessage(language, 'common.justNow');
    if (diffMin < 60) return relativeFormatter.format(-diffMin, 'minute');

    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return relativeFormatter.format(-diffHr, 'hour');

    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return relativeFormatter.format(-diffDay, 'day');

    return shortDateFormatter.format(date);
};

function resolveDirectThumbnailUrl(image: HistoryImage): string | undefined {
    if (isExampleHistoryImage(image)) return image.thumbnailPath;
    if (image.path && !image.path.startsWith('/api/image/')) {
        if (isTauriDesktop() && !isBrowserAddressableImagePath(image.path)) return undefined;
        return getDesktopDisplayImagePath(image.path);
    }
    return undefined;
}

export type HistoryImageCardProps = {
    item: HistoryMetadata | ExampleHistoryMetadata;
    itemIndex: number;
    selectionEnabled: boolean;
    isSelected: boolean;
    isSyncing?: boolean;
    showImageSyncBadge: boolean;
    itemIsSynced: boolean;
    workspaceLabel?: string;

    openPromptDialogTimestamp: number | null;
    setOpenPromptDialogTimestamp: React.Dispatch<React.SetStateAction<number | null>>;
    openCostDialogTimestamp: number | null;
    setOpenCostDialogTimestamp: React.Dispatch<React.SetStateAction<number | null>>;
    copiedTimestamp: number | null;

    onSelectItem: (id: number) => void;
    onSelectImage: (item: HistoryMetadata) => void;
    onOpenPreview: (image: HistoryImage, storageMode: ImageStorageMode) => void;
    onCopyPrompt: (text: string | null | undefined, timestamp: number) => void | Promise<void>;
    onDownloadItem: (item: HistoryMetadata, event: React.MouseEvent) => void | Promise<void>;
    onSyncHistoryItem?: (item: HistoryMetadata) => void | Promise<void>;

    onDeleteItemRequest: (item: HistoryMetadata) => void;
    itemPendingDeleteConfirmation: HistoryMetadata | null;
    onConfirmDeletion: () => void;
    onCancelDeletion: () => void;
    deletePreferenceDialogValue: boolean;
    onDeletePreferenceDialogChange: (isChecked: boolean) => void;
    showRemoteDeleteOption?: boolean;
    deleteRemoteDialogValue?: boolean;
    onDeleteRemoteDialogChange?: (isChecked: boolean) => void;
    onDeleteExampleItem?: (item: ExampleHistoryMetadata) => void;
};

function HistoryImageCardImpl({
    item,
    itemIndex,
    selectionEnabled,
    isSelected,
    isSyncing,
    showImageSyncBadge,
    itemIsSynced,
    workspaceLabel,
    openPromptDialogTimestamp,
    setOpenPromptDialogTimestamp,
    openCostDialogTimestamp,
    setOpenCostDialogTimestamp,
    copiedTimestamp,
    onSelectItem,
    onSelectImage,
    onOpenPreview,
    onCopyPrompt,
    onDownloadItem,
    onSyncHistoryItem,
    onDeleteItemRequest,
    itemPendingDeleteConfirmation,
    onConfirmDeletion,
    onCancelDeletion,
    deletePreferenceDialogValue,
    onDeletePreferenceDialogChange,
    showRemoteDeleteOption,
    deleteRemoteDialogValue,
    onDeleteRemoteDialogChange,
    onDeleteExampleItem
}: HistoryImageCardProps) {
    const { language, formatDateTime, t } = useAppLanguage();
    const cardRef = React.useRef<HTMLDivElement | null>(null);
    const shouldEagerLoadThumbnail = itemIndex < HISTORY_THUMBNAIL_EAGER_COUNT;
    const [isVisible, setIsVisible] = React.useState(
        () => shouldEagerLoadThumbnail || typeof IntersectionObserver === 'undefined'
    );

    React.useEffect(() => {
        if (isVisible) return;
        const node = cardRef.current;
        if (!node || typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setIsVisible(true);
                    observer.disconnect();
                }
            },
            { rootMargin: '400px 0px' }
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [isVisible]);

    const firstImage = item.images?.[0];
    const imageCount = item.images?.length ?? 0;
    const isMultiImage = imageCount > 1;
    const totalImageSize = item.images.reduce(
        (total, image) => total + (typeof image.size === 'number' ? image.size : 0),
        0
    );
    const hasImageSize = item.images.some((image) => typeof image.size === 'number');
    const imageSizeLabel = hasImageSize ? formatHistoryFileSize(totalImageSize) : null;
    const requestSizeLabel = typeof item.size === 'string' && item.size.trim() ? item.size.trim() : null;
    const shouldShowBackground = Boolean(item.background && item.background !== 'auto');
    const shouldShowModeration = Boolean(item.moderation && item.moderation !== 'auto');
    const itemKey = item.timestamp;
    const originalStorageMode = item.storageModeUsed || (isTauriDesktop() ? 'fs' : 'indexeddb');
    const outputFormat = item.output_format || 'png';
    const isExampleItem = isExampleHistoryItem(item);

    const directUrl = firstImage ? resolveDirectThumbnailUrl(firstImage) : undefined;
    const idbFilename = !directUrl && firstImage ? firstImage.filename : null;
    const idbUrl = useImageSrc(idbFilename, { enabled: isVisible });
    const thumbnailUrl = directUrl ?? idbUrl;

    const [thumbnailLoadState, setThumbnailLoadState] = React.useState<{
        url: string;
        status: 'ready' | 'error';
    } | null>(null);
    const thumbnailStatus: 'pending' | 'ready' | 'error' =
        thumbnailUrl && thumbnailLoadState?.url === thumbnailUrl ? thumbnailLoadState.status : 'pending';

    const thumbnailImageReady = thumbnailUrl != null && thumbnailStatus === 'ready';
    const thumbnailLoadFailed = thumbnailStatus === 'error';
    const thumbnailChromeClass = thumbnailImageReady ? 'opacity-100' : 'pointer-events-none opacity-0';

    return (
        <div
            ref={cardRef}
            data-history-card-id={itemKey}
            className={cn(
                'border-panel-divider hover:border-panel-divider flex flex-col overflow-hidden rounded-xl border backdrop-blur-sm transition-[border-color,box-shadow] duration-200 hover:shadow-lg hover:shadow-black/10',
                selectionEnabled && isSelected ? 'border-blue-500/30 ring-2 ring-blue-500/60' : ''
            )}>
            {/* -- Thumbnail area -- */}
            <div className='relative'>
                <button
                    onClick={() => {
                        if (selectionEnabled) {
                            onSelectItem(itemKey);
                            return;
                        }
                        if (firstImage) {
                            onOpenPreview(firstImage, originalStorageMode);
                        }
                        if (isExampleItem) return;
                        React.startTransition(() => {
                            onSelectImage(item);
                        });
                    }}
                    data-history-card-open
                    className='focus:ring-primary group/history-thumbnail bg-muted/30 relative block aspect-square w-full cursor-pointer overflow-hidden rounded-none border-0 transition-transform duration-150 focus:ring-2 focus:ring-offset-2 focus:outline-none'
                    aria-label={t('history.viewHistoryImageAria', {
                        time: formatDateTime(item.timestamp, { dateStyle: 'medium', timeStyle: 'short' })
                    })}>
                    {!thumbnailImageReady && (
                        <div
                            aria-hidden='true'
                            className='from-muted/80 via-muted/40 to-background/50 absolute inset-0 overflow-hidden bg-gradient-to-br'>
                            <div className='bg-panel-ghost absolute inset-0 animate-pulse' />
                            <div className='absolute inset-0 flex items-center justify-center'>
                                <FileImage className='text-muted-foreground/30 h-7 w-7' />
                            </div>
                        </div>
                    )}
                    {thumbnailUrl && !thumbnailLoadFailed ? (
                        <Image
                            src={thumbnailUrl}
                            alt={t('history.batchPreviewAlt', {
                                time: formatDateTime(item.timestamp, { dateStyle: 'medium', timeStyle: 'short' })
                            })}
                            width={150}
                            height={150}
                            className={cn(
                                'h-full w-full object-cover transition-[opacity,transform] duration-300 ease-out group-hover/history-thumbnail:scale-[1.02]',
                                thumbnailImageReady ? 'opacity-100' : 'opacity-0'
                            )}
                            loading={shouldEagerLoadThumbnail ? 'eager' : 'lazy'}
                            decoding='async'
                            fetchPriority={shouldEagerLoadThumbnail ? 'high' : 'low'}
                            onLoad={() => setThumbnailLoadState({ url: thumbnailUrl, status: 'ready' })}
                            onError={() => setThumbnailLoadState({ url: thumbnailUrl, status: 'error' })}
                            unoptimized
                        />
                    ) : (
                        <div className='bg-muted text-muted-foreground flex h-full w-full items-center justify-center'>
                            <FileImage size={24} />
                        </div>
                    )}
                </button>

                {selectionEnabled && (
                    <div className='absolute top-2 left-2 z-20'>
                        <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => onSelectItem(itemKey)}
                            onClick={(e) => e.stopPropagation()}
                            className='h-5 w-5 rounded-full border-2 border-white/70 shadow-lg data-[state=checked]:border-blue-500 data-[state=checked]:bg-blue-500 data-[state=checked]:text-white'
                        />
                    </div>
                )}

                {/* Mode badge — top-left */}
                <div
                    className={cn(
                        'pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-white shadow-sm transition-opacity duration-200',
                        thumbnailChromeClass,
                        item.mode === 'edit' ? 'bg-orange-500 text-white' : 'dark:bg-primary/80 bg-violet-600 text-white'
                    )}>
                    {item.mode === 'edit' ? (
                        <Pencil size={11} className='shrink-0' />
                    ) : (
                        <SparklesIcon size={11} className='shrink-0' />
                    )}
                    {item.mode === 'edit' ? t('common.edit') : t('common.generate')}
                </div>

                {isExampleItem && (
                    <div
                        className={cn(
                            'border-border/60 bg-background/85 text-foreground pointer-events-none absolute top-2 right-2 z-10 flex max-w-[calc(100%-4.75rem)] items-center gap-1 truncate rounded-md border px-1.5 py-0.5 text-[11px] font-medium shadow-sm backdrop-blur-sm transition-opacity duration-200',
                            thumbnailChromeClass
                        )}>
                        <span className='truncate'>
                            <LocalizedMessage id='history.example' /> {item.featureLabel}
                        </span>
                    </div>
                )}

                {/* Multi-image count — bottom-left */}
                {isMultiImage && (
                    <div
                        className={cn(
                            'pointer-events-none absolute bottom-2 left-2 z-10 flex items-center gap-1 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-white shadow-sm transition-opacity duration-200',
                            thumbnailChromeClass
                        )}>
                        <Layers size={12} className='shrink-0' />
                        {imageCount}
                    </div>
                )}

                {showImageSyncBadge &&
                    (itemIsSynced ? (
                        <div
                            className={cn(
                                'absolute right-2 bottom-2 z-20 flex h-8 w-8 items-center justify-center text-emerald-400 drop-shadow-[0_1px_2px_rgb(0_0_0_/_0.7)] transition-opacity duration-200',
                                thumbnailChromeClass
                            )}
                            title={t('history.syncedToCloudStorage')}
                            aria-label={t('history.syncedToCloudStorage')}>
                            <Cloud size={18} />
                        </div>
                    ) : (
                        <button
                            type='button'
                            onClick={(e) => {
                                e.stopPropagation();
                                if (isSyncing || !thumbnailImageReady) return;
                                void onSyncHistoryItem?.(item);
                            }}
                            aria-disabled={isSyncing || !thumbnailImageReady}
                            className={cn(
                                'dark:text-on-panel-muted absolute right-2 bottom-2 z-20 flex h-8 w-8 items-center justify-center text-slate-950/75 drop-shadow-[0_1px_2px_rgb(255_255_255_/_0.75)] transition-[opacity,color,filter] duration-200 hover:text-sky-600 hover:drop-shadow-[0_1px_3px_rgb(255_255_255_/_0.95)] aria-disabled:cursor-not-allowed dark:drop-shadow-[0_1px_2px_rgb(0_0_0_/_0.75)] dark:hover:text-sky-300 dark:hover:drop-shadow-[0_1px_3px_rgb(0_0_0_/_0.9)]',
                                thumbnailChromeClass
                            )}
                            title={t('history.notSyncedClickToUploadToCloudStorage')}
                            aria-label={t('history.syncThisHistoryImageToCloudStorage')}>
                            {isSyncing ? <Spinner size='md' /> : <CloudUpload size={18} />}
                        </button>
                    ))}

                {/* Cost pill — top-right */}
                <HistoryItemCostDialog
                    item={item}
                    itemKey={itemKey}
                    open={openCostDialogTimestamp === itemKey}
                    onOpenChange={setOpenCostDialogTimestamp}
                    thumbnailImageReady={thumbnailImageReady}
                    thumbnailChromeClass={thumbnailChromeClass}
                />
            </div>

            {/* -- Metadata & actions -- */}
            <div className='flex flex-col gap-2 p-2'>
                {/* Row 1: Timestamp + Duration */}
                <div className='flex items-center justify-between'>
                    <time
                        title={
                            isExampleItem
                                ? t('history.builtInExample')
                                : t('history.generatedAtTime', {
                                      time: formatDateTime(item.timestamp, { dateStyle: 'medium', timeStyle: 'short' })
                                  })
                        }
                        className='text-muted-foreground truncate text-[11px]'>
                        {isExampleItem ? t('history.builtInExample') : formatHistoryDateLabel(item.timestamp, language)}
                    </time>
                    <span className='text-muted-foreground shrink-0 text-[11px] tabular-nums'>
                        {formatHistoryDuration(item.durationMs)}
                    </span>
                </div>

                {/* Row 2: Model + parameters */}
                <div className='flex flex-wrap items-center gap-1'>
                    <span className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium'>
                        {item.model || DEFAULT_IMAGE_MODEL}
                    </span>
                    {workspaceLabel && (
                        <span
                            className='bg-primary/10 text-primary inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium'
                            title={t('creativeWorkspaces.historyWorkspaceLabel', { name: workspaceLabel })}
                            data-i18n-skip='true'>
                            {workspaceLabel}
                        </span>
                    )}
                    {'batchInputImageFilename' in item && item.batchInputImageFilename && (
                        <span
                            className='bg-muted/60 text-muted-foreground inline-flex max-w-full items-center truncate rounded-md px-1.5 py-0.5 text-[11px]'
                            title={item.batchInputImageRelativePath || item.batchInputImageFilename}
                            data-i18n-skip='true'>
                            {item.batchInputImageRelativePath || item.batchInputImageFilename}
                        </span>
                    )}
                    {item.quality && (
                        <span className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px]'>
                            {item.quality}
                        </span>
                    )}
                    {requestSizeLabel && (
                        <span
                            className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] tabular-nums'
                            title={t('tasks.details.size')}
                            data-i18n-skip='true'>
                            {requestSizeLabel}
                        </span>
                    )}
                    {item.output_format && (
                        <span className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] uppercase tabular-nums'>
                            {outputFormat}
                        </span>
                    )}
                    {shouldShowBackground && (
                        <span className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px]'>
                            <LocalizedMessage id='common.background' /> {item.background}
                        </span>
                    )}
                    {shouldShowModeration && (
                        <span className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px]'>
                            <LocalizedMessage id='history.item.moderationLabel' /> {item.moderation}
                        </span>
                    )}
                    {imageSizeLabel && (
                        <span
                            className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] tabular-nums'
                            title={isMultiImage ? t('history.totalImageSize') : t('zoomViewer.info.fileSize')}>
                            {imageSizeLabel}
                        </span>
                    )}
                    {originalStorageMode === 'indexeddb' && (
                        <span className='bg-muted/60 text-muted-foreground inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px]'>
                            <LocalizedMessage id='history.indexeddb' />
                        </span>
                    )}
                </div>

                {/* Row 3: Actions */}
                <div className='flex items-center gap-1 pt-0.5'>
                    <Button
                        variant='ghost'
                        size='sm'
                        className='text-muted-foreground hover:text-foreground h-7 w-7 p-0 sm:h-6 sm:w-auto sm:px-1.5 sm:text-[11px]'
                        onClick={(e) => onDownloadItem(item, e)}
                        aria-label={t('history.downloadThisImage')}>
                        <Download size={13} className='shrink-0 opacity-60 sm:mr-1' />
                        <span className='sr-only sm:not-sr-only sm:inline'>
                            <LocalizedMessage id='assets.action.download' />
                        </span>
                    </Button>
                    <HistoryItemPromptDialog
                        prompt={item.prompt}
                        itemKey={itemKey}
                        open={openPromptDialogTimestamp === itemKey}
                        onOpenChange={setOpenPromptDialogTimestamp}
                        copiedTimestamp={copiedTimestamp}
                        onCopyPrompt={onCopyPrompt}
                    />
                    {isExampleItem ? (
                        <Button
                            variant='ghost'
                            size='sm'
                            className='text-muted-foreground/50 hover:text-destructive ml-auto h-6 w-6 p-0'
                            onClick={(e) => {
                                e.stopPropagation();
                                onDeleteExampleItem?.(item);
                            }}
                            aria-label={t('history.deleteThisExample')}>
                            <Trash2 size={13} />
                        </Button>
                    ) : (
                        <HistoryItemDeleteDialog
                            item={item}
                            open={itemPendingDeleteConfirmation?.timestamp === item.timestamp}
                            onRequestDelete={onDeleteItemRequest}
                            onConfirmDeletion={onConfirmDeletion}
                            onCancelDeletion={onCancelDeletion}
                            deletePreferenceDialogValue={deletePreferenceDialogValue}
                            onDeletePreferenceDialogChange={onDeletePreferenceDialogChange}
                            showRemoteDeleteOption={showRemoteDeleteOption}
                            deleteRemoteDialogValue={deleteRemoteDialogValue}
                            onDeleteRemoteDialogChange={onDeleteRemoteDialogChange}
                        />
                    )}
                </div>
            </div>
        </div>
    );
}

export const HistoryImageCard = React.memo(HistoryImageCardImpl);
