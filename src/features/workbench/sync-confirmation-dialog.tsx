'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import type { ImageSyncPreview } from '@/lib/sync';
import {
    formatFullHistorySyncScopeLabel,
    formatImageSyncScopeLabel,
    formatVisionTextSyncScopeLabel
} from '@/features/workbench/utils/sync-scopes';

export type ImageSyncActionOptions = {
    force?: boolean;
    since?: number;
    manifestKey?: string;
    historyType?: 'image' | 'vision-text';
    filenames?: string[];
    scopeLabel?: string;
};

export type PendingImageSyncConfirmation = {
    operation: 'upload' | 'restore';
    target: 'images' | 'vision-text' | 'all';
    options: ImageSyncActionOptions;
    title: string;
    description: string;
    confirmLabel: string;
    preview: ImageSyncPreview;
};

type SyncConfirmationDialogProps = {
    pending: PendingImageSyncConfirmation | null;
    onPendingChange: (pending: PendingImageSyncConfirmation | null) => void;
    onConfirm: () => void;
};

export function SyncConfirmationDialog({ pending, onPendingChange, onConfirm }: SyncConfirmationDialogProps) {
    const { language, t } = useAppLanguage();
    return (
        <Dialog
            open={!!pending}
            onOpenChange={(open) => {
                if (!open) onPendingChange(null);
            }}>
            <DialogContent className='border-border bg-background text-foreground sm:max-w-md'>
                {pending && (
                    <>
                        <DialogHeader>
                            <DialogTitle>{pending.title}</DialogTitle>
                            <DialogDescription className='pt-2'>{pending.description}</DialogDescription>
                        </DialogHeader>
                        <div className='border-border bg-muted/40 space-y-3 rounded-lg border p-3 text-sm'>
                            <div className='flex items-center justify-between gap-3'>
                                <span className='text-muted-foreground'>{t('sync.dialog.scope')}</span>
                                <span className='text-foreground font-medium'>
                                    {pending.target === 'all'
                                        ? formatFullHistorySyncScopeLabel(pending.preview.since, t)
                                        : pending.target === 'vision-text'
                                          ? formatVisionTextSyncScopeLabel(pending.preview.since, t)
                                          : formatImageSyncScopeLabel(pending.preview.since, t)}
                                </span>
                            </div>
                            <div className='flex items-center justify-between gap-3'>
                                <span className='text-muted-foreground'>
                                    {pending.target === 'all'
                                        ? t('sync.dialog.candidateAll')
                                        : pending.target === 'vision-text'
                                          ? t('sync.dialog.candidateVisionText')
                                          : t('sync.dialog.candidateImages')}
                                </span>
                                <span className='text-foreground font-medium tabular-nums'>
                                    {t('sync.dialog.imageCount', {
                                        count: pending.preview.totalImages.toLocaleString()
                                    })}
                                </span>
                            </div>
                            <div className='flex items-center justify-between gap-3'>
                                <span className='text-muted-foreground'>
                                    {pending.operation === 'upload'
                                        ? t('sync.dialog.needUpload')
                                        : t('sync.dialog.needDownload')}
                                </span>
                                <span className='text-foreground font-medium tabular-nums'>
                                    {t('sync.dialog.imageCount', {
                                        count: pending.preview.pendingImages.toLocaleString()
                                    })}
                                </span>
                            </div>
                            {!pending.preview.force && (
                                <div className='flex items-center justify-between gap-3'>
                                    <span className='text-muted-foreground'>{t('sync.dialog.skippable')}</span>
                                    <span className='text-foreground font-medium tabular-nums'>
                                        {t('sync.dialog.imageCount', {
                                            count: pending.preview.skippedImages.toLocaleString()
                                        })}
                                    </span>
                                </div>
                            )}
                            {pending.preview.manifestCreatedAt && (
                                <div className='flex items-center justify-between gap-3'>
                                    <span className='text-muted-foreground'>{t('sync.dialog.snapshotTime')}</span>
                                    <span className='text-foreground font-medium'>
                                        {new Intl.DateTimeFormat(language, {
                                            dateStyle: 'medium',
                                            timeStyle: 'short'
                                        }).format(new Date(pending.preview.manifestCreatedAt))}
                                    </span>
                                </div>
                            )}
                        </div>
                        <DialogFooter className='gap-2 sm:justify-end'>
                            <DialogClose asChild>
                                <Button variant='outline' onClick={() => onPendingChange(null)}>
                                    {t('common.cancel')}
                                </Button>
                            </DialogClose>
                            <Button onClick={onConfirm}>{pending.confirmLabel}</Button>
                        </DialogFooter>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
