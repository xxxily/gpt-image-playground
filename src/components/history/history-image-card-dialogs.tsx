'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { formatCostPrecise, formatCostShort } from '@/components/history/types';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '@/components/ui/dialog';
import { getModelRates, type GptImageModel } from '@/lib/cost-utils';
import { DEFAULT_IMAGE_MODEL, isImageModelId } from '@/lib/model-registry';
import { resolveModelSpec } from '@/lib/models';
import { cn } from '@/lib/utils';
import type { HistoryMetadata } from '@/types/history';
import { Check, Copy, DollarSign, FileImage, Trash2 } from 'lucide-react';
import * as React from 'react';

function calculateCost(value: number, rate: number): string {
    const cost = value * rate;
    return isNaN(cost) ? 'N/A' : cost.toFixed(4);
}

export function HistoryItemCostDialog({
    item,
    itemKey,
    open,
    onOpenChange,
    thumbnailImageReady,
    thumbnailChromeClass
}: {
    item: HistoryMetadata;
    itemKey: number;
    open: boolean;
    onOpenChange: (timestamp: number | null) => void;
    thumbnailImageReady: boolean;
    thumbnailChromeClass: string;
}) {
    const { t } = useAppLanguage();
    const costDetails = item.costDetails;
    if (!costDetails) return null;

    const modelForRates: GptImageModel = isImageModelId(item.model) ? item.model : DEFAULT_IMAGE_MODEL;
    const modelSpec = resolveModelSpec(modelForRates);
    const rates = getModelRates(modelForRates);
    const hasTokenRates =
        rates.textInputPerMillion > 0 || rates.imageInputPerMillion > 0 || rates.imageOutputPerMillion > 0;

    return (
        <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onOpenChange(null)}>
            <DialogTrigger asChild>
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onOpenChange(itemKey);
                    }}
                    className={cn(
                        'absolute top-2 right-2 z-20 flex items-center gap-0.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 backdrop-blur-sm transition-[opacity,background-color,color] duration-200 hover:bg-black/85 hover:text-emerald-200',
                        thumbnailChromeClass
                    )}
                    disabled={!thumbnailImageReady}
                    tabIndex={thumbnailImageReady ? 0 : -1}
                    aria-hidden={!thumbnailImageReady}
                    title={`$${formatCostPrecise(costDetails.estimated_cost_usd)}`}
                    aria-label={t('history.costDetailsAria', {
                        cost: `$${formatCostPrecise(costDetails.estimated_cost_usd)}`
                    })}>
                    <DollarSign size={11} className='shrink-0' />
                    {formatCostShort(costDetails.estimated_cost_usd)}
                </button>
            </DialogTrigger>
            <DialogContent className='border-border bg-background text-foreground sm:max-w-[450px]'>
                <DialogHeader>
                    <DialogTitle>
                        <LocalizedMessage id='history.costDetails' />
                    </DialogTitle>
                    <DialogDescription className='sr-only'>
                        <LocalizedMessage id='history.costDetailsForThisGeneratedImage' />
                    </DialogDescription>
                </DialogHeader>
                <div className='text-muted-foreground space-y-1.5 pt-1 text-xs'>
                    <p className='text-foreground flex flex-wrap items-center gap-1.5 font-medium'>
                        <span data-i18n-skip='true'>{modelSpec?.label ?? modelForRates}</span>
                        {modelSpec && (
                            <span className='bg-muted text-muted-foreground rounded-full px-1.5 py-0.5 text-[10px] font-normal'>
                                {t(`models.tier.${modelSpec.tier}`)}
                            </span>
                        )}
                        <LocalizedMessage id='history.pricing' />
                    </p>
                    {hasTokenRates && (
                        <ul className='list-disc pl-4'>
                            <li>{t('history.textInputTokenPrice', { price: `$${rates.textInputPerMillion}` })}</li>
                            <li>{t('history.imageInputTokenPrice', { price: `$${rates.imageInputPerMillion}` })}</li>
                            <li>{t('history.imageOutputTokenPrice', { price: `$${rates.imageOutputPerMillion}` })}</li>
                        </ul>
                    )}
                    {modelSpec?.pricing.noteKey && <p className='leading-relaxed'>{t(modelSpec.pricing.noteKey)}</p>}
                    <p className='text-muted-foreground/85 leading-relaxed'>
                        <LocalizedMessage id='models.pricing.dynamicNote' />
                    </p>
                </div>
                <div className='text-muted-foreground space-y-2 py-4 text-sm'>
                    <div className='flex justify-between'>
                        <span>
                            <LocalizedMessage id='history.textInputTokens' />
                        </span>{' '}
                        <span>
                            {costDetails.text_input_tokens.toLocaleString()} (~$
                            {calculateCost(costDetails.text_input_tokens, rates.textInputPerToken)})
                        </span>
                    </div>
                    {costDetails.image_input_tokens > 0 && (
                        <div className='flex justify-between'>
                            <span>
                                <LocalizedMessage id='history.imageInputTokens' />
                            </span>{' '}
                            <span>
                                {costDetails.image_input_tokens.toLocaleString()} (~$
                                {calculateCost(costDetails.image_input_tokens, rates.imageInputPerToken)})
                            </span>
                        </div>
                    )}
                    <div className='flex justify-between'>
                        <span>
                            <LocalizedMessage id='history.imageOutputTokens' />
                        </span>{' '}
                        <span>
                            {costDetails.image_output_tokens.toLocaleString()} (~$
                            {calculateCost(costDetails.image_output_tokens, rates.imageOutputPerToken)})
                        </span>
                    </div>
                    <hr className='border-border my-2' />
                    <div className='text-foreground flex justify-between font-medium'>
                        <span>
                            <LocalizedMessage id='history.cost.totalLabel' />
                        </span>
                        <span>${costDetails.estimated_cost_usd.toFixed(4)}</span>
                    </div>
                </div>
                <DialogFooter>
                    <DialogClose asChild>
                        <Button
                            type='button'
                            variant='secondary'
                            size='sm'
                            className='bg-secondary text-secondary-foreground hover:bg-secondary/80'>
                            <LocalizedMessage id='tasks.dismiss' />
                        </Button>
                    </DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function HistoryItemPromptDialog({
    prompt,
    itemKey,
    open,
    onOpenChange,
    copiedTimestamp,
    onCopyPrompt
}: {
    prompt: string | null | undefined;
    itemKey: number;
    open: boolean;
    onOpenChange: (timestamp: number | null) => void;
    copiedTimestamp: number | null;
    onCopyPrompt: (text: string | null | undefined, timestamp: number) => void | Promise<void>;
}) {
    const { t } = useAppLanguage();

    return (
        <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onOpenChange(null)}>
            <DialogTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    className='text-muted-foreground hover:text-foreground h-7 w-7 p-0 sm:h-6 sm:w-auto sm:px-1.5 sm:text-[11px]'
                    onClick={() => onOpenChange(itemKey)}>
                    <FileImage size={13} className='shrink-0 opacity-60 sm:mr-1' />
                    <span className='sr-only sm:not-sr-only sm:inline'>
                        <LocalizedMessage id='history.viewPrompt' />
                    </span>
                </Button>
            </DialogTrigger>
            <DialogContent className='border-border bg-background text-foreground sm:max-w-[625px]'>
                <DialogHeader>
                    <DialogTitle>
                        <LocalizedMessage id='video.history.prompt' />
                    </DialogTitle>
                    <DialogDescription className='sr-only'>
                        <LocalizedMessage id='history.fullPromptUsedToGenerateThisImage' />
                    </DialogDescription>
                </DialogHeader>
                <div
                    className='border-border bg-muted text-foreground max-h-[400px] overflow-y-auto rounded-md border p-3 py-4 text-sm'
                    data-i18n-skip={prompt ? 'true' : undefined}>
                    {prompt || t('history.emptyPromptText')}
                </div>
                <DialogFooter>
                    <Button
                        variant='outline'
                        size='sm'
                        onClick={() => onCopyPrompt(prompt, itemKey)}
                        className='border-border text-muted-foreground hover:bg-accent hover:text-foreground'>
                        {copiedTimestamp === itemKey ? (
                            <Check className='mr-2 h-4 w-4 text-green-400' />
                        ) : (
                            <Copy className='mr-2 h-4 w-4' />
                        )}
                        {copiedTimestamp === itemKey ? t('share.shortLink.copied') : t('common.copy')}
                    </Button>
                    <DialogClose asChild>
                        <Button
                            type='button'
                            variant='secondary'
                            size='sm'
                            className='bg-secondary text-secondary-foreground hover:bg-secondary/80'>
                            <LocalizedMessage id='tasks.dismiss' />
                        </Button>
                    </DialogClose>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function HistoryItemDeleteDialog({
    item,
    open,
    onRequestDelete,
    onConfirmDeletion,
    onCancelDeletion,
    deletePreferenceDialogValue,
    onDeletePreferenceDialogChange,
    showRemoteDeleteOption,
    deleteRemoteDialogValue,
    onDeleteRemoteDialogChange
}: {
    item: HistoryMetadata;
    open: boolean;
    onRequestDelete: (item: HistoryMetadata) => void;
    onConfirmDeletion: () => void;
    onCancelDeletion: () => void;
    deletePreferenceDialogValue: boolean;
    onDeletePreferenceDialogChange: (isChecked: boolean) => void;
    showRemoteDeleteOption?: boolean;
    deleteRemoteDialogValue?: boolean;
    onDeleteRemoteDialogChange?: (isChecked: boolean) => void;
}) {
    const { t } = useAppLanguage();

    return (
        <Dialog
            open={open}
            onOpenChange={(isOpen) => {
                if (!isOpen) onCancelDeletion();
            }}>
            <DialogTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    className='text-muted-foreground/50 hover:text-destructive ml-auto h-6 w-6 p-0'
                    onClick={(e) => {
                        e.stopPropagation();
                        onRequestDelete(item);
                    }}
                    aria-label={t('history.item.deleteAction')}>
                    <Trash2 size={13} />
                </Button>
            </DialogTrigger>
            <DialogContent className='border-border bg-background text-foreground sm:max-w-md'>
                <DialogHeader>
                    <DialogTitle>
                        <LocalizedMessage id='common.confirmDeletion' />
                    </DialogTitle>
                    <p className='text-muted-foreground pt-2'>
                        <LocalizedMessage id='history.deleteThisHistoryItemThisRemoves' /> {item.images.length}{' '}
                        <LocalizedMessage id='history.imagesThisCannotBeUndone' />
                    </p>
                </DialogHeader>
                <div className='flex items-center space-x-2 py-2'>
                    <Checkbox
                        id={`dont-ask-${item.timestamp}`}
                        checked={deletePreferenceDialogValue}
                        onCheckedChange={(checked) => onDeletePreferenceDialogChange(!!checked)}
                    />
                    <label
                        htmlFor={`dont-ask-${item.timestamp}`}
                        className='text-muted-foreground text-sm leading-none font-medium peer-disabled:cursor-not-allowed peer-disabled:opacity-70'>
                        <LocalizedMessage id='history.doNotAskAgain' />
                    </label>
                </div>
                {showRemoteDeleteOption && (
                    <div className='border-border bg-muted/30 flex items-start gap-2 rounded-md border p-2'>
                        <Checkbox
                            id={`delete-remote-${item.timestamp}`}
                            checked={Boolean(deleteRemoteDialogValue)}
                            onCheckedChange={(checked) => onDeleteRemoteDialogChange?.(!!checked)}
                            className='mt-0.5'
                        />
                        <label
                            htmlFor={`delete-remote-${item.timestamp}`}
                            className='text-muted-foreground cursor-pointer text-sm leading-5'>
                            <LocalizedMessage id='history.alsoDeleteRemoteImages' />
                        </label>
                    </div>
                )}
                <DialogFooter className='gap-2 sm:justify-end'>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        onClick={onCancelDeletion}
                        className='border-border text-muted-foreground hover:bg-accent hover:text-foreground'>
                        <LocalizedMessage id='tasks.cancel' />
                    </Button>
                    <Button type='button' variant='destructive' size='sm' onClick={onConfirmDeletion}>
                        <LocalizedMessage id='assets.action.delete' />
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
