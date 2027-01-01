'use client';

import { LocalizedMessage } from '@/components/localized-message';
import {
    MODEL_CATALOG_SOURCE_OPTIONS,
    MODEL_CATALOG_STATUS_OPTIONS,
    MODEL_CATALOG_TASK_OPTIONS,
    modelCatalogProviderLabel,
    modelCatalogTaskLabel,
    type ModelCatalogProviderFilter,
    type ModelCatalogSourceFilter,
    type ModelCatalogStatusFilter,
    type ModelCatalogTaskFilter
} from '@/components/settings/model-catalog-utils';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getProviderLabel } from '@/lib/model-registry';
import { getCatalogEntryLabel, type ModelTaskCapability } from '@/lib/provider-model-catalog';
import { ArrowLeft, Eye, EyeOff, Sparkles, Trash2 } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function ModelCatalogPanel({ controller }: SettingsPanelProps) {
    const { t, draft, catalog } = controller;

    return (
        <div className='space-y-4'>
            <Button
                type='button'
                variant='ghost'
                onClick={() => draft.setSettingsView('providers')}
                className='text-muted-foreground hover:bg-accent hover:text-foreground min-h-[44px] rounded-xl px-3'>
                <ArrowLeft className='h-4 w-4' />
                {t('settings.modelCatalog.backToProviders')}
            </Button>

            <div className='rounded-2xl border border-violet-500/20 bg-violet-500/10 p-4 text-sm leading-6 text-violet-950 dark:text-violet-100'>
                {t('settings.modelCatalog.notice')}
            </div>

            <div className='border-border bg-card/80 dark:bg-panel-soft space-y-3 rounded-2xl border p-4 shadow-sm'>
                <Input
                    value={draft.modelCatalogSearch}
                    onChange={(event) => draft.setModelCatalogSearch(event.target.value)}
                    placeholder={t('settings.catalog.searchModelIdDisplayNameEndpointProviderCapability')}
                    className='bg-background text-foreground h-10 rounded-xl text-sm'
                />
                <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-5'>
                    <Select
                        value={draft.modelCatalogProviderFilter}
                        onValueChange={(value) => {
                            draft.setModelCatalogProviderFilter(value as ModelCatalogProviderFilter);
                            draft.setModelCatalogEndpointFilter('all');
                        }}>
                        <SelectTrigger className='bg-background text-foreground h-10 w-full rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='all'>
                                <LocalizedMessage id='settings.catalog.allProviders' />
                            </SelectItem>
                            {catalog.modelCatalogProviderOptions.map((provider) => (
                                <SelectItem key={provider} value={provider}>
                                    {modelCatalogProviderLabel(provider)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        value={catalog.effectiveModelCatalogEndpointFilter}
                        onValueChange={draft.setModelCatalogEndpointFilter}>
                        <SelectTrigger className='bg-background text-foreground h-10 w-full rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='all'>
                                <LocalizedMessage id='settings.catalog.allEndpoints' />
                            </SelectItem>
                            {catalog.modelCatalogEndpointOptions.map((endpoint) => (
                                <SelectItem key={endpoint.id} value={endpoint.id}>
                                    {endpoint.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        value={draft.modelCatalogTaskFilter}
                        onValueChange={(value) => draft.setModelCatalogTaskFilter(value as ModelCatalogTaskFilter)}>
                        <SelectTrigger className='bg-background text-foreground h-10 w-full rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {MODEL_CATALOG_TASK_OPTIONS.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        value={draft.modelCatalogSourceFilter}
                        onValueChange={(value) => draft.setModelCatalogSourceFilter(value as ModelCatalogSourceFilter)}>
                        <SelectTrigger className='bg-background text-foreground h-10 w-full rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {MODEL_CATALOG_SOURCE_OPTIONS.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select
                        value={draft.modelCatalogStatusFilter}
                        onValueChange={(value) => draft.setModelCatalogStatusFilter(value as ModelCatalogStatusFilter)}>
                        <SelectTrigger className='bg-background text-foreground h-10 w-full rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {MODEL_CATALOG_STATUS_OPTIONS.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className='text-muted-foreground flex flex-wrap items-center gap-2 text-xs'>
                    {statusBadge(t('settings.catalog.catalogItemsCount', { count: draft.modelCatalog.length }), 'blue')}
                    {statusBadge(
                        t('settings.catalog.catalogMatchesCount', { count: catalog.filteredModelCatalogEntries.length }),
                        'green'
                    )}
                    {statusBadge(
                        t('settings.catalog.enabledCount', {
                            count: draft.modelCatalog.filter((entry) => entry.enabled !== false).length
                        }),
                        'green'
                    )}
                    {statusBadge(
                        t('settings.catalog.uncategorizedCount', {
                            count: draft.modelCatalog.filter((entry) => entry.capabilityConfidence === 'low').length
                        }),
                        'amber'
                    )}
                    {catalog.modelCatalogActiveFilterCount > 0 && (
                        <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            onClick={catalog.resetModelCatalogFilters}
                            className='text-muted-foreground hover:bg-accent hover:text-foreground h-7 rounded-lg px-2 text-xs'>
                            <LocalizedMessage id='scenarioSize.clearFilters' />
                        </Button>
                    )}
                </div>
            </div>

            <div className='space-y-4'>
                {catalog.groupedModelCatalogEntries.map(({ provider, entries }) => (
                    <section
                        key={provider}
                        className='border-border bg-card/80 dark:bg-panel-soft overflow-hidden rounded-2xl border shadow-sm'>
                        <div className='border-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
                            <div className='min-w-0'>
                                <h3 className='text-foreground text-sm font-semibold'>
                                    {modelCatalogProviderLabel(provider)}
                                </h3>
                                <p className='text-muted-foreground text-xs'>
                                    {entries.length} <LocalizedMessage id='settings.catalog.matchingModels' />
                                </p>
                            </div>
                            <span className='bg-muted text-muted-foreground rounded-full px-2 py-1 text-xs'>
                                {entries.filter((entry) => entry.enabled !== false).length}{' '}
                                <LocalizedMessage id='video.toolbar.activeMode' />
                            </span>
                        </div>
                        <div className='space-y-2 p-3'>
                            {entries.map((entry) => {
                                const endpoint = catalog.modelCatalogEndpointById.get(entry.providerEndpointId);
                                const sourceLabel =
                                    MODEL_CATALOG_SOURCE_OPTIONS.find((option) => option.value === entry.source)
                                        ?.label || entry.source;
                                return (
                                    <div
                                        key={entry.id}
                                        className='border-border bg-background/70 space-y-3 rounded-xl border p-3'>
                                        <div className='flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between'>
                                            <div className='min-w-0 space-y-1'>
                                                <p className='text-foreground truncate font-mono text-sm'>
                                                    {getCatalogEntryLabel(entry, endpoint)}
                                                </p>
                                                <p className='text-muted-foreground truncate text-xs'>
                                                    {entry.rawModelId} · {endpoint?.name || entry.providerEndpointId} ·{' '}
                                                    {entry.capabilityConfidence || 'low'}
                                                    {entry.upstreamVendor ? ` · ${entry.upstreamVendor}` : ''}
                                                </p>
                                            </div>
                                            <div className='flex flex-wrap items-center gap-2'>
                                                <Button
                                                    type='button'
                                                    variant='ghost'
                                                    size='sm'
                                                    onClick={() => catalog.restoreModelCatalogEntryAuto(entry.id)}
                                                    className='min-h-[36px] rounded-xl'>
                                                    <LocalizedMessage id='settings.catalog.restoreAuto' />
                                                </Button>
                                                <Button
                                                    type='button'
                                                    variant='ghost'
                                                    size='icon'
                                                    onClick={() =>
                                                        catalog.updateModelCatalogEntryEnabled(entry.id, !entry.enabled)
                                                    }
                                                    className='text-muted-foreground h-9 w-9 hover:bg-red-500/10 hover:text-red-600'
                                                    aria-label={t('settings.catalog.toggleModelAria', { model: entry.id })}>
                                                    {entry.enabled === false ? (
                                                        <EyeOff className='h-4 w-4' />
                                                    ) : (
                                                        <Eye className='h-4 w-4' />
                                                    )}
                                                </Button>
                                            </div>
                                        </div>
                                        <div className='flex flex-wrap gap-2 text-xs'>
                                            {entry.source === 'remote'
                                                ? statusBadge(sourceLabel, 'blue')
                                                : entry.source === 'custom'
                                                  ? statusBadge(sourceLabel, 'green')
                                                  : statusBadge(sourceLabel, 'amber')}
                                            {entry.enabled === false
                                                ? statusBadge(t('settings.modelCatalog.status.disabled'), 'amber')
                                                : statusBadge(t('admin.publicActions.status.enabled'), 'green')}
                                            {entry.capabilityConfidence === 'low' &&
                                                statusBadge(t('settings.modelCatalog.status.unclassified'), 'amber')}
                                            {entry.modelFamily && statusBadge(entry.modelFamily, 'blue')}
                                        </div>
                                        <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
                                            {MODEL_CATALOG_TASK_OPTIONS.filter((option) => option.value !== 'all').map(
                                                (option) => {
                                                    const task = option.value as ModelTaskCapability;
                                                    return (
                                                        <div key={task} className='flex items-center gap-2'>
                                                            <Checkbox
                                                                id={`catalog-task-${entry.id}-${task}`}
                                                                checked={entry.capabilities.tasks.includes(task)}
                                                                onCheckedChange={(checked) =>
                                                                    catalog.updateModelCatalogEntryTask(
                                                                        entry.id,
                                                                        task,
                                                                        checked
                                                                    )
                                                                }
                                                            />
                                                            <Label
                                                                htmlFor={`catalog-task-${entry.id}-${task}`}
                                                                className='text-muted-foreground cursor-pointer truncate text-xs'>
                                                                {modelCatalogTaskLabel(task)}
                                                            </Label>
                                                        </div>
                                                    );
                                                }
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>
                ))}

                {catalog.filteredModelCatalogEntries.length === 0 && (
                    <p className='border-border bg-background/60 text-muted-foreground rounded-xl border border-dashed p-4 text-sm'>
                        <LocalizedMessage id='settings.catalog.noCatalogItemsMatchClearFiltersOrRefresh' />
                    </p>
                )}
            </div>

            <ProviderSection
                title={t('settings.catalog.customModelCapabilityOverrides')}
                description={t('settings.catalog.customModelIdsCanStillOverrideSizeCapabilities')}
                icon={<Sparkles className='h-4 w-4' />}>
                <p className='rounded-xl border border-violet-500/20 bg-violet-500/10 p-3 text-xs leading-5 text-violet-900 dark:text-violet-100'>
                    <LocalizedMessage id='settings.catalog.toAddModelsRefreshOrAddThemManually' />
                </p>

                {draft.customImageModels.length > 0 ? (
                    <div className='space-y-2'>
                        {draft.customImageModels.map((model) => (
                            <div
                                key={model.id}
                                className='border-border bg-background/70 space-y-3 rounded-xl border p-3'>
                                <div className='flex flex-col gap-2 sm:flex-row sm:items-center'>
                                    <div className='min-w-0 flex-1'>
                                        <p className='text-foreground truncate font-mono text-sm'>{model.id}</p>
                                        <p className='text-muted-foreground text-xs'>
                                            {getProviderLabel(model.provider)}
                                        </p>
                                    </div>
                                    <span className='bg-muted text-muted-foreground rounded-full px-2 py-1 text-xs'>
                                        {model.instanceId
                                            ? t('settings.catalog.boundToInstance', { instance: model.instanceId })
                                            : t('settings.catalog.globalCustom')}
                                    </span>
                                    <Button
                                        type='button'
                                        variant='ghost'
                                        size='icon'
                                        onClick={() => catalog.removeCustomModel(model.id)}
                                        className='text-muted-foreground h-9 w-9 hover:bg-red-500/10 hover:text-red-600'
                                        aria-label={t('settings.catalog.deleteModelAria', { model: model.id })}>
                                        <Trash2 className='h-4 w-4' />
                                    </Button>
                                </div>
                                <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
                                    {(
                                        [
                                            ['supportsCustomSize', t('settings.catalog.allowCustomSize')],
                                            ['supportsEditing', t('settings.catalog.supportsImageEditing')],
                                            ['supportsMask', t('settings.catalog.supportsMask')],
                                            ['supportsQuality', t('settings.catalog.supportsQuality')],
                                            ['supportsOutputFormat', t('settings.catalog.supportsOutputFormat')],
                                            ['supportsBackground', t('settings.catalog.supportsBackground')],
                                            ['supportsModeration', t('settings.catalog.supportsModeration')],
                                            ['supportsCompression', t('settings.catalog.supportsCompression')],
                                            ['supportsStreaming', t('settings.catalog.supportsStreamingPreview')]
                                        ] as const
                                    ).map(([capability, label]) => (
                                        <div key={capability} className='flex items-center gap-2'>
                                            <Checkbox
                                                id={`custom-${capability}-${model.id}`}
                                                checked={model.capabilities?.[capability] === true}
                                                onCheckedChange={(checked) =>
                                                    catalog.updateCustomModelCapability(model.id, capability, checked)
                                                }
                                            />
                                            <Label
                                                htmlFor={`custom-${capability}-${model.id}`}
                                                className='text-muted-foreground cursor-pointer text-xs'>
                                                {label}
                                            </Label>
                                        </div>
                                    ))}
                                </div>
                                <div className='grid gap-2 sm:grid-cols-4'>
                                    <Input
                                        value={model.defaultSize ?? ''}
                                        onChange={(event) =>
                                            catalog.updateCustomModelDefaultSize(model.id, event.target.value)
                                        }
                                        placeholder={t('settings.catalog.defaultSize2kOr2048x2048')}
                                        className='bg-background text-foreground h-9 rounded-xl text-xs sm:col-span-1'
                                    />
                                    <Input
                                        value={model.sizePresets?.square ?? ''}
                                        onChange={(event) =>
                                            catalog.updateCustomModelSizePreset(model.id, 'square', event.target.value)
                                        }
                                        placeholder={t('settings.catalog.square2048x2048')}
                                        className='bg-background text-foreground h-9 rounded-xl text-xs'
                                    />
                                    <Input
                                        value={model.sizePresets?.landscape ?? ''}
                                        onChange={(event) =>
                                            catalog.updateCustomModelSizePreset(
                                                model.id,
                                                'landscape',
                                                event.target.value
                                            )
                                        }
                                        placeholder={t('settings.catalog.landscape2560x1440')}
                                        className='bg-background text-foreground h-9 rounded-xl text-xs'
                                    />
                                    <Input
                                        value={model.sizePresets?.portrait ?? ''}
                                        onChange={(event) =>
                                            catalog.updateCustomModelSizePreset(
                                                model.id,
                                                'portrait',
                                                event.target.value
                                            )
                                        }
                                        placeholder={t('settings.catalog.portrait1440x2560')}
                                        className='bg-background text-foreground h-9 rounded-xl text-xs'
                                    />
                                </div>
                                <p className='text-muted-foreground text-xs'>
                                    <LocalizedMessage id='settings.catalog.customModelsCanOverrideCapabilitiesDefaultSizesAnd' />
                                </p>
                            </div>
                        ))}
                    </div>
                ) : (
                    <p className='border-border bg-background/60 text-muted-foreground rounded-xl border border-dashed p-3 text-sm'>
                        <LocalizedMessage id='settings.catalog.noCustomModelsYetBuiltInModelsWill' />
                    </p>
                )}
            </ProviderSection>
        </div>
    );
}
