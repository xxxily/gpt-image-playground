'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormData, EditingFormHandle } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import {
    DEFAULT_SECURE_SHARE_CONSUMED_KEYS,
    KEYLESS_SECURE_SHARE_CONSUMED_KEYS,
    buildPendingSecureShareConsumedKeys,
    type ApplyUrlParamsOptions,
    type PendingSharedConfigChoice,
    type PendingSharedSyncConfigChoice,
    type ShareTextApplyResult,
    type UrlAutostartFormDefaults
} from '@/features/workbench/state/workbench-types';
import { loadConfig, mergeConfigPatch, type AppConfig } from '@/lib/config';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import { getImageModel } from '@/lib/model-registry';
import { extractCustomImageModelsFromCatalog, findImageEndpoint } from '@/lib/provider-model-catalog';
import { decryptShareParams } from '@/lib/share-crypto';
import {
    buildPromptOnlyUrlParams,
    buildSharedConfigUpdates,
    hasMatchingStoredSharedConfig,
    shouldPromptForConfigPersistence
} from '@/lib/shared-config';
import { saveSyncConfig, type SharedSyncConfig, type SharedSyncRestoreOptions } from '@/lib/sync';
import {
    buildCleanedUrl,
    findShareUrlInText,
    getSecureSharePasswordFromHash,
    getSecureSharePayload,
    isLikelyShareTextCandidate,
    parseUrlParams,
    shouldAutoStartFromUrl,
    type ConsumedKeys,
    type ParsedUrlParams
} from '@/lib/url-params';
import * as React from 'react';

