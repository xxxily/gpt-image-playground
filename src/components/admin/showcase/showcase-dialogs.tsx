'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { ShowcaseTopicDetail } from '@/components/showcase/showcase-detail';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import type { ShowcaseCatalog } from '@/lib/showcase';
import { Loader2, Sparkles } from 'lucide-react';
import type { ConfirmAction } from './types';

type ShowcasePreviewDialogProps = {
    previewCatalog: ShowcaseCatalog | null;
    onClose: () => void;
};

export function ShowcasePreviewDialog({ previewCatalog, onClose }: ShowcasePreviewDialogProps) {
    const { t } = useAppLanguage();

    return (
        <Dialog open={Boolean(previewCatalog)} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className='max-w-6xl p-0'>
                <DialogHeader className='border-border border-b px-5 py-4 pr-14'>
                    <DialogTitle>{t('admin.showcases.previewTitle')}</DialogTitle>
                    <DialogDescription>{t('admin.showcases.previewDescription')}</DialogDescription>
                </DialogHeader>
                <div className='max-h-[75dvh] overflow-y-auto p-4 sm:p-6'>
                    {previewCatalog?.topics[0] ? (
                        <ShowcaseTopicDetail catalog={previewCatalog} topic={previewCatalog.topics[0]} />
                    ) : null}
                </div>
            </DialogContent>
        </Dialog>
    );
}

type ShowcaseConfirmDialogProps = {
    confirmAction: ConfirmAction | null;
    busyKey: string;
    onCancel: () => void;
    onConfirm: () => void;
};

export function ShowcaseConfirmDialog({
    confirmAction,
    busyKey,
    onCancel,
    onConfirm
}: ShowcaseConfirmDialogProps) {
    const { t } = useAppLanguage();

    return (
        <Dialog
            open={Boolean(confirmAction)}
            onOpenChange={(open) => {
                if (open || !confirmAction) return;
                onCancel();
            }}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {confirmAction
                            ? confirmAction.kind === 'deleteAsset'
                                ? t('admin.showcases.media.deleteTitle')
                                : t(`admin.showcases.confirm.${confirmAction.kind}.title`)
                            : ''}
                    </DialogTitle>
                    <DialogDescription>
                        {confirmAction
                            ? confirmAction.kind === 'deleteAsset'
                                ? t('admin.showcases.media.deleteDescription', {
                                      title: confirmAction.asset.alt['zh-CN']
                                  })
                                : t(`admin.showcases.confirm.${confirmAction.kind}.description`, {
                                      title: confirmAction.topic.draft.topic.title['zh-CN']
                                  })
                            : ''}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant='outline' onClick={onCancel} disabled={Boolean(busyKey)}>
                        {t('common.cancel')}
                    </Button>
                    <Button onClick={onConfirm} disabled={Boolean(busyKey)}>
                        {busyKey ? <Loader2 className='animate-spin motion-reduce:animate-none' /> : <Sparkles />}
                        {t('admin.showcases.confirm.action')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
