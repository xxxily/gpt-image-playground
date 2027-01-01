'use client';

import { ProviderEndpointModelBindingPicker } from '@/components/provider-endpoint-model-binding-picker';
import {
    BATCH_MODEL_BINDING_COMPATIBILITY_FAMILIES,
    batchStrategyLabelKey
} from '@/components/settings/settings-options';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
    MAX_CONFIRM_LARGE_BATCH_THRESHOLD,
    getBatchPlanningSystemPrompt,
    type BatchPlanningStrategyId
} from '@/lib/batch-config';
import { DEFAULT_BATCH_PLAN_SYSTEM_PROMPT } from '@/lib/batch-plan-core';
import { AlertTriangle, ArrowLeft, Layers3, Plus, Settings, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function BatchConfigPanel({ controller }: SettingsPanelProps) {
    const { t, draft, catalog, persistence } = controller;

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

            <div className='rounded-2xl border border-violet-500/20 bg-violet-500/10 p-4 text-sm leading-6 text-violet-950 dark:text-violet-100'>
                {t('settings.batch.banner')}
            </div>

            <ProviderSection
                title={t('settings.batch.model.title')}
                description={t('settings.batch.model.description')}
                icon={<Settings className='h-4 w-4' />}
                defaultOpen>
                <div className='space-y-3'>
                    {!catalog.hasPromptPolishCompatibleEndpoints && (
                        <div className='border-border bg-muted/30 flex flex-col gap-3 rounded-xl border p-3 text-sm sm:flex-row sm:items-center sm:justify-between'>
                            <div className='min-w-0 space-y-1'>
                                <p className='text-foreground font-medium'>
                                    {t('settings.modelBinding.noEligibleEndpointsTitle')}
                                </p>
                                <p className='text-muted-foreground text-xs leading-5'>
                                    {t('settings.modelBinding.noEligibleEndpointsDescription')}
                                </p>
                            </div>
                            <Button
                                type='button'
                                variant='outline'
                                onClick={catalog.handleAddPromptBindingEndpoint}
                                className='min-h-[40px] shrink-0 rounded-xl'>
                                <Plus className='h-4 w-4' />
                                {t('settings.polish.addEndpoint')}
                            </Button>
                        </div>
                    )}
                    <ProviderEndpointModelBindingPicker
                        task='prompt.batchPlan'
                        title={t('settings.batch.model.pickerTitle')}
                        description={t('settings.batch.model.pickerDescription')}
                        allowedCompatibilityFamilies={BATCH_MODEL_BINDING_COMPATIBILITY_FAMILIES}
                        providerEndpoints={draft.providerEndpoints}
                        modelCatalog={draft.modelCatalog}
                        modelTaskDefaultCatalogEntryIds={draft.modelTaskDefaultCatalogEntryIds}
                        selectedEndpointId={catalog.batchModelEndpointId}
                        showEmptyState={false}
                        onSelectedEndpointIdChange={(value) => {
                            draft.setPromptModelSelectionEndpointIds((current) => ({
                                ...current,
                                'prompt.batchPlan': value
                            }));
                        }}
                        onChooseModel={(endpoint) => catalog.openTaskBindingModelManager('prompt.batchPlan', endpoint)}
                        onManageEndpoint={catalog.handleManagePromptBindingEndpoint}
                        onAddEndpoint={catalog.handleAddPromptBindingEndpoint}
                        t={t}
                    />
                    <p className='text-muted-foreground text-xs leading-5'>{t('settings.batch.model.note')}</p>
                </div>
            </ProviderSection>

            <ProviderSection
                title={t('settings.batch.strategy.title')}
                description={t('settings.batch.strategy.description')}
                icon={<Layers3 className='h-4 w-4' />}
                defaultOpen>
                <div className='space-y-4'>
                    <div className='space-y-2'>
                        <Label className='text-muted-foreground text-xs'>{t('settings.batch.strategy.default')}</Label>
                        <Select
                            value={draft.batchFeature.defaultStrategyId}
                            onValueChange={(value) => {
                                const nextId = value as BatchPlanningStrategyId;
                                draft.updateBatchFeature((current) => ({ ...current, defaultStrategyId: nextId }));
                            }}>
                            <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {draft.batchFeature.strategies
                                    .filter((strategy) => strategy.enabled)
                                    .map((strategy) => (
                                        <SelectItem key={strategy.id} value={strategy.id}>
                                            {t(batchStrategyLabelKey(strategy.id))}
                                        </SelectItem>
                                    ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className='grid gap-2 sm:grid-cols-2'>
                        {draft.batchFeature.strategies.map((strategy) => {
                            const isCoreAuto = strategy.id === 'auto';
                            const checked = strategy.enabled || isCoreAuto;
                            return (
                                <label
                                    key={strategy.id}
                                    htmlFor={`batch-strategy-${strategy.id}`}
                                    className='border-border/70 bg-background/70 flex min-h-[92px] cursor-pointer gap-3 rounded-xl border p-3'>
                                    <Checkbox
                                        id={`batch-strategy-${strategy.id}`}
                                        checked={checked}
                                        disabled={isCoreAuto}
                                        onCheckedChange={(value) => {
                                            const enabled = value === true;
                                            draft.updateBatchFeature((current) => {
                                                const strategies = current.strategies.map((item) =>
                                                    item.id === strategy.id
                                                        ? { ...item, enabled: isCoreAuto || enabled }
                                                        : item
                                                );
                                                const defaultStrategyId =
                                                    current.defaultStrategyId === strategy.id && !enabled
                                                        ? 'auto'
                                                        : current.defaultStrategyId;
                                                return { ...current, strategies, defaultStrategyId };
                                            });
                                        }}
                                        className='mt-0.5'
                                    />
                                    <span className='min-w-0 space-y-1'>
                                        <span className='text-foreground block text-sm font-medium'>
                                            {t(batchStrategyLabelKey(strategy.id))}
                                        </span>
                                        <span className='text-muted-foreground block text-xs leading-5'>
                                            {t(strategy.descriptionKey)}
                                        </span>
                                    </span>
                                </label>
                            );
                        })}
                    </div>
                </div>
            </ProviderSection>

            <ProviderSection
                title={t('settings.batch.prompt.title')}
                description={t('settings.batch.prompt.description')}
                icon={<Sparkles className='h-4 w-4' />}
                defaultOpen>
                <div className='space-y-3'>
                    <div className='flex flex-wrap items-center gap-2'>
                        {statusBadge(
                            catalog.batchPlanPromptIsCustom
                                ? t('settings.batch.prompt.customBadge')
                                : t('settings.batch.prompt.defaultBadge'),
                            catalog.batchPlanPromptIsCustom ? 'green' : 'blue'
                        )}
                        {statusBadge(t('settings.batch.prompt.contractBadge'), 'blue')}
                    </div>
                    <pre
                        className='border-border bg-background/70 text-muted-foreground max-h-48 overflow-y-auto rounded-xl border p-3 text-xs leading-5 whitespace-pre-wrap'
                        data-i18n-skip='true'>
                        {getBatchPlanningSystemPrompt(draft.batchFeature, 'auto')}
                    </pre>
                    {draft.batchPromptEditorOpen ? (
                        <div className='space-y-3'>
                            <Textarea
                                value={draft.batchPromptDraft}
                                onChange={(event) => draft.setBatchPromptDraft(event.target.value)}
                                className='bg-background text-foreground min-h-56 rounded-xl text-sm leading-5'
                                data-i18n-skip='true'
                            />
                            <div className='flex flex-wrap gap-2'>
                                <Button
                                    type='button'
                                    onClick={() => {
                                        const customPrompt = draft.batchPromptDraft.trim();
                                        draft.updateBatchAutoPromptTemplate((template) => ({
                                            ...template,
                                            ...(customPrompt && customPrompt !== template.builtInPrompt
                                                ? { customPrompt, updatedAt: Date.now() }
                                                : { customPrompt: undefined, updatedAt: undefined })
                                        }));
                                        draft.setBatchPromptEditorOpen(false);
                                    }}
                                    className='bg-primary text-primary-foreground hover:bg-primary/90 min-h-[40px] rounded-xl'>
                                    {t('common.save')}
                                </Button>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    onClick={() => {
                                        draft.setBatchPromptDraft(
                                            getBatchPlanningSystemPrompt(draft.batchFeature, 'auto')
                                        );
                                        draft.setBatchPromptEditorOpen(false);
                                    }}
                                    className='min-h-[40px] rounded-xl'>
                                    {t('common.cancel')}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className='flex flex-wrap gap-2'>
                            <Button
                                type='button'
                                variant='outline'
                                onClick={() => {
                                    draft.setBatchPromptDraft(getBatchPlanningSystemPrompt(draft.batchFeature, 'auto'));
                                    draft.setBatchPromptEditorOpen(true);
                                }}
                                className='min-h-[40px] rounded-xl'>
                                {t('settings.batch.prompt.edit')}
                            </Button>
                            <Button
                                type='button'
                                variant='outline'
                                onClick={persistence.copyBatchAutoPrompt}
                                className='min-h-[40px] rounded-xl'>
                                {t('settings.batch.prompt.copy')}
                            </Button>
                            <Button
                                type='button'
                                variant='ghost'
                                onClick={() => {
                                    draft.updateBatchAutoPromptTemplate((template) => ({
                                        ...template,
                                        customPrompt: undefined,
                                        updatedAt: undefined
                                    }));
                                    draft.setBatchPromptDraft(DEFAULT_BATCH_PLAN_SYSTEM_PROMPT);
                                }}
                                disabled={!catalog.batchPlanPromptIsCustom}
                                className='min-h-[40px] rounded-xl'>
                                {t('settings.batch.prompt.restore')}
                            </Button>
                        </div>
                    )}
                </div>
            </ProviderSection>

            <ProviderSection
                title={t('settings.batch.parameterPolish.title')}
                description={t('settings.batch.parameterPolish.description')}
                icon={<SlidersHorizontal className='h-4 w-4' />}>
                <div className='space-y-3'>
                    <label className='border-border/70 bg-muted/20 flex items-start gap-3 rounded-xl border p-3'>
                        <Checkbox
                            checked={draft.batchFeature.parameterPolish.enabled}
                            onCheckedChange={(value) => draft.updateBatchParameterPolish({ enabled: value === true })}
                            className='mt-0.5'
                        />
                        <span className='min-w-0 space-y-1'>
                            <span className='text-foreground block text-sm font-medium'>
                                {t('settings.batch.parameterPolish.enabled')}
                            </span>
                            <span className='text-muted-foreground block text-xs leading-5'>
                                {t('settings.batch.parameterPolish.enabledDescription')}
                            </span>
                        </span>
                    </label>
                    <div className='grid gap-3 sm:grid-cols-2'>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                {t('settings.batch.parameterPolish.scope')}
                            </Label>
                            <Select
                                value={draft.batchFeature.parameterPolish.scope}
                                onValueChange={(value) =>
                                    draft.updateBatchParameterPolish({
                                        scope:
                                            value === 'task-prompts-and-negative-prompts'
                                                ? 'task-prompts-and-negative-prompts'
                                                : 'task-prompts'
                                    })
                                }
                                disabled={!draft.batchFeature.parameterPolish.enabled}>
                                <SelectTrigger className='bg-background text-foreground h-10 rounded-xl disabled:cursor-not-allowed disabled:opacity-50'>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value='task-prompts'>
                                        {t('settings.batch.parameterPolish.scopePrompts')}
                                    </SelectItem>
                                    <SelectItem value='task-prompts-and-negative-prompts'>
                                        {t('settings.batch.parameterPolish.scopePromptsAndNegative')}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                {t('settings.batch.parameterPolish.intensity')}
                            </Label>
                            <Select
                                value={draft.batchFeature.parameterPolish.intensity}
                                onValueChange={(value) =>
                                    draft.updateBatchParameterPolish({
                                        intensity: value === 'standard' ? 'standard' : 'light'
                                    })
                                }
                                disabled={!draft.batchFeature.parameterPolish.enabled}>
                                <SelectTrigger className='bg-background text-foreground h-10 rounded-xl disabled:cursor-not-allowed disabled:opacity-50'>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value='light'>{t('settings.batch.parameterPolish.light')}</SelectItem>
                                    <SelectItem value='standard'>
                                        {t('settings.batch.parameterPolish.standard')}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <p className='text-muted-foreground text-xs leading-5'>{t('settings.batch.parameterPolish.p0Note')}</p>
                </div>
            </ProviderSection>

            <ProviderSection
                title={t('settings.batch.safety.title')}
                description={t('settings.batch.safety.description')}
                icon={<AlertTriangle className='h-4 w-4' />}>
                <div className='grid gap-3 sm:grid-cols-2'>
                    <div className='space-y-2'>
                        <Label htmlFor='batch-max-auto-count' className='text-muted-foreground text-xs'>
                            {t('settings.batch.safety.maxAuto')}
                        </Label>
                        <Input
                            id='batch-max-auto-count'
                            type='number'
                            min={1}
                            max={30}
                            value={draft.batchFeature.maxAutoTaskCount}
                            onChange={(event) =>
                                draft.updateBatchFeature((current) => ({
                                    ...current,
                                    maxAutoTaskCount: Number(event.target.value)
                                }))
                            }
                            className='bg-background text-foreground h-10 rounded-xl'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='batch-fixed-count' className='text-muted-foreground text-xs'>
                            {t('settings.batch.safety.defaultFixed')}
                        </Label>
                        <Input
                            id='batch-fixed-count'
                            type='number'
                            min={1}
                            max={30}
                            value={draft.batchFeature.defaultFixedTaskCount}
                            onChange={(event) =>
                                draft.updateBatchFeature((current) => ({
                                    ...current,
                                    defaultFixedTaskCount: Number(event.target.value)
                                }))
                            }
                            className='bg-background text-foreground h-10 rounded-xl'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='batch-confirm-threshold' className='text-muted-foreground text-xs'>
                            {t('settings.batch.safety.confirmThreshold')}
                        </Label>
                        <Input
                            id='batch-confirm-threshold'
                            type='number'
                            min={1}
                            max={MAX_CONFIRM_LARGE_BATCH_THRESHOLD}
                            value={draft.batchFeature.confirmLargeBatchThreshold}
                            onChange={(event) =>
                                draft.updateBatchFeature((current) => ({
                                    ...current,
                                    confirmLargeBatchThreshold: Number(event.target.value)
                                }))
                            }
                            className='bg-background text-foreground h-10 rounded-xl'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='batch-preview-max-count' className='text-muted-foreground text-xs'>
                            {t('settings.batch.safety.maxPreview')}
                        </Label>
                        <Input
                            id='batch-preview-max-count'
                            type='number'
                            min={1}
                            max={30}
                            value={draft.batchFeature.maxPreviewTaskCount}
                            onChange={(event) =>
                                draft.updateBatchFeature((current) => ({
                                    ...current,
                                    maxPreviewTaskCount: Number(event.target.value)
                                }))
                            }
                            className='bg-background text-foreground h-10 rounded-xl'
                        />
                    </div>
                </div>
            </ProviderSection>
        </div>
    );
}
