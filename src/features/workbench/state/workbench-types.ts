import type { EditingFormData } from '@/components/editing-form';
import type { SubmitParams } from '@/hooks/useTaskManager';
import type { AppConfig } from '@/lib/config';
import { isEnabledEnvFlag } from '@/lib/connection-policy';
import type { GptImageModel } from '@/lib/cost-utils';
import { normalizeExampleHistoryMode } from '@/lib/example-history';
import type { ManagedTaskClientRecord } from '@/lib/managed-task-types';
import { extractCustomImageModelsFromCatalog } from '@/lib/provider-model-catalog';
import type { ShowcaseAttribution } from '@/lib/showcase';
import type { SharedSyncConfig, SyncAutoSyncScopes } from '@/lib/sync';
import type { ConsumedKeys, ParsedUrlParams } from '@/lib/url-params';
import { VISION_TEXT_PROVIDER_LABELS, type VisionTextProviderKind } from '@/lib/vision-text-types';

export const DEFAULT_SECURE_SHARE_CONSUMED_KEYS: ConsumedKeys = {
    prompt: false,
    apiKey: false,
    apiKeyTempOnly: false,
    baseUrl: false,
    model: false,
    providerInstanceId: false,
    videoTaskMode: false,
    videoCatalogEntryId: false,
    videoRawModelId: false,
    autostart: false,
    syncConfig: false,
    secureShare: true
};

export const KEYLESS_SECURE_SHARE_CONSUMED_KEYS: ConsumedKeys = {
    ...DEFAULT_SECURE_SHARE_CONSUMED_KEYS,
    secureShare: false,
    secureShareKey: true
};

export function buildPendingSecureShareConsumedKeys(
    promoProfileId: boolean,
    hasAutoUnlockPassword: boolean
): ConsumedKeys {
    return {
        prompt: true,
        promoProfileId,
        apiKey: true,
        baseUrl: true,
        model: true,
        providerInstanceId: true,
        videoTaskMode: true,
        videoCatalogEntryId: true,
        videoRawModelId: true,
        autostart: true,
        syncConfig: true,
        apiKeyTempOnly: true,
        disableBatch: true,
        secureShare: true,
        secureShareKey: hasAutoUnlockPassword,
        shareSource: true
    };
}

export type WorkbenchTranslate = (
    key: string,
    params?: Record<string, string | number | boolean | null | undefined>
) => string;

export { VISION_TEXT_PROVIDER_LABELS };
export type { VisionTextProviderKind };

export type DrawnPoint = {
    x: number;
    y: number;
    size: number;
};

export type DisplayedBatchImage = {
    path: string;
    filename: string;
    size?: number;
};

export type UrlAutostartFormDefaults = Pick<
    EditingFormData,
    | 'n'
    | 'providerInstanceId'
    | 'size'
    | 'customWidth'
    | 'customHeight'
    | 'quality'
    | 'complexity'
    | 'output_format'
    | 'output_compression'
    | 'background'
    | 'moderation'
    | 'model'
    | 'videoCatalogEntryId'
>;

export type PendingSharedConfigChoice = {
    parsed: ParsedUrlParams;
    consumed: ConsumedKeys;
    currentUrl: string;
    apiKey: string;
    baseUrl: string;
    model: string;
    providerLabel: string;
};

export type PendingSharedSyncConfigChoice = {
    sharedSyncConfig: SharedSyncConfig;
};

export type ApplyUrlParamsOptions = {
    persistConfig?: boolean;
    suppressModelPreferenceSave?: boolean;
};

export type ShareTextApplyResult =
    | {
          recognized: false;
      }
    | {
          recognized: true;
          kind: 'secure';
      }
    | {
          recognized: true;
          kind: 'plain';
          hasPrompt: boolean;
      };

export type AutoSyncPendingState = {
    scopes: SyncAutoSyncScopes;
    since?: number;
};

export type ShowcaseAttributionState = {
    metadata: ShowcaseAttribution;
    topicSlug: string;
    caseSlug: string;
    topicTitle: string;
    caseTitle: string;
};

export const clientDirectLinkPriorityEnv = isEnabledEnvFlag(process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY);
export const exampleHistoryMode = normalizeExampleHistoryMode(process.env.NEXT_PUBLIC_EXAMPLE_HISTORY);

// Web runtime always uses IndexedDB (server-side fs storage is disabled); Tauri desktop handles local fs via IPC.
export const effectiveStorageModeClient: 'fs' | 'indexeddb' = 'indexeddb';

export function buildRecoveredManagedTaskSubmitParams(
    record: ManagedTaskClientRecord,
    appConfig: AppConfig
): SubmitParams {
    return {
        mode: record.historyParams.mode,
        model: record.historyParams.model as GptImageModel,
        prompt: record.promptPreview,
        n: record.historyParams.n,
        size: record.historyParams.size,
        quality: record.historyParams.quality,
        output_format: record.historyParams.outputFormat,
        output_compression: record.historyParams.outputCompression,
        background: record.historyParams.background,
        moderation: record.historyParams.moderation,
        imageFiles: [],
        maskFile: null,
        enableStreaming: false,
        partialImages: 1,
        connectionMode: appConfig.runtime.connectionMode === 'direct' ? 'direct' : 'proxy',
        customImageModels: extractCustomImageModelsFromCatalog(appConfig.providerEndpoints, appConfig.modelCatalog),
        imageStorageMode: appConfig.runtime.desktopStorageMode,
        imageStoragePath: appConfig.runtime.desktopStoragePath || undefined,
        managedTaskRecord: record,
        ...(record.showcaseAttribution || record.historyParams.showcaseAttribution
            ? { showcaseAttribution: record.showcaseAttribution ?? record.historyParams.showcaseAttribution }
            : {}),
        ...(record.workspaceId && record.workspaceNameSnapshot
            ? {
                  workspaceScope: {
                      workspaceId: record.workspaceId,
                      workspaceNameSnapshot: record.workspaceNameSnapshot
                  }
              }
            : {}),
        ...(record.batch?.batchId ? { batchId: record.batch.batchId } : {}),
        ...(typeof record.batch?.batchIndex === 'number' ? { batchIndex: record.batch.batchIndex } : {}),
        ...(typeof record.batch?.batchTotal === 'number' ? { batchTotal: record.batch.batchTotal } : {}),
        ...(record.batch?.batchLabel ? { batchLabel: record.batch.batchLabel } : {}),
        ...(record.batch?.batchInputImageId ? { batchInputImageId: record.batch.batchInputImageId } : {}),
        ...(record.batch?.batchInputImageFilename
            ? { batchInputImageFilename: record.batch.batchInputImageFilename }
            : {}),
        ...(record.batch?.batchInputImageRelativePath
            ? { batchInputImageRelativePath: record.batch.batchInputImageRelativePath }
            : {}),
        ...(typeof record.batch?.batchInputImageOrder === 'number'
            ? { batchInputImageOrder: record.batch.batchInputImageOrder }
            : {}),
        ...(typeof record.batch?.batchVariantIndex === 'number'
            ? { batchVariantIndex: record.batch.batchVariantIndex }
            : {}),
        ...(typeof record.batch?.batchVariantTotal === 'number'
            ? { batchVariantTotal: record.batch.batchVariantTotal }
            : {})
    };
}
