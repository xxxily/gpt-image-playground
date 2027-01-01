'use client';

import {
    DEFAULT_SYNC_AUTO_SYNC_SETTINGS,
    DEFAULT_SYNC_CONFIG,
    DEFAULT_SYNC_UI_SETTINGS,
    isS3SyncConfigConfigured,
    normalizeSyncConfig,
    type S3StatusResponse,
    type S3SyncRequestMode,
    type SyncAutoSyncScopes,
    type SyncProviderConfig
} from '@/lib/sync';
import * as React from 'react';
import type { Translate } from './types';

export function useSettingsSyncDraft(params: {
    clientDirectLinkPriority: boolean;
    isDesktopRuntime: boolean;
    t: Translate;
}) {
    const { clientDirectLinkPriority, isDesktopRuntime, t } = params;
    const [s3Endpoint, setS3Endpoint] = React.useState('');
    const [s3Region, setS3Region] = React.useState(DEFAULT_SYNC_CONFIG.s3.region);
    const [s3Bucket, setS3Bucket] = React.useState('');
    const [s3AccessKeyId, setS3AccessKeyId] = React.useState('');
    const [s3SecretAccessKey, setS3SecretAccessKey] = React.useState('');
    const [showS3SecretAccessKey, setShowS3SecretAccessKey] = React.useState(false);
    const [s3ForcePathStyle, setS3ForcePathStyle] = React.useState(DEFAULT_SYNC_CONFIG.s3.forcePathStyle);
    const [s3AllowRemoteDeletion, setS3AllowRemoteDeletion] = React.useState(
        DEFAULT_SYNC_CONFIG.s3.allowRemoteDeletion
    );
    const [s3RequestMode, setS3RequestMode] = React.useState<S3SyncRequestMode>(DEFAULT_SYNC_CONFIG.s3.requestMode);
    const [s3Prefix, setS3Prefix] = React.useState(DEFAULT_SYNC_CONFIG.s3.prefix);
    const [s3ProfileId, setS3ProfileId] = React.useState(DEFAULT_SYNC_CONFIG.s3.profileId);
    const [syncAutoSyncEnabled, setSyncAutoSyncEnabled] = React.useState(DEFAULT_SYNC_AUTO_SYNC_SETTINGS.enabled);
    const [syncAutoSyncScopes, setSyncAutoSyncScopes] = React.useState<SyncAutoSyncScopes>(
        DEFAULT_SYNC_AUTO_SYNC_SETTINGS.scopes
    );
    const [syncHideWhenUnconfigured, setSyncHideWhenUnconfigured] = React.useState(
        DEFAULT_SYNC_UI_SETTINGS.hideWhenUnconfigured
    );
    const [initialSyncConfigSnapshot, setInitialSyncConfigSnapshot] = React.useState('');
    const [s3Status, setS3Status] = React.useState<S3StatusResponse | null>(null);
    const [s3StatusLoading, setS3StatusLoading] = React.useState(false);
    const [s3TestLoading, setS3TestLoading] = React.useState(false);
    const [s3TestResult, setS3TestResult] = React.useState<{ ok: boolean; message: string } | null>(null);

    const effectiveS3RequestMode: S3SyncRequestMode =
        clientDirectLinkPriority || isDesktopRuntime ? 'direct' : s3RequestMode;

    const currentSyncConfig = React.useMemo(
        () =>
            normalizeSyncConfig({
                type: 's3',
                s3: {
                    endpoint: s3Endpoint,
                    region: s3Region,
                    bucket: s3Bucket,
                    accessKeyId: s3AccessKeyId,
                    secretAccessKey: s3SecretAccessKey,
                    forcePathStyle: s3ForcePathStyle,
                    allowRemoteDeletion: s3AllowRemoteDeletion,
                    requestMode: effectiveS3RequestMode,
                    prefix: s3Prefix,
                    profileId: s3ProfileId
                },
                autoSync: {
                    enabled: syncAutoSyncEnabled,
                    scopes: syncAutoSyncScopes,
                    debounceMs: DEFAULT_SYNC_AUTO_SYNC_SETTINGS.debounceMs
                },
                ui: { hideWhenUnconfigured: syncHideWhenUnconfigured }
            }),
        [
            effectiveS3RequestMode,
            s3AccessKeyId,
            s3AllowRemoteDeletion,
            s3Bucket,
            s3Endpoint,
            s3ForcePathStyle,
            s3Prefix,
            s3ProfileId,
            s3Region,
            s3SecretAccessKey,
            syncAutoSyncEnabled,
            syncAutoSyncScopes,
            syncHideWhenUnconfigured
        ]
    );
    const currentSyncConfigSnapshot = React.useMemo(
        () =>
            JSON.stringify({
                s3: currentSyncConfig.s3,
                autoSync: currentSyncConfig.autoSync,
                ui: currentSyncConfig.ui
            }),
        [currentSyncConfig]
    );
    const isS3Configured = isS3SyncConfigConfigured(currentSyncConfig.s3);
    const syncHideWhenUnconfiguredChecked = !isS3Configured && syncHideWhenUnconfigured;

    const handleAutoSyncScopeChange = React.useCallback((key: keyof SyncAutoSyncScopes, checked: boolean) => {
        setSyncAutoSyncScopes((current) => ({ ...current, [key]: checked }));
    }, []);

    const hydrateSyncDraft = React.useCallback(
        (syncConfig: SyncProviderConfig, normalizedSyncS3: SyncProviderConfig['s3']) => {
            setS3Endpoint(normalizedSyncS3.endpoint);
            setS3Region(normalizedSyncS3.region);
            setS3Bucket(normalizedSyncS3.bucket);
            setS3AccessKeyId(normalizedSyncS3.accessKeyId);
            setS3SecretAccessKey(normalizedSyncS3.secretAccessKey);
            setS3ForcePathStyle(normalizedSyncS3.forcePathStyle);
            setS3AllowRemoteDeletion(normalizedSyncS3.allowRemoteDeletion);
            setS3RequestMode(normalizedSyncS3.requestMode);
            setS3Prefix(normalizedSyncS3.prefix);
            setS3ProfileId(normalizedSyncS3.profileId);
            setSyncAutoSyncEnabled(syncConfig.autoSync.enabled);
            setSyncAutoSyncScopes(syncConfig.autoSync.scopes);
            setSyncHideWhenUnconfigured(syncConfig.ui.hideWhenUnconfigured);
            setShowS3SecretAccessKey(false);
            setInitialSyncConfigSnapshot(
                JSON.stringify({ s3: normalizedSyncS3, autoSync: syncConfig.autoSync, ui: syncConfig.ui })
            );
            setS3Status(
                isS3SyncConfigConfigured(normalizedSyncS3)
                    ? {
                          configured: true,
                          endpoint: normalizedSyncS3.endpoint,
                          region: normalizedSyncS3.region,
                          bucket: normalizedSyncS3.bucket,
                          forcePathStyle: normalizedSyncS3.forcePathStyle,
                          allowRemoteDeletion: normalizedSyncS3.allowRemoteDeletion,
                          rootPrefix: normalizedSyncS3.prefix,
                          profileId: normalizedSyncS3.profileId
                      }
                    : { configured: false, message: t('settings.sync.s3NotConfiguredInBrowser') }
            );
            setS3TestResult(null);
        },
        [t]
    );

    const resetS3LocalForm = React.useCallback(() => {
        setS3Endpoint('');
        setS3Region(DEFAULT_SYNC_CONFIG.s3.region);
        setS3Bucket('');
        setS3AccessKeyId('');
        setS3SecretAccessKey('');
        setShowS3SecretAccessKey(false);
        setS3ForcePathStyle(DEFAULT_SYNC_CONFIG.s3.forcePathStyle);
        setS3AllowRemoteDeletion(DEFAULT_SYNC_CONFIG.s3.allowRemoteDeletion);
        setS3RequestMode(DEFAULT_SYNC_CONFIG.s3.requestMode);
        setS3Prefix(DEFAULT_SYNC_CONFIG.s3.prefix);
        setS3ProfileId(DEFAULT_SYNC_CONFIG.s3.profileId);
        setSyncAutoSyncEnabled(DEFAULT_SYNC_AUTO_SYNC_SETTINGS.enabled);
        setSyncAutoSyncScopes(DEFAULT_SYNC_AUTO_SYNC_SETTINGS.scopes);
        setSyncHideWhenUnconfigured(DEFAULT_SYNC_UI_SETTINGS.hideWhenUnconfigured);
        setInitialSyncConfigSnapshot(
            JSON.stringify({
                s3: DEFAULT_SYNC_CONFIG.s3,
                autoSync: DEFAULT_SYNC_CONFIG.autoSync,
                ui: DEFAULT_SYNC_CONFIG.ui
            })
        );
        setS3Status({ configured: false, message: t('settings.sync.s3NotConfiguredInBrowser') });
        setS3TestResult(null);
    }, [t]);

    return {
        s3Endpoint,
        setS3Endpoint,
        s3Region,
        setS3Region,
        s3Bucket,
        setS3Bucket,
        s3AccessKeyId,
        setS3AccessKeyId,
        s3SecretAccessKey,
        setS3SecretAccessKey,
        showS3SecretAccessKey,
        setShowS3SecretAccessKey,
        s3ForcePathStyle,
        setS3ForcePathStyle,
        s3AllowRemoteDeletion,
        setS3AllowRemoteDeletion,
        s3RequestMode,
        setS3RequestMode,
        effectiveS3RequestMode,
        s3Prefix,
        setS3Prefix,
        s3ProfileId,
        setS3ProfileId,
        syncAutoSyncEnabled,
        setSyncAutoSyncEnabled,
        syncAutoSyncScopes,
        setSyncAutoSyncScopes,
        syncHideWhenUnconfigured,
        setSyncHideWhenUnconfigured,
        syncHideWhenUnconfiguredChecked,
        initialSyncConfigSnapshot,
        setInitialSyncConfigSnapshot,
        s3Status,
        setS3Status,
        s3StatusLoading,
        setS3StatusLoading,
        s3TestLoading,
        setS3TestLoading,
        s3TestResult,
        setS3TestResult,
        currentSyncConfig,
        currentSyncConfigSnapshot,
        isS3Configured,
        handleAutoSyncScopeChange,
        hydrateSyncDraft,
        resetS3LocalForm
    };
}
