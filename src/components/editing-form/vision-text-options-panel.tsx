'use client';

import type { TranslateFn } from '@/components/editing-form/helpers';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { VisionTextDetail, VisionTextResponseFormat, VisionTextTaskType } from '@/lib/vision-text-types';
import {
    VISION_TEXT_DETAIL_LABELS,
    VISION_TEXT_TASK_TYPE_DESCRIPTIONS,
    VISION_TEXT_TASK_TYPE_LABELS
} from '@/lib/vision-text-types';
import { Settings } from 'lucide-react';
import * as React from 'react';

export type VisionTextOptionsPanelProps = {
    hasVisionTextModelBinding: boolean;
    selectedVisionTextEndpointName: string;
    selectedVisionTextFamilyLabel: string;
    selectedVisionTextModelLabel: string;
    selectedVisionTextModelId: string;
    visionTextTaskType: VisionTextTaskType;
    setVisionTextTaskType: React.Dispatch<React.SetStateAction<VisionTextTaskType>>;
    visionTextDetail: VisionTextDetail;
    setVisionTextDetail: React.Dispatch<React.SetStateAction<VisionTextDetail>>;
    visionTextResponseFormat: VisionTextResponseFormat;
    setVisionTextResponseFormat: React.Dispatch<React.SetStateAction<VisionTextResponseFormat>>;
    visionTextStreamingEnabled: boolean;
    setVisionTextStreamingEnabled: React.Dispatch<React.SetStateAction<boolean>>;
    visionTextStructuredOutputEnabled: boolean;
    setVisionTextStructuredOutputEnabled: React.Dispatch<React.SetStateAction<boolean>>;
    visionTextMaxOutputTokens: number;
    setVisionTextMaxOutputTokens: React.Dispatch<React.SetStateAction<number>>;
    visionTextSystemPrompt: string;
    setVisionTextSystemPrompt: React.Dispatch<React.SetStateAction<string>>;
    onOpenVisionTextSettings?: () => void;
    t: TranslateFn;
};

