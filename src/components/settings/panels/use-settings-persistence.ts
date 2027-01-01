'use client';

import {
    IMAGE_PROVIDER_ENDPOINT_TEMPLATES,
    TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    VIDEO_PROVIDER_ENDPOINT_TEMPLATES,
    getProviderEndpointTemplateByKey,
    getProviderEndpointTemplateKey
} from '@/components/settings/provider-endpoint-templates';
import { hydrateDesktopConfigSecrets, type AppConfigPartialUpdate } from '@/lib/config';
import { getAuthorizedImageStorageDir, getDefaultImageStorageDir } from '@/lib/desktop-runtime';
import type { AppLanguage } from '@/lib/i18n/language';
import { normalizeUnifiedProviderModelConfig, type ModelTaskCapability } from '@/lib/provider-model-catalog';
import { hydrateDesktopSyncSecrets } from '@/lib/sync';
import * as React from 'react';
import type {
    AddNoticeFn,
    PromptPolishModelSelectionTask,
    SettingsCatalogHook,
    SettingsDraftHook,
    SettingsOpenTarget,
    Translate
} from './types';
import { useSettingsIoActions } from './use-settings-io-actions';
import { useSettingsSaveActions } from './use-settings-save-actions';

type PendingOpenTargetEffect = {
    nonce: number;
    intent: 'edit-endpoint' | 'manage-endpoint-models' | 'select-task-model';
    endpointId: string;
    taskCapability?: ModelTaskCapability;
};

