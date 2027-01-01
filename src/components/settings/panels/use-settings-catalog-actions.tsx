'use client';

import { getCatalogEntryBindingOption } from '@/components/settings/model-catalog-utils';
import { mergeManagedModelOptions, normalizeModelIds, type ManagedModelOption } from '@/components/settings/model-manager';
import { ProviderEndpointCard } from '@/components/settings/provider-endpoint-card';
import {
    PROVIDER_ENDPOINT_TEMPLATES,
    TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import { ensureCatalogEntryTaskCapability } from '@/lib/provider-model-binding';
import {
    createCustomModelCatalogEntry,
    getCatalogEntryId,
    type ModelTaskCapability,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import * as React from 'react';
import type { ProviderEndpointCardRenderOptions, SettingsDraftHook, Translate } from './types';
import { useSettingsCatalogSelectors } from './use-settings-catalog-selectors';
import { useSettingsEndpointActions } from './use-settings-endpoint-actions';

export function useSettingsCatalogActions(draft: SettingsDraftHook, t: Translate) {
    const selectors = useSettingsCatalogSelectors(draft, t);
    const endpoints = useSettingsEndpointActions(draft, t);
    const {
        openProviderEndpointModelManager,
        refreshUnifiedProviderEndpointModels,
        removeUnifiedProviderEndpoint,
        updateUnifiedProviderEndpoint
    } = endpoints;
    const {
        setProviderEndpoints,
        modelCatalog,
        setModelCatalog,
        modelTaskDefaultCatalogEntryIds,
        setModelTaskDefaultCatalogEntryIds,
        providerModelRefreshStatus,
        setModelManagerDialog,
        setPromptModelSelectionEndpointIds,
        setNewUnifiedProviderTemplateKey,
        unifiedProviderApiKeyVisibility,
        setUnifiedProviderApiKeyVisibility,
        setVisionTextModelSelectionEndpointId,
        setSettingsView
    } = draft;

    const renderProviderEndpointCard = React.useCallback(
        (endpoint: ProviderEndpoint, options: ProviderEndpointCardRenderOptions = {}) => {
            const endpointEntries = modelCatalog.filter((entry) => entry.providerEndpointId === endpoint.id);
            const status = providerModelRefreshStatus[endpoint.id];
            return (
                <ProviderEndpointCard
                    key={endpoint.id}
                    endpoint={endpoint}
                    apiKeyVisible={unifiedProviderApiKeyVisibility[endpoint.id] === true}
                    onApiKeyVisibleChange={() => {
                        setUnifiedProviderApiKeyVisibility((current) => ({
                            ...current,
                            [endpoint.id]: !current[endpoint.id]
                        }));
                    }}
                    onNameChange={(value) => updateUnifiedProviderEndpoint(endpoint.id, { name: value })}
                    onApiKeyChange={(value) => updateUnifiedProviderEndpoint(endpoint.id, { apiKey: value })}
                    onBaseUrlChange={(value) => updateUnifiedProviderEndpoint(endpoint.id, { apiBaseUrl: value })}
                    onManageModels={() => openProviderEndpointModelManager(endpoint)}
                    onRemove={() => removeUnifiedProviderEndpoint(endpoint.id)}
                    removeDisabled={options.removeDisabled}
                    loading={status?.loading}
                    statusMessage={status?.message}
                    statusTone={status?.tone}
                    selectedModelCount={options.selectedModelCount ?? endpoint.modelIds?.length ?? 0}
                    totalModelCount={options.totalModelCount ?? endpointEntries.length}
                    summaryDescription={
                        options.summaryDescription || t('settings.modelManager.endpointSummaryDescription')
                    }
                    badges={options.badges}
                    extraActions={options.extraActions}
                    t={t}
                />
            );
        },
        [
            modelCatalog,
            openProviderEndpointModelManager,
            providerModelRefreshStatus,
            removeUnifiedProviderEndpoint,
            setUnifiedProviderApiKeyVisibility,
            t,
            unifiedProviderApiKeyVisibility,
            updateUnifiedProviderEndpoint
        ]
    );

    const bindModelIdToTask = React.useCallback(
        (task: ModelTaskCapability, endpoint: ProviderEndpoint, rawModelId: string, option?: ManagedModelOption) => {
            const modelId = rawModelId.trim();
            if (!modelId) return;
            const fallbackEntryId = getCatalogEntryId(endpoint.id, modelId);
            const selectedEntryId = option?.id && !option.id.startsWith('manual:') ? option.id : fallbackEntryId;
            setProviderEndpoints((current) =>
                current.map((item) =>
                    item.id === endpoint.id && Array.isArray(item.modelIds) && item.modelIds.length > 0
                        ? { ...item, modelIds: normalizeModelIds([...item.modelIds, modelId]) }
                        : item
                )
            );
            setModelCatalog((current) => {
                const existing = current.find(
                    (entry) =>
                        entry.id === selectedEntryId ||
                        (entry.providerEndpointId === endpoint.id && entry.rawModelId === modelId)
                );
                const created =
                    existing ||
                    createCustomModelCatalogEntry(endpoint, modelId, {
                        displayLabel:
                            option?.metadata?.displayLabel ||
                            (option?.label && option.label !== modelId ? option.label : undefined),
                        upstreamVendor: option?.metadata?.upstreamVendor
                    });
                if (!created) return current;
                const boundEntry = ensureCatalogEntryTaskCapability({ ...created, enabled: true }, task);
                return [...current.filter((entry) => entry.id !== boundEntry.id), boundEntry];
            });
            setModelTaskDefaultCatalogEntryIds((current) => ({ ...current, [task]: selectedEntryId }));
            setPromptModelSelectionEndpointIds((current) => ({ ...current, [task]: endpoint.id }));
            if (task === 'vision.text') setVisionTextModelSelectionEndpointId(endpoint.id);
        },
        [
            setModelCatalog,
            setModelTaskDefaultCatalogEntryIds,
            setPromptModelSelectionEndpointIds,
            setProviderEndpoints,
            setVisionTextModelSelectionEndpointId
        ]
    );

    const openTaskBindingModelManager = React.useCallback(
        (task: ModelTaskCapability, endpoint: ProviderEndpoint, options: { autoRefresh?: boolean } = {}) => {
            const selectedEntryId = modelTaskDefaultCatalogEntryIds[task];
            const selectedEntry = selectedEntryId
                ? (modelCatalog.find((entry) => entry.id === selectedEntryId) ?? null)
                : null;
            const selectedModelIds =
                selectedEntry && selectedEntry.providerEndpointId === endpoint.id ? [selectedEntry.rawModelId] : [];
            const selectedSet = new Set(selectedModelIds);
            const endpointEntries = modelCatalog.filter((entry) => entry.providerEndpointId === endpoint.id);
            const managedOptions = mergeManagedModelOptions(
                endpointEntries.map((entry) => getCatalogEntryBindingOption(entry, endpoint, selectedSet, task, t))
            );
            setModelManagerDialog({
                open: true,
                endpointId: endpoint.id,
                selectionMode: 'single',
                optionMode: 'binding',
                bindingTask: task,
                requireSelection: true,
                title: t('settings.modelBinding.dialogTitle', { name: endpoint.name }),
                description: t('settings.modelBinding.dialogDescription'),
                options: managedOptions,
                selectedModelIds,
                allowManualModels: true,
                emptyMessage: t('settings.modelBinding.dialogEmpty'),
                onRefresh: () => refreshUnifiedProviderEndpointModels(endpoint),
                onConfirm: (modelIds, optionsSnapshot) => {
                    const modelId = modelIds[0]?.trim();
                    if (!modelId) return;
                    bindModelIdToTask(
                        task,
                        endpoint,
                        modelId,
                        optionsSnapshot.find((item) => item.modelId === modelId)
                    );
                }
            });
            if (options.autoRefresh !== false) {
                void refreshUnifiedProviderEndpointModels(endpoint);
            }
        },
        [
            bindModelIdToTask,
            modelCatalog,
            modelTaskDefaultCatalogEntryIds,
            refreshUnifiedProviderEndpointModels,
            setModelManagerDialog,
            t
        ]
    );

    const handleAddPromptBindingEndpoint = React.useCallback(() => {
        setNewUnifiedProviderTemplateKey(getProviderEndpointTemplateKey(TEXT_PROVIDER_ENDPOINT_TEMPLATES[0]));
        setSettingsView('provider-endpoints');
    }, [setNewUnifiedProviderTemplateKey, setSettingsView]);

    const handleManagePromptBindingEndpoint = React.useCallback(
        (endpoint: ProviderEndpoint) => {
            setNewUnifiedProviderTemplateKey(
                getProviderEndpointTemplateKey(
                    PROVIDER_ENDPOINT_TEMPLATES.find(
                        (template) => template.kind === endpoint.provider && template.protocol === endpoint.protocol
                    ) ?? TEXT_PROVIDER_ENDPOINT_TEMPLATES[0]
                )
            );
            setSettingsView('provider-endpoints');
        },
        [setNewUnifiedProviderTemplateKey, setSettingsView]
    );

    return {
        ...selectors,
        ...endpoints,
        renderProviderEndpointCard,
        bindModelIdToTask,
        openTaskBindingModelManager,
        handleAddPromptBindingEndpoint,
        handleManagePromptBindingEndpoint
    };
}
