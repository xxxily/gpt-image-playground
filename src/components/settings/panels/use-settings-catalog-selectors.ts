'use client';

import {
    countActiveModelCatalogFilters,
    filterModelCatalogEntries,
    groupModelCatalogEntriesByProvider
} from '@/components/settings/model-catalog-state';
import { MODEL_CATALOG_PROVIDER_ORDER } from '@/components/settings/model-catalog-utils';
import {
    IMAGE_PROVIDER_ENDPOINT_TEMPLATES,
    PROVIDER_ENDPOINT_TEMPLATES,
    TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    VIDEO_PROVIDER_ENDPOINT_TEMPLATES,
    isImageProviderEndpoint,
    isTextProviderEndpoint
} from '@/components/settings/provider-endpoint-templates';
import {
    PROMPT_MODEL_BINDING_COMPATIBILITY_FAMILIES,
    TASK_DEFAULT_ROW_CONFIGS,
    VISION_TEXT_MODEL_BINDING_COMPATIBILITY_FAMILIES
} from '@/components/settings/settings-options';
import { BATCH_AUTO_PROMPT_TEMPLATE_ID, DEFAULT_BATCH_FEATURE_CONFIG } from '@/lib/batch-config';
import type { CustomImageModelCapabilities } from '@/lib/model-registry';
import { getProviderModelBindingEndpoints } from '@/lib/provider-model-binding';
import {
    findModelCatalogEntry,
    inferModelCatalogCapabilities,
    inferModelCatalogCapabilitiesForEndpoint,
    isVideoProviderProtocol,
    resolveVisionTextCatalogSelection,
    supportsProviderModelDiscovery,
    type ModelTaskCapability,
    type ProviderKind
} from '@/lib/provider-model-catalog';
import * as React from 'react';
import type {
    PromptPolishModelSelectionTask,
    ProviderEndpointCategoryGroup,
    SettingsDraftHook,
    Translate
} from './types';

