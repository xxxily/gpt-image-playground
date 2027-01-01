'use client';

import { LocalizedMessage } from '@/components/localized-message';
import {
    IMAGE_PROVIDER_ENDPOINT_TEMPLATES,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { IMAGE_PROVIDER_ORDER, getAllImageModels, getProviderLabel } from '@/lib/model-registry';
import { getImageEndpoints } from '@/lib/provider-model-catalog';
import { ArrowLeft, Cpu, Plus } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function ImageEndpointsPanel({ controller }: SettingsPanelProps) {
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
                {t('settings.imageEndpoints.notice')}
            </div>

            <div className='flex flex-wrap gap-2'>
                <Button
                    type='button'
                    variant='outline'
                    onClick={() => {
                        draft.setNewUnifiedProviderTemplateKey(
                            getProviderEndpointTemplateKey(IMAGE_PROVIDER_ENDPOINT_TEMPLATES[0])
                        );
                        draft.setSettingsView('provider-endpoints');
                    }}
                    className='min-h-[44px] rounded-xl'>
                    <Plus className='h-4 w-4' />
                    {t('settings.endpoints.addButton')}
                </Button>
                {statusBadge(
                    t('settings.providers.endpointBadge', { count: String(catalog.imageProviderEndpoints.length) }),
                    'blue'
                )}
            </div>

            <div className='space-y-3'>
                {IMAGE_PROVIDER_ORDER.map((provider) => {
                    const endpoints = getImageEndpoints(draft.providerEndpoints, provider);
                    const template = IMAGE_PROVIDER_ENDPOINT_TEMPLATES.find((item) => item.imageProvider === provider);
                    const title = template?.title || getProviderLabel(provider);
                    const description = template?.descriptionKey
                        ? t(template.descriptionKey)
                        : getProviderLabel(provider);
                    return (
                        <ProviderSection
                            key={provider}
                            title={title}
                            description={`${description} · ${endpoints.length} ${t('settings.endpoints.countUnit')}`}
                            icon={<Cpu className='h-4 w-4' />}
                            defaultOpen={provider === 'openai'}>
                            <div className='space-y-3'>
                                {endpoints.map((endpoint) => {
                                    const allModels = getAllImageModels(draft.customImageModels).filter((model) => {
                                        if (model.provider !== provider) return false;
                                        if (!model.custom || !model.instanceId) return true;
                                        return model.instanceId === endpoint.id;
                                    });
                                    const selectedModelIds = new Set(
                                        endpoint.modelIds && endpoint.modelIds.length > 0
                                            ? endpoint.modelIds
                                            : allModels.map((model) => model.id)
                                    );
                                    const catalogModelCount = draft.modelCatalog.filter(
                                        (entry) => entry.providerEndpointId === endpoint.id
                                    ).length;
                                    const isDefault = Boolean(endpoint.isDefault);
                                    return catalog.renderProviderEndpointCard(endpoint, {
                                        selectedModelCount: selectedModelIds.size,
                                        totalModelCount: Math.max(allModels.length, catalogModelCount),
                                        removeDisabled: endpoints.length <= 1,
                                        summaryDescription: t('settings.modelManager.imageSummaryDescription'),
                                        badges: (
                                            <>
                                                {isDefault
                                                    ? statusBadge(t('common.default'), 'green')
                                                    : statusBadge(t('settings.general.switchable'), 'blue')}
                                            </>
                                        ),
                                        extraActions: !isDefault ? (
                                            <Button
                                                type='button'
                                                variant='outline'
                                                size='sm'
                                                onClick={() => catalog.setDefaultImageEndpoint(endpoint.id)}
                                                className='min-h-[36px] rounded-xl'>
                                                <LocalizedMessage id='settings.general.setAsDefault' />
                                            </Button>
                                        ) : undefined
                                    });
                                })}
                            </div>
                        </ProviderSection>
                    );
                })}
            </div>
        </div>
    );
}
