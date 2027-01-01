'use client';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { AlertTriangle, Trash2 } from 'lucide-react';
import type { TranslateFn } from './types';

type AssetDeleteDialogsProps = {
    deleteAssetId: string | null;
    onCloseDeleteAsset: () => void;
    onConfirmDeleteAsset: () => Promise<void>;
    isBatchDeleteConfirmOpen: boolean;
    selectedFilteredAssetCount: number;
    onCloseBatchDelete: () => void;
    onConfirmBatchDelete: () => Promise<void>;
    t: TranslateFn;
};

export function AssetDeleteDialogs({
    deleteAssetId,
    onCloseDeleteAsset,
    onConfirmDeleteAsset,
    isBatchDeleteConfirmOpen,
    selectedFilteredAssetCount,
    onCloseBatchDelete,
    onConfirmBatchDelete,
    t
}: AssetDeleteDialogsProps) {
    return (
        <>
            {deleteAssetId && (
                <Dialog open={true} onOpenChange={(nextOpen) => !nextOpen && onCloseDeleteAsset()}>
                    <DialogContent className='border-border/40 bg-popover/90 max-w-md rounded-3xl border p-6 shadow-2xl backdrop-blur-md'>
                        <DialogHeader className='flex flex-col items-center gap-4 text-center'>
                            <div className='border-destructive/20 bg-destructive/10 text-destructive shadow-destructive/5 dark:bg-destructive/15 flex h-12 w-12 animate-pulse items-center justify-center rounded-full border shadow-inner'>
                                <AlertTriangle className='h-5 w-5' />
                            </div>
                            <div className='space-y-1.5'>
                                <DialogTitle className='text-foreground/90 text-base font-bold tracking-tight'>
                                    {t('assets.delete.title')}
                                </DialogTitle>
                                <DialogDescription className='text-muted-foreground/80 mx-auto max-w-[280px] text-xs leading-relaxed font-medium sm:max-w-none'>
                                    {t('assets.delete.description')}
                                </DialogDescription>
                            </div>
                        </DialogHeader>
                        <DialogFooter className='mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'>
                            <Button
                                type='button'
                                variant='outline'
                                className='border-border/60 h-9.5 min-w-[5rem] rounded-xl text-xs font-semibold'
                                onClick={onCloseDeleteAsset}>
                                {t('common.cancel')}
                            </Button>
                            <Button
                                type='button'
                                variant='destructive'
                                className='h-9.5 gap-1 rounded-xl text-xs font-semibold shadow-sm'
                                onClick={() => void onConfirmDeleteAsset()}>
                                <Trash2 className='h-3.5 w-3.5' />
                                {t('assets.action.delete')}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}

            {isBatchDeleteConfirmOpen && (
                <Dialog open={true} onOpenChange={(nextOpen) => !nextOpen && onCloseBatchDelete()}>
                    <DialogContent className='border-border/40 bg-popover/90 max-w-md rounded-3xl border p-6 shadow-2xl backdrop-blur-md'>
                        <DialogHeader className='flex flex-col items-center gap-4 text-center'>
                            <div className='border-destructive/20 bg-destructive/10 text-destructive shadow-destructive/5 dark:bg-destructive/15 flex h-12 w-12 animate-pulse items-center justify-center rounded-full border shadow-inner'>
                                <AlertTriangle className='h-5 w-5' />
                            </div>
                            <div className='space-y-1.5'>
                                <DialogTitle className='text-foreground/90 text-base font-bold tracking-tight'>
                                    {t('assets.batchDelete.title')}
                                </DialogTitle>
                                <DialogDescription className='text-muted-foreground/80 mx-auto max-w-[280px] text-xs leading-relaxed font-medium sm:max-w-none'>
                                    {t('assets.batchDelete.description', { count: selectedFilteredAssetCount })}
                                </DialogDescription>
                            </div>
                        </DialogHeader>
                        <DialogFooter className='mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'>
                            <Button
                                type='button'
                                variant='outline'
                                className='border-border/60 h-9.5 min-w-[5rem] rounded-xl text-xs font-semibold'
                                onClick={onCloseBatchDelete}>
                                {t('common.cancel')}
                            </Button>
                            <Button
                                type='button'
                                variant='destructive'
                                className='h-9.5 gap-1 rounded-xl text-xs font-semibold shadow-sm'
                                onClick={() => void onConfirmBatchDelete()}>
                                <Trash2 className='h-3.5 w-3.5' />
                                {t('assets.action.delete')}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
}
