'use client';

import { getBatchPlanningSystemPrompt } from '@/lib/batch-config';
import {
    buildLegacyConfigBackupPayload,
    clearLegacyConfigBackup,
    loadConfig,
    saveConfig,
    type AppConfigPartialUpdate
} from '@/lib/config';
import {
    CONFIG_SCHEMA_VERSION,
    buildExportedConfig,
    triggerJsonDownload,
    validateImportedConfig
} from '@/lib/config-export';
import { copyTextToClipboard } from '@/lib/desktop-runtime';
import type { AppLanguage } from '@/lib/i18n/language';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import {
    clearSyncConfig,
    fetchS3Status,
    testS3Connection,
    type S3StatusResponse
} from '@/lib/sync';
import * as React from 'react';
import type { AddNoticeFn, SettingsDraftHook, Translate } from './types';

export function useSettingsIoActions(params: {
    draft: SettingsDraftHook;
    onConfigChange: (config: AppConfigPartialUpdate) => void;
    setLanguage: (lang: AppLanguage) => void;
    addNotice: AddNoticeFn;
    t: Translate;
}) {
    const { draft, onConfigChange, setLanguage, addNotice, t } = params;
    const {
        batchFeature,
        currentSyncConfig,
        isS3Configured,
        resetS3LocalForm,
        setAppLanguage,
        setInitialConfig,
        setS3Status,
        setS3StatusLoading,
        setS3TestLoading,
        setS3TestResult
    } = draft;

    const handleFetchS3Status = React.useCallback(async () => {
        setS3StatusLoading(true);
        setS3TestResult(null);
        try {
            const status: S3StatusResponse =
                currentSyncConfig.s3.requestMode === 'server'
                    ? {
                          ...(await fetchS3Status({ config: currentSyncConfig })),
                          allowRemoteDeletion: currentSyncConfig.s3.allowRemoteDeletion
                      }
                    : isS3Configured
                      ? {
                            configured: true,
                            endpoint: currentSyncConfig.s3.endpoint,
                            region: currentSyncConfig.s3.region,
                            bucket: currentSyncConfig.s3.bucket,
                            forcePathStyle: currentSyncConfig.s3.forcePathStyle,
                            allowRemoteDeletion: currentSyncConfig.s3.allowRemoteDeletion,
                            rootPrefix: currentSyncConfig.s3.prefix,
                            profileId: currentSyncConfig.s3.profileId
                        }
                      : { configured: false, message: t('settings.general.s3IncompleteConfigInBrowser') };
            setS3Status(status);
        } catch (err: unknown) {
            setS3Status({
                configured: false,
                message: err instanceof Error ? err.message : t('settings.general.s3StatusFailed')
            });
        } finally {
            setS3StatusLoading(false);
        }
    }, [currentSyncConfig, isS3Configured, setS3Status, setS3StatusLoading, setS3TestResult, t]);

    const handleTestS3Connection = React.useCallback(async () => {
        setS3TestLoading(true);
        setS3TestResult(null);
        if (!isS3Configured) {
            setS3TestResult({ ok: false, message: t('settings.general.s3RequiredFieldsMissing') });
            setS3TestLoading(false);
            void handleFetchS3Status();
            return;
        }
        try {
            const result = await testS3Connection({ config: currentSyncConfig });
            setS3TestResult({
                ok: result.ok,
                message:
                    result.message ||
                    (result.ok ? t('settings.general.s3ConnectionSucceeded') : result.error || t('settings.general.connectionFailed'))
            });
            if (result.ok) void handleFetchS3Status();
        } catch (err: unknown) {
            setS3TestResult({
                ok: false,
                message: err instanceof Error ? err.message : t('settings.general.s3ConnectionFailed')
            });
        } finally {
            setS3TestLoading(false);
        }
    }, [currentSyncConfig, handleFetchS3Status, isS3Configured, setS3TestLoading, setS3TestResult, t]);

    const handleClearLocalS3Settings = React.useCallback(() => {
        clearSyncConfig();
        resetS3LocalForm();
    }, [resetS3LocalForm]);

    const handleExportLegacyBackup = React.useCallback(() => {
        const payload = buildLegacyConfigBackupPayload();
        if (!payload) {
            addNotice(t('settings.legacyBackup.exportFailedNotice'), 'error');
            return;
        }
        triggerJsonDownload(`gpt-image-playground-v2-backup-${new Date().toISOString().slice(0, 10)}.json`, payload);
        addNotice(t('settings.legacyBackup.exportedNotice'), 'success');
    }, [addNotice, t]);

    const handleClearLegacyBackup = React.useCallback(() => {
        clearLegacyConfigBackup();
        addNotice(t('settings.legacyBackup.clearedNotice'), 'success');
    }, [addNotice, t]);

    const performExportConfig = React.useCallback(
        (includeSecrets: boolean) => {
            try {
                const config = loadConfig() as unknown as Record<string, unknown>;
                const payload = buildExportedConfig({ config, includeSecrets });
                const stamp = new Date().toISOString().replace(/[:.]/g, '-');
                triggerJsonDownload(`gpt-image-playground-config-${stamp}.json`, payload);
                addNotice(
                    includeSecrets ? t('settings.general.exportedConfigWithSecrets') : t('settings.general.exportedConfigWithoutSecrets'),
                    'success'
                );
            } catch (err) {
                console.warn('[settings] export failed', err);
                addNotice(t('settings.general.exportFailedSeeConsole'), 'error');
            }
        },
        [addNotice, t]
    );

    const handleImportConfigChange = React.useCallback(
        async (event: React.ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
                const text = await file.text();
                let parsed: unknown;
                try {
                    parsed = JSON.parse(text);
                } catch {
                    addNotice(t('settings.general.jsonParseFailedCheckFile'), 'error');
                    return;
                }
                const validation = validateImportedConfig(parsed);
                if (!validation.ok) {
                    addNotice(
                        validation.error === 'invalidJson'
                            ? t('settings.general.jsonContentInvalid')
                            : t('settings.general.schemaVersionIncompatible', { version: CONFIG_SCHEMA_VERSION }),
                        'error'
                    );
                    return;
                }
                const importSecretLabel = validation.includesSecrets
                    ? t('settings.general.withSecretsSuffix')
                    : t('settings.general.withoutSecretsSuffix');
                const importWarningSuffix =
                    validation.warnings.length > 0
                        ? t('settings.general.importWarningSuffix', { warnings: validation.warnings.join('; ') })
                        : '';
                addNotice(
                    t('settings.general.importConfigLoadedNotice', {
                        version: validation.schemaVersion,
                        secretLabel: importSecretLabel,
                        warningSuffix: importWarningSuffix
                    }),
                    {
                        tone: 'warning',
                        durationMs: 12000,
                        action: {
                            label: t('settings.general.apply'),
                            onClick: () => {
                                try {
                                    const current = loadConfig();
                                    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
                                    const backupKey = `${STORAGE_KEYS.configBackupPrefix}${stamp}`;
                                    localStorage.setItem(backupKey, JSON.stringify(current));
                                    const backupIndex = STORAGE_KEYS.configBackupIndex;
                                    const indexRaw = localStorage.getItem(backupIndex);
                                    const index = indexRaw ? (JSON.parse(indexRaw) as string[]) : [];
                                    const nextIndex = [...index, backupKey].slice(-3);
                                    for (const expired of index.filter((key) => !nextIndex.includes(key))) {
                                        localStorage.removeItem(expired);
                                    }
                                    localStorage.setItem(backupIndex, JSON.stringify(nextIndex));
                                } catch (err) {
                                    console.warn('[settings] backup before import failed', err);
                                }
                                saveConfig(validation.config);
                                addNotice(t('settings.general.configImportedRefreshSomeSettings'), 'success');
                            }
                        }
                    }
                );
            } catch (err) {
                console.warn('[settings] import failed', err);
                addNotice(t('settings.general.importFailedSeeConsole'), 'error');
            }
        },
        [addNotice, t]
    );

    const handleLanguageChange = React.useCallback(
        (value: string) => {
            const nextLanguage = value as AppLanguage;
            setAppLanguage(nextLanguage);
            setLanguage(nextLanguage);
            setInitialConfig((current) => ({ ...current, appLanguage: nextLanguage }));
            onConfigChange({ appLanguage: nextLanguage });
        },
        [onConfigChange, setAppLanguage, setInitialConfig, setLanguage]
    );

    const copyBatchAutoPrompt = React.useCallback(() => {
        const text = getBatchPlanningSystemPrompt(batchFeature, 'auto');
        void copyTextToClipboard(text).then((ok) => {
            if (ok) addNotice(t('settings.batch.prompt.copySuccess'), 'success');
        });
    }, [addNotice, batchFeature, t]);

    return {
        handleFetchS3Status,
        handleTestS3Connection,
        handleClearLocalS3Settings,
        handleExportLegacyBackup,
        handleClearLegacyBackup,
        performExportConfig,
        handleImportConfigChange,
        handleLanguageChange,
        copyBatchAutoPrompt
    };
}