export function useSettingsCatalogSelectors(draft: SettingsDraftHook, t: Translate) {
    const {
        providerEndpoints,
        modelCatalog,
        setModelCatalog,
        modelTaskDefaultCatalogEntryIds,
        modelCatalogSearch,
        setModelCatalogSearch,
        modelCatalogProviderFilter,
        setModelCatalogProviderFilter,
        modelCatalogEndpointFilter,
        setModelCatalogEndpointFilter,
        modelCatalogTaskFilter,
        setModelCatalogTaskFilter,
        modelCatalogSourceFilter,
        setModelCatalogSourceFilter,
        modelCatalogStatusFilter,
        setModelCatalogStatusFilter,
        promptModelSelectionEndpointIds,
        visionTextModelSelectionEndpointId,
        batchFeature
    } = draft;

    const removeCustomModel = React.useCallback(
        (id: string) => {
            setModelCatalog((current) =>
                current.filter((entry) => !(entry.source === 'custom' && entry.rawModelId === id))
            );
        },
        [setModelCatalog]
    );

    const updateCustomModelCapability = React.useCallback(
        (id: string, capability: keyof CustomImageModelCapabilities, enabled: boolean | string) => {
            const flag = !!enabled;
            setModelCatalog((current) =>
                current.map((entry) => {
                    if (entry.source !== 'custom' || entry.rawModelId !== id) return entry;
                    const tasks = new Set(entry.capabilities.tasks);
                    const features = { ...(entry.capabilities.features ?? {}) };
                    if (capability === 'supportsEditing') {
                        if (flag) tasks.add('image.edit');
                        else tasks.delete('image.edit');
                    } else if (capability === 'supportsMask') {
                        features.imageMask = flag;
                        if (flag) tasks.add('image.maskEdit');
                        else tasks.delete('image.maskEdit');
                    } else if (capability === 'supportsCustomSize') {
                        features.customImageSize = flag;
                    } else if (capability === 'supportsQuality') {
                        features.quality = flag;
                    } else if (capability === 'supportsOutputFormat') {
                        features.outputFormat = flag;
                    } else if (capability === 'supportsBackground') {
                        features.background = flag;
                    } else if (capability === 'supportsModeration') {
                        features.moderation = flag;
                    } else if (capability === 'supportsCompression') {
                        features.outputCompression = flag;
                    } else if (capability === 'supportsStreaming') {
                        features.streaming = flag;
                    }
                    return {
                        ...entry,
                        capabilities: { ...entry.capabilities, tasks: Array.from(tasks), features }
                    };
                })
            );
        },
        [setModelCatalog]
    );

    const updateCustomModelDefaultSize = React.useCallback(
        (id: string, defaultSize: string) => {
            setModelCatalog((current) =>
                current.map((entry) => {
                    if (entry.source !== 'custom' || entry.rawModelId !== id) return entry;
                    return {
                        ...entry,
                        defaults: {
                            ...(entry.defaults ?? {}),
                            image: {
                                ...(entry.defaults?.image ?? {}),
                                defaultSize: defaultSize.trim() || undefined
                            }
                        }
                    };
                })
            );
        },
        [setModelCatalog]
    );

    const updateCustomModelSizePreset = React.useCallback(
        (id: string, preset: 'square' | 'landscape' | 'portrait', value: string) => {
            setModelCatalog((current) =>
                current.map((entry) => {
                    if (entry.source !== 'custom' || entry.rawModelId !== id) return entry;
                    const nextPresets = { ...(entry.defaults?.image?.sizePresets ?? {}) };
                    const trimmed = value.trim();
                    if (trimmed) nextPresets[preset] = trimmed;
                    else delete nextPresets[preset];
                    return {
                        ...entry,
                        defaults: {
                            ...(entry.defaults ?? {}),
                            image: {
                                ...(entry.defaults?.image ?? {}),
                                sizePresets: Object.keys(nextPresets).length > 0 ? nextPresets : undefined
                            }
                        }
                    };
                })
            );
        },
        [setModelCatalog]
    );

    const updateModelCatalogEntryEnabled = React.useCallback(
        (id: string, enabled: boolean | string) => {
            setModelCatalog((current) =>
                current.map((entry) => (entry.id === id ? { ...entry, enabled: !!enabled } : entry))
            );
        },
        [setModelCatalog]
    );

    const updateModelCatalogEntryTask = React.useCallback(
        (id: string, task: ModelTaskCapability, enabled: boolean | string) => {
            setModelCatalog((current) =>
                current.map((entry) => {
                    if (entry.id !== id) return entry;
                    const tasks = new Set(entry.capabilities.tasks);
                    if (enabled) tasks.add(task);
                    else tasks.delete(task);
                    return {
                        ...entry,
                        capabilities: { ...entry.capabilities, tasks: Array.from(tasks) },
                        capabilityConfidence: 'high'
                    };
                })
            );
        },
        [setModelCatalog]
    );

    const restoreModelCatalogEntryAuto = React.useCallback(
        (id: string) => {
            setModelCatalog((current) =>
                current.map((entry) => {
                    if (entry.id !== id) return entry;
                    const endpoint = providerEndpoints.find((item) => item.id === entry.providerEndpointId);
                    const inferred = endpoint
                        ? inferModelCatalogCapabilitiesForEndpoint(entry.rawModelId, endpoint)
                        : inferModelCatalogCapabilities(entry.rawModelId, entry.provider);
                    return {
                        ...entry,
                        source: entry.source === 'remote' ? 'remote' : 'builtin',
                        enabled: true,
                        capabilities: inferred.capabilities,
                        capabilityConfidence: inferred.confidence
                    };
                })
            );
        },
        [providerEndpoints, setModelCatalog]
    );

    const resetModelCatalogFilters = React.useCallback(() => {
        setModelCatalogSearch('');
        setModelCatalogProviderFilter('all');
        setModelCatalogEndpointFilter('all');
        setModelCatalogTaskFilter('all');
        setModelCatalogSourceFilter('all');
        setModelCatalogStatusFilter('all');
    }, [
        setModelCatalogEndpointFilter,
        setModelCatalogProviderFilter,
        setModelCatalogSearch,
        setModelCatalogSourceFilter,
        setModelCatalogStatusFilter,
        setModelCatalogTaskFilter
    ]);

    const modelCatalogEndpointById = React.useMemo(
        () => new Map(providerEndpoints.map((endpoint) => [endpoint.id, endpoint])),
        [providerEndpoints]
    );
    const modelCatalogProviderOptions = React.useMemo(() => {
        const providers = new Set<ProviderKind>();
        providerEndpoints.forEach((endpoint) => providers.add(endpoint.provider));
        modelCatalog.forEach((entry) => providers.add(entry.provider));
        return MODEL_CATALOG_PROVIDER_ORDER.filter((provider) => providers.has(provider));
    }, [modelCatalog, providerEndpoints]);
    const videoEndpointTemplates = React.useMemo(
        () =>
            VIDEO_PROVIDER_ENDPOINT_TEMPLATES.map((template) => ({
                ...template,
                supportedByDiscovery: supportsProviderModelDiscovery(template.protocol),
                hasEndpoint: providerEndpoints.some(
                    (endpoint) => endpoint.provider === template.kind && endpoint.protocol === template.protocol
                )
            })),
        [providerEndpoints]
    );
    const providerEndpointTemplates = React.useMemo(
        () =>
            PROVIDER_ENDPOINT_TEMPLATES.map((template) => ({
                ...template,
                supportedByDiscovery: supportsProviderModelDiscovery(template.protocol),
                hasEndpoint: providerEndpoints.some(
                    (endpoint) => endpoint.provider === template.kind && endpoint.protocol === template.protocol
                )
            })),
        [providerEndpoints]
    );
    const textProviderEndpoints = React.useMemo(
        () => providerEndpoints.filter((endpoint) => isTextProviderEndpoint(endpoint)),
        [providerEndpoints]
    );
    const imageProviderEndpoints = React.useMemo(
        () =>
            providerEndpoints.filter(
                (endpoint) => isImageProviderEndpoint(endpoint) && !isVideoProviderProtocol(endpoint.protocol)
            ),
        [providerEndpoints]
    );
    const videoProviderEndpoints = React.useMemo(
        () => providerEndpoints.filter((endpoint) => isVideoProviderProtocol(endpoint.protocol)),
        [providerEndpoints]
    );
    const providerEndpointCategoryGroups = React.useMemo<ProviderEndpointCategoryGroup[]>(
        () => [
            {
                key: 'text',
                title: t('settings.endpoints.textGroupTitle'),
                description: t('settings.endpoints.textGroupDescription'),
                templates: TEXT_PROVIDER_ENDPOINT_TEMPLATES,
                endpoints: textProviderEndpoints
            },
            {
                key: 'image',
                title: t('settings.endpoints.imageGroupTitle'),
                description: t('settings.endpoints.imageGroupDescription'),
                templates: IMAGE_PROVIDER_ENDPOINT_TEMPLATES,
                endpoints: imageProviderEndpoints
            },
            {
                key: 'video',
                title: t('settings.endpoints.videoGroupTitle'),
                description: t('settings.endpoints.videoGroupDescription'),
                templates: VIDEO_PROVIDER_ENDPOINT_TEMPLATES,
                endpoints: videoProviderEndpoints
            }
        ],
        [imageProviderEndpoints, t, textProviderEndpoints, videoProviderEndpoints]
    );
    const modelCatalogEndpointOptions = React.useMemo(
        () =>
            providerEndpoints.filter(
                (endpoint) => modelCatalogProviderFilter === 'all' || endpoint.provider === modelCatalogProviderFilter
            ),
        [modelCatalogProviderFilter, providerEndpoints]
    );
    const effectiveModelCatalogEndpointFilter = React.useMemo(
        () =>
            modelCatalogEndpointFilter !== 'all' &&
            modelCatalogEndpointOptions.some((endpoint) => endpoint.id === modelCatalogEndpointFilter)
                ? modelCatalogEndpointFilter
                : 'all',
        [modelCatalogEndpointFilter, modelCatalogEndpointOptions]
    );
    const modelCatalogFilters = React.useMemo(
        () => ({
            search: modelCatalogSearch,
            provider: modelCatalogProviderFilter,
            endpoint: effectiveModelCatalogEndpointFilter,
            task: modelCatalogTaskFilter,
            source: modelCatalogSourceFilter,
            status: modelCatalogStatusFilter
        }),
        [
            effectiveModelCatalogEndpointFilter,
            modelCatalogProviderFilter,
            modelCatalogSearch,
            modelCatalogSourceFilter,
            modelCatalogStatusFilter,
            modelCatalogTaskFilter
        ]
    );
    const filteredModelCatalogEntries = React.useMemo(
        () =>
            filterModelCatalogEntries({
                entries: modelCatalog,
                endpointsById: modelCatalogEndpointById,
                filters: modelCatalogFilters
            }),
        [modelCatalog, modelCatalogEndpointById, modelCatalogFilters]
    );
    const groupedModelCatalogEntries = React.useMemo(
        () => groupModelCatalogEntriesByProvider(filteredModelCatalogEntries),
        [filteredModelCatalogEntries]
    );
    const modelCatalogActiveFilterCount = countActiveModelCatalogFilters(modelCatalogFilters);
    const unifiedModelCatalogConfig = React.useMemo(
        () => ({ providerEndpoints, modelCatalog, taskDefaults: modelTaskDefaultCatalogEntryIds }),
        [modelCatalog, modelTaskDefaultCatalogEntryIds, providerEndpoints]
    );
    const visionTextCatalogSelection = React.useMemo(
        () =>
            resolveVisionTextCatalogSelection(unifiedModelCatalogConfig, {
                providerEndpointId: visionTextModelSelectionEndpointId || undefined
            }),
        [unifiedModelCatalogConfig, visionTextModelSelectionEndpointId]
    );
    const videoTaskDefaultRows = React.useMemo(
        () =>
            TASK_DEFAULT_ROW_CONFIGS.filter(
                (row) => row.task === 'video.generate' || row.task === 'video.imageToVideo'
            ),
        []
    );
    const promptModelSelectionRows = React.useMemo(
        () =>
            [
                {
                    task: 'prompt.polish' as const,
                    titleKey: 'settings.polish.modelSelection.promptPolish.title',
                    descriptionKey: 'settings.polish.modelSelection.promptPolish.description'
                }
            ] satisfies Array<{ task: PromptPolishModelSelectionTask; titleKey: string; descriptionKey: string }>,
        []
    );
    const promptPolishBindingEndpoints = React.useMemo(
        () =>
            getProviderModelBindingEndpoints(unifiedModelCatalogConfig, {
                allowedFamilies: PROMPT_MODEL_BINDING_COMPATIBILITY_FAMILIES
            }),
        [unifiedModelCatalogConfig]
    );
    const effectivePromptModelSelectionEndpointIds = React.useMemo(() => {
        const validIds = new Set(promptPolishBindingEndpoints.map((endpoint) => endpoint.id));
        const next: Partial<Record<PromptPolishModelSelectionTask, string>> = {};
        (['prompt.polish', 'prompt.batchPlan'] as const).forEach((task) => {
            const id = promptModelSelectionEndpointIds[task];
            if (id && validIds.has(id)) next[task] = id;
        });
        return next;
    }, [promptModelSelectionEndpointIds, promptPolishBindingEndpoints]);
    const hasPromptPolishCompatibleEndpoints = promptPolishBindingEndpoints.length > 0;
    const visionTextBindingEndpoints = React.useMemo(
        () =>
            getProviderModelBindingEndpoints(unifiedModelCatalogConfig, {
                allowedFamilies: VISION_TEXT_MODEL_BINDING_COMPATIBILITY_FAMILIES
            }),
        [unifiedModelCatalogConfig]
    );
    const hasVisionTextCompatibleEndpoints = visionTextBindingEndpoints.length > 0;
    const selectedBatchPlanEntry = React.useMemo(
        () =>
            modelTaskDefaultCatalogEntryIds['prompt.batchPlan']
                ? findModelCatalogEntry(unifiedModelCatalogConfig, {
                      catalogEntryId: modelTaskDefaultCatalogEntryIds['prompt.batchPlan']
                  })
                : null,
        [modelTaskDefaultCatalogEntryIds, unifiedModelCatalogConfig]
    );
    const batchModelEndpointId =
        effectivePromptModelSelectionEndpointIds['prompt.batchPlan'] || selectedBatchPlanEntry?.providerEndpointId || '';
    const batchPlanPromptTemplate = React.useMemo(
        () =>
            batchFeature.promptTemplates.find((template) => template.id === BATCH_AUTO_PROMPT_TEMPLATE_ID) ||
            DEFAULT_BATCH_FEATURE_CONFIG.promptTemplates[0],
        [batchFeature.promptTemplates]
    );
    const batchPlanPromptIsCustom = Boolean(batchPlanPromptTemplate.customPrompt?.trim());

    return {
        removeCustomModel,
        updateCustomModelCapability,
        updateCustomModelDefaultSize,
        updateCustomModelSizePreset,
        updateModelCatalogEntryEnabled,
        updateModelCatalogEntryTask,
        restoreModelCatalogEntryAuto,
        resetModelCatalogFilters,
        modelCatalogEndpointById,
        modelCatalogProviderOptions,
        videoEndpointTemplates,
        providerEndpointTemplates,
        textProviderEndpoints,
        imageProviderEndpoints,
        videoProviderEndpoints,
        providerEndpointCategoryGroups,
        modelCatalogEndpointOptions,
        effectiveModelCatalogEndpointFilter,
        filteredModelCatalogEntries,
        groupedModelCatalogEntries,
        modelCatalogActiveFilterCount,
        unifiedModelCatalogConfig,
        visionTextCatalogSelection,
        videoTaskDefaultRows,
        promptModelSelectionRows,
        effectivePromptModelSelectionEndpointIds,
        hasPromptPolishCompatibleEndpoints,
        hasVisionTextCompatibleEndpoints,
        batchModelEndpointId,
        batchPlanPromptIsCustom
    };
}
