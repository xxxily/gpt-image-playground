'use client';

import type { ModelManagerDialogState } from '@/components/settings/model-manager';
import type {
    ModelCatalogEndpointFilter,
    ModelCatalogProviderFilter,
    ModelCatalogSourceFilter,
    ModelCatalogStatusFilter,
    ModelCatalogTaskFilter
} from '@/components/settings/model-catalog-utils';
import {
    TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import { createInitialSettingsConfig, type InitialConfig } from '@/components/settings/settings-config-state';
import type { SettingsView } from '@/components/settings/settings-view-meta';
import {
    BATCH_AUTO_PROMPT_TEMPLATE_ID,
    DEFAULT_BATCH_FEATURE_CONFIG,
    normalizeBatchFeatureConfig,
    type BatchFeatureConfig,
    type BatchParameterPolishConfig,
    type BatchPromptTemplate
} from '@/lib/batch-config';
import {
    DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS,
    normalizeHiddenPromptToolbarButtons,
    type PromptToolbarButtonId
} from '@/lib/config';
import { formatClientDirectLinkRestriction, getClientDirectLinkRestriction } from '@/lib/connection-policy';
import {
    buildDesktopPromoPlacementsUrl,
    type DesktopPromoServiceMode,
    type DesktopProxyMode
} from '@/lib/desktop-config';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import type { AppLanguage } from '@/lib/i18n/language';
import { DEFAULT_PROMPT_HISTORY_LIMIT } from '@/lib/prompt-history';
import {
    extractCustomImageModelsFromCatalog,
    type ModelCatalogEntry,
    type ModelTaskDefaultCatalogEntryIds,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import {
    DEFAULT_VIDEO_SYNC_OPTIONS,
    DEFAULT_VIDEO_TASK_DEFAULTS,
    type VideoSyncOptions,
    type VideoTaskDefaults
} from '@/lib/video-types';
import * as React from 'react';
import { computeSettingsUnsavedChanges, readHydratedSettingsFromStorage } from './settings-draft-helpers';
import type {
    PromptPolishModelSelectionTask,
    ProviderModelRefreshStatus,
    SettingsHydrationSnapshot,
    Translate
} from './types';
import { useSettingsPromptVisionDraft } from './use-settings-prompt-vision-draft';
import { useSettingsSyncDraft } from './use-settings-sync-draft';

const subscribeNoop = () => () => {};

export function useSettingsDraft(language: AppLanguage, t: Translate) {
    const isDesktopRuntime = React.useSyncExternalStore(subscribeNoop, isTauriDesktop, () => false);
    const [open, setOpen] = React.useState(false);
    const [settingsView, setSettingsView] = React.useState<SettingsView>('main');
    const [appLanguage, setAppLanguage] = React.useState<AppLanguage>(language);
    const [providerEndpoints, setProviderEndpoints] = React.useState<ProviderEndpoint[]>([]);
    const [modelCatalog, setModelCatalog] = React.useState<ModelCatalogEntry[]>([]);
    const [modelTaskDefaultCatalogEntryIds, setModelTaskDefaultCatalogEntryIds] =
        React.useState<ModelTaskDefaultCatalogEntryIds>({});
    const [modelCatalogSearch, setModelCatalogSearch] = React.useState('');
    const [modelCatalogProviderFilter, setModelCatalogProviderFilter] =
        React.useState<ModelCatalogProviderFilter>('all');
    const [modelCatalogEndpointFilter, setModelCatalogEndpointFilter] =
        React.useState<ModelCatalogEndpointFilter>('all');
    const [modelCatalogTaskFilter, setModelCatalogTaskFilter] = React.useState<ModelCatalogTaskFilter>('all');
    const [modelCatalogSourceFilter, setModelCatalogSourceFilter] = React.useState<ModelCatalogSourceFilter>('all');
    const [modelCatalogStatusFilter, setModelCatalogStatusFilter] = React.useState<ModelCatalogStatusFilter>('all');
    const [providerModelRefreshStatus, setProviderModelRefreshStatus] = React.useState<ProviderModelRefreshStatus>({});
    const [modelManagerDialog, setModelManagerDialog] = React.useState<ModelManagerDialogState | null>(null);
    const [promptModelSelectionEndpointIds, setPromptModelSelectionEndpointIds] = React.useState<
        Partial<Record<PromptPolishModelSelectionTask, string>>
    >({});
    const [newUnifiedProviderTemplateKey, setNewUnifiedProviderTemplateKey] = React.useState(
        getProviderEndpointTemplateKey(TEXT_PROVIDER_ENDPOINT_TEMPLATES[0])
    );
    const [newUnifiedProviderName, setNewUnifiedProviderName] = React.useState('');
    const [newUnifiedProviderApiKey, setNewUnifiedProviderApiKey] = React.useState('');
    const [newUnifiedProviderApiBaseUrl, setNewUnifiedProviderApiBaseUrl] = React.useState('');
    const [newUnifiedProviderApiKeyVisible, setNewUnifiedProviderApiKeyVisible] = React.useState(false);
    const [unifiedProviderApiKeyVisibility, setUnifiedProviderApiKeyVisibility] = React.useState<
        Record<string, boolean>
    >({});
    const [storageMode, setStorageMode] = React.useState<'fs' | 'indexeddb' | 'auto'>('auto');
    const [connectionMode, setConnectionMode] = React.useState<'proxy' | 'direct'>('proxy');
    const [saved, setSaved] = React.useState(false);
    const [videoTaskDefaults, setVideoTaskDefaults] = React.useState<VideoTaskDefaults>(DEFAULT_VIDEO_TASK_DEFAULTS);
    const [videoSyncOptions, setVideoSyncOptions] = React.useState<VideoSyncOptions>(DEFAULT_VIDEO_SYNC_OPTIONS);
    const [batchFeature, setBatchFeature] = React.useState<BatchFeatureConfig>(DEFAULT_BATCH_FEATURE_CONFIG);
    const [batchPromptEditorOpen, setBatchPromptEditorOpen] = React.useState(false);
    const [batchPromptDraft, setBatchPromptDraft] = React.useState('');
    const [clientDirectLinkPriority, setClientDirectLinkPriority] = React.useState(false);
    const [initialConfig, setInitialConfig] = React.useState<InitialConfig>(() =>
        createInitialSettingsConfig(language)
    );
    const [maxConcurrentTasks, setMaxConcurrentTasks] = React.useState(3);
    const [promptHistoryLimit, setPromptHistoryLimit] = React.useState(DEFAULT_PROMPT_HISTORY_LIMIT);
    const [hiddenPromptToolbarButtons, setHiddenPromptToolbarButtons] = React.useState<PromptToolbarButtonId[]>([]);
    const [desktopProxyMode, setDesktopProxyMode] = React.useState<DesktopProxyMode>('disabled');
    const [desktopProxyUrl, setDesktopProxyUrl] = React.useState('');
    const [desktopPromoServiceMode, setDesktopPromoServiceMode] = React.useState<DesktopPromoServiceMode>('current');
    const [desktopPromoServiceUrl, setDesktopPromoServiceUrl] = React.useState('');
    const [desktopDebugMode, setDesktopDebugMode] = React.useState(false);
    const [proxyUrlError, setProxyUrlError] = React.useState('');
    const [promoServiceUrlError, setPromoServiceUrlError] = React.useState('');
    const [imageStoragePath, setImageStoragePath] = React.useState('');
    const [defaultImageStoragePath, setDefaultImageStoragePath] = React.useState('');
    const [imageStoragePathError, setImageStoragePathError] = React.useState('');
    const [saveWarningMessage, setSaveWarningMessage] = React.useState('');
    const [discardConfirmOpen, setDiscardConfirmOpen] = React.useState(false);
    const [pendingEndpointSaveConfirmOpen, setPendingEndpointSaveConfirmOpen] = React.useState(false);

    const promptVisionDraft = useSettingsPromptVisionDraft();
    const syncDraft = useSettingsSyncDraft({ clientDirectLinkPriority, isDesktopRuntime, t });
    const { currentSyncConfigSnapshot, initialSyncConfigSnapshot, hydrateSyncDraft } = syncDraft;
    const {
        hydratePromptVisionDraft,
        polishingPrompt,
        polishingPresetId,
        polishingThinkingEnabled,
        polishingThinkingEffort,
        polishingThinkingEffortFormat,
        polishingCustomPrompts,
        polishPickerOrder,
        visionTextTaskType,
        visionTextDetail,
        visionTextResponseFormat,
        visionTextStreamingEnabled,
        visionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens,
        visionTextSystemPrompt,
        visionTextHistoryEnabled
    } = promptVisionDraft;

    const customImageModels = React.useMemo(
        () => extractCustomImageModelsFromCatalog(providerEndpoints, modelCatalog),
        [modelCatalog, providerEndpoints]
    );
    const desktopPromoPlacementsUrl = React.useMemo(
        () => buildDesktopPromoPlacementsUrl(desktopPromoServiceMode, desktopPromoServiceUrl),
        [desktopPromoServiceMode, desktopPromoServiceUrl]
    );
    const directLinkRestriction = React.useMemo(
        () => getClientDirectLinkRestriction({ enabled: clientDirectLinkPriority, providerEndpoints }),
        [clientDirectLinkPriority, providerEndpoints]
    );
    const directLinkRestrictionMessage = directLinkRestriction
        ? formatClientDirectLinkRestriction(directLinkRestriction)
        : '';
    const effectiveConnectionMode = directLinkRestriction ? 'direct' : connectionMode;

    const handlePromptToolbarButtonVisibilityChange = React.useCallback(
        (buttonId: PromptToolbarButtonId, checked: boolean) => {
            setHiddenPromptToolbarButtons((current) => {
                const normalized = normalizeHiddenPromptToolbarButtons(current);
                if (checked) return normalized.filter((item) => item !== buttonId);
                return normalized.includes(buttonId) ? normalized : [...normalized, buttonId];
            });
        },
        []
    );

    const updateBatchFeature = React.useCallback((updater: (current: BatchFeatureConfig) => BatchFeatureConfig) => {
        setBatchFeature((current) => normalizeBatchFeatureConfig(updater(normalizeBatchFeatureConfig(current))));
    }, []);

    const updateBatchParameterPolish = React.useCallback(
        (patch: Partial<BatchParameterPolishConfig>) => {
            updateBatchFeature((current) => ({
                ...current,
                parameterPolish: { ...current.parameterPolish, ...patch }
            }));
        },
        [updateBatchFeature]
    );

    const updateBatchAutoPromptTemplate = React.useCallback(
        (updater: (template: BatchPromptTemplate) => BatchPromptTemplate) => {
            updateBatchFeature((current) => ({
                ...current,
                promptTemplates: current.promptTemplates.map((template) =>
                    template.id === BATCH_AUTO_PROMPT_TEMPLATE_ID ? updater(template) : template
                )
            }));
        },
        [updateBatchFeature]
    );

    const hasUnsavedChanges = React.useMemo(
        () =>
            computeSettingsUnsavedChanges({
                initialConfig,
                appLanguage,
                providerEndpoints,
                modelCatalog,
                modelTaskDefaultCatalogEntryIds,
                visionTextTaskType,
                visionTextDetail,
                visionTextResponseFormat,
                visionTextStreamingEnabled,
                visionTextStructuredOutputEnabled,
                visionTextMaxOutputTokens,
                visionTextSystemPrompt,
                visionTextHistoryEnabled,
                videoTaskDefaults,
                videoSyncOptions,
                batchFeature,
                polishingPrompt,
                polishingPresetId,
                polishingThinkingEnabled,
                polishingThinkingEffort,
                polishingThinkingEffortFormat,
                polishingCustomPrompts,
                polishPickerOrder,
                storageMode,
                imageStoragePath,
                effectiveConnectionMode,
                directLinkRestriction,
                maxConcurrentTasks,
                promptHistoryLimit,
                hiddenPromptToolbarButtons,
                desktopProxyMode,
                desktopProxyUrl,
                desktopPromoServiceMode,
                desktopPromoServiceUrl,
                desktopDebugMode,
                currentSyncConfigSnapshot,
                initialSyncConfigSnapshot
            }),
        [
            appLanguage,
            batchFeature,
            currentSyncConfigSnapshot,
            desktopDebugMode,
            desktopPromoServiceMode,
            desktopPromoServiceUrl,
            desktopProxyMode,
            desktopProxyUrl,
            directLinkRestriction,
            effectiveConnectionMode,
            hiddenPromptToolbarButtons,
            imageStoragePath,
            initialConfig,
            initialSyncConfigSnapshot,
            maxConcurrentTasks,
            modelCatalog,
            modelTaskDefaultCatalogEntryIds,
            polishPickerOrder,
            polishingCustomPrompts,
            polishingPresetId,
            polishingPrompt,
            polishingThinkingEffort,
            polishingThinkingEffortFormat,
            polishingThinkingEnabled,
            promptHistoryLimit,
            providerEndpoints,
            storageMode,
            videoSyncOptions,
            videoTaskDefaults,
            visionTextDetail,
            visionTextHistoryEnabled,
            visionTextMaxOutputTokens,
            visionTextResponseFormat,
            visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled,
            visionTextSystemPrompt,
            visionTextTaskType
        ]
    );

    const hydrateDraftFromStorage = React.useCallback(
        (targetView: SettingsView = 'main'): SettingsHydrationSnapshot => {
            const payload = readHydratedSettingsFromStorage(isDesktopRuntime);
            const init = payload.initialConfig;

            setAppLanguage(init.appLanguage);
            setProviderEndpoints(init.providerEndpoints);
            setModelCatalog(init.modelCatalog);
            setModelTaskDefaultCatalogEntryIds(init.taskDefaults);
            setModelCatalogSearch('');
            setModelCatalogProviderFilter('all');
            setModelCatalogEndpointFilter('all');
            setModelCatalogTaskFilter('all');
            setModelCatalogSourceFilter('all');
            setModelCatalogStatusFilter('all');
            setProviderModelRefreshStatus({});
            hydratePromptVisionDraft(init, payload.visionEndpointId);
            setVideoTaskDefaults(init.videoTaskDefaults);
            setVideoSyncOptions(init.videoSyncOptions);
            setBatchFeature(init.batchFeature);
            setBatchPromptEditorOpen(false);
            setBatchPromptDraft(payload.batchPromptDraft);
            setStorageMode(
                init.storageMode === 'fs' || init.storageMode === 'indexeddb' ? init.storageMode : 'auto'
            );
            setImageStoragePath(init.imageStoragePath);
            setConnectionMode(init.connectionMode === 'direct' ? 'direct' : 'proxy');
            setMaxConcurrentTasks(init.maxConcurrentTasks);
            setPromptHistoryLimit(init.promptHistoryLimit);
            setHiddenPromptToolbarButtons(init.hiddenPromptToolbarButtons);
            setDesktopProxyMode(init.desktopProxyMode);
            setDesktopProxyUrl(init.desktopProxyUrl);
            setDesktopPromoServiceMode(init.desktopPromoServiceMode);
            setDesktopPromoServiceUrl(init.desktopPromoServiceUrl);
            setDesktopDebugMode(init.desktopDebugMode);
            hydrateSyncDraft(payload.syncConfig, payload.normalizedSyncS3);
            setImageStoragePathError('');
            setProxyUrlError('');
            setPromoServiceUrlError('');
            setSaveWarningMessage('');
            setDiscardConfirmOpen(false);
            setPendingEndpointSaveConfirmOpen(false);
            setNewUnifiedProviderTemplateKey(getProviderEndpointTemplateKey(TEXT_PROVIDER_ENDPOINT_TEMPLATES[0]));
            setNewUnifiedProviderName('');
            setNewUnifiedProviderApiKey('');
            setNewUnifiedProviderApiBaseUrl('');
            setNewUnifiedProviderApiKeyVisible(false);
            setUnifiedProviderApiKeyVisibility({});
            setModelManagerDialog(null);
            setSettingsView(targetView);
            setInitialConfig(init);
            setSaved(false);

            return {
                initialConfig: init,
                providerEndpoints: init.providerEndpoints,
                modelCatalog: init.modelCatalog,
                taskDefaults: init.taskDefaults
            };
        },
        [hydratePromptVisionDraft, hydrateSyncDraft, isDesktopRuntime]
    );

    const storageOptions = React.useMemo(
        () =>
            isDesktopRuntime
                ? [
                      { value: 'auto', label: t('settings.general.autoDetectStorage') },
                      { value: 'fs', label: t('settings.general.fileSystemStorage') },
                      { value: 'indexeddb', label: 'IndexedDB' }
                  ]
                : [
                      { value: 'auto', label: t('settings.general.autoDetectStorage') },
                      { value: 'indexeddb', label: 'IndexedDB' }
                  ],
        [isDesktopRuntime, t]
    );

    const clearNewUnifiedProviderDraft = React.useCallback(() => {
        setNewUnifiedProviderName('');
        setNewUnifiedProviderApiKey('');
        setNewUnifiedProviderApiBaseUrl('');
        setNewUnifiedProviderApiKeyVisible(false);
    }, []);

    return {
        ...promptVisionDraft,
        ...syncDraft,
        isDesktopRuntime,
        open,
        setOpen,
        settingsView,
        setSettingsView,
        appLanguage,
        setAppLanguage,
        providerEndpoints,
        setProviderEndpoints,
        modelCatalog,
        setModelCatalog,
        modelTaskDefaultCatalogEntryIds,
        setModelTaskDefaultCatalogEntryIds,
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
        providerModelRefreshStatus,
        setProviderModelRefreshStatus,
        modelManagerDialog,
        setModelManagerDialog,
        promptModelSelectionEndpointIds,
        setPromptModelSelectionEndpointIds,
        newUnifiedProviderTemplateKey,
        setNewUnifiedProviderTemplateKey,
        newUnifiedProviderName,
        setNewUnifiedProviderName,
        newUnifiedProviderApiKey,
        setNewUnifiedProviderApiKey,
        newUnifiedProviderApiBaseUrl,
        setNewUnifiedProviderApiBaseUrl,
        newUnifiedProviderApiKeyVisible,
        setNewUnifiedProviderApiKeyVisible,
        unifiedProviderApiKeyVisibility,
        setUnifiedProviderApiKeyVisibility,
        storageMode,
        setStorageMode,
        connectionMode,
        setConnectionMode,
        effectiveConnectionMode,
        saved,
        setSaved,
        videoTaskDefaults,
        setVideoTaskDefaults,
        videoSyncOptions,
        setVideoSyncOptions,
        batchFeature,
        setBatchFeature,
        batchPromptEditorOpen,
        setBatchPromptEditorOpen,
        batchPromptDraft,
        setBatchPromptDraft,
        clientDirectLinkPriority,
        setClientDirectLinkPriority,
        initialConfig,
        setInitialConfig,
        customImageModels,
        maxConcurrentTasks,
        setMaxConcurrentTasks,
        promptHistoryLimit,
        setPromptHistoryLimit,
        hiddenPromptToolbarButtons,
        setHiddenPromptToolbarButtons,
        desktopProxyMode,
        setDesktopProxyMode,
        desktopProxyUrl,
        setDesktopProxyUrl,
        desktopPromoServiceMode,
        setDesktopPromoServiceMode,
        desktopPromoServiceUrl,
        setDesktopPromoServiceUrl,
        desktopPromoPlacementsUrl,
        desktopDebugMode,
        setDesktopDebugMode,
        proxyUrlError,
        setProxyUrlError,
        promoServiceUrlError,
        setPromoServiceUrlError,
        imageStoragePath,
        setImageStoragePath,
        defaultImageStoragePath,
        setDefaultImageStoragePath,
        imageStoragePathError,
        setImageStoragePathError,
        saveWarningMessage,
        setSaveWarningMessage,
        discardConfirmOpen,
        setDiscardConfirmOpen,
        pendingEndpointSaveConfirmOpen,
        setPendingEndpointSaveConfirmOpen,
        directLinkRestriction,
        directLinkRestrictionMessage,
        hasUnsavedChanges,
        storageOptions,
        handlePromptToolbarButtonVisibilityChange,
        updateBatchFeature,
        updateBatchParameterPolish,
        updateBatchAutoPromptTemplate,
        hydrateDraftFromStorage,
        clearNewUnifiedProviderDraft,
        defaultHiddenButtons: DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS
    };
}