type UseWorkbenchShareParams = {
    config: WorkbenchConfigState;
    setSettledEditPrompt: React.Dispatch<React.SetStateAction<string>>;
    setWorkbenchPrompt: (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => void;
    handleEditSubmitRef: React.RefObject<(formData: EditingFormData) => void>;
    applyShareUrlTextRef: React.RefObject<(text: string) => ShareTextApplyResult>;
    runSharedSyncRestoreRef: React.RefObject<((restoreOptions: SharedSyncRestoreOptions) => void) | null>;
    setBatchDisabledByShare: React.Dispatch<React.SetStateAction<boolean>>;
};

export function useWorkbenchShare({
    config,
    setSettledEditPrompt,
    setWorkbenchPrompt,
    handleEditSubmitRef,
    applyShareUrlTextRef,
    runSharedSyncRestoreRef,
    setBatchDisabledByShare
}: UseWorkbenchShareParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const {
        formPreferencesLoaded,
        serverRuntimeConfigLoaded,
        clientDirectLinkPriority,
        urlConfigOverridesRef,
        temporarySharedModelRef,
        applyUrlConfigOverrides,
        editModel,
        setEditModel,
        providerInstanceId,
        setProviderInstanceId,
        videoCatalogEntryId,
        setVideoCatalogEntryId,
        setTaskMode,
        editN,
        editSize,
        editCustomWidth,
        editCustomHeight,
        editQuality,
        outputFormat,
        compression,
        background,
        moderation,
        visionTextProviderInstanceId,
        visionTextModelId,
        visionTextTaskType,
        visionTextDetail,
        visionTextResponseFormat,
        visionTextStreamingEnabled,
        visionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens,
        visionTextSystemPrompt,
        visionTextApiCompatibility
    } = config;

    const urlInitDoneRef = React.useRef(false);
    const secureShareUrlRef = React.useRef('');
    const secureShareConsumedRef = React.useRef<ConsumedKeys | null>(null);
    const secureSharePublicParamsRef = React.useRef<ParsedUrlParams | null>(null);
    const lastPromptShareRecognitionRef = React.useRef<string | null>(null);

    const [promoProfileId, setPromoProfileId] = React.useState<string | null>(null);
    const [secureSharePayload, setSecureSharePayload] = React.useState<string | null>(null);
    const [secureShareDismissed, setSecureShareDismissed] = React.useState(false);
    const [secureShareError, setSecureShareError] = React.useState('');
    const [isUnlockingSecureShare, setIsUnlockingSecureShare] = React.useState(false);
    const [isAutoUnlockingSecureShare, setIsAutoUnlockingSecureShare] = React.useState(false);
    const [pendingSharedConfigChoice, setPendingSharedConfigChoice] = React.useState<PendingSharedConfigChoice | null>(
        null
    );
    const [pendingSharedSyncConfigChoice, setPendingSharedSyncConfigChoice] =
        React.useState<PendingSharedSyncConfigChoice | null>(null);

    const isMobileTauriClient = React.useMemo(() => {
        if (!isTauriDesktop() || typeof navigator === 'undefined') return false;
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    }, []);

    const urlAutostartDefaultsRef = React.useRef<UrlAutostartFormDefaults>({
        n: editN[0],
        providerInstanceId,
        size: editSize,
        customWidth: editCustomWidth,
        customHeight: editCustomHeight,
        quality: editQuality,
        output_format: outputFormat,
        output_compression: compression[0],
        background,
        moderation,
        model: editModel,
        videoCatalogEntryId
    });

    React.useEffect(() => {
        urlAutostartDefaultsRef.current = {
            n: editN[0],
            providerInstanceId,
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: editQuality,
            output_format: outputFormat,
            output_compression: compression[0],
            background,
            moderation,
            model: editModel,
            videoCatalogEntryId
        };
    }, [
        background,
        compression,
        editCustomHeight,
        editCustomWidth,
        editModel,
        editN,
        editQuality,
        editSize,
        moderation,
        outputFormat,
        providerInstanceId,
        videoCatalogEntryId
    ]);

    const applyResolvedUrlParams = React.useCallback(
        (parsed: ParsedUrlParams, consumed: ConsumedKeys, currentUrl: string, options: ApplyUrlParamsOptions = {}) => {
            setPromoProfileId(parsed.promoProfileId ?? null);
            if (parsed.prompt) setWorkbenchPrompt(parsed.prompt);
            setBatchDisabledByShare(parsed.disableBatch === true);

            const currentConfig: AppConfig = mergeConfigPatch(loadConfig(), urlConfigOverridesRef.current);
            const configUpdates = buildSharedConfigUpdates(parsed, currentConfig, {
                clientDirectLinkPriority,
                modelFallback: urlAutostartDefaultsRef.current.model
            });

            if (parsed.model) {
                temporarySharedModelRef.current = options.suppressModelPreferenceSave ? parsed.model : null;
                setEditModel(parsed.model);
            }
            if (parsed.videoTaskMode === 'text-to-video' || parsed.videoTaskMode === 'image-to-video') {
                setTaskMode(parsed.videoTaskMode);
            }
            if (parsed.videoCatalogEntryId) setVideoCatalogEntryId(parsed.videoCatalogEntryId);

            const mergedConfig =
                Object.keys(configUpdates).length > 0 ? mergeConfigPatch(currentConfig, configUpdates) : currentConfig;
            if (Object.keys(configUpdates).length > 0) {
                applyUrlConfigOverrides(configUpdates, { persistConfig: options.persistConfig });
            }

            const mergedCustomModels = extractCustomImageModelsFromCatalog(
                mergedConfig.providerEndpoints,
                mergedConfig.modelCatalog
            );
            const shareProvider = getImageModel(
                parsed.model ?? urlAutostartDefaultsRef.current.model,
                mergedCustomModels
            ).provider;
            const resolvedProviderInstanceId =
                parsed.providerInstanceId ||
                (parsed.baseUrl
                    ? mergedConfig.providerEndpoints.find(
                          (endpoint) =>
                              endpoint.apiBaseUrl.trim().replace(/\/+$/u, '') ===
                              parsed.baseUrl?.trim().replace(/\/+$/u, '')
                      )?.id
                    : undefined) ||
                findImageEndpoint(mergedConfig.providerEndpoints, shareProvider)?.id;
            if (resolvedProviderInstanceId) setProviderInstanceId(resolvedProviderInstanceId);

            const cleanedUrl = buildCleanedUrl(currentUrl, consumed);
            if (cleanedUrl !== currentUrl) window.history.replaceState(null, '', cleanedUrl);

            if (shouldAutoStartFromUrl(parsed) && parsed.videoTaskMode !== 'image-to-video') {
                const formDefaults = urlAutostartDefaultsRef.current;
                handleEditSubmitRef.current({
                    taskMode: parsed.videoTaskMode ?? 'image-generate',
                    prompt: parsed.prompt,
                    n: formDefaults.n,
                    size: formDefaults.size,
                    customWidth: formDefaults.customWidth,
                    customHeight: formDefaults.customHeight,
                    quality: formDefaults.quality,
                    output_format: formDefaults.output_format,
                    output_compression: formDefaults.output_compression,
                    background: formDefaults.background,
                    moderation: formDefaults.moderation,
                    imageFiles: [],
                    maskFile: null,
                    providerInstanceId: resolvedProviderInstanceId ?? formDefaults.providerInstanceId,
                    model: parsed.model ?? formDefaults.model,
                    videoCatalogEntryId: parsed.videoCatalogEntryId ?? formDefaults.videoCatalogEntryId,
                    visionTextProviderInstanceId,
                    visionTextModelId,
                    visionTextTaskType,
                    visionTextDetail,
                    visionTextResponseFormat,
                    visionTextStreamingEnabled,
                    visionTextStructuredOutputEnabled,
                    visionTextMaxOutputTokens,
                    visionTextSystemPrompt,
                    visionTextApiCompatibility
                });
            }
        },
        [
            applyUrlConfigOverrides,
            clientDirectLinkPriority,
            handleEditSubmitRef,
            setBatchDisabledByShare,
            setEditModel,
            setProviderInstanceId,
            setTaskMode,
            setVideoCatalogEntryId,
            setWorkbenchPrompt,
            temporarySharedModelRef,
            urlConfigOverridesRef,
            visionTextApiCompatibility,
            visionTextDetail,
            visionTextMaxOutputTokens,
            visionTextModelId,
            visionTextProviderInstanceId,
            visionTextResponseFormat,
            visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled,
            visionTextSystemPrompt,
            visionTextTaskType
        ]
    );

    const saveAndRestoreSharedSyncConfig = React.useCallback(
        (sharedSyncConfig: SharedSyncConfig) => {
            saveSyncConfig(sharedSyncConfig.config);
            const runSharedRestore = runSharedSyncRestoreRef.current;
            if (runSharedRestore) {
                runSharedRestore(sharedSyncConfig.restoreOptions);
            } else {
                addNotice(t('workbench.share.syncConfigSaved'), 'success');
            }
        },
        [addNotice, runSharedSyncRestoreRef, t]
    );

    const promptForSharedSyncConfig = React.useCallback(
        (syncConfigFromShare: SharedSyncConfig | undefined) => {
            if (!syncConfigFromShare) return;
            if (syncConfigFromShare.restoreOptions.autoRestore) {
                saveAndRestoreSharedSyncConfig(syncConfigFromShare);
                return;
            }
            setPendingSharedSyncConfigChoice({ sharedSyncConfig: syncConfigFromShare });
        },
        [saveAndRestoreSharedSyncConfig]
    );

    const applyUrlParams = React.useCallback(
        (parsed: ParsedUrlParams, consumed: ConsumedKeys, currentUrl: string) => {
            const storedConfig = loadConfig();
            if (hasMatchingStoredSharedConfig(parsed, storedConfig)) {
                applyResolvedUrlParams(parsed, consumed, currentUrl, { suppressModelPreferenceSave: true });
                promptForSharedSyncConfig(parsed.syncConfig);
                return;
            }

            if (shouldPromptForConfigPersistence(parsed)) {
                const currentConfig = mergeConfigPatch(storedConfig, urlConfigOverridesRef.current);
                const currentCustomModels = extractCustomImageModelsFromCatalog(
                    currentConfig.providerEndpoints,
                    currentConfig.modelCatalog
                );
                const provider = getImageModel(parsed.model, currentCustomModels).provider;
                setPendingSharedConfigChoice({
                    parsed,
                    consumed,
                    currentUrl,
                    apiKey: parsed.apiKey,
                    baseUrl: parsed.baseUrl,
                    model: parsed.model,
                    providerLabel: provider === 'google' ? 'Google Gemini' : 'OpenAI Compatible'
                });
                return;
            }

            applyResolvedUrlParams(parsed, consumed, currentUrl);
            promptForSharedSyncConfig(parsed.syncConfig);
        },
        [applyResolvedUrlParams, promptForSharedSyncConfig, urlConfigOverridesRef]
    );

    const stripSecureShareKeyFromUrl = React.useCallback(() => {
        const consumed = secureShareConsumedRef.current;
        if (!consumed?.secureShareKey) return secureShareUrlRef.current || window.location.href;
        const currentSecureShareUrl = secureShareUrlRef.current || window.location.href;
        const keylessUrl = buildCleanedUrl(currentSecureShareUrl, KEYLESS_SECURE_SHARE_CONSUMED_KEYS);
        if (keylessUrl !== currentSecureShareUrl) window.history.replaceState(null, '', keylessUrl);
        secureShareUrlRef.current = keylessUrl;
        secureShareConsumedRef.current = { ...consumed, secureShareKey: false };
        return keylessUrl;
    }, []);

    const unlockSecureSharePayload = React.useCallback(
        async (payload: string, password: string) => {
            setIsUnlockingSecureShare(true);
            setSecureShareError('');
            try {
                const parsed = await decryptShareParams(payload, password);
                const currentSecureShareUrl = stripSecureShareKeyFromUrl();
                const consumedForApply: ConsumedKeys =
                    secureShareConsumedRef.current ?? DEFAULT_SECURE_SHARE_CONSUMED_KEYS;
                const publicParsed = secureSharePublicParamsRef.current;
                const parsedForApply: ParsedUrlParams = {
                    ...parsed,
                    ...(publicParsed?.promoProfileId && !parsed.promoProfileId
                        ? { promoProfileId: publicParsed.promoProfileId }
                        : {})
                };
                applyUrlParams(parsedForApply, consumedForApply, currentSecureShareUrl);
                secureSharePublicParamsRef.current = null;
                setSecureSharePayload(null);
                setSecureShareDismissed(false);
            } catch (err) {
                stripSecureShareKeyFromUrl();
                setSecureShareError(err instanceof Error ? err.message : t('workbench.share.decryptFailed'));
            } finally {
                setIsUnlockingSecureShare(false);
                setIsAutoUnlockingSecureShare(false);
            }
        },
        [applyUrlParams, stripSecureShareKeyFromUrl, t]
    );

    const handleSecureShareUnlock = React.useCallback(
        async (password: string) => {
            if (!secureSharePayload) return;
            await unlockSecureSharePayload(secureSharePayload, password);
        },
        [secureSharePayload, unlockSecureSharePayload]
    );

    const activateSecureShareFromUrl = React.useCallback(
        (encryptedPayload: string, search: string, hash: string, currentUrl: string, showNotice: boolean) => {
            const { parsed: publicParsed, consumed: publicConsumed } = parseUrlParams(search);
            const autoUnlockPassword = getSecureSharePasswordFromHash(hash);
            if (publicParsed.promoProfileId?.trim()) setPromoProfileId(publicParsed.promoProfileId.trim());
            secureSharePublicParamsRef.current = publicParsed;
            secureShareUrlRef.current = currentUrl;
            secureShareConsumedRef.current = buildPendingSecureShareConsumedKeys(
                Boolean(publicConsumed.promoProfileId),
                Boolean(autoUnlockPassword)
            );
            setIsAutoUnlockingSecureShare(Boolean(autoUnlockPassword));
            setSecureSharePayload(encryptedPayload);
            setSecureShareDismissed(false);
            setSecureShareError('');
            if (showNotice) {
                addNotice(
                    autoUnlockPassword
                        ? t('workbench.share.secureLinkAutoDecrypting')
                        : t('workbench.share.secureLinkPasswordRequired'),
                    'info'
                );
            }
            if (autoUnlockPassword) {
                void unlockSecureSharePayload(encryptedPayload, autoUnlockPassword);
            }
        },
        [addNotice, t, unlockSecureSharePayload]
    );

    const applyShareUrlText = React.useCallback(
        (text: string): ShareTextApplyResult => {
            if (typeof window === 'undefined') return { recognized: false };
            const shareUrl = findShareUrlInText(text, window.location.href);
            if (!shareUrl) return { recognized: false };

            const encryptedPayload = getSecureSharePayload(shareUrl.search);
            if (encryptedPayload) {
                activateSecureShareFromUrl(encryptedPayload, shareUrl.search, shareUrl.hash, window.location.href, true);
                return { recognized: true, kind: 'secure' };
            }

            const { parsed, consumed } = parseUrlParams(shareUrl.search);
            applyUrlParams(parsed, consumed, window.location.href);
            addNotice(t('workbench.share.plainLinkApplied'), 'success');
            return { recognized: true, kind: 'plain', hasPrompt: parsed.prompt !== undefined };
        },
        [activateSecureShareFromUrl, addNotice, applyUrlParams, t]
    );

    React.useEffect(() => {
        applyShareUrlTextRef.current = applyShareUrlText;
    }, [applyShareUrlText, applyShareUrlTextRef]);

    const handlePromptSettled = React.useCallback(
        (nextPrompt: string) => {
            setSettledEditPrompt(nextPrompt);
            if (!isMobileTauriClient) return;
            if (!isLikelyShareTextCandidate(nextPrompt)) {
                lastPromptShareRecognitionRef.current = null;
                return;
            }
            if (lastPromptShareRecognitionRef.current === nextPrompt) return;
            const result = applyShareUrlText(nextPrompt);
            if (!result.recognized) return;
            lastPromptShareRecognitionRef.current = nextPrompt;
            if (result.kind === 'secure' || !result.hasPrompt) setWorkbenchPrompt('');
        },
        [applyShareUrlText, isMobileTauriClient, setSettledEditPrompt, setWorkbenchPrompt]
    );

    const handleUseSharedConfigTemporarily = React.useCallback(() => {
        if (!pendingSharedConfigChoice) return;
        const pending = pendingSharedConfigChoice;
        setPendingSharedConfigChoice(null);
        applyResolvedUrlParams(pending.parsed, pending.consumed, pending.currentUrl, {
            suppressModelPreferenceSave: true
        });
        promptForSharedSyncConfig(pending.parsed.syncConfig);
    }, [applyResolvedUrlParams, pendingSharedConfigChoice, promptForSharedSyncConfig]);

    const handleSaveSharedConfigLocally = React.useCallback(() => {
        if (!pendingSharedConfigChoice) return;
        const pending = pendingSharedConfigChoice;
        setPendingSharedConfigChoice(null);
        applyResolvedUrlParams(pending.parsed, pending.consumed, pending.currentUrl, { persistConfig: true });
        promptForSharedSyncConfig(pending.parsed.syncConfig);
    }, [applyResolvedUrlParams, pendingSharedConfigChoice, promptForSharedSyncConfig]);

    const handleIgnoreSharedConfig = React.useCallback(() => {
        if (!pendingSharedConfigChoice) return;
        const pending = pendingSharedConfigChoice;
        setPendingSharedConfigChoice(null);
        applyResolvedUrlParams(buildPromptOnlyUrlParams(pending.parsed), pending.consumed, pending.currentUrl, {
            suppressModelPreferenceSave: true
        });
        promptForSharedSyncConfig(pending.parsed.syncConfig);
    }, [applyResolvedUrlParams, pendingSharedConfigChoice, promptForSharedSyncConfig]);

    const handleSaveSharedSyncConfigOnly = React.useCallback(() => {
        if (!pendingSharedSyncConfigChoice) return;
        saveSyncConfig(pendingSharedSyncConfigChoice.sharedSyncConfig.config);
        setPendingSharedSyncConfigChoice(null);
        addNotice(t('workbench.share.syncConfigSavedManual'), 'success');
    }, [addNotice, pendingSharedSyncConfigChoice, t]);

    const handleSaveSharedSyncConfigAndRestore = React.useCallback(() => {
        if (!pendingSharedSyncConfigChoice) return;
        const { sharedSyncConfig } = pendingSharedSyncConfigChoice;
        setPendingSharedSyncConfigChoice(null);
        saveAndRestoreSharedSyncConfig(sharedSyncConfig);
    }, [pendingSharedSyncConfigChoice, saveAndRestoreSharedSyncConfig]);

    const handleIgnoreSharedSyncConfig = React.useCallback(() => {
        setPendingSharedSyncConfigChoice(null);
    }, []);

    React.useEffect(() => {
        if (!formPreferencesLoaded || !serverRuntimeConfigLoaded || urlInitDoneRef.current) return;
        urlInitDoneRef.current = true;
        if (typeof window === 'undefined') return;

        let cancelled = false;
        void Promise.resolve().then(() => {
            if (cancelled) return;
            try {
                const currentUrl = window.location.href;
                const encryptedPayload = getSecureSharePayload(window.location.search);
                if (encryptedPayload) {
                    activateSecureShareFromUrl(
                        encryptedPayload,
                        window.location.search,
                        window.location.hash,
                        currentUrl,
                        false
                    );
                    return;
                }
                const { parsed, consumed } = parseUrlParams(window.location.search);
                applyUrlParams(parsed, consumed, currentUrl);
            } catch {
                console.error('Failed to initialize from URL params.');
            }
        });
        return () => {
            cancelled = true;
        };
    }, [activateSecureShareFromUrl, applyUrlParams, formPreferencesLoaded, serverRuntimeConfigLoaded]);

    return {
        promoProfileId,
        secureSharePayload,
        secureShareDismissed,
        setSecureShareDismissed,
        secureShareError,
        setSecureShareError,
        isUnlockingSecureShare,
        isAutoUnlockingSecureShare,
        handleSecureShareUnlock,
        pendingSharedConfigChoice,
        handleUseSharedConfigTemporarily,
        handleSaveSharedConfigLocally,
        handleIgnoreSharedConfig,
        pendingSharedSyncConfigChoice,
        handleSaveSharedSyncConfigOnly,
        handleSaveSharedSyncConfigAndRestore,
        handleIgnoreSharedSyncConfig,
        handlePromptSettled
    };
}
