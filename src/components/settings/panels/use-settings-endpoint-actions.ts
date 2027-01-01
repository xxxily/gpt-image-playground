'use client';

import {
    getCatalogEntryBindingOption,
    getCatalogEntryManagedOption
} from '@/components/settings/model-catalog-utils';
import { mergeManagedModelOptions, normalizeModelIds } from '@/components/settings/model-manager';
import {
    TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    createProviderEndpointId,
    getProviderEndpointTemplateByKey
} from '@/components/settings/provider-endpoint-templates';
import { loadConfig, type AppConfig } from '@/lib/config';
import { buildDiscoverProviderModelsRequest, discoverProviderModels } from '@/lib/model-discovery';
import { getAllImageModels } from '@/lib/model-registry';
import { supportsProviderEndpointModelDiscovery } from '@/lib/provider-model-binding';
import {
    createCustomModelCatalogEntry,
    getEndpointHostname,
    getImageEndpoints,
    getImageProviderForEndpoint,
    normalizeUnifiedProviderModelConfig,
    supportsProviderModelDiscovery,
    upsertDiscoveredModelCatalogEntries,
    type ModelCatalogEntry,
    type ModelTaskCapability,
    type ModelTaskDefaultCatalogEntryIds,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import * as React from 'react';
import type {
    SettingsDraftHook,
    Translate,
    UnifiedProviderEndpointAddition
} from './types';

export function useSettingsEndpointActions(draft: SettingsDraftHook, t: Translate) {
    const {
        providerEndpoints,
        setProviderEndpoints,
        modelCatalog,
        setModelCatalog,
        modelTaskDefaultCatalogEntryIds,
        setModelTaskDefaultCatalogEntryIds,
        setProviderModelRefreshStatus,
        setModelManagerDialog,
        newUnifiedProviderTemplateKey,
        newUnifiedProviderName,
        newUnifiedProviderApiKey,
        newUnifiedProviderApiBaseUrl,
        setUnifiedProviderApiKeyVisibility,
        clearNewUnifiedProviderDraft,
        customImageModels,
        connectionMode,
        storageMode,
        imageStoragePath,
        desktopProxyMode,
        desktopProxyUrl,
        desktopPromoServiceMode,
        desktopPromoServiceUrl,
        desktopDebugMode,
        maxConcurrentTasks,
        promptHistoryLimit
    } = draft;

    const updateUnifiedProviderEndpoint = React.useCallback(
        (id: string, updates: Partial<ProviderEndpoint>) => {
            setProviderEndpoints((current) =>
                current.map((endpoint) => (endpoint.id === id ? { ...endpoint, ...updates } : endpoint))
            );
        },
        [setProviderEndpoints]
    );

    const setEndpointModelIds = React.useCallback(
        (id: string, modelIds: readonly string[]) => {
            const uniqueModelIds = Array.from(new Set(modelIds.map((item) => item.trim()).filter(Boolean)));
            updateUnifiedProviderEndpoint(id, { modelIds: uniqueModelIds });
        },
        [updateUnifiedProviderEndpoint]
    );

    const bindTaskDefaultsFromCatalogEntry = React.useCallback(
        (entry: ModelCatalogEntry) => {
            setModelTaskDefaultCatalogEntryIds((current) => {
                const next = { ...current };
                if (!next['image.generate'] && entry.capabilities.tasks.includes('image.generate')) {
                    next['image.generate'] = entry.id;
                }
                if (!next['image.edit'] && entry.capabilities.tasks.includes('image.edit')) {
                    next['image.edit'] = entry.id;
                }
                if (!next['vision.text'] && entry.capabilities.tasks.includes('vision.text')) {
                    next['vision.text'] = entry.id;
                }
                if (!next['video.generate'] && entry.capabilities.tasks.includes('video.generate')) {
                    next['video.generate'] = entry.id;
                }
                if (!next['video.imageToVideo'] && entry.capabilities.tasks.includes('video.imageToVideo')) {
                    next['video.imageToVideo'] = entry.id;
                }
                return next;
            });
        },
        [setModelTaskDefaultCatalogEntryIds]
    );

    const removeUnifiedProviderEndpoint = React.useCallback(
        (id: string) => {
            const target = providerEndpoints.find((endpoint) => endpoint.id === id);
            if (target) {
                const imageProvider = getImageProviderForEndpoint(target);
                if (imageProvider && getImageEndpoints(providerEndpoints, imageProvider).length <= 1) return;
            }
            setProviderEndpoints((current) => current.filter((endpoint) => endpoint.id !== id));
            setModelCatalog((current) => current.filter((entry) => entry.providerEndpointId !== id));
            setModelTaskDefaultCatalogEntryIds((current) => {
                const next: ModelTaskDefaultCatalogEntryIds = {};
                Object.entries(current).forEach(([task, entryId]) => {
                    const entry = modelCatalog.find((item) => item.id === entryId);
                    if (entry && entry.providerEndpointId === id) return;
                    next[task as ModelTaskCapability] = entryId;
                });
                return next;
            });
            setProviderModelRefreshStatus((current) => {
                const next = { ...current };
                delete next[id];
                return next;
            });
            setUnifiedProviderApiKeyVisibility((current) => {
                const next = { ...current };
                delete next[id];
                return next;
            });
        },
        [
            modelCatalog,
            providerEndpoints,
            setModelCatalog,
            setModelTaskDefaultCatalogEntryIds,
            setProviderEndpoints,
            setProviderModelRefreshStatus,
            setUnifiedProviderApiKeyVisibility
        ]
    );

    const setDefaultImageEndpoint = React.useCallback(
        (id: string) => {
            setProviderEndpoints((current) => {
                const target = current.find((endpoint) => endpoint.id === id);
                if (!target) return current;
                const imageProvider = getImageProviderForEndpoint(target);
                if (!imageProvider) return current;
                return current.map((endpoint) =>
                    getImageProviderForEndpoint(endpoint) === imageProvider
                        ? { ...endpoint, isDefault: endpoint.id === id }
                        : endpoint
                );
            });
        },
        [setProviderEndpoints]
    );

    const createUnifiedProviderEndpointAddition = React.useCallback((): UnifiedProviderEndpointAddition => {
        const template =
            getProviderEndpointTemplateByKey(newUnifiedProviderTemplateKey) ?? TEXT_PROVIDER_ENDPOINT_TEMPLATES[0];
        const normalizedBaseUrl = newUnifiedProviderApiBaseUrl.trim() || template.baseUrlPlaceholder;
        const name =
            newUnifiedProviderName.trim() ||
            getEndpointHostname(normalizedBaseUrl) ||
            template.placeholder ||
            template.title;

        const id = createProviderEndpointId(
            template.kind,
            normalizedBaseUrl || name,
            providerEndpoints.map((endpoint) => endpoint.id)
        );
        const nextEndpoint: ProviderEndpoint = {
            id,
            provider: template.kind,
            name,
            apiKey: newUnifiedProviderApiKey.trim(),
            apiBaseUrl: normalizedBaseUrl,
            protocol: template.protocol,
            enabled: true,
            modelIds: [],
            modelDiscovery: { enabled: supportsProviderModelDiscovery(template.protocol) }
        };
        const nextConfig = normalizeUnifiedProviderModelConfig({
            providerEndpoints: [...providerEndpoints, nextEndpoint],
            modelCatalog,
            taskDefaults: modelTaskDefaultCatalogEntryIds
        });
        return {
            id,
            providerEndpoints: nextConfig.providerEndpoints,
            modelCatalog: nextConfig.modelCatalog,
            taskDefaults: nextConfig.taskDefaults
        };
    }, [
        modelCatalog,
        modelTaskDefaultCatalogEntryIds,
        newUnifiedProviderApiBaseUrl,
        newUnifiedProviderApiKey,
        newUnifiedProviderName,
        newUnifiedProviderTemplateKey,
        providerEndpoints
    ]);

    const applyUnifiedProviderEndpointAddition = React.useCallback(
        (addition: UnifiedProviderEndpointAddition) => {
            setProviderEndpoints(addition.providerEndpoints);
            setModelCatalog(addition.modelCatalog);
            setModelTaskDefaultCatalogEntryIds(addition.taskDefaults);
            clearNewUnifiedProviderDraft();
            setProviderModelRefreshStatus((current) => ({
                ...current,
                [addition.id]: { loading: false, message: t('settings.endpoints.addedStatus'), tone: 'info' }
            }));
        },
        [
            clearNewUnifiedProviderDraft,
            setModelCatalog,
            setModelTaskDefaultCatalogEntryIds,
            setProviderEndpoints,
            setProviderModelRefreshStatus,
            t
        ]
    );

    const addUnifiedProviderEndpoint = React.useCallback(() => {
        applyUnifiedProviderEndpointAddition(createUnifiedProviderEndpointAddition());
    }, [applyUnifiedProviderEndpointAddition, createUnifiedProviderEndpointAddition]);

    const hasPendingUnifiedProviderDraft = React.useMemo(
        () =>
            Boolean(
                newUnifiedProviderName.trim() || newUnifiedProviderApiKey.trim() || newUnifiedProviderApiBaseUrl.trim()
            ),
        [newUnifiedProviderApiBaseUrl, newUnifiedProviderApiKey, newUnifiedProviderName]
    );

    const refreshUnifiedProviderEndpointModels = React.useCallback(
        async (endpoint: ProviderEndpoint) => {
            const normalized = normalizeUnifiedProviderModelConfig({
                providerEndpoints,
                modelCatalog,
                taskDefaults: modelTaskDefaultCatalogEntryIds
            });
            const targetEndpoint = normalized.providerEndpoints.find((item) => item.id === endpoint.id);
            if (!targetEndpoint) return;
            const loadingMessage = t('settings.modelManager.refreshLoading');
            setProviderModelRefreshStatus((current) => ({
                ...current,
                [endpoint.id]: { loading: true, message: loadingMessage, tone: 'info' }
            }));
            setModelManagerDialog((current) =>
                current && current.endpointId === endpoint.id
                    ? { ...current, loading: true, statusMessage: loadingMessage, statusTone: 'info' }
                    : current
            );
            try {
                const base = loadConfig();
                const runtimeConfig: AppConfig = {
                    ...base,
                    providerEndpoints: normalized.providerEndpoints,
                    modelCatalog: normalized.modelCatalog,
                    taskDefaults: normalized.taskDefaults,
                    runtime: {
                        ...base.runtime,
                        connectionMode,
                        desktopStorageMode: storageMode,
                        desktopStoragePath: imageStoragePath,
                        desktopProxyMode,
                        desktopProxyUrl,
                        desktopPublicServiceMode: desktopPromoServiceMode,
                        desktopPublicServiceUrl: desktopPromoServiceUrl,
                        desktopDebugMode,
                        maxConcurrentTasks,
                        promptHistoryLimit
                    }
                };
                const result = await discoverProviderModels(
                    buildDiscoverProviderModelsRequest(targetEndpoint, runtimeConfig)
                );
                const nextCatalog = upsertDiscoveredModelCatalogEntries(
                    normalized.modelCatalog,
                    targetEndpoint,
                    result.models,
                    result.refreshedAt
                );
                setModelCatalog(nextCatalog);
                setProviderEndpoints(
                    (current) =>
                        normalizeUnifiedProviderModelConfig({
                            providerEndpoints: current.map((item) =>
                                item.id === targetEndpoint.id
                                    ? {
                                          ...item,
                                          modelDiscovery: { enabled: true, lastRefreshedAt: result.refreshedAt }
                                      }
                                    : item
                            ),
                            modelCatalog: nextCatalog,
                            taskDefaults: modelTaskDefaultCatalogEntryIds
                        }).providerEndpoints
                );
                const successMessage = t('settings.modelManager.refreshSuccess', { count: result.models.length });
                setProviderModelRefreshStatus((current) => ({
                    ...current,
                    [endpoint.id]: { loading: false, message: successMessage, tone: 'success' }
                }));
                setModelManagerDialog((current) => {
                    if (!current || current.endpointId !== endpoint.id) return current;
                    const refreshedModelIds = new Set(result.models.map((model) => model.id));
                    const selectedModelIds = new Set(current.selectedModelIds);
                    const refreshedEntries = nextCatalog.filter(
                        (entry) =>
                            entry.providerEndpointId === endpoint.id &&
                            (current.optionMode === 'binding' ? refreshedModelIds.has(entry.rawModelId) : true)
                    );
                    const refreshedOptions = refreshedEntries.map((entry) =>
                        current.optionMode === 'binding' && current.bindingTask
                            ? getCatalogEntryBindingOption(entry, endpoint, selectedModelIds, current.bindingTask, t)
                            : getCatalogEntryManagedOption(entry, endpoint, new Set(endpoint.modelIds ?? []), t)
                    );
                    return {
                        ...current,
                        options: mergeManagedModelOptions(
                            current.optionMode === 'binding'
                                ? refreshedOptions
                                : [...current.options, ...refreshedOptions]
                        ),
                        loading: false,
                        statusMessage: successMessage,
                        statusTone: 'success'
                    };
                });
            } catch (error) {
                const message = error instanceof Error ? error.message : t('settings.modelManager.refreshError');
                setProviderEndpoints((current) =>
                    current.map((item) =>
                        item.id === targetEndpoint.id
                            ? {
                                  ...item,
                                  modelDiscovery: { ...(item.modelDiscovery ?? { enabled: true }), lastError: message }
                              }
                            : item
                    )
                );
                setProviderModelRefreshStatus((current) => ({
                    ...current,
                    [endpoint.id]: { loading: false, message, tone: 'error' }
                }));
                setModelManagerDialog((current) =>
                    current && current.endpointId === endpoint.id
                        ? { ...current, loading: false, statusMessage: message, statusTone: 'error' }
                        : current
                );
            }
        },
        [
            connectionMode,
            desktopDebugMode,
            desktopPromoServiceMode,
            desktopPromoServiceUrl,
            desktopProxyMode,
            desktopProxyUrl,
            imageStoragePath,
            maxConcurrentTasks,
            modelCatalog,
            modelTaskDefaultCatalogEntryIds,
            promptHistoryLimit,
            providerEndpoints,
            setModelCatalog,
            setModelManagerDialog,
            setProviderEndpoints,
            setProviderModelRefreshStatus,
            storageMode,
            t
        ]
    );

    const openProviderEndpointModelManager = React.useCallback(
        (endpoint: ProviderEndpoint, dialogOptions: { autoRefresh?: boolean } = {}) => {
            const imageProvider = getImageProviderForEndpoint(endpoint);
            const builtinImageModels = imageProvider
                ? getAllImageModels(customImageModels).filter((model) => {
                      if (model.provider !== imageProvider) return false;
                      if (!model.custom || !model.instanceId) return true;
                      return model.instanceId === endpoint.id;
                  })
                : [];
            const initialSelected =
                endpoint.modelIds && endpoint.modelIds.length > 0
                    ? endpoint.modelIds
                    : builtinImageModels.map((model) => model.id);
            const selectedModelIds = new Set(initialSelected);
            const endpointCatalogEntries = modelCatalog.filter((entry) => entry.providerEndpointId === endpoint.id);
            const managedOptions = mergeManagedModelOptions([
                ...builtinImageModels.map((model) => ({
                    id: model.id,
                    modelId: model.id,
                    label: model.label,
                    detail: model.providerLabel,
                    badges: [
                        model.custom ? t('settings.modelManager.badgeCustom') : t('settings.modelManager.badgePreset'),
                        selectedModelIds.has(model.id) ? t('settings.modelManager.badgeAdded') : ''
                    ].filter(Boolean),
                    metadata: { displayLabel: model.custom ? model.label : undefined }
                })),
                ...endpointCatalogEntries.map((entry) =>
                    getCatalogEntryManagedOption(entry, endpoint, selectedModelIds, t)
                )
            ]);
            const canDiscover =
                supportsProviderEndpointModelDiscovery(endpoint) || supportsProviderModelDiscovery(endpoint.protocol);
            setModelManagerDialog({
                open: true,
                endpointId: endpoint.id,
                title: imageProvider
                    ? t('settings.modelManager.imageTitle', { name: endpoint.name })
                    : t('settings.modelManager.endpointTitle', { name: endpoint.name }),
                description: canDiscover
                    ? imageProvider
                        ? t('settings.modelManager.imageDescription')
                        : t('settings.modelManager.endpointDescription')
                    : t('settings.modelManager.unsupportedDiscovery'),
                options: managedOptions,
                selectedModelIds: Array.from(selectedModelIds),
                allowManualModels: true,
                emptyMessage: canDiscover
                    ? t('settings.modelManager.emptyBeforeFetch')
                    : t('settings.modelManager.unsupportedDiscovery'),
                onRefresh: canDiscover ? () => refreshUnifiedProviderEndpointModels(endpoint) : undefined,
                onConfirm: (modelIds, optionsSnapshot) => {
                    const nextModelIds = normalizeModelIds(modelIds);
                    const existingEntriesByModelId = new Map(
                        modelCatalog
                            .filter((entry) => entry.providerEndpointId === endpoint.id)
                            .map((entry) => [entry.rawModelId, entry])
                    );
                    const selectedOptionsById = new Map(optionsSnapshot.map((option) => [option.modelId, option]));
                    const customEntries = nextModelIds
                        .filter((modelId) => !existingEntriesByModelId.has(modelId))
                        .map((modelId) =>
                            createCustomModelCatalogEntry(endpoint, modelId, {
                                displayLabel: selectedOptionsById.get(modelId)?.metadata?.displayLabel,
                                upstreamVendor: selectedOptionsById.get(modelId)?.metadata?.upstreamVendor
                            })
                        )
                        .filter((entry): entry is ModelCatalogEntry => Boolean(entry));
                    if (customEntries.length > 0) {
                        setModelCatalog((current) => {
                            const replacedIds = new Set(customEntries.map((entry) => entry.id));
                            return [...current.filter((entry) => !replacedIds.has(entry.id)), ...customEntries];
                        });
                    }
                    setEndpointModelIds(endpoint.id, nextModelIds);
                    nextModelIds.forEach((modelId) => {
                        const entry =
                            existingEntriesByModelId.get(modelId) ||
                            customEntries.find((item) => item.rawModelId === modelId);
                        if (entry) bindTaskDefaultsFromCatalogEntry(entry);
                    });
                }
            });
            if (canDiscover && dialogOptions.autoRefresh !== false) {
                void refreshUnifiedProviderEndpointModels(endpoint);
            }
        },
        [
            bindTaskDefaultsFromCatalogEntry,
            customImageModels,
            modelCatalog,
            refreshUnifiedProviderEndpointModels,
            setEndpointModelIds,
            setModelCatalog,
            setModelManagerDialog,
            t
        ]
    );

    return {
        updateUnifiedProviderEndpoint,
        setEndpointModelIds,
        bindTaskDefaultsFromCatalogEntry,
        removeUnifiedProviderEndpoint,
        setDefaultImageEndpoint,
        createUnifiedProviderEndpointAddition,
        applyUnifiedProviderEndpointAddition,
        addUnifiedProviderEndpoint,
        hasPendingUnifiedProviderDraft,
        refreshUnifiedProviderEndpointModels,
        openProviderEndpointModelManager
    };
}
