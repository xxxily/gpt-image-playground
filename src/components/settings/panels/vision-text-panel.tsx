'use client';

import { ProviderEndpointModelBindingPicker } from '@/components/provider-endpoint-model-binding-picker';
import { VISION_TEXT_MODEL_BINDING_COMPATIBILITY_FAMILIES } from '@/components/settings/settings-options';
import { ProviderSection } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    VISION_TEXT_DETAIL_LABELS,
    VISION_TEXT_TASK_TYPE_LABELS
} from '@/lib/vision-text-types';
import { ArrowLeft, Settings, SlidersHorizontal } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function VisionTextPanel({ controller }: SettingsPanelProps) {
    const { t, draft, catalog } = controller;

    return (
        <div className='space-y-4'>
            <Button
                type='button'
                variant='ghost'
                onClick={() => draft.setSettingsView('main')}
                className='text-muted-foreground hover:bg-accent hover:text-foreground min-h-[44px] rounded-xl px-3'>
                <ArrowLeft className='h-4 w-4' />
                {t('settings.backToMain')}
            </Button>

            <div className='rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm leading-6 text-emerald-950 dark:text-emerald-100'>
                {t('settings.visionText.banner')}
            </div>

            <ProviderSection
                title={t('settings.visionText.model.title')}
                description={t('settings.visionText.model.description')}
                icon={<Settings className='h-4 w-4' />}
                defaultOpen>
                <div className='space-y-3'>
                    <ProviderEndpointModelBindingPicker
                        task='vision.text'
                        title={t('settings.taskDefaults.visionText.title')}
                        description={t('settings.taskDefaults.visionText.description')}
                        allowedCompatibilityFamilies={VISION_TEXT_MODEL_BINDING_COMPATIBILITY_FAMILIES}
                        providerEndpoints={draft.providerEndpoints}
                        modelCatalog={draft.modelCatalog}
                        modelTaskDefaultCatalogEntryIds={draft.modelTaskDefaultCatalogEntryIds}
                        selectedEndpointId={
                            draft.visionTextModelSelectionEndpointId || catalog.visionTextCatalogSelection.endpoint?.id || ''
                        }
                        onSelectedEndpointIdChange={draft.setVisionTextModelSelectionEndpointId}
                        onChooseModel={(endpoint) => catalog.openTaskBindingModelManager('vision.text', endpoint)}
                        onManageEndpoint={catalog.handleManagePromptBindingEndpoint}
                        onAddEndpoint={catalog.handleAddPromptBindingEndpoint}
                        t={t}
                    />
                    {!catalog.hasVisionTextCompatibleEndpoints && (
                        <p className='text-muted-foreground text-xs leading-5'>
                            {t('settings.visionText.model.noEndpointNote')}
                        </p>
                    )}
                </div>
            </ProviderSection>

            <ProviderSection
                title={t('settings.visionText.options.title')}
                description={t('settings.visionText.options.description')}
                icon={<SlidersHorizontal className='h-4 w-4' />}
                defaultOpen>
                <div className='space-y-4'>
                    <div className='grid gap-3 sm:grid-cols-2'>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                {t('settings.visionText.taskType.label')}
                            </Label>
                            <Select
                                value={draft.visionTextTaskType}
                                onValueChange={(value) =>
                                    draft.setVisionTextTaskType(value as typeof draft.visionTextTaskType)
                                }>
                                <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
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
                        </div>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                {t('settings.visionText.detail.label')}
                            </Label>
                            <Select
                                value={draft.visionTextDetail}
                                onValueChange={(value) =>
                                    draft.setVisionTextDetail(value as typeof draft.visionTextDetail)
                                }>
                                <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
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
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                {t('settings.visionText.outputTarget.label')}
                            </Label>
                            <Select
                                value={draft.visionTextResponseFormat}
                                onValueChange={(value) => {
                                    draft.setVisionTextResponseFormat(value as typeof draft.visionTextResponseFormat);
                                    draft.setVisionTextStructuredOutputEnabled(value === 'json_schema');
                                }}>
                                <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value='text'>{t('settings.visionText.outputTarget.text')}</SelectItem>
                                    <SelectItem value='json_schema'>
                                        {t('settings.visionText.outputTarget.structured')}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                {t('settings.visionText.maxOutputTokens.label')}
                            </Label>
                            <Input
                                type='number'
                                min={256}
                                max={32768}
                                step={256}
                                value={draft.visionTextMaxOutputTokens}
                                onChange={(event) =>
                                    draft.setVisionTextMaxOutputTokens(
                                        Number(event.target.value) || DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS
                                    )
                                }
                                className='bg-background text-foreground h-10 rounded-xl'
                            />
                            <p className='text-muted-foreground text-xs leading-5'>
                                {t('settings.visionText.maxOutputTokens.description')}
                            </p>
                        </div>
                    </div>
                    <div className='grid gap-3 sm:grid-cols-2'>
                        <div className='border-border bg-muted/30 flex items-start gap-3 rounded-xl border p-3'>
                            <Checkbox
                                id='vision-default-stream'
                                checked={draft.visionTextStreamingEnabled}
                                onCheckedChange={(checked) => draft.setVisionTextStreamingEnabled(!!checked)}
                                className='mt-0.5'
                            />
                            <div className='min-w-0 space-y-1'>
                                <Label htmlFor='vision-default-stream' className='cursor-pointer text-sm font-medium'>
                                    {t('settings.visionText.realtimeOutput.label')}
                                </Label>
                                <p className='text-muted-foreground text-xs leading-5'>
                                    {t('settings.visionText.realtimeOutput.description')}
                                </p>
                            </div>
                        </div>
                        <div className='border-border bg-muted/30 flex items-start gap-3 rounded-xl border p-3'>
                            <Checkbox
                                id='vision-text-history-enabled-settings'
                                checked={draft.visionTextHistoryEnabled}
                                onCheckedChange={(checked) => draft.setVisionTextHistoryEnabled(checked === true)}
                                className='mt-0.5'
                            />
                            <div className='min-w-0 space-y-1'>
                                <Label
                                    htmlFor='vision-text-history-enabled-settings'
                                    className='cursor-pointer text-sm font-medium'>
                                    {t('settings.visionText.history.label')}
                                </Label>
                                <p className='text-muted-foreground text-xs leading-5'>
                                    {t('settings.visionText.history.description')}
                                </p>
                            </div>
                        </div>
                    </div>
                    <div className='space-y-2'>
                        <Label className='text-muted-foreground text-xs'>
                            {t('settings.visionText.systemPrompt.label')}
                        </Label>
                        <Textarea
                            value={draft.visionTextSystemPrompt}
                            onChange={(event) => draft.setVisionTextSystemPrompt(event.target.value)}
                            className='bg-background text-foreground min-h-32 rounded-xl'
                        />
                        <p className='text-muted-foreground text-xs leading-5'>
                            {t('settings.visionText.systemPrompt.description')}
                        </p>
                    </div>
                </div>
            </ProviderSection>
        </div>
    );
}
