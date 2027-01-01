import type { ProviderEndpointTemplate } from '@/components/settings/provider-endpoint-templates';
import type { InitialConfig } from '@/components/settings/settings-config-state';
import type { SettingsView } from '@/components/settings/settings-view-meta';
import type { AppConfigPartialUpdate } from '@/lib/config';
import type { ConfigurationGuidanceTarget } from '@/lib/configuration-guidance';
import type { AppLanguage } from '@/lib/i18n/language';
import type { PromptPolishThinkingEffortFormat } from '@/lib/prompt-polish-core';
import type {
    ModelCatalogEntry,
    ModelTaskDefaultCatalogEntryIds,
    ProviderEndpoint
} from '@/lib/provider-model-catalog';
import type { PublicRuntimeConfig } from '@/lib/public-runtime-config';
import type * as React from 'react';

export type Translate = (
    key: string,
    params?: Record<string, string | number | boolean | null | undefined>
) => string;

export type SettingsOpenTarget = ({ view: SettingsView; nonce: number } & Partial<ConfigurationGuidanceTarget>) | null;

export type SettingsDialogProps = {
    onConfigChange: (config: AppConfigPartialUpdate) => void;
    openTarget?: SettingsOpenTarget;
};

export type ProviderModelRefreshStatus = Record<
    string,
    { loading?: boolean; message?: string; tone?: 'success' | 'error' | 'info' }
>;

export type PromptPolishModelSelectionTask = 'prompt.polish' | 'prompt.batchPlan';

export type UnifiedProviderEndpointAddition = {
    id: string;
    providerEndpoints: ProviderEndpoint[];
    modelCatalog: ModelCatalogEntry[];
    taskDefaults: ModelTaskDefaultCatalogEntryIds;
};

export type SaveSettingsOptions = {
    endpointAddition?: UnifiedProviderEndpointAddition;
};

export type ProviderEndpointCardRenderOptions = {
    removeDisabled?: boolean;
    selectedModelCount?: number;
    totalModelCount?: number;
    summaryDescription?: string;
    badges?: React.ReactNode;
    extraActions?: React.ReactNode;
};

export type EndpointTemplateWithStatus = ProviderEndpointTemplate & {
    supportedByDiscovery: boolean;
    hasEndpoint: boolean;
};

export type ProviderEndpointCategoryGroup = {
    key: 'text' | 'image' | 'video';
    title: string;
    description: string;
    templates: readonly ProviderEndpointTemplate[];
    endpoints: ProviderEndpoint[];
};

export type SettingsPanelProps = {
    controller: SettingsController;
};

export type SettingsDraftHook = ReturnType<typeof import('./use-settings-draft').useSettingsDraft>;
export type SettingsCatalogHook = ReturnType<
    typeof import('./use-settings-catalog-actions').useSettingsCatalogActions
>;
export type SettingsPersistenceHook = ReturnType<
    typeof import('./use-settings-persistence').useSettingsPersistence
>;

export type SettingsController = {
    language: AppLanguage;
    t: Translate;
    hasLegacyConfigBackup: boolean;
    apiKeyPurchaseCta: PublicRuntimeConfig['apiKeyPurchaseCta'];
    draft: SettingsDraftHook;
    catalog: SettingsCatalogHook;
    persistence: SettingsPersistenceHook;
};

export const POLISHING_THINKING_FORMAT_LABEL_KEYS: Record<PromptPolishThinkingEffortFormat, string> = {
    openai: 'settings.modelBinding.familyOpenAI',
    anthropic: 'settings.modelBinding.familyAnthropic',
    both: 'settings.polish.compatibilityMode'
};

export type SettingsHydrationSnapshot = {
    initialConfig: InitialConfig;
    providerEndpoints: ProviderEndpoint[];
    modelCatalog: ModelCatalogEntry[];
    taskDefaults: ModelTaskDefaultCatalogEntryIds;
};

export type AddNoticeFn = ReturnType<typeof import('@/components/notice-provider').useNotice>['addNotice'];
