'use client';

import type { SettingsView } from '@/components/settings/settings-view-meta';
import { ProvidersView } from '@/components/settings/views/providers-view';
import * as React from 'react';
import { BatchConfigPanel } from './batch-config-panel';
import { ImageEndpointsPanel } from './image-endpoints-panel';
import { MainSettingsPanel } from './main-panel';
import { ModelCatalogPanel } from './model-catalog-panel';
import { PolishPromptsPanel } from './polish-prompts-panel';
import { ProviderEndpointsPanel } from './provider-endpoints-panel';
import type { SettingsController, SettingsPanelProps } from './types';
import { VideoEndpointsPanel } from './video-endpoints-panel';
import { VisionTextPanel } from './vision-text-panel';

function ProvidersOverviewPanel({ controller }: SettingsPanelProps) {
    const { t, draft, catalog } = controller;
    return (
        <ProvidersView
            t={t}
            endpointCount={draft.providerEndpoints.length}
            imageEndpointCount={catalog.imageProviderEndpoints.length}
            videoEndpointCount={catalog.videoProviderEndpoints.length}
            modelCatalogCount={draft.modelCatalog.length}
            onViewChange={draft.setSettingsView}
        />
    );
}

export const SETTINGS_VIEW_REGISTRY: Record<SettingsView, React.ComponentType<SettingsPanelProps>> = {
    main: MainSettingsPanel,
    providers: ProvidersOverviewPanel,
    'provider-endpoints': ProviderEndpointsPanel,
    'image-endpoints': ImageEndpointsPanel,
    'video-endpoints': VideoEndpointsPanel,
    'vision-text': VisionTextPanel,
    'model-catalog': ModelCatalogPanel,
    'polish-prompts': PolishPromptsPanel,
    'batch-config': BatchConfigPanel
};

export function SettingsActiveView({ view, controller }: { view: SettingsView; controller: SettingsController }) {
    return React.createElement(SETTINGS_VIEW_REGISTRY[view] ?? SETTINGS_VIEW_REGISTRY.main, { controller });
}
