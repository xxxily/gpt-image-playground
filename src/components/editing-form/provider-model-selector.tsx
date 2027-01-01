'use client';

import type { TranslateFn } from '@/components/editing-form/helpers';
import { LocalizedMessage } from '@/components/localized-message';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { AppConfig } from '@/lib/config';
import { getProviderLabel, type ImageModelDefinition } from '@/lib/model-registry';
import type { ModelTier } from '@/lib/models';
import {
    getCatalogEntryLabel,
    getDefaultImageEndpointId,
    getImageProviderForEndpoint,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import { HelpCircle, Info } from 'lucide-react';
import * as React from 'react';

export type ProviderModelSelectorProps = {
    appConfig: AppConfig;
    modelDefinition: ImageModelDefinition;
    modelTier: ModelTier | null;
    modelUiNoteKey: string | null;
    imageEndpoints: ProviderEndpoint[];
    selectedImageEndpoint: ProviderEndpoint;
    getProviderModelSelectItemsForEndpoint: (endpoint: ProviderEndpoint) => ModelCatalogEntry[];
    providerModelSelectItems: ModelCatalogEntry[];
    selectedEditCatalogEntryId: string;
    onSelectProviderInstance: (value: string) => void;
    onSelectEditModel: (value: string) => void;
    modeUnsupportedMessage: string | null;
    maskUnsupportedMessage: string | null;
    enableStreaming: boolean;
    onEnableStreamingChange: (checked: boolean | string) => void;
    streamingDisabled: boolean;
    streamingHint: string;
    partialImages: 1 | 2 | 3;
    onPartialImagesChange: (value: string) => void;
    t: TranslateFn;
};

export const ProviderModelSelector = React.memo(function ProviderModelSelector({
    appConfig,
    modelDefinition,
    modelTier,
    modelUiNoteKey,
    imageEndpoints,
    selectedImageEndpoint,
    getProviderModelSelectItemsForEndpoint,
    providerModelSelectItems,
    selectedEditCatalogEntryId,
    onSelectProviderInstance,
    onSelectEditModel,
    modeUnsupportedMessage,
    maskUnsupportedMessage,
    enableStreaming,
    onEnableStreamingChange,
    streamingDisabled,
    streamingHint,
    partialImages,
    onPartialImagesChange,
    t
}: ProviderModelSelectorProps) {
    const streamLabel = streamingDisabled
        ? 'cursor-not-allowed text-muted-foreground/60'
        : 'cursor-pointer text-foreground/80';

    return (
        <>
            <div className='space-y-2'>
                <div className='grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]'>
                    <div className='space-y-1.5'>
                        <Label htmlFor='edit-provider-select' className='text-foreground'>
                            <LocalizedMessage id='video.history.detail.provider' />
                        </Label>
                        <Select value={selectedImageEndpoint.id} onValueChange={onSelectProviderInstance}>
                            <SelectTrigger
                                id='edit-provider-select'
                                className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                                <SelectValue placeholder={t('editingForm.selectProvider')} />
                            </SelectTrigger>
                            <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                                {imageEndpoints.map((endpoint, index) => {
                                    const models = getProviderModelSelectItemsForEndpoint(endpoint);
                                    const endpointProvider = getImageProviderForEndpoint(endpoint) ?? 'openai';
                                    const isDefaultEndpoint =
                                        endpoint.id === getDefaultImageEndpointId(endpointProvider);
                                    return (
                                        <React.Fragment key={endpoint.id}>
                                            {index > 0 && <SelectSeparator />}
                                            <SelectGroup>
                                                <SelectLabel>
                                                    {endpoint.source === 'account-managed'
                                                        ? t('account.workbench.accountProvider')
                                                        : isDefaultEndpoint
                                                          ? t('editingForm.defaultProviderLabel', {
                                                                provider: getProviderLabel(endpointProvider)
                                                            })
                                                          : getProviderLabel(endpointProvider)}
                                                </SelectLabel>
                                                <SelectItem value={endpoint.id}>
                                                    <span data-i18n-skip>{endpoint.name}</span>
                                                    {endpoint.source === 'account-managed' && (
                                                        <span className='ml-2 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300'>
                                                            {t('account.workbench.managedBadge')}
                                                        </span>
                                                    )}
                                                    <span className='text-muted-foreground ml-2 text-xs'>
                                                        {models.length} <LocalizedMessage id='editingForm.models' />
                                                    </span>
                                                </SelectItem>
                                            </SelectGroup>
                                        </React.Fragment>
                                    );
                                })}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className='space-y-1.5'>
                        <div className='flex items-center justify-between gap-2'>
                            <Label htmlFor='edit-model-select' className='text-foreground'>
                                <LocalizedMessage id='video.history.detail.model' />
                            </Label>
                            {modelTier && (
                                <span className='bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[10px] font-medium'>
                                    {t(`models.tier.${modelTier}`)}
                                </span>
                            )}
                        </div>
                        <Select value={selectedEditCatalogEntryId} onValueChange={onSelectEditModel}>
                            <SelectTrigger
                                id='edit-model-select'
                                className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                                <SelectValue placeholder={t('settings.modelBinding.modelPlaceholder')} />
                            </SelectTrigger>
                            <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                                {providerModelSelectItems.map((option) => (
                                    <SelectItem key={option.id} value={option.id}>
                                        {getCatalogEntryLabel(
                                            option,
                                            appConfig.providerEndpoints.find(
                                                (endpoint) => endpoint.id === option.providerEndpointId
                                            )
                                        )}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                {selectedImageEndpoint.source === 'account-managed' ? (
                    <div className='rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-950/85 dark:text-emerald-100/85'>
                        {t('account.workbench.managedEndpointDescription')}
                    </div>
                ) : (
                    <div className='rounded-xl border border-violet-500/20 bg-violet-500/10 p-3 text-xs text-violet-950/85 dark:text-violet-100/85'>
                        <LocalizedMessage id='editingForm.currentlyUsing' />{' '}
                        <span className='dark:text-foreground font-medium text-violet-950' data-i18n-skip>
                            {selectedImageEndpoint.name}
                        </span>{' '}
                        <LocalizedMessage id='editingForm.apiKeyBaseUrlAdvancedParametersAreStill' />{' '}
                        <span className='dark:text-foreground font-medium text-violet-950'>
                            {modelDefinition.providerLabel}
                        </span>{' '}
                        <LocalizedMessage id='editingForm.capabilities' />
                    </div>
                )}
                {modeUnsupportedMessage && (
                    <div className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-100'>
                        {modeUnsupportedMessage}
                    </div>
                )}
                {maskUnsupportedMessage && (
                    <div className='rounded-xl border border-sky-500/25 bg-sky-500/10 p-3 text-xs leading-5 text-sky-900 dark:text-sky-100'>
                        {maskUnsupportedMessage}
                    </div>
                )}
                <div className='flex flex-wrap items-center gap-4'>
                    {modelUiNoteKey && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Info className='text-muted-foreground hover:text-foreground/70 h-4 w-4 cursor-help' />
                            </TooltipTrigger>
                            <TooltipContent className='max-w-[280px]'>{t(modelUiNoteKey)}</TooltipContent>
                        </Tooltip>
                    )}
                    <Tooltip>
                        <TooltipTrigger asChild>
                            <div className='flex items-center gap-2'>
                                <Checkbox
                                    id='edit-enable-streaming'
                                    checked={enableStreaming}
                                    onCheckedChange={onEnableStreamingChange}
                                    disabled={streamingDisabled}
                                    className='border-border data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50'
                                />
                                <Label htmlFor='edit-enable-streaming' className={`text-sm ${streamLabel}`}>
                                    <LocalizedMessage id='editingForm.enableStreamingPreview' />
                                </Label>
                            </div>
                        </TooltipTrigger>
                        <TooltipContent className='max-w-[250px]'>{streamingHint}</TooltipContent>
                    </Tooltip>
                </div>
            </div>

            {enableStreaming && (
                <div className='space-y-3'>
                    <div className='flex items-center gap-2'>
                        <Label className='text-foreground'>
                            <LocalizedMessage id='editingForm.previewImages' />
                        </Label>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <HelpCircle className='text-muted-foreground hover:text-foreground/70 h-4 w-4 cursor-help' />
                            </TooltipTrigger>
                            <TooltipContent className='max-w-[250px]'>
                                <LocalizedMessage id='editingForm.previewImageCostHint' />
                            </TooltipContent>
                        </Tooltip>
                    </div>
                    <RadioGroup
                        value={String(partialImages)}
                        onValueChange={onPartialImagesChange}
                        className='flex gap-x-5'>
                        {[1, 2, 3].map((value) => (
                            <div key={value} className='flex items-center space-x-2'>
                                <RadioGroupItem
                                    value={String(value)}
                                    id={`edit-partial-${value}`}
                                    className='border-border text-primary data-[state=checked]:border-primary data-[state=checked]:text-primary'
                                />
                                <Label htmlFor={`edit-partial-${value}`} className='text-foreground/80 cursor-pointer'>
                                    {value}
                                </Label>
                            </div>
                        ))}
                    </RadioGroup>
                </div>
            )}
        </>
    );
});
