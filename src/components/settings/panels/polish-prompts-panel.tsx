'use client';

import { LocalizedMessage } from '@/components/localized-message';
import { ProviderEndpointModelBindingPicker } from '@/components/provider-endpoint-model-binding-picker';
import { PROMPT_MODEL_BINDING_COMPATIBILITY_FAMILIES } from '@/components/settings/settings-options';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    POLISH_PICKER_TOKEN_DEFAULT,
    POLISH_PICKER_TOKEN_TEMPORARY,
    PROMPT_POLISH_PRESETS,
    normalizePromptPolishThinkingEffortFormat
} from '@/lib/prompt-polish-core';
import { ArrowLeft, MoveDown, MoveUp, Plus, Settings, SlidersHorizontal, Sparkles, Trash2 } from 'lucide-react';
import { POLISHING_THINKING_FORMAT_LABEL_KEYS, type SettingsPanelProps } from './types';

export function PolishPromptsPanel({ controller }: SettingsPanelProps) {
    const { t, draft, catalog } = controller;

    return (
        <div className='space-y-4'>
            <Button
                type='button'
                variant='ghost'
                onClick={() => draft.setSettingsView('main')}
                className='text-muted-foreground hover:bg-accent hover:text-foreground min-h-[44px] rounded-xl px-3'>
                <ArrowLeft className='h-4 w-4' />
                <LocalizedMessage id='settings.backToMain' />
            </Button>

            <div className='rounded-2xl border border-violet-500/20 bg-violet-500/10 p-4 text-sm leading-6 text-violet-950 dark:text-violet-100'>
                {t('settings.polish.banner')}
                {draft.hasEnvPolishingPrompt && draft.polishingCustomPrompts.length === 0 && (
                    <span className='mt-1 block text-violet-900/80 dark:text-violet-100/75'>
                        {t('settings.polish.envPromptNotice')}
                    </span>
                )}
            </div>

            <ProviderSection
                title={t('settings.polish.modelSelection.title')}
                description={t('settings.polish.modelSelection.description')}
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
                    <div className='grid gap-3'>
                        {catalog.promptModelSelectionRows.map((row) => (
                            <ProviderEndpointModelBindingPicker
                                key={row.task}
                                task={row.task}
                                title={t(row.titleKey)}
                                description={t(row.descriptionKey)}
                                allowedCompatibilityFamilies={PROMPT_MODEL_BINDING_COMPATIBILITY_FAMILIES}
                                providerEndpoints={draft.providerEndpoints}
                                modelCatalog={draft.modelCatalog}
                                modelTaskDefaultCatalogEntryIds={draft.modelTaskDefaultCatalogEntryIds}
                                selectedEndpointId={catalog.effectivePromptModelSelectionEndpointIds[row.task]}
                                showEmptyState={false}
                                onSelectedEndpointIdChange={(value) => {
                                    draft.setPromptModelSelectionEndpointIds((current) => ({
                                        ...current,
                                        [row.task]: value
                                    }));
                                }}
                                onChooseModel={(endpoint) => catalog.openTaskBindingModelManager(row.task, endpoint)}
                                onManageEndpoint={catalog.handleManagePromptBindingEndpoint}
                                onAddEndpoint={catalog.handleAddPromptBindingEndpoint}
                                t={t}
                            />
                        ))}
                    </div>
                    <div className='grid gap-3 sm:grid-cols-2'>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='settings.polish.thinkingMode' />
                            </Label>
                            <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                                <button
                                    type='button'
                                    onClick={() => draft.setPolishingThinkingEnabled(false)}
                                    aria-pressed={!draft.polishingThinkingEnabled}
                                    className={`focus-visible:ring-ring/50 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none ${!draft.polishingThinkingEnabled ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                                    <LocalizedMessage id='settings.polish.disableThinking' />
                                </button>
                                <button
                                    type='button'
                                    onClick={() => draft.setPolishingThinkingEnabled(true)}
                                    aria-pressed={draft.polishingThinkingEnabled}
                                    className={`focus-visible:ring-ring/50 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none ${draft.polishingThinkingEnabled ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                                    <LocalizedMessage id='settings.polish.enableThinking' />
                                </button>
                            </div>
                        </div>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='settings.polish.thinkingEffortParameterFormat' />
                            </Label>
                            <Select
                                value={draft.polishingThinkingEffortFormat}
                                onValueChange={(value) =>
                                    draft.setPolishingThinkingEffortFormat(
                                        normalizePromptPolishThinkingEffortFormat(value)
                                    )
                                }
                                disabled={!draft.polishingThinkingEnabled}>
                                <SelectTrigger className='bg-background text-foreground h-10 rounded-xl disabled:cursor-not-allowed disabled:opacity-50'>
                                    <SelectValue placeholder={t('settings.polish.selectCompatibilityFormat')} />
                                </SelectTrigger>
                                <SelectContent>
                                    {Object.entries(POLISHING_THINKING_FORMAT_LABEL_KEYS).map(([value, labelKey]) => (
                                        <SelectItem key={value} value={value}>
                                            {t(labelKey)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div className='space-y-2'>
                        <Label className='text-muted-foreground text-xs'>
                            <LocalizedMessage id='settings.polish.thinkingEffort' />
                        </Label>
                        <Input
                            list='polishing-thinking-effort-presets'
                            value={draft.polishingThinkingEffort}
                            onChange={(event) => draft.setPolishingThinkingEffort(event.target.value)}
                            placeholder={draft.envPolishingThinkingEffort || DEFAULT_PROMPT_POLISH_THINKING_EFFORT}
                            autoComplete='off'
                            spellCheck={false}
                            disabled={!draft.polishingThinkingEnabled}
                            className='bg-background text-foreground h-10 rounded-xl font-mono disabled:cursor-not-allowed disabled:opacity-50'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label className='text-muted-foreground text-xs'>
                            <LocalizedMessage id='settings.polish.defaultBuiltInPreset' />
                        </Label>
                        <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                            {PROMPT_POLISH_PRESETS.map((preset) => {
                                const selected = draft.polishingPresetId === preset.id;
                                return (
                                    <button
                                        key={preset.id}
                                        type='button'
                                        aria-pressed={selected}
                                        onClick={() => draft.setPolishingPresetId(preset.id)}
                                        className={`rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none ${selected ? 'text-foreground border-violet-500/50 bg-violet-500/10 shadow-sm ring-1 shadow-violet-500/10 ring-violet-500/20' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground hover:border-violet-300/50'}`}>
                                        <span className='block text-sm font-medium'>{preset.label}</span>
                                        <span className='text-muted-foreground mt-0.5 block text-[11px]'>
                                            {preset.description}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <p className='text-muted-foreground text-xs'>{t('settings.polish.taskDefaults.note')}</p>
                </div>
            </ProviderSection>

            <div className='space-y-3'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                    <div className='flex items-center gap-2'>
                        <Label className='flex items-center gap-2'>
                            <Sparkles className='text-muted-foreground h-4 w-4' />
                            <LocalizedMessage id='settings.polish.customPolishPrompts' />
                        </Label>
                        {draft.polishingCustomPrompts.length > 0
                            ? statusBadge(
                                  t('settings.polish.customPromptBadge', {
                                      count: draft.polishingCustomPrompts.length
                                  }),
                                  'green'
                              )
                            : statusBadge(t('settings.polish.noCustomPromptBadge'), 'amber')}
                    </div>
                    <Button
                        type='button'
                        variant='outline'
                        onClick={() => {
                            draft.setPolishPromptEditIndex(-1);
                            draft.setNewPolishPromptName('');
                            draft.setNewPolishPromptSystemPrompt('');
                        }}
                        className='min-h-[44px] rounded-xl'>
                        <Plus className='h-4 w-4' />
                        <LocalizedMessage id='settings.polish.addPrompt' />
                    </Button>
                </div>

                {draft.polishPromptEditIndex !== null && (
                    <div className='border-border bg-background/70 space-y-3 rounded-xl border p-3'>
                        <p className='text-foreground text-sm font-medium'>
                            {draft.polishPromptEditIndex >= 0
                                ? t('settings.batch.prompt.edit')
                                : t('settings.polish.newPrompt')}
                        </p>
                        <div className='space-y-2'>
                            <Label htmlFor='new-polish-prompt-name' className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='inspiration.field.title' />
                            </Label>
                            <Input
                                id='new-polish-prompt-name'
                                value={draft.newPolishPromptName}
                                onChange={(e) => draft.setNewPolishPromptName(e.target.value)}
                                placeholder={t('settings.polish.exampleECommerceCopywriting')}
                                className='bg-background text-foreground h-10 rounded-xl'
                            />
                        </div>
                        <div className='space-y-2'>
                            <Label htmlFor='new-polish-prompt-system' className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='workbench.visionText.options.systemPrompt' />
                            </Label>
                            <Textarea
                                id='new-polish-prompt-system'
                                value={draft.newPolishPromptSystemPrompt}
                                onChange={(e) => draft.setNewPolishPromptSystemPrompt(e.target.value)}
                                placeholder={t('settings.polish.enterFullPrompt')}
                                className='bg-background text-foreground min-h-24 rounded-xl text-sm'
                            />
                        </div>
                        <div className='flex gap-2'>
                            <Button
                                type='button'
                                onClick={() => {
                                    const name = draft.newPolishPromptName.trim();
                                    const systemPrompt = draft.newPolishPromptSystemPrompt.trim();
                                    if (!name || !systemPrompt) return;
                                    const editIndex = draft.polishPromptEditIndex;
                                    if (editIndex !== null && editIndex >= 0) {
                                        draft.setPolishingCustomPrompts((prev) =>
                                            prev.map((p, idx) =>
                                                idx === editIndex
                                                    ? { ...p, name, systemPrompt, updatedAt: Date.now() }
                                                    : p
                                            )
                                        );
                                    } else {
                                        const id = `custom-${Date.now()}`;
                                        draft.setPolishingCustomPrompts((prev) => [
                                            ...prev,
                                            { id, name, systemPrompt, createdAt: Date.now() }
                                        ]);
                                        draft.setPolishPickerOrder((prev) => {
                                            if (prev.includes(id)) return prev;
                                            const temporaryIndex = prev.indexOf(POLISH_PICKER_TOKEN_TEMPORARY);
                                            if (temporaryIndex === -1) return [...prev, id];
                                            return [
                                                ...prev.slice(0, temporaryIndex),
                                                id,
                                                ...prev.slice(temporaryIndex)
                                            ];
                                        });
                                    }
                                    draft.setPolishPromptEditIndex(null);
                                    draft.setNewPolishPromptName('');
                                    draft.setNewPolishPromptSystemPrompt('');
                                }}
                                className='bg-primary text-primary-foreground hover:bg-primary/90 min-h-[44px] rounded-xl'>
                                <LocalizedMessage id='password.save' />
                            </Button>
                            <Button
                                type='button'
                                variant='ghost'
                                onClick={() => {
                                    draft.setPolishPromptEditIndex(null);
                                    draft.setNewPolishPromptName('');
                                    draft.setNewPolishPromptSystemPrompt('');
                                }}
                                className='min-h-[44px] rounded-xl'>
                                <LocalizedMessage id='tasks.cancel' />
                            </Button>
                        </div>
                    </div>
                )}

                {draft.polishingCustomPrompts.map((prompt, idx) => (
                    <div key={prompt.id} className='border-border bg-background/70 space-y-2 rounded-xl border p-3'>
                        <div className='flex items-center justify-between gap-2'>
                            <p className='text-foreground truncate text-sm font-semibold'>{prompt.name}</p>
                            <div className='flex items-center gap-1'>
                                <IconButton
                                    variant='ghost'
                                    size='sm'
                                    onClick={() =>
                                        draft.setPolishingCustomPrompts((prev) => {
                                            if (idx <= 0) return prev;
                                            const next = [...prev];
                                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                            return next;
                                        })
                                    }
                                    disabled={idx === 0}
                                    aria-label={t('settings.polish.moveUp')}>
                                    <MoveUp className='h-3.5 w-3.5' />
                                </IconButton>
                                <IconButton
                                    variant='ghost'
                                    size='sm'
                                    onClick={() =>
                                        draft.setPolishingCustomPrompts((prev) => {
                                            if (idx >= prev.length - 1) return prev;
                                            const next = [...prev];
                                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                            return next;
                                        })
                                    }
                                    disabled={idx === draft.polishingCustomPrompts.length - 1}
                                    aria-label={t('settings.polish.moveDown')}>
                                    <MoveDown className='h-3.5 w-3.5' />
                                </IconButton>
                                <IconButton
                                    variant='ghost'
                                    size='sm'
                                    tone='destructive'
                                    onClick={() => {
                                        draft.setPolishingCustomPrompts((prev) => prev.filter((_, k) => k !== idx));
                                        draft.setPolishPickerOrder((prev) => prev.filter((item) => item !== prompt.id));
                                    }}
                                    aria-label={t('settings.polish.deletePrompt')}>
                                    <Trash2 className='h-3.5 w-3.5' />
                                </IconButton>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    size='sm'
                                    onClick={() => {
                                        draft.setPolishPromptEditIndex(idx);
                                        draft.setNewPolishPromptName(prompt.name);
                                        draft.setNewPolishPromptSystemPrompt(prompt.systemPrompt);
                                    }}
                                    className='text-muted-foreground hover:bg-accent hover:text-foreground h-8 min-h-[32px] rounded-md px-2 text-xs'>
                                    <LocalizedMessage id='common.edit' />
                                </Button>
                            </div>
                        </div>
                        <pre className='text-muted-foreground max-h-24 overflow-y-auto text-xs leading-5 break-words whitespace-pre-wrap'>
                            {prompt.systemPrompt}
                        </pre>
                    </div>
                ))}

                {draft.polishingCustomPrompts.length === 0 && draft.polishPromptEditIndex === null && (
                    <p className='border-border bg-background/60 text-muted-foreground rounded-xl border border-dashed p-3 text-sm'>
                        <LocalizedMessage id='settings.polish.noCustomPromptsYetClickAddPromptTo' />
                    </p>
                )}
            </div>

            <div className='space-y-3'>
                <Label className='flex items-center gap-2'>
                    <SlidersHorizontal className='text-muted-foreground h-4 w-4' />
                    <LocalizedMessage id='settings.polish.polishPickerOrder' />
                </Label>
                <p className='text-muted-foreground text-xs'>
                    <LocalizedMessage id='settings.polish.adjustTheDisplayOrderOfOptionsInThe' />
                </p>

                {draft.polishPickerOrder.map((token, idx) => {
                    let label = '';
                    let description = '';
                    const savedPrompt = draft.polishingCustomPrompts.find((p) => p.id === token);
                    const builtInPreset = PROMPT_POLISH_PRESETS.find((p) => p.id === token);

                    if (token === POLISH_PICKER_TOKEN_DEFAULT) {
                        label = t('settings.polish.useDefaultBuiltIn');
                        description = t('settings.polish.currentDefaultBuiltIn', {
                            label:
                                PROMPT_POLISH_PRESETS.find((p) => p.id === draft.polishingPresetId)?.label ||
                                t('settings.polish.balancedPolish')
                        });
                    } else if (token === POLISH_PICKER_TOKEN_TEMPORARY) {
                        label = t('common.temporaryCustom');
                        description = t('settings.polish.manualInputNoSave');
                    } else if (savedPrompt) {
                        label = savedPrompt.name;
                        description = savedPrompt.systemPrompt.slice(0, 60);
                    } else if (builtInPreset) {
                        label = builtInPreset.label;
                        description = builtInPreset.description;
                    } else {
                        label = token;
                        description = t('settings.polish.unknownItem');
                    }

                    return (
                        <div
                            key={token}
                            className='border-border bg-background/70 flex items-center gap-2 rounded-xl border px-3 py-2.5'>
                            <span className='min-h-[32px] min-w-0 flex-1'>
                                <span className='text-foreground block truncate text-sm font-medium'>{label}</span>
                                <span className='text-muted-foreground block truncate text-xs'>{description}</span>
                            </span>
                            <div className='flex shrink-0 items-center gap-1'>
                                <IconButton
                                    variant='ghost'
                                    size='sm'
                                    onClick={() =>
                                        draft.setPolishPickerOrder((prev) => {
                                            if (idx <= 0) return prev;
                                            const next = [...prev];
                                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                            return next;
                                        })
                                    }
                                    disabled={idx === 0}
                                    aria-label={t('settings.polish.moveUp')}>
                                    <MoveUp className='h-3.5 w-3.5' />
                                </IconButton>
                                <IconButton
                                    variant='ghost'
                                    size='sm'
                                    onClick={() =>
                                        draft.setPolishPickerOrder((prev) => {
                                            if (idx >= prev.length - 1) return prev;
                                            const next = [...prev];
                                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                            return next;
                                        })
                                    }
                                    disabled={idx === draft.polishPickerOrder.length - 1}
                                    aria-label={t('settings.polish.moveDown')}>
                                    <MoveDown className='h-3.5 w-3.5' />
                                </IconButton>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