export function useSettingsPersistence(params: {
    draft: SettingsDraftHook;
    catalog: SettingsCatalogHook;
    openTarget?: SettingsOpenTarget;
    onConfigChange: (config: AppConfigPartialUpdate) => void;
    setLanguage: (lang: AppLanguage) => void;
    addNotice: AddNoticeFn;
    t: Translate;
}) {
    const { draft, catalog, openTarget, onConfigChange, setLanguage, addNotice, t } = params;
    const {
        open,
        setOpen,
        saved,
        hasUnsavedChanges,
        isDesktopRuntime,
        providerEndpoints,
        hydrateDraftFromStorage,
        setDiscardConfirmOpen,
        setHasEnvPolishingPrompt,
        setEnvPolishingThinkingEffort,
        setClientDirectLinkPriority,
        setDefaultImageStoragePath,
        setImageStoragePath,
        setInitialConfig,
        setProviderEndpoints,
        setDesktopProxyUrl,
        setS3SecretAccessKey,
        setInitialSyncConfigSnapshot
    } = draft;
    const { openProviderEndpointModelManager, openTaskBindingModelManager } = catalog;

    const saveActions = useSettingsSaveActions({ draft, catalog, onConfigChange, setLanguage, addNotice, t });
    const ioActions = useSettingsIoActions({ draft, onConfigChange, setLanguage, addNotice, t });

    const [handledOpenTargetNonce, setHandledOpenTargetNonce] = React.useState<number | null>(null);
    const [pendingOpenTargetEffect, setPendingOpenTargetEffect] = React.useState<PendingOpenTargetEffect | null>(null);

    if (openTarget && openTarget.nonce !== handledOpenTargetNonce) {
        setHandledOpenTargetNonce(openTarget.nonce);
        const snapshot = hydrateDraftFromStorage(openTarget.view);
        setOpen(true);
        setDiscardConfirmOpen(false);

        const templateFromTarget = openTarget.providerTemplateId
            ? getProviderEndpointTemplateByKey(openTarget.providerTemplateId)
            : null;
        const defaultTemplate =
            templateFromTarget ||
            (openTarget.view === 'image-endpoints'
                ? IMAGE_PROVIDER_ENDPOINT_TEMPLATES[0]
                : openTarget.view === 'video-endpoints'
                  ? (VIDEO_PROVIDER_ENDPOINT_TEMPLATES.find((template) => template.adapterStatus === 'implemented') ??
                    VIDEO_PROVIDER_ENDPOINT_TEMPLATES[0])
                  : TEXT_PROVIDER_ENDPOINT_TEMPLATES[0]);

        if (openTarget.intent === 'add-endpoint') {
            draft.setNewUnifiedProviderTemplateKey(getProviderEndpointTemplateKey(defaultTemplate));
            draft.setSettingsView('provider-endpoints');
            setPendingOpenTargetEffect(null);
        } else {
            const endpoint = openTarget.providerEndpointId
                ? snapshot.providerEndpoints.find((item) => item.id === openTarget.providerEndpointId)
                : null;
            if (endpoint && openTarget.taskCapability === 'vision.text') {
                draft.setVisionTextModelSelectionEndpointId(endpoint.id);
            }
            if (
                endpoint &&
                (openTarget.taskCapability === 'prompt.polish' || openTarget.taskCapability === 'prompt.batchPlan')
            ) {
                draft.setPromptModelSelectionEndpointIds((current) => ({
                    ...current,
                    [openTarget.taskCapability as PromptPolishModelSelectionTask]: endpoint.id
                }));
            }
            if (endpoint && openTarget.intent === 'edit-endpoint') {
                draft.setSettingsView('provider-endpoints');
                setPendingOpenTargetEffect({
                    nonce: openTarget.nonce,
                    intent: 'edit-endpoint',
                    endpointId: endpoint.id
                });
            } else if (endpoint && openTarget.intent === 'manage-endpoint-models') {
                setPendingOpenTargetEffect({
                    nonce: openTarget.nonce,
                    intent: 'manage-endpoint-models',
                    endpointId: endpoint.id
                });
            } else if (endpoint && openTarget.intent === 'select-task-model' && openTarget.taskCapability) {
                setPendingOpenTargetEffect({
                    nonce: openTarget.nonce,
                    intent: 'select-task-model',
                    endpointId: endpoint.id,
                    taskCapability: openTarget.taskCapability
                });
            } else {
                setPendingOpenTargetEffect(null);
            }
        }
    }

    React.useEffect(() => {
        if (!open) return;
        let active = true;
        fetch('/api/config')
            .then((response) => response.json())
            .then((data) => {
                if (!active) return;
                setHasEnvPolishingPrompt(Boolean(data.hasEnvPolishingPrompt));
                setEnvPolishingThinkingEffort(
                    typeof data.envPolishingThinkingEffort === 'string' ? data.envPolishingThinkingEffort : ''
                );
                setClientDirectLinkPriority(Boolean(data.clientDirectLinkPriority));
            })
            .catch((error: unknown) => {
                if (!active) return;
                console.warn('Failed to load server configuration:', error);
                setClientDirectLinkPriority(false);
            });
        return () => {
            active = false;
        };
    }, [open, setClientDirectLinkPriority, setEnvPolishingThinkingEffort, setHasEnvPolishingPrompt]);

    React.useEffect(() => {
        if (!open || !isDesktopRuntime) return;
        let active = true;

        getDefaultImageStorageDir()
            .then((path) => {
                if (active) setDefaultImageStoragePath(path);
            })
            .catch((error: unknown) => {
                console.warn('Failed to load default desktop image storage directory:', error);
            });

        getAuthorizedImageStorageDir()
            .then((authorizedDir) => {
                if (!active) return;
                const resolvedPath = authorizedDir ?? '';
                setImageStoragePath(resolvedPath);
                setInitialConfig((current) => ({ ...current, imageStoragePath: resolvedPath }));
            })
            .catch((error: unknown) => {
                console.warn('Failed to load authorized desktop image storage directory:', error);
            });

        hydrateDesktopConfigSecrets()
            .then((hydrated) => {
                if (!active) return;
                const normalizedHydrated = normalizeUnifiedProviderModelConfig({
                    providerEndpoints: hydrated.providerEndpoints,
                    modelCatalog: hydrated.modelCatalog,
                    taskDefaults: hydrated.taskDefaults
                });
                setProviderEndpoints(normalizedHydrated.providerEndpoints);
                setDesktopProxyUrl(hydrated.runtime.desktopProxyUrl || '');
                setInitialConfig((current) => ({
                    ...current,
                    providerEndpoints: normalizedHydrated.providerEndpoints,
                    desktopProxyUrl: hydrated.runtime.desktopProxyUrl || ''
                }));
            })
            .catch((error: unknown) => {
                console.warn('Failed to hydrate desktop config secrets in settings:', error);
            });

        hydrateDesktopSyncSecrets()
            .then((hydratedSync) => {
                if (!active || !hydratedSync) return;
                setS3SecretAccessKey(hydratedSync.s3.secretAccessKey);
                setInitialSyncConfigSnapshot(
                    JSON.stringify({
                        s3: hydratedSync.s3,
                        autoSync: hydratedSync.autoSync,
                        ui: hydratedSync.ui
                    })
                );
            })
            .catch((error: unknown) => {
                console.warn('Failed to hydrate desktop S3 secrets in settings:', error);
            });

        return () => {
            active = false;
        };
    }, [
        isDesktopRuntime,
        open,
        setDefaultImageStoragePath,
        setDesktopProxyUrl,
        setImageStoragePath,
        setInitialConfig,
        setInitialSyncConfigSnapshot,
        setProviderEndpoints,
        setS3SecretAccessKey
    ]);

    React.useEffect(() => {
        if (!open || !pendingOpenTargetEffect) return;
        const action = pendingOpenTargetEffect;
        const timer = window.setTimeout(() => {
            setPendingOpenTargetEffect((current) => (current?.nonce === action.nonce ? null : current));
            if (action.intent === 'edit-endpoint') {
                document.getElementById(`provider-endpoint-key-${action.endpointId}`)?.focus();
                return;
            }
            const endpoint = providerEndpoints.find((item) => item.id === action.endpointId);
            if (!endpoint) return;
            if (action.intent === 'manage-endpoint-models') {
                openProviderEndpointModelManager(endpoint);
            } else if (action.intent === 'select-task-model' && action.taskCapability) {
                openTaskBindingModelManager(action.taskCapability, endpoint);
            }
        }, 0);
        return () => window.clearTimeout(timer);
    }, [open, openProviderEndpointModelManager, openTaskBindingModelManager, pendingOpenTargetEffect, providerEndpoints]);

    const handleDialogOpenChange = React.useCallback(
        (nextOpen: boolean) => {
            if (nextOpen) {
                hydrateDraftFromStorage('main');
                setOpen(true);
                return;
            }
            if (!saved && hasUnsavedChanges) {
                setDiscardConfirmOpen(true);
                return;
            }
            setOpen(false);
        },
        [hasUnsavedChanges, hydrateDraftFromStorage, saved, setDiscardConfirmOpen, setOpen]
    );

    const handleConfirmDiscardChanges = React.useCallback(() => {
        setDiscardConfirmOpen(false);
        setOpen(false);
    }, [setDiscardConfirmOpen, setOpen]);

    return {
        ...saveActions,
        ...ioActions,
        handleDialogOpenChange,
        handleConfirmDiscardChanges
    };
}