export const VisionTextOptionsPanel = React.memo(function VisionTextOptionsPanel({
    hasVisionTextModelBinding,
    selectedVisionTextEndpointName,
    selectedVisionTextFamilyLabel,
    selectedVisionTextModelLabel,
    selectedVisionTextModelId,
    visionTextTaskType,
    setVisionTextTaskType,
    visionTextDetail,
    setVisionTextDetail,
    visionTextResponseFormat,
    setVisionTextResponseFormat,
    visionTextStreamingEnabled,
    setVisionTextStreamingEnabled,
    visionTextStructuredOutputEnabled,
    setVisionTextStructuredOutputEnabled,
    visionTextMaxOutputTokens,
    setVisionTextMaxOutputTokens,
    visionTextSystemPrompt,
    setVisionTextSystemPrompt,
    onOpenVisionTextSettings,
    t
}: VisionTextOptionsPanelProps) {
    const handleTaskTypeChange = React.useCallback(
        (value: string) => setVisionTextTaskType(value as VisionTextTaskType),
        [setVisionTextTaskType]
    );
    const handleDetailChange = React.useCallback(
        (value: string) => setVisionTextDetail(value as VisionTextDetail),
        [setVisionTextDetail]
    );
    const handleResponseFormatChange = React.useCallback(
        (value: string) => setVisionTextResponseFormat(value as VisionTextResponseFormat),
        [setVisionTextResponseFormat]
    );
    const handleStreamingChange = React.useCallback(
        (checked: boolean | string) => setVisionTextStreamingEnabled(!!checked),
        [setVisionTextStreamingEnabled]
    );
    const handleStructuredChange = React.useCallback(
        (checked: boolean | string) => setVisionTextStructuredOutputEnabled(!!checked),
        [setVisionTextStructuredOutputEnabled]
    );
    const handleMaxTokensChange = React.useCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            const value = Number(event.target.value);
            setVisionTextMaxOutputTokens(
                Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), 32768) : 4096
            );
        },
        [setVisionTextMaxOutputTokens]
    );

    return (
        <div className='space-y-5'>
            <div className='border-border bg-card/40 space-y-3 rounded-xl border p-3'>
                <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
                    <div className='min-w-0 space-y-1'>
                        <p className='text-foreground text-sm font-medium'>{t('workbench.visionText.model.title')}</p>
                        <p className='text-muted-foreground text-xs leading-5'>
                            {t('workbench.visionText.model.description')}
                        </p>
                    </div>
                    <Button
                        type='button'
                        variant='outline'
                        onClick={onOpenVisionTextSettings}
                        className='border-border bg-background text-foreground hover:bg-accent min-h-[40px] shrink-0 rounded-xl'>
                        <Settings className='h-4 w-4' aria-hidden='true' />
                        {t('workbench.visionText.model.openSettings')}
                    </Button>
                </div>
                {hasVisionTextModelBinding ? (
                    <div className='border-border bg-background/70 grid gap-2 rounded-xl border p-3 sm:grid-cols-2'>
                        <div className='min-w-0 space-y-1'>
                            <p className='text-muted-foreground text-[11px]'>
                                {t('workbench.visionText.model.endpoint')}
                            </p>
                            <p className='text-foreground truncate text-sm font-medium'>
                                {selectedVisionTextEndpointName}
                            </p>
                            <p className='text-muted-foreground text-xs'>{selectedVisionTextFamilyLabel}</p>
                        </div>
                        <div className='min-w-0 space-y-1'>
                            <p className='text-muted-foreground text-[11px]'>{t('workbench.visionText.model.model')}</p>
                            <p className='text-foreground truncate text-sm font-medium'>
                                {selectedVisionTextModelLabel}
                            </p>
                            <p className='text-muted-foreground truncate text-xs' data-i18n-skip>
                                {selectedVisionTextModelId}
                            </p>
                        </div>
                    </div>
                ) : (
                    <div
                        className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-950 dark:text-amber-100'
                        role='status'>
                        {t('workbench.visionText.model.missing')}
                    </div>
                )}
            </div>

            <div className='rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs leading-5 text-emerald-950/85 dark:text-emerald-100/85'>
                {t('workbench.visionText.options.sourceNote')}
            </div>

            <div className='grid gap-3 sm:grid-cols-2'>
                <div className='space-y-1.5'>
                    <Label htmlFor='vision-text-task-type' className='text-foreground'>
                        {t('workbench.visionText.options.taskType')}
                    </Label>
                    <Select value={visionTextTaskType} onValueChange={handleTaskTypeChange}>
                        <SelectTrigger id='vision-text-task-type' className='bg-background text-foreground h-10 rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {Object.entries(VISION_TEXT_TASK_TYPE_LABELS).map(([value, label]) => (
                                <SelectItem key={value} value={value}>
                                    {label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p className='text-muted-foreground text-xs'>
                        {VISION_TEXT_TASK_TYPE_DESCRIPTIONS[visionTextTaskType]}
                    </p>
                </div>
                <div className='space-y-1.5'>
                    <Label htmlFor='vision-text-detail' className='text-foreground'>
                        {t('workbench.visionText.options.detail')}
                    </Label>
                    <Select value={visionTextDetail} onValueChange={handleDetailChange}>
                        <SelectTrigger id='vision-text-detail' className='bg-background text-foreground h-10 rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {Object.entries(VISION_TEXT_DETAIL_LABELS).map(([value, label]) => (
                                <SelectItem key={value} value={value}>
                                    {label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className='space-y-1.5'>
                    <Label htmlFor='vision-text-response-format' className='text-foreground'>
                        {t('workbench.visionText.options.outputFormat')}
                    </Label>
                    <Select value={visionTextResponseFormat} onValueChange={handleResponseFormatChange}>
                        <SelectTrigger
                            id='vision-text-response-format'
                            className='bg-background text-foreground h-10 rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='text'>{t('workbench.visionText.options.outputText')}</SelectItem>
                            <SelectItem value='json_schema'>
                                {t('workbench.visionText.options.outputStructured')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>

            <div className='flex flex-wrap items-center gap-5'>
                <div className='flex items-center gap-2'>
                    <Checkbox
                        id='vision-text-streaming-enabled'
                        checked={visionTextStreamingEnabled}
                        onCheckedChange={handleStreamingChange}
                        className='border-border data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
                    />
                    <Label htmlFor='vision-text-streaming-enabled' className='text-foreground text-sm'>
                        {t('workbench.visionText.options.streaming')}
                    </Label>
                </div>
                <div className='flex items-center gap-2'>
                    <Checkbox
                        id='vision-text-structured-enabled'
                        checked={visionTextStructuredOutputEnabled}
                        onCheckedChange={handleStructuredChange}
                        className='border-border data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground'
                    />
                    <Label htmlFor='vision-text-structured-enabled' className='text-foreground text-sm'>
                        {t('workbench.visionText.options.structuredParsing')}
                    </Label>
                </div>
            </div>

            <div className='space-y-1.5'>
                <Label htmlFor='vision-text-max-output-tokens' className='text-foreground'>
                    {t('workbench.visionText.options.maxOutputTokens')}
                </Label>
                <Input
                    id='vision-text-max-output-tokens'
                    type='number'
                    min={256}
                    max={32768}
                    step={256}
                    value={visionTextMaxOutputTokens}
                    onChange={handleMaxTokensChange}
                    className='bg-background text-foreground h-10 rounded-xl'
                />
            </div>

            <div className='space-y-1.5'>
                <Label htmlFor='vision-text-system-prompt' className='text-foreground'>
                    {t('workbench.visionText.options.systemPrompt')}
                </Label>
                <textarea
                    id='vision-text-system-prompt'
                    value={visionTextSystemPrompt}
                    onChange={(event) => setVisionTextSystemPrompt(event.target.value)}
                    className='border-border bg-background text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:ring-ring/30 min-h-32 w-full rounded-xl border px-3 py-2 text-sm transition-[color,box-shadow,border-color] duration-200 focus:ring-2 focus:outline-none'
                />
            </div>
        </div>
    );
});
