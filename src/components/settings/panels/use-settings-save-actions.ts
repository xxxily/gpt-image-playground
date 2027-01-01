'use client';

import {
    TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import {
    DEFAULT_BATCH_FEATURE_CONFIG,
    getBatchPlanningSystemPrompt,
    normalizeBatchFeatureConfig
} from '@/lib/batch-config';
import { DEFAULT_BATCH_PLAN_SYSTEM_PROMPT } from '@/lib/batch-plan-core';
import {
    DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS,
    normalizeHiddenPromptToolbarButtons,
    resetConfigToDefaults,
    saveConfig,
    type AppConfigPartialUpdate
} from '@/lib/config';
import { getClientDirectLinkRestriction } from '@/lib/connection-policy';
import {
    isValidProxyUrl,
    normalizeDesktopPromoServiceUrl,
    normalizeDesktopProxyUrl
} from '@/lib/desktop-config';
import { setAuthorizedImageStorageDir } from '@/lib/desktop-runtime';
import { detectRuntimeAppLanguage, type AppLanguage } from '@/lib/i18n/language';
import { DEFAULT_PROMPT_HISTORY_LIMIT } from '@/lib/prompt-history';
import {
    DEFAULT_POLISHING_PRESET_ID,
    DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
    DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
    getDefaultPolishPickerOrder,
    normalizePolishPickerOrder,
    normalizeStoredCustomPolishPrompts
} from '@/lib/prompt-polish-core';
import { normalizeUnifiedProviderModelConfig } from '@/lib/provider-model-catalog';
import { clearSyncConfig, isS3SyncConfigConfigured, saveSyncConfig } from '@/lib/sync';
import {
    DEFAULT_VIDEO_SYNC_OPTIONS,
    DEFAULT_VIDEO_TASK_DEFAULTS,
    normalizeVideoSyncOptions,
    normalizeVideoTaskDefaults
} from '@/lib/video-types';
import {
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE
} from '@/lib/vision-text-types';
import * as React from 'react';
import type {
    AddNoticeFn,
    SaveSettingsOptions,
    SettingsCatalogHook,
    SettingsDraftHook,
    Translate
} from './types';

export function useSettingsSaveActions(params: {
    draft: SettingsDraftHook;
    catalog: SettingsCatalogHook;
    onConfigChange: (config: AppConfigPartialUpdate) => void;
    setLanguage: (lang: AppLanguage) => void;
    addNotice: AddNoticeFn;
    t: Translate;
}) {
    const { draft, catalog, onConfigChange, setLanguage, addNotice, t } = params;
    const {
        hasPendingUnifiedProviderDraft,
        createUnifiedProviderEndpointAddition,
        applyUnifiedProviderEndpointAddition
    } = catalog;

    const saveSettings = React.useCallback(
        async (options: SaveSettingsOptions = {}) => {
            const activeEndpoints = options.endpointAddition?.providerEndpoints ?? draft.providerEndpoints;
            const activeCatalog = options.endpointAddition?.modelCatalog ?? draft.modelCatalog;
            const activeTaskDefaults = options.endpointAddition?.taskDefaults ?? draft.modelTaskDefaultCatalogEntryIds;
            const normalizedCustomPrompts = normalizeStoredCustomPolishPrompts(
                draft.polishingCustomPrompts,
                draft.polishingPrompt
            );
            const normalizedPickerOrder = normalizePolishPickerOrder(
                draft.polishPickerOrder,
                new Set(normalizedCustomPrompts.map((prompt) => prompt.id))
            );
            const normalizedUnified = normalizeUnifiedProviderModelConfig({
                providerEndpoints: activeEndpoints,
                modelCatalog: activeCatalog,
                taskDefaults: activeTaskDefaults
            });
            const init = draft.initialConfig;
            const newConfig: AppConfigPartialUpdate = {};
            if (draft.appLanguage !== init.appLanguage) newConfig.appLanguage = draft.appLanguage;
            if (JSON.stringify(normalizedUnified.providerEndpoints) !== JSON.stringify(init.providerEndpoints)) {
                newConfig.providerEndpoints = normalizedUnified.providerEndpoints;
            }
            if (JSON.stringify(normalizedUnified.modelCatalog) !== JSON.stringify(init.modelCatalog)) {
                newConfig.modelCatalog = normalizedUnified.modelCatalog;
            }
            if (JSON.stringify(normalizedUnified.taskDefaults) !== JSON.stringify(init.taskDefaults)) {
                newConfig.taskDefaults = normalizedUnified.taskDefaults;
            }

            const visionTextPatch: NonNullable<AppConfigPartialUpdate['visionText']> = {};
            if (draft.visionTextTaskType !== init.visionTextTaskType) visionTextPatch.taskType = draft.visionTextTaskType;
            if (draft.visionTextDetail !== init.visionTextDetail) visionTextPatch.detail = draft.visionTextDetail;
            if (draft.visionTextResponseFormat !== init.visionTextResponseFormat) {
                visionTextPatch.responseFormat = draft.visionTextResponseFormat;
            }
            if (draft.visionTextStreamingEnabled !== init.visionTextStreamingEnabled) {
                visionTextPatch.streamingEnabled = draft.visionTextStreamingEnabled;
            }
            if (draft.visionTextStructuredOutputEnabled !== init.visionTextStructuredOutputEnabled) {
                visionTextPatch.structuredOutputEnabled = draft.visionTextStructuredOutputEnabled;
            }
            if (draft.visionTextMaxOutputTokens !== init.visionTextMaxOutputTokens) {
                visionTextPatch.maxOutputTokens = draft.visionTextMaxOutputTokens;
            }
            if (draft.visionTextSystemPrompt !== init.visionTextSystemPrompt) {
                visionTextPatch.systemPrompt = draft.visionTextSystemPrompt;
            }
            if (draft.visionTextHistoryEnabled !== init.visionTextHistoryEnabled) {
                visionTextPatch.historyEnabled = draft.visionTextHistoryEnabled;
            }
            if (Object.keys(visionTextPatch).length > 0) newConfig.visionText = visionTextPatch;

            const normalizedVideoDefaults = normalizeVideoTaskDefaults(draft.videoTaskDefaults);
            const normalizedVideoSync = normalizeVideoSyncOptions(draft.videoSyncOptions);
            const videoPatch: NonNullable<AppConfigPartialUpdate['video']> = {};
            if (JSON.stringify(normalizedVideoDefaults) !== JSON.stringify(init.videoTaskDefaults)) {
                videoPatch.taskDefaults = normalizedVideoDefaults;
            }
            if (JSON.stringify(normalizedVideoSync) !== JSON.stringify(init.videoSyncOptions)) {
                videoPatch.syncOptions = normalizedVideoSync;
            }
            if (Object.keys(videoPatch).length > 0) newConfig.video = videoPatch;

            const normalizedBatchFeature = normalizeBatchFeatureConfig(draft.batchFeature);
            if (JSON.stringify(normalizedBatchFeature) !== JSON.stringify(init.batchFeature)) {
                newConfig.batch = normalizedBatchFeature;
            }

            const promptPolishPatch: NonNullable<AppConfigPartialUpdate['promptPolish']> = {};
            if (draft.polishingPrompt !== init.polishingPrompt) promptPolishPatch.systemPrompt = draft.polishingPrompt;
            if (draft.polishingPresetId !== init.polishingPresetId) promptPolishPatch.presetId = draft.polishingPresetId;
            if (draft.polishingThinkingEnabled !== init.polishingThinkingEnabled) {
                promptPolishPatch.thinkingEnabled = draft.polishingThinkingEnabled;
            }
            if (draft.polishingThinkingEffort !== init.polishingThinkingEffort) {
                promptPolishPatch.thinkingEffort =
                    draft.polishingThinkingEffort.trim() || DEFAULT_PROMPT_POLISH_THINKING_EFFORT;
            }
            if (draft.polishingThinkingEffortFormat !== init.polishingThinkingEffortFormat) {
                promptPolishPatch.thinkingEffortFormat = draft.polishingThinkingEffortFormat;
            }
            if (JSON.stringify(normalizedCustomPrompts) !== JSON.stringify(init.polishingCustomPrompts)) {
                promptPolishPatch.customPrompts = normalizedCustomPrompts;
            }
            if (JSON.stringify(normalizedPickerOrder) !== JSON.stringify(init.polishPickerOrder)) {
                promptPolishPatch.pickerOrder = normalizedPickerOrder;
            }
            if (Object.keys(promptPolishPatch).length > 0) newConfig.promptPolish = promptPolishPatch;

            const runtimePatch: NonNullable<AppConfigPartialUpdate['runtime']> = {};
            if (draft.storageMode !== init.storageMode) runtimePatch.desktopStorageMode = draft.storageMode;
            const trimmedStoragePath = draft.imageStoragePath.trim();
            if (trimmedStoragePath !== init.imageStoragePath) {
                if (draft.isDesktopRuntime) {
                    try {
                        const authorizedDir = await setAuthorizedImageStorageDir(trimmedStoragePath || null);
                        const resolvedPath = authorizedDir ?? '';
                        runtimePatch.desktopStoragePath = resolvedPath;
                        draft.setImageStoragePath(resolvedPath);
                        draft.setImageStoragePathError('');
                    } catch (error: unknown) {
                        const message = error instanceof Error ? error.message : String(error || '');
                        draft.setImageStoragePathError(message || t('settings.general.desktopImageStoragePath'));
                        return;
                    }
                } else {
                    runtimePatch.desktopStoragePath = trimmedStoragePath;
                }
            }
            if (draft.effectiveConnectionMode !== init.connectionMode) {
                runtimePatch.connectionMode = draft.effectiveConnectionMode;
            }
            if (draft.maxConcurrentTasks !== init.maxConcurrentTasks) {
                runtimePatch.maxConcurrentTasks = draft.maxConcurrentTasks;
            }
            if (draft.promptHistoryLimit !== init.promptHistoryLimit) {
                runtimePatch.promptHistoryLimit = draft.promptHistoryLimit;
            }
            const normalizedHidden = normalizeHiddenPromptToolbarButtons(draft.hiddenPromptToolbarButtons);
            if (JSON.stringify(normalizedHidden) !== JSON.stringify(init.hiddenPromptToolbarButtons)) {
                runtimePatch.hiddenPromptToolbarButtons = normalizedHidden;
            }
            if (draft.desktopProxyMode !== init.desktopProxyMode) {
                runtimePatch.desktopProxyMode = draft.desktopProxyMode;
            }
            if (draft.desktopProxyUrl !== init.desktopProxyUrl || draft.desktopProxyMode !== init.desktopProxyMode) {
                const trimmed = draft.desktopProxyUrl.trim();
                if (draft.desktopProxyMode === 'manual' && !trimmed) {
                    draft.setProxyUrlError(t('settings.general.proxyUrlRequired'));
                    return;
                }
                if (draft.desktopProxyMode === 'manual' && !isValidProxyUrl(trimmed)) {
                    draft.setProxyUrlError(t('settings.general.proxyUrlInvalid'));
                    return;
                }
                draft.setProxyUrlError('');
                runtimePatch.desktopProxyUrl =
                    draft.desktopProxyMode === 'manual' ? normalizeDesktopProxyUrl(trimmed) : trimmed;
            }
            if (draft.desktopPromoServiceMode !== init.desktopPromoServiceMode) {
                runtimePatch.desktopPublicServiceMode = draft.desktopPromoServiceMode;
            }
            if (
                draft.desktopPromoServiceUrl !== init.desktopPromoServiceUrl ||
                draft.desktopPromoServiceMode !== init.desktopPromoServiceMode
            ) {
                const trimmed = draft.desktopPromoServiceUrl.trim();
                if (draft.desktopPromoServiceMode === 'origin' || draft.desktopPromoServiceMode === 'endpoint') {
                    if (!trimmed) {
                        draft.setPromoServiceUrlError(
                            draft.desktopPromoServiceMode === 'origin'
                                ? t('settings.general.promoServiceOriginRequired')
                                : t('settings.general.promoServiceEndpointRequired')
                        );
                        return;
                    }
                    const normalized = normalizeDesktopPromoServiceUrl(trimmed, draft.desktopPromoServiceMode);
                    if (!normalized) {
                        draft.setPromoServiceUrlError(
                            draft.desktopPromoServiceMode === 'origin'
                                ? t('settings.general.promoServiceOriginInvalid')
                                : t('settings.general.promoServiceEndpointInvalid')
                        );
                        return;
                    }
                    draft.setPromoServiceUrlError('');
                    runtimePatch.desktopPublicServiceUrl = normalized;
                } else {
                    draft.setPromoServiceUrlError('');
                    runtimePatch.desktopPublicServiceUrl = '';
                }
            }
            if (draft.desktopDebugMode !== init.desktopDebugMode) {
                runtimePatch.desktopDebugMode = draft.desktopDebugMode;
            }
            if (Object.keys(runtimePatch).length > 0) newConfig.runtime = runtimePatch;

            saveConfig(newConfig);
            saveSyncConfig(draft.currentSyncConfig);
            draft.setInitialSyncConfigSnapshot(draft.currentSyncConfigSnapshot);
            draft.setS3Status(
                isS3SyncConfigConfigured(draft.currentSyncConfig.s3)
                    ? {
                          configured: true,
                          endpoint: draft.currentSyncConfig.s3.endpoint,
                          region: draft.currentSyncConfig.s3.region,
                          bucket: draft.currentSyncConfig.s3.bucket,
                          forcePathStyle: draft.currentSyncConfig.s3.forcePathStyle,
                          allowRemoteDeletion: draft.currentSyncConfig.s3.allowRemoteDeletion,
                          rootPrefix: draft.currentSyncConfig.s3.prefix,
                          profileId: draft.currentSyncConfig.s3.profileId
                      }
                    : { configured: false, message: t('settings.general.s3IncompleteConfigInBrowser') }
            );
            if (newConfig.batch) {
                draft.setBatchFeature(normalizedBatchFeature);
                draft.setBatchPromptDraft(
                    getBatchPlanningSystemPrompt(normalizedBatchFeature, normalizedBatchFeature.defaultStrategyId)
                );
            }
            onConfigChange(newConfig);
            draft.setSaveWarningMessage('');
            draft.setSaved(true);
            addNotice(t('settings.saveSuccess'), 'success');
            window.setTimeout(() => draft.setOpen(false), 600);
        },
        [addNotice, draft, onConfigChange, t]
    );

    const handleSave = React.useCallback(() => {
        if (hasPendingUnifiedProviderDraft) {
            draft.setPendingEndpointSaveConfirmOpen(true);
            return;
        }
        void saveSettings();
    }, [draft, hasPendingUnifiedProviderDraft, saveSettings]);

    const handleAddPendingEndpointAndSave = React.useCallback(() => {
        const addition = createUnifiedProviderEndpointAddition();
        applyUnifiedProviderEndpointAddition(addition);
        draft.setPendingEndpointSaveConfirmOpen(false);
        void saveSettings({ endpointAddition: addition });
    }, [applyUnifiedProviderEndpointAddition, createUnifiedProviderEndpointAddition, draft, saveSettings]);

    const handleSaveWithoutPendingEndpoint = React.useCallback(() => {
        draft.setPendingEndpointSaveConfirmOpen(false);
        void saveSettings();
    }, [draft, saveSettings]);

    const handleReset = React.useCallback(() => {
        const resetConfig = resetConfigToDefaults();
        if (draft.isDesktopRuntime) {
            void setAuthorizedImageStorageDir(null).catch((error: unknown) => {
                console.warn('Failed to reset authorized desktop image storage directory:', error);
            });
        }
        const resetRestriction = getClientDirectLinkRestriction({
            enabled: draft.clientDirectLinkPriority,
            providerEndpoints: resetConfig.providerEndpoints
        });
        const resetConnectionMode = resetRestriction ? 'direct' : resetConfig.runtime.connectionMode;
        clearSyncConfig();
        const resetAppLanguage = detectRuntimeAppLanguage();
        draft.setAppLanguage(resetAppLanguage);
        setLanguage(resetAppLanguage);
        draft.setProviderEndpoints(resetConfig.providerEndpoints);
        draft.setModelCatalog(resetConfig.modelCatalog);
        draft.setModelTaskDefaultCatalogEntryIds(resetConfig.taskDefaults);
        draft.setModelCatalogSearch('');
        draft.setProviderModelRefreshStatus({});
        draft.setNewUnifiedProviderTemplateKey(getProviderEndpointTemplateKey(TEXT_PROVIDER_ENDPOINT_TEMPLATES[0]));
        draft.clearNewUnifiedProviderDraft();
        draft.setUnifiedProviderApiKeyVisibility({});
        draft.setModelManagerDialog(null);
        draft.setVisionTextModelSelectionEndpointId('');
        draft.setVisionTextTaskType(DEFAULT_VISION_TEXT_TASK_TYPE);
        draft.setVisionTextDetail(DEFAULT_VISION_TEXT_DETAIL);
        draft.setVisionTextResponseFormat(DEFAULT_VISION_TEXT_RESPONSE_FORMAT);
        draft.setVisionTextStreamingEnabled(DEFAULT_VISION_TEXT_STREAMING_ENABLED);
        draft.setVisionTextStructuredOutputEnabled(DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED);
        draft.setVisionTextMaxOutputTokens(DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS);
        draft.setVisionTextSystemPrompt(DEFAULT_VISION_TEXT_SYSTEM_PROMPT);
        draft.setVisionTextHistoryEnabled(true);
        draft.setVideoTaskDefaults(DEFAULT_VIDEO_TASK_DEFAULTS);
        draft.setVideoSyncOptions(DEFAULT_VIDEO_SYNC_OPTIONS);
        draft.setBatchFeature(DEFAULT_BATCH_FEATURE_CONFIG);
        draft.setBatchPromptEditorOpen(false);
        draft.setBatchPromptDraft(DEFAULT_BATCH_PLAN_SYSTEM_PROMPT);
        draft.setPolishingPrompt(DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT);
        draft.setPolishingPresetId(DEFAULT_POLISHING_PRESET_ID);
        draft.setPolishingThinkingEnabled(DEFAULT_PROMPT_POLISH_THINKING_ENABLED);
        draft.setPolishingThinkingEffort(DEFAULT_PROMPT_POLISH_THINKING_EFFORT);
        draft.setPolishingThinkingEffortFormat(DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT);
        draft.setPolishingCustomPrompts([]);
        draft.setPolishPickerOrder(getDefaultPolishPickerOrder());
        draft.setPolishPromptEditIndex(null);
        draft.setNewPolishPromptName('');
        draft.setNewPolishPromptSystemPrompt('');
        draft.setStorageMode('auto');
        draft.setImageStoragePath('');
        draft.setImageStoragePathError('');
        draft.setConnectionMode(resetConnectionMode);
        draft.setMaxConcurrentTasks(3);
        draft.setPromptHistoryLimit(DEFAULT_PROMPT_HISTORY_LIMIT);
        draft.setHiddenPromptToolbarButtons([...DEFAULT_HIDDEN_PROMPT_TOOLBAR_BUTTONS]);
        draft.setDesktopProxyMode('disabled');
        draft.setDesktopProxyUrl('');
        draft.setDesktopPromoServiceMode('current');
        draft.setDesktopPromoServiceUrl('');
        draft.setDesktopDebugMode(false);
        draft.resetS3LocalForm();
        draft.setProxyUrlError('');
        draft.setPromoServiceUrlError('');
        draft.setSaveWarningMessage('');
        onConfigChange({
            ...resetConfig,
            appLanguage: resetAppLanguage,
            runtime: { ...resetConfig.runtime, connectionMode: resetConnectionMode }
        });
        draft.setSaved(true);
        window.setTimeout(() => draft.setOpen(false), 600);
    }, [draft, onConfigChange, setLanguage]);

    return {
        handleSave,
        handleAddPendingEndpointAndSave,
        handleSaveWithoutPendingEndpoint,
        handleReset
    };
}
