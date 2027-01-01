'use client';

import {
    getProviderEndpointTemplateByKey,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import { SecretInput } from '@/components/settings/secret-input';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { ExternalLink } from '@/components/ui/external-link';
import { Input } from '@/components/ui/input';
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
import {
    getImageEndpoints,
    getImageProviderForEndpoint,
    supportsProviderModelDiscovery
} from '@/lib/provider-model-catalog';
import { ArrowLeft, Cpu, Plus, Radio, Sparkles } from 'lucide-react';
import * as React from 'react';
import type { SettingsPanelProps } from './types';

export function ProviderEndpointsPanel({ controller }: SettingsPanelProps) {
    const { t, apiKeyPurchaseCta, draft, catalog } = controller;

    return (
        <div className='space-y-4'>
            <Button
                type='button'
                variant='ghost'
                onClick={() => draft.setSettingsView('providers')}
                className='text-muted-foreground hover:bg-accent hover:text-foreground min-h-[44px] rounded-xl px-3'>
                <ArrowLeft className='h-4 w-4' />
                {t('settings.endpoints.backToProviders')}
            </Button>
            <div className='rounded-2xl border border-violet-500/20 bg-violet-500/10 p-4 text-sm leading-6 text-violet-950 dark:text-violet-100'>
                {t('settings.providerEndpoints.notice')}
            </div>

            <ProviderSection
                title={t('settings.endpoints.addTitle')}
                description={t('settings.endpoints.addDescription')}
                icon={<Plus className='h-4 w-4' />}
                defaultOpen>
                <div className='grid gap-3 md:grid-cols-[1.4fr_1fr]'>
                    <Select
                        value={draft.newUnifiedProviderTemplateKey}
                        onValueChange={draft.setNewUnifiedProviderTemplateKey}>
                        <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
                            <SelectValue placeholder={t('settings.endpoints.templatePlaceholder')} />
                        </SelectTrigger>
                        <SelectContent>
                            {catalog.providerEndpointCategoryGroups.map((group, index) => (
                                <React.Fragment key={group.key}>
                                    {index > 0 && <SelectSeparator />}
                                    <SelectGroup>
                                        <SelectLabel>{group.title}</SelectLabel>
                                        {group.templates.map((template) => (
                                            <SelectItem
                                                key={getProviderEndpointTemplateKey(template)}
                                                value={getProviderEndpointTemplateKey(template)}>
                                                {template.title}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                </React.Fragment>
                            ))}
                        </SelectContent>
                    </Select>
                    <Input
                        value={draft.newUnifiedProviderName}
                        onChange={(event) => draft.setNewUnifiedProviderName(event.target.value)}
                        placeholder={t('settings.endpoints.namePlaceholder')}
                        className='bg-background text-foreground h-10 rounded-xl'
                    />
                </div>
                <div className='grid gap-3 md:grid-cols-2'>
                    <SecretInput
                        id='new-unified-provider-api-key'
                        value={draft.newUnifiedProviderApiKey}
                        onChange={draft.setNewUnifiedProviderApiKey}
                        visible={draft.newUnifiedProviderApiKeyVisible}
                        onVisibleChange={() => draft.setNewUnifiedProviderApiKeyVisible((value) => !value)}
                        placeholder='API Key'
                    />
                    <Input
                        value={draft.newUnifiedProviderApiBaseUrl}
                        onChange={(event) => draft.setNewUnifiedProviderApiBaseUrl(event.target.value)}
                        placeholder={
                            getProviderEndpointTemplateByKey(draft.newUnifiedProviderTemplateKey)?.baseUrlPlaceholder ||
                            'https://api.openai.com/v1'
                        }
                        className='bg-background text-foreground h-10 rounded-xl'
                    />
                </div>
                <div className='flex flex-wrap gap-2'>
                    <Button
                        type='button'
                        onClick={catalog.addUnifiedProviderEndpoint}
                        className='bg-primary text-primary-foreground hover:bg-primary/90 min-h-[44px] rounded-xl'>
                        <Plus className='h-4 w-4' />
                        {t('settings.endpoints.addButton')}
                    </Button>
                    <div className='text-muted-foreground flex flex-wrap items-center gap-2 text-xs'>
                        {statusBadge(
                            t('settings.endpoints.configuredCount', { count: String(draft.providerEndpoints.length) }),
                            'green'
                        )}
                        {statusBadge(
                            t('settings.endpoints.discoveryCount', {
                                count: String(
                                    catalog.providerEndpointTemplates.filter((template) => template.supportedByDiscovery)
                                        .length
                                )
                            }),
                            'blue'
                        )}
                        {apiKeyPurchaseCta && (
                            <ExternalLink
                                href={apiKeyPurchaseCta.url}
                                onClick={(event) => event.stopPropagation()}
                                className='text-destructive hover:text-destructive/80 focus-visible:ring-destructive/50 inline-flex w-fit rounded px-0.5 font-medium underline underline-offset-2 focus-visible:ring-1 focus-visible:outline-none'
                                aria-label={apiKeyPurchaseCta.label}
                                data-i18n-skip='true'>
                                {apiKeyPurchaseCta.label}
                            </ExternalLink>
                        )}
                    </div>
                </div>
            </ProviderSection>

            <div className='space-y-4'>
                {catalog.providerEndpointCategoryGroups.map((group) => (
                    <ProviderSection
                        key={group.key}
                        title={group.title}
                        description={`${group.description} · ${group.endpoints.length} ${t('settings.endpoints.countUnit')}`}
                        icon={
                            group.key === 'video' ? (
                                <Radio className='h-4 w-4' />
                            ) : group.key === 'image' ? (
                                <Cpu className='h-4 w-4' />
                            ) : (
                                <Sparkles className='h-4 w-4' />
                            )
                        }>
                        <div className='flex flex-wrap items-center gap-2'>
                            {statusBadge(
                                t('settings.endpoints.configuredCount', { count: String(group.endpoints.length) }),
                                group.endpoints.length > 0 ? 'green' : 'amber'
                            )}
                            {statusBadge(
                                t('settings.endpoints.discoveryCount', {
                                    count: String(
                                        group.templates.filter((template) =>
                                            supportsProviderModelDiscovery(template.protocol)
                                        ).length
                                    )
                                }),
                                'blue'
                            )}
                        </div>
                        {group.endpoints.length === 0 ? (
                            <p className='text-muted-foreground border-border bg-background/60 rounded-xl border border-dashed p-3 text-xs'>
                                {t('settings.endpoints.emptyGroup')}
                            </p>
                        ) : (
                            <div className='space-y-3'>
                                {group.endpoints.map((endpoint) => {
                                    const imageProvider = getImageProviderForEndpoint(endpoint);
                                    const endpointEntries = draft.modelCatalog.filter(
                                        (entry) => entry.providerEndpointId === endpoint.id
                                    );
                                    const selectedModelCount = imageProvider
                                        ? endpoint.modelIds?.length || endpointEntries.length
                                        : (endpoint.modelIds?.length ?? 0);
                                    const removeDisabled = imageProvider
                                        ? getImageEndpoints(draft.providerEndpoints, imageProvider).length <= 1
                                        : false;
                                    const hasTextModel = endpointEntries.some((entry) =>
                                        entry.capabilities.tasks.some(
                                            (task) =>
                                                task === 'text.generate' ||
                                                task === 'prompt.polish' ||
                                                task === 'prompt.batchPlan'
                                        )
                                    );
                                    const hasImageModel = endpointEntries.some((entry) =>
                                        entry.capabilities.tasks.some((task) => task.startsWith('image.'))
                                    );
                                    const hasVideoModel = endpointEntries.some((entry) =>
                                        entry.capabilities.tasks.some((task) => task.startsWith('video.'))
                                    );
                                    const capabilityBadge =
                                        group.key === 'text'
                                            ? hasTextModel
                                                ? statusBadge(t('settings.endpoints.textReady'), 'green')
                                                : statusBadge(t('settings.endpoints.needsModels'), 'amber')
                                            : group.key === 'image'
                                              ? hasImageModel
                                                  ? statusBadge(t('settings.endpoints.imageReady'), 'green')
                                                  : statusBadge(t('settings.endpoints.needsModels'), 'amber')
                                              : hasVideoModel
                                                ? statusBadge(t('settings.endpoints.videoReady'), 'green')
                                                : statusBadge(t('settings.endpoints.needsModels'), 'amber');
                                    return catalog.renderProviderEndpointCard(endpoint, {
                                        selectedModelCount,
                                        totalModelCount: endpointEntries.length,
                                        removeDisabled,
                                        badges: (
                                            <>
                                                {capabilityBadge}
                                                {endpoint.enabled === false
                                                    ? statusBadge(t('settings.modelCatalog.status.disabled'), 'amber')
                                                    : null}
                                            </>
                                        )
                                    });
                                })}
                            </div>
                        )}
                    </ProviderSection>
                ))}
            </div>
        </div>
    );
}
