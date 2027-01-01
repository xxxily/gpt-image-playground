import type { AppConfig } from '@/lib/config';
import { DEFAULT_APP_LANGUAGE } from '@/lib/i18n/language';
import { translateMessage, type TranslateParams } from '@/lib/i18n/translator';
import { buildBasePrefix, type SyncAutoSyncScopes, type SyncDebugEntry, type SyncProviderConfig } from '@/lib/sync';

type SyncScopeTranslate = (key: string, params?: TranslateParams) => string;

const defaultSyncScopeTranslate: SyncScopeTranslate = (key, params) =>
    translateMessage(DEFAULT_APP_LANGUAGE, key, params);

const EMPTY_AUTO_SYNC_SCOPES: SyncAutoSyncScopes = {
    appConfig: false,
    polishingPrompts: false,
    promptHistory: false,
    promptTemplates: false,
    imageHistory: false,
    imageBlobs: false,
    visionTextHistory: false,
    visionTextSourceImages: false,
    videoHistory: false,
    videoSourceImages: false,
    videoThumbnails: false,
    videoFiles: false
};

export const POLISHING_PROMPT_CONFIG_KEYS = new Set<keyof AppConfig>(['promptPolish']);

export function createEmptyAutoSyncScopes(): SyncAutoSyncScopes {
    return { ...EMPTY_AUTO_SYNC_SCOPES };
}

export function hasAnyAutoSyncScope(scopes: SyncAutoSyncScopes): boolean {
    return Object.values(scopes).some(Boolean);
}

export function intersectAutoSyncScopes(
    requested: Partial<SyncAutoSyncScopes>,
    enabled: SyncAutoSyncScopes
): SyncAutoSyncScopes {
    return {
        appConfig: Boolean(requested.appConfig && enabled.appConfig),
        polishingPrompts: Boolean(requested.polishingPrompts && enabled.polishingPrompts),
        promptHistory: Boolean(requested.promptHistory && enabled.promptHistory),
        promptTemplates: Boolean(requested.promptTemplates && enabled.promptTemplates),
        imageHistory: Boolean(requested.imageHistory && enabled.imageHistory),
        imageBlobs: Boolean(requested.imageBlobs && enabled.imageBlobs),
        visionTextHistory: Boolean(requested.visionTextHistory && enabled.visionTextHistory),
        visionTextSourceImages: Boolean(requested.visionTextSourceImages && enabled.visionTextSourceImages),
        videoHistory: Boolean(requested.videoHistory && enabled.videoHistory),
        videoSourceImages: Boolean(requested.videoSourceImages && enabled.videoSourceImages),
        videoThumbnails: Boolean(requested.videoThumbnails && enabled.videoThumbnails),
        videoFiles: Boolean(requested.videoFiles && enabled.videoFiles)
    };
}

export function mergeAutoSyncScopes(current: SyncAutoSyncScopes, incoming: SyncAutoSyncScopes): SyncAutoSyncScopes {
    return {
        appConfig: current.appConfig || incoming.appConfig,
        polishingPrompts: current.polishingPrompts || incoming.polishingPrompts,
        promptHistory: current.promptHistory || incoming.promptHistory,
        promptTemplates: current.promptTemplates || incoming.promptTemplates,
        imageHistory: current.imageHistory || incoming.imageHistory,
        imageBlobs: current.imageBlobs || incoming.imageBlobs,
        visionTextHistory: current.visionTextHistory || incoming.visionTextHistory,
        visionTextSourceImages: current.visionTextSourceImages || incoming.visionTextSourceImages,
        videoHistory: current.videoHistory || incoming.videoHistory,
        videoSourceImages: current.videoSourceImages || incoming.videoSourceImages,
        videoThumbnails: current.videoThumbnails || incoming.videoThumbnails,
        videoFiles: current.videoFiles || incoming.videoFiles
    };
}

export function formatImageSyncScopeLabel(
    since?: number,
    t: SyncScopeTranslate = defaultSyncScopeTranslate
): string {
    if (since === undefined) return t('sync.scope.allImages');

    const elapsedMs = Math.max(0, Date.now() - since);
    const elapsedHours = Math.max(1, Math.round(elapsedMs / 3600000));
    if (elapsedHours < 24) return t('sync.scope.recentHoursImages', { count: elapsedHours });

    const elapsedDays = Math.max(1, Math.round(elapsedHours / 24));
    return t('sync.scope.recentDaysImages', { count: elapsedDays });
}

export function formatVisionTextSyncScopeLabel(
    since?: number,
    t: SyncScopeTranslate = defaultSyncScopeTranslate
): string {
    if (since === undefined) return t('sync.scope.allVisionText');

    const elapsedMs = Math.max(0, Date.now() - since);
    const elapsedHours = Math.max(1, Math.round(elapsedMs / 3600000));
    if (elapsedHours < 24) return t('sync.scope.recentHoursVisionText', { count: elapsedHours });

    const elapsedDays = Math.max(1, Math.round(elapsedHours / 24));
    return t('sync.scope.recentDaysVisionText', { count: elapsedDays });
}

export function formatFullHistorySyncScopeLabel(
    since?: number,
    t: SyncScopeTranslate = defaultSyncScopeTranslate
): string {
    if (since === undefined) return t('sync.scope.allHistory');

    const elapsedMs = Math.max(0, Date.now() - since);
    const elapsedHours = Math.max(1, Math.round(elapsedMs / 3600000));
    if (elapsedHours < 24) return t('sync.scope.recentHoursHistory', { count: elapsedHours });

    const elapsedDays = Math.max(1, Math.round(elapsedHours / 24));
    return t('sync.scope.recentDaysHistory', { count: elapsedDays });
}

export function getLatestSyncManifestKey(config: SyncProviderConfig): string {
    return `${buildBasePrefix(config.s3.profileId, config.s3.prefix)}/manifest.json`;
}

export function createSyncDebugEntry(step: string, message: string, startedAt: number): SyncDebugEntry {
    const at = Date.now();
    return { at, step, message, elapsedMs: at - startedAt };
}
