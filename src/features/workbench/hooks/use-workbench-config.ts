'use client';

import { useAccountSession } from '@/components/account/account-session-provider';
import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import { useWorkbenchFormPreferences } from '@/features/workbench/hooks/use-workbench-form-preferences';
import { parseServerRuntimeConfig } from '@/features/workbench/state/runtime';
import { workbenchFormStore } from '@/features/workbench/state/workbench-form-store';
import { clientDirectLinkPriorityEnv } from '@/features/workbench/state/workbench-types';
import {
    getDesktopDisplayImagePath,
    getImageMimeTypeFromFilename,
    isBrowserAddressableImagePath
} from '@/features/workbench/utils/image-files';
import { buildAccountWorkbenchProvider, withAccountWorkbenchProvider } from '@/lib/account-workbench';
import { normalizeBatchFeatureConfig } from '@/lib/batch-config';
import { blobUrlStore } from '@/lib/blob-url-store';
import {
    CONFIG_CHANGED_EVENT,
    buildLegacyConfigBackupPayload,
    clearLegacyConfigBackup,
    hydrateDesktopConfigSecrets,
    loadConfig,
    mergeConfigPatch,
    saveConfig,
    useAppConfig,
    useHasLegacyConfigBackup,
    type AppConfigPartialUpdate
} from '@/lib/config';
import { triggerJsonDownload } from '@/lib/config-export';
import {
    CONFIGURATION_REQUIRED_ACTION_KEY,
    CONFIGURATION_REQUIRED_MESSAGE_KEY,
    getConfigurationGuidanceTarget,
    type ConfigurationGuidanceKind,
    type ConfigurationGuidanceTarget
} from '@/lib/configuration-guidance';
import { desktopProxyConfigFromAppConfig } from '@/lib/desktop-config';
import { invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import { getImageReferenceValidationIssueMessageDescriptor } from '@/lib/image-reference-limits';
import {
    extractCustomImageModelsFromCatalog,
    resolvePromptPolishCatalogSelection,
    resolveVisionTextCatalogSelection
} from '@/lib/provider-model-catalog';
import { hydrateDesktopSyncSecrets } from '@/lib/sync';
import { DEFAULT_VISION_TEXT_API_COMPATIBILITY } from '@/lib/vision-text-types';
import type { HistoryImage } from '@/types/history';
import * as React from 'react';

export function useWorkbenchConfig() {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();
    const accountSession = useAccountSession();
    const hasLegacyConfigBackup = useHasLegacyConfigBackup();
    const [legacyBackupDialogDismissed, setLegacyBackupDialogDismissed] = React.useState(false);

    const persistedAppConfig = useAppConfig();
    const [temporaryUrlOverrides, setTemporaryUrlOverrides] = React.useState<AppConfigPartialUpdate>({});
    const urlConfigOverridesRef = React.useRef<AppConfigPartialUpdate>({});

    const [serverRuntimeConfigLoaded, setServerRuntimeConfigLoaded] = React.useState(false);
    const [clientDirectLinkPriority, setClientDirectLinkPriority] = React.useState(clientDirectLinkPriorityEnv);
    const [settingsOpenTarget, setSettingsOpenTarget] = React.useState<
        (ConfigurationGuidanceTarget & { nonce: number }) | null
    >(null);

    const accountWorkbenchProvider = React.useMemo(
        () =>
            buildAccountWorkbenchProvider({
                user: accountSession.user,
                integration: accountSession.integration,
                models: accountSession.models
            }),
        [accountSession.integration, accountSession.models, accountSession.user]
    );

    const storedAppConfig = React.useMemo(
        () =>
            Object.keys(temporaryUrlOverrides).length > 0
                ? mergeConfigPatch(persistedAppConfig, temporaryUrlOverrides)
                : persistedAppConfig,
        [persistedAppConfig, temporaryUrlOverrides]
    );
    const appConfig = React.useMemo(
        () => withAccountWorkbenchProvider(storedAppConfig, accountWorkbenchProvider),
        [accountWorkbenchProvider, storedAppConfig]
    );
    const customImageModels = React.useMemo(
        () => extractCustomImageModelsFromCatalog(appConfig.providerEndpoints, appConfig.modelCatalog),
        [appConfig.modelCatalog, appConfig.providerEndpoints]
    );
    const desktopProxyConfig = React.useMemo(() => desktopProxyConfigFromAppConfig(appConfig), [appConfig]);
    const batchFeatureConfig = React.useMemo(() => normalizeBatchFeatureConfig(appConfig.batch), [appConfig.batch]);
    const hasBatchPlanningModel = React.useMemo(() => {
        const selection = resolvePromptPolishCatalogSelection(appConfig, 'prompt.batchPlan');
        return Boolean(selection.endpoint && selection.modelId && selection.apiKey);
    }, [appConfig]);

    const formPreferences = useWorkbenchFormPreferences({
        appConfig,
        accountWorkbenchProvider,
        customImageModels
    });

    const getImageReferenceNotice = React.useCallback(
        (issue: Parameters<typeof getImageReferenceValidationIssueMessageDescriptor>[0]) => {
            const descriptor = getImageReferenceValidationIssueMessageDescriptor(issue);
            return t(descriptor.key, descriptor.params);
        },
        [t]
    );

    const handleConfigChange = React.useCallback(
        (newConfig: AppConfigPartialUpdate) => {
            const changedKeys = new Set(Object.keys(newConfig));
            if (changedKeys.size > 0 && Object.keys(urlConfigOverridesRef.current).length > 0) {
                const nextOverrides: Record<string, unknown> = {};
                for (const [key, value] of Object.entries(urlConfigOverridesRef.current)) {
                    if (!changedKeys.has(key)) nextOverrides[key] = value;
                }
                urlConfigOverridesRef.current = nextOverrides as AppConfigPartialUpdate;
                setTemporaryUrlOverrides(nextOverrides as AppConfigPartialUpdate);
            }
            const nextStored = mergeConfigPatch(storedAppConfig, newConfig);
            const runtimeNext = withAccountWorkbenchProvider(nextStored, accountWorkbenchProvider);
            const visionSelection = resolveVisionTextCatalogSelection(runtimeNext);
            workbenchFormStore.setState((prev) => ({
                ...prev,
                ...(visionSelection.endpoint?.id
                    ? {
                          visionTextProviderInstanceId: visionSelection.endpoint.id,
                          visionTextModelId: visionSelection.modelId
                      }
                    : {}),
                visionTextApiCompatibility: visionSelection.apiCompatibility || DEFAULT_VISION_TEXT_API_COMPATIBILITY,
                ...(newConfig.visionText?.taskType !== undefined
                    ? { visionTextTaskType: newConfig.visionText.taskType }
                    : {}),
                ...(newConfig.visionText?.detail !== undefined ? { visionTextDetail: newConfig.visionText.detail } : {}),
                ...(newConfig.visionText?.responseFormat !== undefined
                    ? { visionTextResponseFormat: newConfig.visionText.responseFormat }
                    : {}),
                ...(newConfig.visionText?.streamingEnabled !== undefined
                    ? { visionTextStreamingEnabled: newConfig.visionText.streamingEnabled }
                    : {}),
                ...(newConfig.visionText?.structuredOutputEnabled !== undefined
                    ? { visionTextStructuredOutputEnabled: newConfig.visionText.structuredOutputEnabled }
                    : {}),
                ...(newConfig.visionText?.maxOutputTokens !== undefined
                    ? { visionTextMaxOutputTokens: newConfig.visionText.maxOutputTokens }
                    : {}),
                ...(newConfig.visionText?.systemPrompt !== undefined
                    ? { visionTextSystemPrompt: newConfig.visionText.systemPrompt }
                    : {})
            }));
        },
        [accountWorkbenchProvider, storedAppConfig]
    );

    const applyUrlConfigOverrides = React.useCallback(
        (configUpdates: AppConfigPartialUpdate, options?: { persistConfig?: boolean }) => {
            if (Object.keys(configUpdates).length === 0) return;
            if (options?.persistConfig) {
                saveConfig(configUpdates);
                return;
            }
            urlConfigOverridesRef.current = { ...urlConfigOverridesRef.current, ...configUpdates };
            setTemporaryUrlOverrides((prev) => ({ ...prev, ...configUpdates }));
        },
        []
    );

    const refreshStoredAppConfig = React.useCallback(() => {
        urlConfigOverridesRef.current = {};
        setTemporaryUrlOverrides({});
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(CONFIG_CHANGED_EVENT, { detail: { changedKeys: [] } }));
        }
        loadConfig();
    }, []);

    const handleExportLegacyConfigBackup = React.useCallback(() => {
        const payload = buildLegacyConfigBackupPayload();
        if (!payload) {
            addNotice(t('settings.legacyBackup.exportFailedNotice'), 'error');
            return;
        }
        triggerJsonDownload(`gpt-image-playground-v2-backup-${new Date().toISOString().slice(0, 10)}.json`, payload);
        addNotice(t('settings.legacyBackup.exportedNotice'), 'success');
    }, [addNotice, t]);

    const handleClearLegacyConfigBackup = React.useCallback(() => {
        clearLegacyConfigBackup();
        setLegacyBackupDialogDismissed(true);
        addNotice(t('settings.legacyBackup.clearedNotice'), 'success');
    }, [addNotice, t]);

    const openConfigurationGuidanceTarget = React.useCallback((target: ConfigurationGuidanceTarget) => {
        setSettingsOpenTarget((current) => ({ ...target, nonce: (current?.nonce ?? 0) + 1 }));
    }, []);

    const showConfigurationRequiredNotice = React.useCallback(
        (kind: ConfigurationGuidanceKind, overrides: Partial<ConfigurationGuidanceTarget> = {}) => {
            const target = getConfigurationGuidanceTarget(kind, overrides);
            addNotice(t(CONFIGURATION_REQUIRED_MESSAGE_KEY), {
                tone: 'warning',
                durationMs: 8000,
                action: {
                    label: t(CONFIGURATION_REQUIRED_ACTION_KEY),
                    onClick: () => openConfigurationGuidanceTarget(target)
                }
            });
        },
        [addNotice, openConfigurationGuidanceTarget, t]
    );

    const handleOpenVisionTextSettings = React.useCallback(() => {
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('visionText'));
    }, [openConfigurationGuidanceTarget]);
    const handleOpenPromptPolishSettings = React.useCallback(() => {
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('polish'));
    }, [openConfigurationGuidanceTarget]);
    const handleOpenVideoSettings = React.useCallback(() => {
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('video'));
    }, [openConfigurationGuidanceTarget]);

    // Hydrate desktop secrets from OS keyring (async).
    React.useEffect(() => {
        if (!isTauriDesktop()) return;
        void hydrateDesktopConfigSecrets().catch((error: unknown) => {
            console.warn('Failed to hydrate desktop config secrets from OS keyring:', error);
        });
        void hydrateDesktopSyncSecrets().catch((error: unknown) => {
            console.warn('Failed to hydrate desktop sync secrets from OS keyring:', error);
        });
    }, []);

    // Load server runtime configuration (async).
    React.useEffect(() => {
        let active = true;
        async function loadServerRuntimeConfig() {
            try {
                const response = await fetch('/api/config');
                if (response.ok) {
                    const runtimeConfig = parseServerRuntimeConfig(await response.json());
                    if (active && runtimeConfig.clientDirectLinkPriority !== undefined) {
                        setClientDirectLinkPriority(runtimeConfig.clientDirectLinkPriority);
                    }
                }
            } catch (error) {
                console.warn('Failed to load server runtime configuration:', error);
            } finally {
                if (active) setServerRuntimeConfigLoaded(true);
            }
        }
        void loadServerRuntimeConfig();
        return () => {
            active = false;
        };
    }, []);

    React.useEffect(() => {
        const customPath = appConfig.runtime.desktopStoragePath || undefined;
        blobUrlStore.setFallbackLoader(async (filename) => {
            if (!isTauriDesktop()) return null;
            try {
                const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                    filename,
                    customStoragePath: customPath
                });
                return new Blob([new Uint8Array(bytes)], { type: getImageMimeTypeFromFilename(filename) });
            } catch (error) {
                console.warn(`Failed to load local image ${filename}:`, error);
                return null;
            }
        });
        return () => {
            blobUrlStore.setFallbackLoader(null);
        };
    }, [appConfig.runtime.desktopStoragePath]);

    React.useEffect(() => {
        return () => {
            blobUrlStore.clearAll();
        };
    }, []);

    React.useEffect(() => {
        blobUrlStore.clearFailed();
    }, [appConfig.runtime.desktopStoragePath]);

    React.useEffect(() => {
        if (typeof window === 'undefined') return;
        const handleQuotaEvent = (event: Event) => {
            const detail = (event as CustomEvent<{ scope?: string }>).detail;
            const scopeLabel =
                detail?.scope === 'image-history'
                    ? t('workbench.storage.scope.imageHistory')
                    : detail?.scope === 'vision-text-history'
                      ? t('workbench.storage.scope.visionTextHistory')
                      : detail?.scope === 'prompt-history'
                        ? t('workbench.storage.scope.promptHistory')
                        : t('workbench.storage.scope.localStorage');
            addNotice(t('workbench.storage.quotaExceeded', { scope: scopeLabel }), 'warning');
        };
        window.addEventListener('app-storage-quota-exceeded', handleQuotaEvent);
        return () => window.removeEventListener('app-storage-quota-exceeded', handleQuotaEvent);
    }, [addNotice, t]);

    const getImageSrc = React.useCallback((filename: string): string | undefined => {
        const cached = blobUrlStore.getCached(filename);
        if (cached) return cached;
        if (blobUrlStore.hasFailed(filename)) return undefined;
        blobUrlStore.request(filename);
        return undefined;
    }, []);

    const getHistoryImagePath = React.useCallback(
        (image: HistoryImage): string | undefined => {
            if (image.path && !image.path.startsWith('/api/image/')) {
                if (isTauriDesktop() && !isBrowserAddressableImagePath(image.path)) {
                    return getImageSrc(image.filename);
                }
                return getDesktopDisplayImagePath(image.path);
            }
            return getImageSrc(image.filename);
        },
        [getImageSrc]
    );

    return {
        appConfig,
        storedAppConfig,
        accountWorkbenchProvider,
        customImageModels,
        desktopProxyConfig,
        batchFeatureConfig,
        hasBatchPlanningModel,
        serverRuntimeConfigLoaded,
        clientDirectLinkPriority,
        urlConfigOverridesRef,
        hasLegacyConfigBackup,
        legacyBackupDialogDismissed,
        setLegacyBackupDialogDismissed,
        handleExportLegacyConfigBackup,
        handleClearLegacyConfigBackup,
        handleConfigChange,
        applyUrlConfigOverrides,
        refreshStoredAppConfig,
        settingsOpenTarget,
        openConfigurationGuidanceTarget,
        showConfigurationRequiredNotice,
        handleOpenVisionTextSettings,
        handleOpenPromptPolishSettings,
        handleOpenVideoSettings,
        getImageReferenceNotice,
        getImageSrc,
        getHistoryImagePath,
        ...formPreferences
    };
}

export type WorkbenchConfigState = ReturnType<typeof useWorkbenchConfig>;
