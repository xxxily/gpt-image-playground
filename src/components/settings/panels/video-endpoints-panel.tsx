'use client';

import {
    VIDEO_PROVIDER_ENDPOINT_TEMPLATES,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Globe, Plus } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function VideoEndpointsPanel({ controller }: SettingsPanelProps) {
    const { t, draft, catalog } = controller;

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
                {t('settings.videoEndpoints.notice')}
            </div>

            <div className='flex flex-wrap gap-2'>
                <Button
                    type='button'
                    variant='outline'
                    onClick={() => {
                        draft.setNewUnifiedProviderTemplateKey(
                            getProviderEndpointTemplateKey(VIDEO_PROVIDER_ENDPOINT_TEMPLATES[0])
                        );
                        draft.setSettingsView('provider-endpoints');
                    }}
                    className='min-h-[44px] rounded-xl'>
                    <Plus className='h-4 w-4' />
                    {t('settings.endpoints.addButton')}
                </Button>
                {statusBadge(
                    t('settings.providers.endpointBadge', { count: String(catalog.videoProviderEndpoints.length) }),
                    'blue'
                )}
                {statusBadge(
                    t('settings.endpoints.discoveryCount', {
                        count: String(
                            catalog.videoEndpointTemplates.filter((template) => template.supportedByDiscovery).length
                        )
                    }),
                    'green'
                )}
            </div>

            <div className='space-y-4'>
                {catalog.videoEndpointTemplates.map((template) => {
                    const endpoints = draft.providerEndpoints.filter(
                        (endpoint) => endpoint.provider === template.kind && endpoint.protocol === template.protocol
                    );
                    return (
                        <ProviderSection
                            key={getProviderEndpointTemplateKey(template)}
                            title={template.title}
                            description={`${t(template.descriptionKey)} · ${endpoints.length} ${t('settings.endpoints.countUnit')}`}
                            icon={<Globe className='h-4 w-4' />}
                            defaultOpen={template.hasEndpoint}>
                            <div className='flex flex-wrap items-center gap-2'>
                                {template.adapterStatus === 'implemented'
                                    ? statusBadge(t('settings.endpoints.adapterImplemented'), 'green')
                                    : statusBadge(t('settings.endpoints.adapterPending'), 'amber')}
                                {template.supportedByDiscovery
                                    ? statusBadge(t('settings.endpoints.discoveryReady'), 'blue')
                                    : statusBadge(t('settings.endpoints.manualModelOnly'), 'amber')}
                            </div>
                            {endpoints.length === 0 ? (
                                <p className='text-muted-foreground border-border bg-background/60 rounded-xl border border-dashed p-3 text-xs'>
                                    {t('settings.endpoints.emptyTemplate')}
                                </p>
                            ) : (
                                <div className='space-y-4'>
                                    {endpoints.map((endpoint) => {
                                        const endpointEntries = draft.modelCatalog.filter(
                                            (entry) => entry.providerEndpointId === endpoint.id
                                        );
                                        const selectedModelCount = endpoint.modelIds?.length ?? 0;
                                        const hasRealVideoModels = (endpoint.modelIds ?? []).some((modelId) =>
                                            endpointEntries.some(
                                                (entry) =>
                                                    entry.rawModelId === modelId &&
                                                    entry.capabilities.tasks.some((task) => task.startsWith('video.'))
                                            )
                                        );
                                        return catalog.renderProviderEndpointCard(endpoint, {
                                            selectedModelCount,
                                            totalModelCount: endpointEntries.length,
                                            summaryDescription: t('settings.modelManager.videoSummaryDescription'),
                                            badges: hasRealVideoModels
                                                ? statusBadge(t('settings.endpoints.videoReady'), 'green')
                                                : statusBadge(t('settings.endpoints.needsModels'), 'amber')
                                        });
                                    })}
                                </div>
                            )}
                        </ProviderSection>
                    );
                })}
            </div>
        </div>
    );
}
