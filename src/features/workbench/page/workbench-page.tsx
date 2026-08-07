'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useAccountSession } from '@/components/account/account-session-provider';
import { type EditingFormData, type EditingFormHandle, type WorkbenchTaskMode } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { ShowcaseGuideSubmission } from '@/components/showcase/showcase-guide-dialog';
import { collectHistoryImageTimestamps } from '@/features/workbench/history/history-timestamps';
import { WorkbenchShell } from '@/features/workbench/page/workbench-shell';
import {
    isEditablePasteTarget,
    hasBlockingUnloadTask,
    isLargeLayout,
    parseServerRuntimeConfig,
    prefersReducedMotion,
    type DesktopRemoteImageResponse
} from '@/features/workbench/state/runtime';
import { clampBatchOverrideImageCount } from '@/features/workbench/submission/batch-overrides';
import {
    type ImageSyncActionOptions,
    type PendingImageSyncConfirmation
} from '@/features/workbench/sync-confirmation-dialog';
import {
    fileToUint8Array,
    getDesktopDisplayImagePath,
    getFetchableImageUrl,
    getFileMimeType,
    getImageMimeTypeFromFilename,
    isBrowserAddressableImagePath
} from '@/features/workbench/utils/image-files';
import {
    POLISHING_PROMPT_CONFIG_KEYS,
    createEmptyAutoSyncScopes,
    createSyncDebugEntry,
    formatFullHistorySyncScopeLabel,
    formatImageSyncScopeLabel,
    formatVisionTextSyncScopeLabel,
    getLatestSyncManifestKey,
    hasAnyAutoSyncScope,
    intersectAutoSyncScopes,
    mergeAutoSyncScopes
} from '@/features/workbench/utils/sync-scopes';
import {
    buildVideoGenerationParametersFromDefaults,
    buildVideoSourceRole,
    pickVideoDefaultCatalogEntry
} from '@/features/workbench/utils/video-defaults';
import {
    buildWorkspaceHistoryStats,
    collectRunningWorkspaceIds
} from '@/features/workbench/workspace/workspace-history-stats';
import { useCreativeWorkspaces } from '@/hooks/useCreativeWorkspaces';
import { useScreenWakeLock } from '@/hooks/useScreenWakeLock';
import { useTaskManager, type SubmitParams } from '@/hooks/useTaskManager';
import { useVideoTaskManager, type VideoConnectionMode, type VideoTaskSubmitInput } from '@/hooks/useVideoTaskManager';
import { getApiResponseErrorMessage } from '@/lib/api-error';
import { normalizeBatchFeatureConfig } from '@/lib/batch-config';
import { isBatchImageEditPlan, type BatchImageEditPlanItem, type BatchImageEditRuntime } from '@/lib/batch-image-edit';
import { planBatchPrompts } from '@/lib/batch-plan';
import type { BatchPlan, BatchPlanItem, BatchTaskOverrides } from '@/lib/batch-plan-core';
import {
    loadBatchPlanDraft,
    saveBatchPlanDraft,
    type BatchPlanDraft,
    type BatchPlanFormSnapshot,
    resolveActiveBatchPlanFormSnapshot
} from '@/lib/batch-plan-draft';
import { blobUrlStore } from '@/lib/blob-url-store';
import {
    getClipboardImageFiles,
    getClipboardImageSources,
    getClipboardText,
    isImageFileLike
} from '@/lib/clipboard-images';
import { CONFIG_CHANGED_EVENT, DEFAULT_CONFIG, loadConfig, saveConfig, type AppConfig } from '@/lib/config';
import {
    ACCOUNT_MANAGED_ENDPOINT_PREFIX,
    buildAccountWorkbenchProvider,
    withAccountWorkbenchProvider
} from '@/lib/account-workbench';
import {
    CONFIGURATION_REQUIRED_ACTION_KEY,
    CONFIGURATION_REQUIRED_MESSAGE_KEY,
    getConfigurationGuidanceTarget,
    getConfigurationGuidanceTargetForMessage,
    isConfigurationRequiredMessage,
    type ConfigurationGuidanceKind,
    type ConfigurationGuidanceTarget
} from '@/lib/configuration-guidance';
import { getClientDirectLinkRestriction, isEnabledEnvFlag } from '@/lib/connection-policy';
import type { GptImageModel } from '@/lib/cost-utils';
import { buildWorkspaceDeletionPlan } from '@/lib/creative-workspace-deletion';
import {
    filterByCreativeWorkspace,
    getScopedWorkspaceId,
    moveHistoryEntriesToWorkspace
} from '@/lib/creative-workspace-history';
import {
    compareCreativeWorkspacesByDisplayOrder,
    getCreativeWorkspaceDisplayName,
    getWorkspaceNameSnapshotDisplayName
} from '@/lib/creative-workspace-store';
import { db } from '@/lib/db';
import { desktopProxyConfigFromAppConfig } from '@/lib/desktop-config';
import {
    copyTextToClipboard,
    invokeDesktopCommand,
    isTauriDesktop,
    readDesktopClipboardImageFile
} from '@/lib/desktop-runtime';
import {
    getVisibleExampleHistory,
    loadHiddenExampleHistoryIds,
    normalizeExampleHistoryMode,
    saveHiddenExampleHistoryIds,
    shouldShowExampleHistory,
    type ExampleHistoryMetadata
} from '@/lib/example-history';
import {
    flushImageFormPreferencesSave,
    loadImageFormPreferences,
    scheduleImageFormPreferencesSave
} from '@/lib/form-preferences';
import {
    deleteUnreferencedHistoryAssets,
    getHistoryAssetReferenceCounts,
    loadHistoryAssetAsFile,
    persistHistorySourceImages
} from '@/lib/history-assets';
import { loadImageHistory, saveImageHistory } from '@/lib/image-history';
import {
    getImageReferenceConstraints,
    getImageReferenceValidationIssueMessageDescriptor,
    selectValidImageReferenceFilesForAdd,
    validateImageReferenceFiles
} from '@/lib/image-reference-limits';
import { queryManagedTaskStatuses } from '@/lib/managed-task-client';
import { getPendingManagedTaskClientRecords, updateManagedTaskClientRecord } from '@/lib/managed-task-records';
import type { ManagedTaskClientRecord } from '@/lib/managed-task-types';
import { DEFAULT_IMAGE_MODEL, getAllImageModels, getImageModel } from '@/lib/model-registry';
import { getRemovedBlobObjectUrls, revokeBlobObjectUrls } from '@/lib/object-url';
import { PROMPT_HISTORY_CHANGED_EVENT } from '@/lib/prompt-history';
import { USER_PROMPT_TEMPLATES_CHANGED_EVENT } from '@/lib/prompt-template-storage';
import { getProviderCredentialConfig, getProviderDefaultBaseUrl } from '@/lib/provider-config';
import { getProviderInstance } from '@/lib/provider-instances';
import {
    findModelCatalogEntry,
    isPendingVideoPlaceholderEntry,
    resolveDefaultModelCatalogEntry,
    resolveVisionTextCatalogSelection,
    resolvePromptPolishCatalogSelection,
    createVisionTextProviderInstanceFromEndpoint,
    getProviderEndpointSource,
    resolveVisionTextCredentialsFromCatalog
} from '@/lib/provider-model-catalog';
import { mergeProviderOptions } from '@/lib/provider-options';
import { getOpenAICompatibleProviderDefaults } from '@/lib/providers/openai-compatible-presets';
import { getScenarioSizeOptions } from '@/lib/scenario-image-sizes';
import { decryptShareParams } from '@/lib/share-crypto';
import {
    buildPromptOnlyUrlParams,
    buildSharedConfigUpdates,
    hasMatchingStoredSharedConfig,
    resolveClientDirectLinkConnectionMode,
    shouldPromptForConfigPersistence
} from '@/lib/shared-config';
import type { ShowcaseAttribution, ShowcaseCatalog, ShowcaseExecutableCase, ShowcaseTopic } from '@/lib/showcase';
import { isExecutableShowcaseCase } from '@/lib/showcase';
import { trackShowcaseAnalyticsEvent } from '@/lib/showcase-analytics-client';
import { getShowcaseCase, getShowcaseTopic, loadShowcaseCatalog } from '@/lib/showcase-client';
import {
    applyShowcasePrompt,
    evaluateShowcaseModelCompatibility,
    resolveShowcaseRecipeWorkbenchValues,
    sortShowcasePreferredModelIds
} from '@/lib/showcase-recipe';
import { getPresetDimensions, resolveImageRequestSize } from '@/lib/size-utils';
import {
    uploadSnapshot,
    deleteRemoteImages,
    previewUploadSnapshot,
    previewRestoreSnapshot,
    downloadAndRestoreSnapshot,
    loadSyncConfig,
    saveSyncConfig,
    isS3SyncConfigConfigured,
    SYNC_CONFIG_CHANGED_EVENT,
    buildBasePrefix,
    createSyncStatusDetails,
    type RestoreSyncMode,
    type SyncResult,
    type SyncStatusDetails,
    type SyncProviderConfig,
    type SyncAutoSyncScopes,
    type SharedSyncConfig,
    type SharedSyncRestoreOptions
} from '@/lib/sync';
import { createImageTaskRunDetails, createVisionTextTaskRunDetails } from '@/lib/task-run-details';
import {
    parseUrlParams,
    buildCleanedUrl,
    findShareUrlInText,
    isLikelyShareTextCandidate,
    getSecureSharePayload,
    getSecureSharePasswordFromHash,
    shouldAutoStartFromUrl,
    type ConsumedKeys,
    type ParsedUrlParams
} from '@/lib/url-params';
import { deleteUnreferencedVideoAssets, getVideoAssetReferenceCounts } from '@/lib/video-asset-store';
import { videoBlobUrlStore } from '@/lib/video-blob-url-store';
import { loadVideoHistory, saveVideoHistory } from '@/lib/video-history';
import type { VideoHistoryMetadata, VideoSourceAssetRef } from '@/lib/video-types';
import { loadVisionTextHistory, saveVisionTextHistory } from '@/lib/vision-text-history';
import { getVisionTextProviderKindLabel } from '@/lib/vision-text-provider-instances';
import {
    DEFAULT_VISION_TEXT_API_COMPATIBILITY,
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE
} from '@/lib/vision-text-types';
import {
    LEFT_RESOURCE_PANE_ID,
    RIGHT_RESOURCE_PANE_ID,
    WORKSPACE_RIGHT_COLLAPSED_WIDTH_PX,
    WORKSPACE_RIGHT_MIN_WIDTH_PX,
    WORKSPACE_SPLIT_DEFAULT_VIEWPORT_PX,
    getWorkspaceRightPaneDefaultWidth,
    getWorkspaceRightPaneMaxWidth,
    loadWorkspaceLayoutState,
    loadWorkspacePanelPreferences,
    normalizeWorkspaceLayoutState,
    saveWorkspaceLayoutState,
    saveWorkspacePanelPreferences
} from '@/lib/workspace-panel-preferences';
import {
    ALL_CREATIVE_WORKSPACES_ID,
    DEFAULT_CREATIVE_WORKSPACE_ID,
    type CreativeWorkspaceHistoryScope
} from '@/types/creative-workspace';
import type {
    HistoryImage,
    HistoryMetadata,
    ImageStorageMode,
    VisionTextHistoryMetadata,
    VisionTextSourceImageRef
} from '@/types/history';
import type { WorkspaceLayoutState, WorkspacePanelTab, WorkspaceOpenSurface } from '@/types/workspace-panel';
import { convertFileSrc } from '@tauri-apps/api/core';
import * as React from 'react';

type DrawnPoint = {
    x: number;
    y: number;
    size: number;
};

function buildRecoveredManagedTaskSubmitParams(
    record: ManagedTaskClientRecord,
    appConfig: AppConfig,
    passwordHash: string | null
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
        connectionMode: appConfig.connectionMode === 'direct' ? 'direct' : 'proxy',
        customImageModels: appConfig.customImageModels,
        passwordHash: passwordHash || undefined,
        imageStorageMode: appConfig.imageStorageMode,
        imageStoragePath: appConfig.imageStoragePath || undefined,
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

type UrlAutostartFormDefaults = Pick<
    EditingFormData,
    | 'n'
    | 'providerInstanceId'
    | 'size'
    | 'customWidth'
    | 'customHeight'
    | 'quality'
    | 'output_format'
    | 'output_compression'
    | 'background'
    | 'moderation'
    | 'model'
    | 'videoCatalogEntryId'
>;

type PendingSharedConfigChoice = {
    parsed: ParsedUrlParams;
    consumed: ConsumedKeys;
    currentUrl: string;
    apiKey: string;
    baseUrl: string;
    model: string;
    providerLabel: string;
};

type PendingSharedSyncConfigChoice = {
    sharedSyncConfig: SharedSyncConfig;
};

type ApplyUrlParamsOptions = {
    persistConfig?: boolean;
    suppressModelPreferenceSave?: boolean;
};

type ShareTextApplyResult =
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

type AutoSyncPendingState = {
    scopes: SyncAutoSyncScopes;
    since?: number;
};

const explicitModeClient = process.env.NEXT_PUBLIC_IMAGE_STORAGE_MODE;
const clientDirectLinkPriorityEnv = isEnabledEnvFlag(process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY);
const exampleHistoryMode = normalizeExampleHistoryMode(process.env.NEXT_PUBLIC_EXAMPLE_HISTORY);

const vercelEnvClient = process.env.NEXT_PUBLIC_VERCEL_ENV;
const isOnVercelClient = vercelEnvClient === 'production' || vercelEnvClient === 'preview';

let effectiveStorageModeClient: 'fs' | 'indexeddb';

if (explicitModeClient === 'fs') {
    effectiveStorageModeClient = 'fs';
} else if (explicitModeClient === 'indexeddb') {
    effectiveStorageModeClient = 'indexeddb';
} else if (isOnVercelClient) {
    effectiveStorageModeClient = 'indexeddb';
} else {
    effectiveStorageModeClient = 'fs';
}
if (process.env.NODE_ENV === 'development') {
    console.info(
        `Client Effective Storage Mode: ${effectiveStorageModeClient} (Explicit: ${explicitModeClient || 'unset'}, Vercel Env: ${vercelEnvClient || 'N/A'})`
    );
}

export default function HomePage() {
    const { addNotice } = useNotice();
    const { language, t } = useAppLanguage();
    const accountSession = useAccountSession();
    const [isPasswordRequiredByBackend, setIsPasswordRequiredByBackend] = React.useState<boolean | null>(null);
    const [clientPasswordHash, setClientPasswordHash] = React.useState<string | null>(null);
    const [error, setError] = React.useState<string | null>(null);
    const [history, setHistory] = React.useState<HistoryMetadata[]>([]);
    const [visionTextHistory, setVisionTextHistory] = React.useState<VisionTextHistoryMetadata[]>([]);
    const [displayedVisionTextHistoryItem, setDisplayedVisionTextHistoryItem] =
        React.useState<VisionTextHistoryMetadata | null>(null);
    const [videoHistory, setVideoHistory] = React.useState<VideoHistoryMetadata[]>([]);
    const [displayedVideoHistoryItem, setDisplayedVideoHistoryItem] = React.useState<VideoHistoryMetadata | null>(null);
    const creativeWorkspaces = useCreativeWorkspaces();
    const [historyWorkspaceScope, setHistoryWorkspaceScope] = React.useState<CreativeWorkspaceHistoryScope>(
        creativeWorkspaces.activeWorkspaceId
    );
    const [activeHistoryTab, setActiveHistoryTab] = React.useState<'images' | 'vision-text' | 'video'>('images');
    const [showExampleHistory, setShowExampleHistory] = React.useState(false);
    const [hiddenExampleHistoryIds, setHiddenExampleHistoryIds] = React.useState<Set<number>>(() => new Set());
    const skipNextHistorySaveRef = React.useRef(false);
    const skipNextVisionTextHistorySaveRef = React.useRef(false);
    const skipNextVideoHistorySaveRef = React.useRef(false);
    const skipNextHistoryAutoSyncRef = React.useRef(false);
    const historyAutoSyncBaselineRef = React.useRef<HistoryMetadata[] | null>(null);
    const autoSyncSuppressedRef = React.useRef(false);
    const autoSyncTimerRef = React.useRef<number | null>(null);
    const autoSyncPendingRef = React.useRef<AutoSyncPendingState | null>(null);
    const autoSyncInFlightRef = React.useRef(false);
    const wakeLockNoticeShownRef = React.useRef(false);
    const backgroundWorkNoticeShownRef = React.useRef(false);
    const deleteRemoteHistoryImagesRef = React.useRef<
        (filenames: string[], nextHistory: HistoryMetadata[]) => Promise<boolean>
    >(async () => false);
    const [isInitialLoad, setIsInitialLoad] = React.useState(true);
    const imageOutputAnchorRef = React.useRef<HTMLDivElement>(null);
    const generationAnnouncementTimerRef = React.useRef<number | null>(null);
    const urlInitDoneRef = React.useRef(false);
    const urlConfigOverridesRef = React.useRef<Partial<AppConfig>>({});
    const initialProviderPreferenceRef = React.useRef<string | null>(null);
    const appliedAccountEndpointRef = React.useRef<string | null>(null);
    const temporarySharedModelRef = React.useRef<string | null>(null);
    const secureShareUrlRef = React.useRef<string>('');
    const secureShareConsumedRef = React.useRef<ConsumedKeys | null>(null);
    const secureSharePublicParamsRef = React.useRef<ParsedUrlParams | null>(null);
    const secureShareAutoPasswordRef = React.useRef<string | null>(null);
    const applyShareUrlTextRef = React.useRef<(text: string) => ShareTextApplyResult>(() => ({ recognized: false }));
    const lastPromptShareRecognitionRef = React.useRef<string | null>(null);
    const [isPasswordDialogOpen, setIsPasswordDialogOpen] = React.useState(false);
    const [passwordDialogContext, setPasswordDialogContext] = React.useState<'initial' | 'retry'>('initial');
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
    const [promoProfileId, setPromoProfileId] = React.useState<string | null>(null);
    const isMobileTauriClient = React.useMemo(() => {
        if (!isTauriDesktop() || typeof navigator === 'undefined') return false;
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    }, []);
    const runSharedSyncRestoreRef = React.useRef<((restoreOptions: SharedSyncRestoreOptions) => void) | null>(null);
    const sharedSyncAutoRestoreConsumedRef = React.useRef(false);
    const [skipDeleteConfirmation, setSkipDeleteConfirmation] = React.useState<boolean>(false);
    const [pendingBatchDelete, setPendingBatchDelete] = React.useState<number>(0);
    const [isClearHistoryDialogOpen, setIsClearHistoryDialogOpen] = React.useState(false);
    const [isClearVisionTextHistoryDialogOpen, setIsClearVisionTextHistoryDialogOpen] = React.useState(false);
    const [itemToDeleteConfirm, setItemToDeleteConfirm] = React.useState<HistoryMetadata | null>(null);
    const [visionTextItemToDeleteConfirm, setVisionTextItemToDeleteConfirm] =
        React.useState<VisionTextHistoryMetadata | null>(null);
    const [pendingVisionTextBatchDeleteIds, setPendingVisionTextBatchDeleteIds] = React.useState<string[]>([]);
    const [dialogCheckboxStateSkipConfirm, setDialogCheckboxStateSkipConfirm] = React.useState<boolean>(false);
    const [deleteRemoteWithLocal, setDeleteRemoteWithLocal] = React.useState(false);
    const [batchDeleteRemoteWithLocal, setBatchDeleteRemoteWithLocal] = React.useState(false);
    const [clearHistoryRemoteWithLocal, setClearHistoryRemoteWithLocal] = React.useState(false);
    const [isGlobalDragOver, setIsGlobalDragOver] = React.useState(false);
    const [generationAnnouncement, setGenerationAnnouncement] = React.useState('');
    const [assetLibraryOpen, setAssetLibraryOpen] = React.useState(false);
    const [creativeWorkspacesOpen, setCreativeWorkspacesOpen] = React.useState(false);
    const [showcaseCatalog, setShowcaseCatalog] = React.useState<ShowcaseCatalog | null>(null);
    const [showcaseGuideTopic, setShowcaseGuideTopic] = React.useState<ShowcaseTopic | null>(null);
    const [showcaseGuideCase, setShowcaseGuideCase] = React.useState<ShowcaseExecutableCase | null>(null);
    const [showcaseGuideOpen, setShowcaseGuideOpen] = React.useState(false);
    const [showcaseAttribution, setShowcaseAttribution] = React.useState<{
        metadata: ShowcaseAttribution;
        topicSlug: string;
        caseSlug: string;
        topicTitle: string;
        caseTitle: string;
    } | null>(null);
    const [assetLibraryInitialTab, setAssetLibraryInitialTab] = React.useState<'assets' | 'inspiration'>('assets');
    const [leftWorkspacePanelTab, setLeftWorkspacePanelTab] = React.useState<WorkspacePanelTab>('workspaces');
    const [rightWorkspacePanelTab, setRightWorkspacePanelTab] = React.useState<WorkspacePanelTab>('assets');
    const [workspaceContainerWidth, setWorkspaceContainerWidth] = React.useState(1440);
    const [workspaceLayout, setWorkspaceLayout] = React.useState<WorkspaceLayoutState>(
        () => normalizeWorkspaceLayoutState(null, 1440).layout
    );
    const [workspaceCanSplit, setWorkspaceCanSplit] = React.useState(false);

    const visibleExampleHistory = React.useMemo(
        () => getVisibleExampleHistory(hiddenExampleHistoryIds),
        [hiddenExampleHistoryIds]
    );
    React.useEffect(() => {
        setHistoryWorkspaceScope((current) =>
            current === ALL_CREATIVE_WORKSPACES_ID ? current : creativeWorkspaces.activeWorkspaceId
        );
    }, [creativeWorkspaces.activeWorkspaceId]);

    const defaultWorkspaceName = t('creativeWorkspaces.defaultName');
    const activeCreativeWorkspace = React.useMemo(
        () =>
            creativeWorkspaces.workspaces.find((workspace) => workspace.id === creativeWorkspaces.activeWorkspaceId) ??
            creativeWorkspaces.activeWorkspace,
        [creativeWorkspaces.activeWorkspace, creativeWorkspaces.activeWorkspaceId, creativeWorkspaces.workspaces]
    );
    const activeWorkspaceDisplayName = React.useMemo(
        () => getCreativeWorkspaceDisplayName(activeCreativeWorkspace, defaultWorkspaceName),
        [activeCreativeWorkspace, defaultWorkspaceName]
    );

    const currentWorkspaceTaskScope = React.useMemo(
        () => ({
            workspaceId: activeCreativeWorkspace.id,
            workspaceNameSnapshot: activeWorkspaceDisplayName
        }),
        [activeCreativeWorkspace.id, activeWorkspaceDisplayName]
    );

    const [editImageFiles, setEditImageFiles] = React.useState<File[]>([]);
    const [editSourceImagePreviewUrls, setEditSourceImagePreviewUrls] = React.useState<string[]>([]);
    const editSourceImagePreviewUrlsRef = React.useRef<string[]>([]);
    const editingFormRef = React.useRef<EditingFormHandle>(null);
    const [batchPlannerPrompt, setBatchPlannerPrompt] = React.useState('');
    const [settledEditPrompt, setSettledEditPrompt] = React.useState('');
    const [editN, setEditN] = React.useState([1]);
    const [editSize, setEditSize] = React.useState<EditingFormData['size']>('auto');
    const [scenarioSelectedEditSize, setScenarioSelectedEditSize] = React.useState<string | null>(null);
    const [editCustomWidth, setEditCustomWidth] = React.useState<number>(1024);
    const [editCustomHeight, setEditCustomHeight] = React.useState<number>(1024);
    const [editQuality, setEditQuality] = React.useState<EditingFormData['quality']>('auto');
    const [editBrushSize, setEditBrushSize] = React.useState([20]);
    const [editShowMaskEditor, setEditShowMaskEditor] = React.useState(false);
    const [editGeneratedMaskFile, setEditGeneratedMaskFile] = React.useState<File | null>(null);
    const [editIsMaskSaved, setEditIsMaskSaved] = React.useState(false);
    const [editOriginalImageSize, setEditOriginalImageSize] = React.useState<{ width: number; height: number } | null>(
        null
    );
    const [editDrawnPoints, setEditDrawnPoints] = React.useState<DrawnPoint[]>([]);
    const [editMaskPreviewUrl, setEditMaskPreviewUrl] = React.useState<string | null>(null);

    const [batchPlanDraft, setBatchPlanDraft] = React.useState<BatchPlanDraft | null>(null);
    const [batchImageEditRuntime, setBatchImageEditRuntime] = React.useState<BatchImageEditRuntime | null>(null);
    const [batchPlanPreviewError, setBatchPlanPreviewError] = React.useState<string | null>(null);
    const [isBatchPlanning, setIsBatchPlanning] = React.useState(false);
    const [isBatchPlannerOpen, setIsBatchPlannerOpen] = React.useState(false);
    const [pendingLargeBatchConfirmCount, setPendingLargeBatchConfirmCount] = React.useState(0);
    const [settingsOpenTarget, setSettingsOpenTarget] = React.useState<
        (ConfigurationGuidanceTarget & { nonce: number }) | null
    >(null);
    const [batchDisabledByShare, setBatchDisabledByShare] = React.useState(false);

    const [outputFormat, setOutputFormat] = React.useState<EditingFormData['output_format']>('png');
    const [compression, setCompression] = React.useState([100]);
    const [background, setBackground] = React.useState<EditingFormData['background']>('auto');
    const [moderation, setModeration] = React.useState<EditingFormData['moderation']>('low');
    const [formPreferencesLoaded, setFormPreferencesLoaded] = React.useState(false);

    const [storedAppConfig, setStoredAppConfig] = React.useState<AppConfig>(() => ({
        ...DEFAULT_CONFIG,
        providerInstances: [...DEFAULT_CONFIG.providerInstances],
        visionTextProviderInstances: [...DEFAULT_CONFIG.visionTextProviderInstances],
        customImageModels: [...DEFAULT_CONFIG.customImageModels],
        polishingCustomPrompts: [...DEFAULT_CONFIG.polishingCustomPrompts],
        polishPickerOrder: [...DEFAULT_CONFIG.polishPickerOrder]
    }));
    const accountWorkbenchProvider = React.useMemo(
        () =>
            buildAccountWorkbenchProvider({
                user: accountSession.user,
                integration: accountSession.integration,
                models: accountSession.models
            }),
        [accountSession.integration, accountSession.models, accountSession.user]
    );
    const appConfig = React.useMemo(
        () => withAccountWorkbenchProvider(storedAppConfig, accountWorkbenchProvider),
        [accountWorkbenchProvider, storedAppConfig]
    );
    const desktopProxyConfig = React.useMemo(() => desktopProxyConfigFromAppConfig(appConfig), [appConfig]);
    const batchFeatureConfig = React.useMemo(
        () => normalizeBatchFeatureConfig(appConfig.batchFeature),
        [appConfig.batchFeature]
    );
    const hasBatchPlanningModel = React.useMemo(() => {
        const selection = resolvePromptPolishCatalogSelection(appConfig, 'prompt.batchPlan');
        return Boolean(selection.endpoint && selection.modelId && selection.apiKey);
    }, [appConfig]);
    const [serverRuntimeConfigLoaded, setServerRuntimeConfigLoaded] = React.useState(false);
    const [clientDirectLinkPriority, setClientDirectLinkPriority] = React.useState(clientDirectLinkPriorityEnv);

    const handleConfigChange = (newConfig: Partial<AppConfig>) => {
        setStoredAppConfig((prev) => {
            const next = { ...prev, ...newConfig };
            const runtimeNext = withAccountWorkbenchProvider(next, accountWorkbenchProvider);
            const selectedVisionEndpointId =
                typeof newConfig.selectedVisionTextProviderInstanceId === 'string'
                    ? newConfig.selectedVisionTextProviderInstanceId
                    : runtimeNext.selectedVisionTextProviderInstanceId;
            const visionSelection = resolveVisionTextCatalogSelection(runtimeNext, {
                providerEndpointId: selectedVisionEndpointId || undefined
            });
            if (visionSelection.endpoint?.id) {
                next.selectedVisionTextProviderInstanceId = visionSelection.endpoint.id;
                next.visionTextModelId = visionSelection.modelId;
                next.visionTextApiCompatibility = visionSelection.apiCompatibility;
            }
            setVisionTextApiCompatibility(
                visionSelection.apiCompatibility ||
                    next.visionTextApiCompatibility ||
                    DEFAULT_VISION_TEXT_API_COMPATIBILITY
            );
            return next;
        });
        if (newConfig.selectedVisionTextProviderInstanceId !== undefined) {
            setVisionTextProviderInstanceId(newConfig.selectedVisionTextProviderInstanceId);
        }
        if (newConfig.visionTextModelId !== undefined) setVisionTextModelId(newConfig.visionTextModelId);
        if (newConfig.visionTextTaskType !== undefined) setVisionTextTaskType(newConfig.visionTextTaskType);
        if (newConfig.visionTextDetail !== undefined) setVisionTextDetail(newConfig.visionTextDetail);
        if (newConfig.visionTextResponseFormat !== undefined) {
            setVisionTextResponseFormat(newConfig.visionTextResponseFormat);
        }
        if (newConfig.visionTextStreamingEnabled !== undefined) {
            setVisionTextStreamingEnabled(newConfig.visionTextStreamingEnabled);
        }
        if (newConfig.visionTextStructuredOutputEnabled !== undefined) {
            setVisionTextStructuredOutputEnabled(newConfig.visionTextStructuredOutputEnabled);
        }
        if (newConfig.visionTextMaxOutputTokens !== undefined) {
            setVisionTextMaxOutputTokens(newConfig.visionTextMaxOutputTokens);
        }
        if (newConfig.visionTextSystemPrompt !== undefined) setVisionTextSystemPrompt(newConfig.visionTextSystemPrompt);
    };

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

    const resolveClipboardImageFileFromSource = React.useCallback(
        async (source: string, index: number): Promise<File | null> => {
            const trimmedSource = source.trim();
            if (!trimmedSource) return null;

            try {
                const parsedUrl = new URL(trimmedSource, window.location.href);
                const isRemoteHttp =
                    (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
                    parsedUrl.origin !== window.location.origin;

                if (isTauriDesktop() && isRemoteHttp) {
                    const image = await invokeDesktopCommand<DesktopRemoteImageResponse>(
                        'proxy_remote_image_with_type',
                        {
                            url: trimmedSource,
                            proxyConfig: desktopProxyConfig
                        }
                    );
                    const blob = new Blob([new Uint8Array(image.bytes)], {
                        type: image.contentType || 'image/png'
                    });
                    return new File([blob], `clipboard-image-${index + 1}.png`, {
                        type: image.contentType || blob.type || 'image/png'
                    });
                }
            } catch (error) {
                console.warn('Desktop clipboard image proxy failed:', error);
            }

            try {
                const fetchUrl = getFetchableImageUrl(trimmedSource, clientPasswordHash);

                if (!fetchUrl) return null;

                const response = await fetch(fetchUrl);
                if (!response.ok) {
                    throw new Error(await getApiResponseErrorMessage(response, 'Failed to fetch image.'));
                }

                const blob = await response.blob();
                const contentType = response.headers.get('Content-Type') || blob.type || 'image/png';
                return new File([blob], `clipboard-image-${index + 1}.png`, { type: contentType });
            } catch (error) {
                console.warn('Failed to resolve clipboard image source:', error);
                return null;
            }
        },
        [clientPasswordHash, desktopProxyConfig]
    );

    const resolveClipboardImageFiles = React.useCallback(
        async (dataTransfer: DataTransfer): Promise<File[]> => {
            const directFiles = getClipboardImageFiles(dataTransfer);
            if (directFiles.length > 0) return directFiles;

            const imageSources = getClipboardImageSources(dataTransfer);
            if (imageSources.length > 0) {
                const resolvedFiles: File[] = [];
                for (const [index, source] of imageSources.entries()) {
                    const file = await resolveClipboardImageFileFromSource(source, index);
                    if (file) resolvedFiles.push(file);
                }
                if (resolvedFiles.length > 0) return resolvedFiles;
            }

            const desktopFile = await readDesktopClipboardImageFile();
            if (desktopFile) return [desktopFile];

            return [];
        },
        [resolveClipboardImageFileFromSource]
    );

    const scrollToEditForm = React.useCallback(() => {
        const editForm = document.querySelector<HTMLElement>('[data-editing-form-anchor]');
        if (editForm) {
            editForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }

        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, []);

    const getWorkbenchPrompt = React.useCallback(
        () => editingFormRef.current?.getPrompt() ?? settledEditPrompt,
        [settledEditPrompt]
    );

    const setWorkbenchPrompt = React.useCallback(
        (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => {
            editingFormRef.current?.setPrompt(prompt, options);
            setSettledEditPrompt(prompt);
        },
        []
    );

    const appendWorkbenchPrompt = React.useCallback(
        (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => {
            const currentPrompt = editingFormRef.current?.getPrompt() ?? settledEditPrompt;
            const nextPrompt = currentPrompt.trim() ? `${currentPrompt.trim()}\n\n${prompt}` : prompt;
            editingFormRef.current?.setPrompt(nextPrompt, options);
            setSettledEditPrompt(nextPrompt);
        },
        [settledEditPrompt]
    );

    const announceGenerationStatus = React.useCallback((message: string) => {
        setGenerationAnnouncement('');

        if (generationAnnouncementTimerRef.current !== null) {
            window.clearTimeout(generationAnnouncementTimerRef.current);
        }

        generationAnnouncementTimerRef.current = window.setTimeout(() => {
            setGenerationAnnouncement(message);
            generationAnnouncementTimerRef.current = null;
        }, 50);
    }, []);

    const scrollToImageOutputOnMobile = React.useCallback(() => {
        if (isLargeLayout()) return;

        window.setTimeout(() => {
            const outputAnchor = imageOutputAnchorRef.current;
            if (!outputAnchor) return;

            try {
                outputAnchor.scrollIntoView({
                    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                    block: 'center',
                    inline: 'nearest'
                });
            } catch (error) {
                console.warn('Falling back to basic output section scroll:', error);
                outputAnchor.scrollIntoView();
            }
        }, 250);
    }, []);

    const [editModel, setEditModel] = React.useState<EditingFormData['model']>(DEFAULT_IMAGE_MODEL);
    const [providerInstanceId, setProviderInstanceId] = React.useState('');
    const [videoCatalogEntryId, setVideoCatalogEntryId] = React.useState('');
    const [taskMode, setTaskMode] = React.useState<WorkbenchTaskMode>('image-generate');
    const [visionTextProviderInstanceId, setVisionTextProviderInstanceId] = React.useState('');
    const [visionTextModelId, setVisionTextModelId] = React.useState('');
    const [visionTextTaskType, setVisionTextTaskType] = React.useState(DEFAULT_VISION_TEXT_TASK_TYPE);
    const [visionTextDetail, setVisionTextDetail] = React.useState(DEFAULT_VISION_TEXT_DETAIL);
    const [visionTextResponseFormat, setVisionTextResponseFormat] = React.useState(DEFAULT_VISION_TEXT_RESPONSE_FORMAT);
    const [visionTextStreamingEnabled, setVisionTextStreamingEnabled] = React.useState(
        DEFAULT_VISION_TEXT_STREAMING_ENABLED
    );
    const [visionTextStructuredOutputEnabled, setVisionTextStructuredOutputEnabled] = React.useState(
        DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED
    );
    const [visionTextMaxOutputTokens, setVisionTextMaxOutputTokens] = React.useState(
        DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS
    );
    const [visionTextSystemPrompt, setVisionTextSystemPrompt] = React.useState(DEFAULT_VISION_TEXT_SYSTEM_PROMPT);
    const [visionTextApiCompatibility, setVisionTextApiCompatibility] = React.useState(
        DEFAULT_VISION_TEXT_API_COMPATIBILITY
    );
    const editModelDefinition = React.useMemo(
        () => getImageModel(editModel, appConfig.customImageModels),
        [editModel, appConfig.customImageModels]
    );
    const editReferenceImageConstraints = React.useMemo(
        () =>
            getImageReferenceConstraints(editModel, {
                customImageModels: appConfig.customImageModels,
                outputCount: editN[0]
            }),
        [appConfig.customImageModels, editModel, editN]
    );
    const showcaseModelCompatibility = React.useMemo(
        () =>
            showcaseGuideCase
                ? evaluateShowcaseModelCompatibility(showcaseGuideCase.recipe, {
                      id: editModelDefinition.id,
                      label: editModelDefinition.label,
                      supportsEditing: editModelDefinition.supportsEditing,
                      supportsMask: editModelDefinition.supportsMask,
                      supportsCustomSize: editModelDefinition.supportsCustomSize,
                      maxReferenceImages: editReferenceImageConstraints.maxImages
                  })
                : null,
        [editModelDefinition, editReferenceImageConstraints.maxImages, showcaseGuideCase]
    );
    const showcaseRecommendedModels = React.useMemo(() => {
        if (!showcaseGuideCase) return [];
        const compatibleModels = getAllImageModels(appConfig.customImageModels).filter((model) => {
            const constraints = getImageReferenceConstraints(model.id, {
                customImageModels: appConfig.customImageModels,
                outputCount: showcaseGuideCase.recipe.output?.n ?? 1
            });
            const compatible = evaluateShowcaseModelCompatibility(showcaseGuideCase.recipe, {
                id: model.id,
                label: model.label,
                supportsEditing: model.supportsEditing,
                supportsMask: model.supportsMask,
                supportsCustomSize: model.supportsCustomSize,
                maxReferenceImages: constraints.maxImages
            }).compatible;
            if (!compatible) return false;
            return Boolean(getProviderCredentialConfig(appConfig, model.provider, model.instanceId).apiKey);
        });
        const modelsById = new Map(compatibleModels.map((model) => [model.id, model]));
        return sortShowcasePreferredModelIds(
            compatibleModels.map((model) => model.id),
            showcaseGuideCase.recipe.preferredModelIds
        )
            .slice(0, 3)
            .flatMap((modelId) => modelsById.get(modelId)?.label ?? []);
    }, [appConfig, showcaseGuideCase]);
    const getImageReferenceNotice = React.useCallback(
        (issue: Parameters<typeof getImageReferenceValidationIssueMessageDescriptor>[0]) => {
            const descriptor = getImageReferenceValidationIssueMessageDescriptor(issue);
            return t(descriptor.key, descriptor.params);
        },
        [t]
    );
    const addImageFilesToEdit = React.useCallback(
        (files: File[]): boolean => {
            const imageFiles = files.filter((file) => isImageFileLike(file));
            if (imageFiles.length === 0) return false;

            const selection = selectValidImageReferenceFilesForAdd(
                imageFiles,
                editImageFiles,
                editReferenceImageConstraints
            );
            if (selection.issues.length > 0) {
                addNotice(getImageReferenceNotice(selection.issues[0]), 'warning');
            }
            const filesToAdd = selection.acceptedFiles;
            if (filesToAdd.length === 0) return false;

            setEditImageFiles((prevFiles) => [...prevFiles, ...filesToAdd]);
            setEditSourceImagePreviewUrls((prevUrls) => [
                ...prevUrls,
                ...filesToAdd.map((file) => URL.createObjectURL(file))
            ]);
            return true;
        },
        [addNotice, editImageFiles, editReferenceImageConstraints, getImageReferenceNotice]
    );
    const shareModelProvider = editModelDefinition.provider;
    const shareProviderConfig = React.useMemo(
        () => getProviderCredentialConfig(appConfig, shareModelProvider, providerInstanceId),
        [appConfig, providerInstanceId, shareModelProvider]
    );
    const shareApiKey = shareProviderConfig.apiKey;
    const shareApiBaseUrl = shareProviderConfig.apiBaseUrl;
    const shareProviderInstanceId = shareProviderConfig.providerInstanceId;
    const shareProviderLabel = shareProviderConfig.providerLabel;

    // Streaming state (shared between generate and edit modes)
    const [enableStreaming, setEnableStreaming] = React.useState(false);
    const [partialImages, setPartialImages] = React.useState<1 | 2 | 3>(2);

    React.useEffect(() => {
        const config = loadConfig();
        const visionSelection = resolveVisionTextCatalogSelection(config, {
            providerEndpointId: config.selectedVisionTextProviderInstanceId || undefined
        });
        setStoredAppConfig(config);
        const preferences = loadImageFormPreferences();
        initialProviderPreferenceRef.current = preferences.providerInstanceId;
        setProviderInstanceId(preferences.providerInstanceId);
        setEditModel(preferences.model);
        setVisionTextProviderInstanceId(visionSelection.endpoint?.id || config.selectedVisionTextProviderInstanceId);
        setVisionTextModelId(visionSelection.modelId || config.visionTextModelId || '');
        setVisionTextTaskType(config.visionTextTaskType || DEFAULT_VISION_TEXT_TASK_TYPE);
        setVisionTextDetail(config.visionTextDetail || DEFAULT_VISION_TEXT_DETAIL);
        setVisionTextResponseFormat(config.visionTextResponseFormat || DEFAULT_VISION_TEXT_RESPONSE_FORMAT);
        setVisionTextStreamingEnabled(config.visionTextStreamingEnabled);
        setVisionTextStructuredOutputEnabled(config.visionTextStructuredOutputEnabled);
        setVisionTextMaxOutputTokens(config.visionTextMaxOutputTokens || DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS);
        setVisionTextSystemPrompt(config.visionTextSystemPrompt || DEFAULT_VISION_TEXT_SYSTEM_PROMPT);
        setVisionTextApiCompatibility(
            visionSelection.apiCompatibility ||
                config.visionTextApiCompatibility ||
                DEFAULT_VISION_TEXT_API_COMPATIBILITY
        );
        setEditN([preferences.n]);
        setEditSize(preferences.size);
        setScenarioSelectedEditSize(preferences.scenarioSelectedSize);
        setEditCustomWidth(preferences.customWidth);
        setEditCustomHeight(preferences.customHeight);
        setEditQuality(preferences.quality);
        setOutputFormat(preferences.outputFormat);
        setCompression([preferences.compression]);
        setBackground(preferences.background);
        setModeration(preferences.moderation);
        setEditBrushSize([preferences.brushSize]);
        setEnableStreaming(preferences.enableStreaming);
        setPartialImages(preferences.partialImages);
        setFormPreferencesLoaded(true);
    }, []);

    React.useEffect(() => {
        if (!formPreferencesLoaded || !accountWorkbenchProvider) return;
        const endpointId = accountWorkbenchProvider.endpoint.id;
        if (appliedAccountEndpointRef.current === endpointId) return;
        appliedAccountEndpointRef.current = endpointId;
        const initialPreference = initialProviderPreferenceRef.current || '';
        if (!initialPreference || initialPreference.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)) {
            setProviderInstanceId(endpointId);
            const firstModel = accountWorkbenchProvider.providerInstance.models[0];
            if (firstModel) setEditModel(firstModel);
        }
    }, [accountWorkbenchProvider, formPreferencesLoaded]);

    React.useEffect(() => {
        if (!formPreferencesLoaded) return;
        const temporarySharedModel = temporarySharedModelRef.current;
        const storedPreferences = temporarySharedModel ? loadImageFormPreferences() : null;

        scheduleImageFormPreferencesSave({
            model: temporarySharedModel === editModel ? storedPreferences?.model || DEFAULT_IMAGE_MODEL : editModel,
            providerInstanceId,
            n: editN[0],
            size: editSize,
            scenarioSelectedSize: scenarioSelectedEditSize === editSize ? scenarioSelectedEditSize : null,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: editQuality,
            outputFormat,
            compression: compression[0],
            background,
            moderation,
            brushSize: editBrushSize[0],
            enableStreaming,
            partialImages
        });
    }, [
        formPreferencesLoaded,
        editModel,
        providerInstanceId,
        editN,
        editSize,
        scenarioSelectedEditSize,
        editCustomWidth,
        editCustomHeight,
        editQuality,
        outputFormat,
        compression,
        background,
        moderation,
        editBrushSize,
        enableStreaming,
        partialImages
    ]);

    React.useEffect(() => {
        if (!formPreferencesLoaded) return;

        const flushPendingPreferences = () => flushImageFormPreferencesSave();
        window.addEventListener('beforeunload', flushPendingPreferences);
        window.addEventListener('pagehide', flushPendingPreferences);

        return () => {
            window.removeEventListener('beforeunload', flushPendingPreferences);
            window.removeEventListener('pagehide', flushPendingPreferences);
            flushPendingPreferences();
        };
    }, [formPreferencesLoaded]);

    React.useEffect(() => {
        const customPath = appConfig.imageStoragePath || undefined;
        blobUrlStore.setFallbackLoader(async (filename) => {
            if (!isTauriDesktop()) return null;
            try {
                const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                    filename,
                    customStoragePath: customPath
                });
                return new Blob([new Uint8Array(bytes)], {
                    type: getImageMimeTypeFromFilename(filename)
                });
            } catch (error) {
                console.warn(`Failed to load local image ${filename}:`, error);
                return null;
            }
        });
        return () => {
            blobUrlStore.setFallbackLoader(null);
        };
    }, [appConfig.imageStoragePath]);

    const getImageSrc = React.useCallback((filename: string): string | undefined => {
        const cached = blobUrlStore.getCached(filename);
        if (cached) return cached;
        if (blobUrlStore.hasFailed(filename)) return undefined;
        blobUrlStore.request(filename);
        return undefined;
    }, []);

    const getHistoryImagePath = React.useCallback(
        (image: HistoryImage, storageMode: ImageStorageMode): string | undefined => {
            if (image.path) {
                if (isTauriDesktop() && !isBrowserAddressableImagePath(image.path)) {
                    return getImageSrc(image.filename);
                }

                return getDesktopDisplayImagePath(image.path);
            }

            if (storageMode === 'indexeddb') {
                return getImageSrc(image.filename);
            }

            if (isTauriDesktop()) {
                return getImageSrc(image.filename);
            }

            return `/api/image/${image.filename}`;
        },
        [getImageSrc]
    );

    React.useEffect(() => {
        return () => {
            blobUrlStore.clearAll();
        };
    }, []);

    React.useEffect(() => {
        const removedUrls = getRemovedBlobObjectUrls(editSourceImagePreviewUrlsRef.current, editSourceImagePreviewUrls);
        revokeBlobObjectUrls(removedUrls);
        editSourceImagePreviewUrlsRef.current = editSourceImagePreviewUrls;
    }, [editSourceImagePreviewUrls]);

    React.useEffect(() => {
        return () => {
            revokeBlobObjectUrls(editSourceImagePreviewUrlsRef.current);
            editSourceImagePreviewUrlsRef.current = [];
        };
    }, []);

    React.useEffect(() => {
        blobUrlStore.clearFailed();
    }, [appConfig.imageStoragePath]);

    React.useEffect(() => {
        return () => {
            if (generationAnnouncementTimerRef.current !== null) {
                window.clearTimeout(generationAnnouncementTimerRef.current);
            }
        };
    }, []);

    React.useEffect(() => {
        const stored = loadImageHistory();
        const storedVisionText = loadVisionTextHistory();
        const storedVideo = loadVideoHistory();
        skipNextHistorySaveRef.current = stored.shouldPreserveStoredValue;
        skipNextVisionTextHistorySaveRef.current = storedVisionText.shouldPreserveStoredValue;
        skipNextVideoHistorySaveRef.current = storedVideo.shouldPreserveStoredValue;
        historyAutoSyncBaselineRef.current = stored.history;
        setHiddenExampleHistoryIds(new Set(loadHiddenExampleHistoryIds()));
        setHistory(stored.history);
        setVisionTextHistory(storedVisionText.history);
        setVideoHistory(storedVideo.history);
        setIsInitialLoad(false);
    }, []);

    React.useEffect(() => {
        if (isInitialLoad) return;

        if (history.length > 0) {
            setShowExampleHistory(false);
            return;
        }

        if (
            !shouldShowExampleHistory({
                mode: exampleHistoryMode,
                historyLength: history.length,
                visibleExampleCount: visibleExampleHistory.length
            })
        ) {
            setShowExampleHistory(false);
            return;
        }

        let cancelled = false;
        let timeoutId: number | null = null;
        let idleId: number | null = null;
        const browserWindow = window as Window &
            typeof globalThis & {
                requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
                cancelIdleCallback?: (handle: number) => void;
            };

        const revealExamples = () => {
            const reveal = () => {
                if (cancelled) return;
                setShowExampleHistory(true);
            };

            if (typeof browserWindow.requestIdleCallback === 'function') {
                idleId = browserWindow.requestIdleCallback(reveal, { timeout: 1600 });
            } else {
                timeoutId = browserWindow.setTimeout(reveal, 450);
            }
        };

        if (document.readyState === 'complete') {
            revealExamples();
        } else {
            browserWindow.addEventListener('load', revealExamples, { once: true });
        }

        return () => {
            cancelled = true;
            browserWindow.removeEventListener('load', revealExamples);
            if (idleId !== null && typeof browserWindow.cancelIdleCallback === 'function') {
                browserWindow.cancelIdleCallback(idleId);
            }
            if (timeoutId !== null) {
                browserWindow.clearTimeout(timeoutId);
            }
        };
    }, [history.length, isInitialLoad, visibleExampleHistory.length]);

    React.useEffect(() => {
        const fetchAuthStatus = async () => {
            try {
                const response = await fetch('/api/auth-status');
                if (!response.ok) {
                    throw new Error('Failed to fetch auth status');
                }
                const data = await response.json();
                setIsPasswordRequiredByBackend(data.passwordRequired);
            } catch (error) {
                console.error('Error fetching auth status:', error);
                setIsPasswordRequiredByBackend(false);
            }
        };

        fetchAuthStatus();
        const storedHash = localStorage.getItem('clientPasswordHash');
        if (storedHash) {
            setClientPasswordHash(storedHash);
        }
    }, []);

    React.useEffect(() => {
        if (!isInitialLoad) {
            if (skipNextHistorySaveRef.current) {
                skipNextHistorySaveRef.current = false;
                return;
            }

            const saved = saveImageHistory(history);
            if (!saved) {
                setError('生成历史保存失败：浏览器存储空间可能不足，或当前浏览器禁止本地存储。');
            }
        }
    }, [history, isInitialLoad]);

    React.useEffect(() => {
        if (isInitialLoad) return;
        if (skipNextVisionTextHistorySaveRef.current) {
            skipNextVisionTextHistorySaveRef.current = false;
            return;
        }

        const saved = saveVisionTextHistory(visionTextHistory);
        if (!saved) {
            setError('图生文历史保存失败：浏览器存储空间可能不足，或当前浏览器禁止本地存储。');
        }
    }, [visionTextHistory, isInitialLoad]);

    React.useEffect(() => {
        if (isInitialLoad) return;
        if (skipNextVideoHistorySaveRef.current) {
            skipNextVideoHistorySaveRef.current = false;
            return;
        }

        const saved = saveVideoHistory(videoHistory);
        if (!saved) {
            setError(t('video.error.historySaveFailed'));
        }
    }, [videoHistory, isInitialLoad, t]);

    const flushImageHistoryForSync = React.useCallback((): boolean => {
        if (isInitialLoad || skipNextHistorySaveRef.current) return true;

        const saved = saveImageHistory(history);
        if (!saved) {
            const message = '生成历史保存失败：浏览器存储空间可能不足，或当前浏览器禁止本地存储。';
            setError(message);
            addNotice(message, 'error');
        }
        return saved;
    }, [addNotice, history, isInitialLoad]);

    const flushVisionTextHistoryForSync = React.useCallback((): boolean => {
        if (isInitialLoad || skipNextVisionTextHistorySaveRef.current) return true;

        const saved = saveVisionTextHistory(visionTextHistory);
        if (!saved) {
            const message = '图生文历史保存失败：浏览器存储空间可能不足，或当前浏览器禁止本地存储。';
            setError(message);
            addNotice(message, 'error');
        }
        return saved;
    }, [addNotice, visionTextHistory, isInitialLoad]);

    const refreshImageHistoryFromStorage = React.useCallback(() => {
        const refreshed = loadImageHistory();
        skipNextHistoryAutoSyncRef.current = true;
        setHistory(refreshed.history);
        historyAutoSyncBaselineRef.current = refreshed.history;
        return refreshed.history;
    }, []);

    const refreshVisionTextHistoryFromStorage = React.useCallback(() => {
        const refreshed = loadVisionTextHistory();
        setVisionTextHistory(refreshed.history);
        return refreshed.history;
    }, []);

    React.useEffect(() => {
        const storedPref = localStorage.getItem('imageGenSkipDeleteConfirm');
        if (storedPref === 'true') {
            setSkipDeleteConfirmation(true);
        } else if (storedPref === 'false') {
            setSkipDeleteConfirmation(false);
        }
    }, []);

    React.useEffect(() => {
        localStorage.setItem('imageGenSkipDeleteConfirm', String(skipDeleteConfirmation));
    }, [skipDeleteConfirmation]);

    React.useEffect(() => {
        if (isBatchPlannerOpen) {
            setIsGlobalDragOver(false);
        }
    }, [isBatchPlannerOpen]);

    React.useEffect(() => {
        let dragCounter = 0;

        const handleDragEnter = (e: DragEvent) => {
            e.preventDefault();
            if (isBatchPlannerOpen) {
                dragCounter = 0;
                setIsGlobalDragOver(false);
                return;
            }
            dragCounter++;
            if (e.dataTransfer?.types?.includes('Files')) {
                setIsGlobalDragOver(true);
            }
        };

        const handleDragLeave = (e: DragEvent) => {
            e.preventDefault();
            if (isBatchPlannerOpen) {
                dragCounter = 0;
                setIsGlobalDragOver(false);
                return;
            }
            dragCounter--;
            if (dragCounter === 0) {
                setIsGlobalDragOver(false);
            }
        };

        const handleDragOver = (e: DragEvent) => {
            e.preventDefault();
            if (isBatchPlannerOpen) {
                setIsGlobalDragOver(false);
            }
        };

        const handleDrop = (e: DragEvent) => {
            e.preventDefault();
            dragCounter = 0;
            setIsGlobalDragOver(false);
            if (isBatchPlannerOpen) {
                return;
            }
            const files = e.dataTransfer?.files;
            if (files && files.length > 0) {
                addImageFilesToEdit(Array.from(files));
            }
        };

        document.addEventListener('dragenter', handleDragEnter);
        document.addEventListener('dragleave', handleDragLeave);
        document.addEventListener('dragover', handleDragOver);
        document.addEventListener('drop', handleDrop);

        return () => {
            document.removeEventListener('dragenter', handleDragEnter);
            document.removeEventListener('dragleave', handleDragLeave);
            document.removeEventListener('dragover', handleDragOver);
            document.removeEventListener('drop', handleDrop);
        };
    }, [addImageFilesToEdit, isBatchPlannerOpen]);

    React.useEffect(() => {
        if (typeof window === 'undefined') return;
        const handleQuotaEvent = (event: Event) => {
            const detail = (event as CustomEvent<{ scope?: string }>).detail;
            const scopeLabel =
                detail?.scope === 'image-history'
                    ? '图片历史'
                    : detail?.scope === 'vision-text-history'
                      ? '图生文历史'
                      : detail?.scope === 'prompt-history'
                        ? '提示词历史'
                        : '本地存储';
            addNotice(
                `${scopeLabel}本地存储空间不足，本次写入未成功。建议在 Settings → 运行与存储 切换到 IndexedDB，或清理部分历史。`,
                'warning'
            );
        };
        window.addEventListener('app-storage-quota-exceeded', handleQuotaEvent);
        return () => window.removeEventListener('app-storage-quota-exceeded', handleQuotaEvent);
    }, [addNotice]);

    React.useEffect(() => {
        const handlePaste = (event: ClipboardEvent) => {
            const clipboardData = event.clipboardData;
            if (!clipboardData) {
                return;
            }

            const imageFiles = getClipboardImageFiles(clipboardData);
            const imageSources = getClipboardImageSources(clipboardData);
            const text = getClipboardText(clipboardData, imageSources);
            const hasText = text.trim().length > 0;
            const isEditPromptTarget = event.target instanceof HTMLElement && event.target.id === 'edit-prompt';
            const shouldRouteClipboardImagesToEdit = isEditPromptTarget || !isEditablePasteTarget(event.target);

            const applyTextToPrompt = () => {
                if (!hasText) return false;

                if (event.target instanceof HTMLTextAreaElement && event.target.id === 'edit-prompt') {
                    const textarea = event.target;
                    const selectionStart = textarea.selectionStart ?? textarea.value.length;
                    const selectionEnd = textarea.selectionEnd ?? selectionStart;
                    const nextPrompt = `${textarea.value.slice(0, selectionStart)}${text}${textarea.value.slice(selectionEnd)}`;
                    setWorkbenchPrompt(nextPrompt, { focus: false });
                    window.requestAnimationFrame(() => {
                        textarea.focus();
                        const caret = selectionStart + text.length;
                        textarea.setSelectionRange(caret, caret);
                    });
                    return true;
                }

                setWorkbenchPrompt(text);
                return true;
            };

            if (hasText && applyShareUrlTextRef.current(text).recognized) {
                event.preventDefault();
                return;
            }

            if (shouldRouteClipboardImagesToEdit && (imageFiles.length > 0 || imageSources.length > 0)) {
                event.preventDefault();
                const didApplyText = applyTextToPrompt();
                void (async () => {
                    try {
                        const resolvedFiles = await resolveClipboardImageFiles(clipboardData);
                        if (resolvedFiles.length === 0) {
                            addNotice('无法读取剪贴板中的图片。', 'warning');
                            return;
                        }

                        if (addImageFilesToEdit(resolvedFiles)) {
                            scrollToEditForm();
                        } else if (didApplyText) {
                            scrollToEditForm();
                        }
                    } catch (error) {
                        console.warn('Failed to handle clipboard image paste:', error);
                        addNotice('无法读取剪贴板中的图片。', 'warning');
                        if (didApplyText) {
                            scrollToEditForm();
                        }
                    }
                })();
                return;
            }

            if (hasText && !isEditablePasteTarget(event.target)) {
                event.preventDefault();
                applyTextToPrompt();
                scrollToEditForm();
            }
        };

        const handleBeforeInput = (event: InputEvent) => {
            if (event.inputType !== 'insertFromPaste') return;
            const text = typeof event.data === 'string' ? event.data : '';
            if (!text.trim()) return;
            if (applyShareUrlTextRef.current(text).recognized) {
                event.preventDefault();
            }
        };

        window.addEventListener('paste', handlePaste, { capture: true });
        window.addEventListener('beforeinput', handleBeforeInput, { capture: true });

        return () => {
            window.removeEventListener('paste', handlePaste, { capture: true });
            window.removeEventListener('beforeinput', handleBeforeInput, { capture: true });
        };
    }, [addImageFilesToEdit, addNotice, resolveClipboardImageFiles, scrollToEditForm, setWorkbenchPrompt]);

    async function sha256Client(text: string): Promise<string> {
        const encoder = new TextEncoder();
        const data = encoder.encode(text);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
        return hashHex;
    }

    const handleSavePassword = async (password: string) => {
        if (!password.trim()) {
            setError('密码无效。请输入有效密码。');
            return;
        }
        try {
            const hash = await sha256Client(password);
            localStorage.setItem('clientPasswordHash', hash);
            setClientPasswordHash(hash);
            setError(null);
            setIsPasswordDialogOpen(false);
        } catch (e) {
            console.error('Error hashing password:', e);
            setError('Failed to save password due to a hashing error.');
        }
    };

    const handleOpenPasswordDialog = () => {
        setPasswordDialogContext('initial');
        setIsPasswordDialogOpen(true);
    };

    const handleImageHistoryEntry = React.useCallback(
        (entry: HistoryMetadata) => {
            setHistory((prev) => [entry, ...prev]);
            if (getScopedWorkspaceId(entry) !== creativeWorkspaces.activeWorkspaceId) {
                addNotice(t('creativeWorkspaces.notice.taskCompletedElsewhere'), 'info');
            }
        },
        [addNotice, creativeWorkspaces.activeWorkspaceId, t]
    );
    const handleVisionTextHistoryEntry = React.useCallback(
        (entry: VisionTextHistoryMetadata) => {
            setVisionTextHistory((prev) => [entry, ...prev]);
            if (getScopedWorkspaceId(entry) !== creativeWorkspaces.activeWorkspaceId) {
                addNotice(t('creativeWorkspaces.notice.taskCompletedElsewhere'), 'info');
            }
            if (entry.syncStatus === 'partial') {
                addNotice('图生文结果已生成，但部分源图未完整保存。', 'warning');
            }
        },
        [addNotice, creativeWorkspaces.activeWorkspaceId, t]
    );
    const handleVideoHistoryEntry = React.useCallback(
        (entry: VideoHistoryMetadata) => {
            setVideoHistory((prev) => [entry, ...prev.filter((item) => item.id !== entry.id)]);
            setDisplayedVideoHistoryItem(entry);
            if (getScopedWorkspaceId(entry) !== creativeWorkspaces.activeWorkspaceId) {
                addNotice(t('creativeWorkspaces.notice.taskCompletedElsewhere'), 'info');
            }
        },
        [addNotice, creativeWorkspaces.activeWorkspaceId, t]
    );
    const { tasks, submitTask, submitTasks, cancelTask, retryTask, clearCompleted } = useTaskManager(
        appConfig.maxConcurrentTasks || 3,
        handleImageHistoryEntry,
        appConfig.visionTextHistoryEnabled ? handleVisionTextHistoryEntry : undefined
    );
    const restoredManagedTaskIdsRef = React.useRef<Set<string>>(new Set());
    const showcaseTaskAnalyticsRef = React.useRef(new Map<string, string>());

    React.useEffect(() => {
        tasks.forEach((task) => {
            if (!task.showcaseAttribution) return;
            const previousStatus = showcaseTaskAnalyticsRef.current.get(task.id);
            if (!previousStatus) {
                showcaseTaskAnalyticsRef.current.set(task.id, task.status);
                trackShowcaseAnalyticsEvent({
                    event: 'showcase_generation_submit',
                    topicId: task.showcaseAttribution.topicId,
                    caseId: task.showcaseAttribution.caseId,
                    catalogRevision: task.showcaseAttribution.catalogRevision,
                    recipeVersion: task.showcaseAttribution.recipeVersion,
                    modelId: task.model
                });
            } else if (previousStatus !== task.status) {
                showcaseTaskAnalyticsRef.current.set(task.id, task.status);
                if (task.status === 'done') {
                    trackShowcaseAnalyticsEvent({
                        event: 'showcase_generation_success',
                        topicId: task.showcaseAttribution.topicId,
                        caseId: task.showcaseAttribution.caseId,
                        catalogRevision: task.showcaseAttribution.catalogRevision,
                        modelId: task.model
                    });
                } else if (task.status === 'error') {
                    trackShowcaseAnalyticsEvent({
                        event: 'showcase_generation_failure',
                        topicId: task.showcaseAttribution.topicId,
                        caseId: task.showcaseAttribution.caseId,
                        catalogRevision: task.showcaseAttribution.catalogRevision,
                        modelId: task.model,
                        errorCategory: task.errorCategory?.category ?? 'unknown'
                    });
                }
            }
        });
        const liveIds = new Set(tasks.map((task) => task.id));
        for (const id of showcaseTaskAnalyticsRef.current.keys()) {
            if (!liveIds.has(id)) showcaseTaskAnalyticsRef.current.delete(id);
        }
    }, [tasks]);

    const syncPendingManagedTasks = React.useCallback(async () => {
        if (isTauriDesktop()) return;
        const pending = getPendingManagedTaskClientRecords();
        if (pending.length === 0) return;
        try {
            const response = await queryManagedTaskStatuses({
                tasks: pending.map((record) => ({
                    managedTaskId: record.managedTaskId,
                    taskServiceId: record.taskServiceId
                })),
                ...(clientPasswordHash ? { passwordHash: clientPasswordHash } : {})
            });
            response.tasks.forEach((task) => {
                updateManagedTaskClientRecord(task.taskId, {
                    status: task.status,
                    lastSyncedAt: Date.now(),
                    ...(task.completedAt ? { completedAt: Date.parse(task.completedAt) || Date.now() } : {})
                });
            });
            response.missingTaskIds.forEach((managedTaskId) => {
                updateManagedTaskClientRecord(managedTaskId, {
                    status: 'expired',
                    lastSyncedAt: Date.now(),
                    resultImportError: 'Task service no longer has this task.'
                });
            });
        } catch (error) {
            console.warn('Managed task pending sync failed:', error);
        }
    }, [clientPasswordHash]);

    const restorePendingManagedTasks = React.useCallback(
        async (options?: { allowPreviouslyRestored?: boolean }) => {
            if (isInitialLoad || isTauriDesktop()) return;
            await syncPendingManagedTasks();
            const activeManagedTaskIds = new Set(
                tasks.map((task) => task.managedTaskId).filter((value): value is string => Boolean(value))
            );
            const pendingRecords = getPendingManagedTaskClientRecords();
            if (options?.allowPreviouslyRestored) {
                pendingRecords.forEach((record) => {
                    if (!activeManagedTaskIds.has(record.managedTaskId)) {
                        restoredManagedTaskIdsRef.current.delete(record.managedTaskId);
                    }
                });
            }
            const records = pendingRecords.filter(
                (record) =>
                    !restoredManagedTaskIdsRef.current.has(record.managedTaskId) &&
                    !activeManagedTaskIds.has(record.managedTaskId)
            );
            if (records.length === 0) return;
            const taskIds = submitTasks(
                records.map((record) => buildRecoveredManagedTaskSubmitParams(record, appConfig, clientPasswordHash))
            );
            records.forEach((record) => restoredManagedTaskIdsRef.current.add(record.managedTaskId));
            if (taskIds[0]) {
                setSelectedTaskId((current) => current ?? taskIds[0] ?? null);
                addNotice(t('managedTasks.notice.restoredPending', { count: records.length }), 'info');
            }
        },
        [addNotice, appConfig, clientPasswordHash, isInitialLoad, submitTasks, syncPendingManagedTasks, t, tasks]
    );

    React.useEffect(() => {
        void restorePendingManagedTasks();
    }, [restorePendingManagedTasks]);

    React.useEffect(() => {
        if (isTauriDesktop()) return;
        const handleResume = () => {
            void restorePendingManagedTasks({ allowPreviouslyRestored: true });
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible')
                void restorePendingManagedTasks({ allowPreviouslyRestored: true });
        };
        window.addEventListener('online', handleResume);
        window.addEventListener('focus', handleResume);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            window.removeEventListener('online', handleResume);
            window.removeEventListener('focus', handleResume);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [restorePendingManagedTasks]);
    const [displayedBatch, setDisplayedBatch] = React.useState<
        { path: string; filename: string; size?: number }[] | null
    >(null);
    const [imageOutputView, setImageOutputView] = React.useState<'grid' | number>('grid');
    const [selectedTaskId, setSelectedTaskId] = React.useState<string | null>(null);

    const videoManager = useVideoTaskManager({
        connectionMode: appConfig.connectionMode === 'direct' ? 'direct' : 'proxy',
        passwordHash: clientPasswordHash || undefined,
        pollingBaseIntervalMs: appConfig.videoTaskDefaults.pollingIntervalSeconds * 1000,
        pollingMaxIntervalMs: appConfig.videoTaskDefaults.pollingMaxIntervalSeconds * 1000,
        pollingTimeoutMs: appConfig.videoTaskDefaults.pollingTimeoutMinutes * 60 * 1000,
        onHistoryEntry: appConfig.videoTaskDefaults.saveHistoryEnabled ? handleVideoHistoryEntry : undefined,
        onNotice: (message) => addNotice(message, 'warning'),
        autoDownload: appConfig.videoTaskDefaults.autoDownloadEnabled
    });
    const activeVideoTask = videoManager.tasks[0] ?? null;
    const displayedVideoTask = React.useMemo(() => {
        if (activeVideoTask) return activeVideoTask;
        if (!displayedVideoHistoryItem) return null;
        return {
            jobId: displayedVideoHistoryItem.id,
            providerJobId: displayedVideoHistoryItem.job.providerJobId,
            providerRequestId: displayedVideoHistoryItem.job.providerRequestId,
            status: displayedVideoHistoryItem.job.status,
            taskMode: displayedVideoHistoryItem.type,
            prompt: displayedVideoHistoryItem.prompt,
            catalogEntryId: displayedVideoHistoryItem.catalogEntryId ?? '',
            rawModelId: displayedVideoHistoryItem.rawModelId,
            providerEndpointId: displayedVideoHistoryItem.providerEndpointId,
            parameters: displayedVideoHistoryItem.parameters,
            sourceAssetRefs: displayedVideoHistoryItem.sourceAssets,
            progress: displayedVideoHistoryItem.job.progress,
            createdAt: displayedVideoHistoryItem.job.createdAt,
            updatedAt: displayedVideoHistoryItem.job.updatedAt,
            startedAt: displayedVideoHistoryItem.job.startedAt,
            completedAt: displayedVideoHistoryItem.job.completedAt,
            resultRemoteUrl: displayedVideoHistoryItem.job.resultRemoteUrl,
            resultRemoteUrlExpiresAt: displayedVideoHistoryItem.job.resultRemoteUrlExpiresAt,
            thumbnailRemoteUrl: displayedVideoHistoryItem.job.thumbnailRemoteUrl,
            resultAssetRefs: displayedVideoHistoryItem.resultAssets,
            errorCode: displayedVideoHistoryItem.job.errorCode,
            errorMessage: displayedVideoHistoryItem.job.errorMessage,
            historyEntry: displayedVideoHistoryItem
        };
    }, [activeVideoTask, displayedVideoHistoryItem]);
    const isVideoTaskMode = taskMode === 'text-to-video' || taskMode === 'image-to-video';
    const shouldShowVideoOutput = isVideoTaskMode || Boolean(displayedVideoHistoryItem || activeVideoTask);
    const videoConnectionMode: VideoConnectionMode = appConfig.connectionMode === 'direct' ? 'direct' : 'proxy';
    const shouldBlockPageUnload = React.useMemo(
        () => hasBlockingUnloadTask({ imageTasks: tasks, videoTasks: videoManager.tasks }),
        [tasks, videoManager.tasks]
    );

    React.useEffect(() => {
        if (isTauriDesktop() || !shouldBlockPageUnload) return;

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [shouldBlockPageUnload]);

    const handleTaskCancelOrDismiss = React.useCallback(
        (id: string) => {
            const task = tasks.find((item) => item.id === id);
            cancelTask(id);
            if (task?.status === 'error') {
                setError(null);
            }
        },
        [cancelTask, tasks]
    );

    const handleTaskRetry = React.useCallback(
        (id: string) => {
            if (retryTask(id)) {
                setError(null);
                setSelectedTaskId(id);
                setDisplayedBatch(null);
                setDisplayedVisionTextHistoryItem(null);
            }
        },
        [retryTask]
    );

    const handleRetryAllFailedTasks = React.useCallback(() => {
        let firstRetriedTaskId: string | null = null;

        for (const task of tasks) {
            if (task.status !== 'error') continue;
            if (retryTask(task.id)) {
                firstRetriedTaskId ??= task.id;
            }
        }

        if (firstRetriedTaskId) {
            setError(null);
            setSelectedTaskId(firstRetriedTaskId);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
        }
    }, [retryTask, tasks]);

    const handleClearFailedTasks = React.useCallback(() => {
        const selectedTask = tasks.find((item) => item.id === selectedTaskId);
        clearCompleted();
        setError(null);

        if (
            selectedTask &&
            selectedTask.status !== 'running' &&
            selectedTask.status !== 'streaming' &&
            selectedTask.status !== 'queued'
        ) {
            setSelectedTaskId(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
        }
    }, [clearCompleted, selectedTaskId, tasks]);

    React.useEffect(() => {
        if (!displayedBatch) {
            const task = tasks.find((t) => t.id === selectedTaskId) || tasks[tasks.length - 1];
            if (task && task.status === 'done' && task.result) {
                setImageOutputView(task.result.images.length > 1 ? 'grid' : 0);
            }
        }
    }, [tasks, selectedTaskId, displayedBatch]);

    const selectedTask = React.useMemo(
        () => tasks.find((task) => task.id === selectedTaskId) || tasks[tasks.length - 1],
        [tasks, selectedTaskId]
    );

    const latestTaskError = React.useMemo(
        () => [...tasks].reverse().find((task) => task.status === 'error' && task.error),
        [tasks]
    );

    React.useEffect(() => {
        if (latestTaskError?.error) {
            setError(latestTaskError.error);
        }
    }, [latestTaskError?.error, latestTaskError?.id]);

    const errorGuidanceFallbackKind: ConfigurationGuidanceKind =
        selectedTask?.mode === 'image-to-text' || latestTaskError?.mode === 'image-to-text' ? 'visionText' : 'image';
    const errorGuidanceTarget = React.useMemo(
        () =>
            getConfigurationGuidanceTargetForMessage(error, errorGuidanceFallbackKind, {
                source: 'api-error'
            }),
        [error, errorGuidanceFallbackKind]
    );
    const displayedErrorMessage = errorGuidanceTarget ? t(CONFIGURATION_REQUIRED_MESSAGE_KEY) : error;
    const handleDismissError = React.useCallback(() => {
        setError(null);
    }, []);

    const {
        outputBatch,
        outputText,
        outputStructured,
        outputIsLoading,
        outputStreaming,
        outputMode,
        outputSourceLabel,
        outputCreatedAt,
        outputDurationMs,
        outputUsage
    } = React.useMemo(() => {
        if (displayedVisionTextHistoryItem && !displayedBatch) {
            return {
                outputBatch: null,
                outputText: displayedVisionTextHistoryItem.resultText,
                outputStructured: displayedVisionTextHistoryItem.structuredResult ?? null,
                outputIsLoading: false,
                outputStreaming: undefined,
                outputMode: 'image-to-text' as const,
                outputSourceLabel: undefined,
                outputCreatedAt: displayedVisionTextHistoryItem.timestamp,
                outputDurationMs: displayedVisionTextHistoryItem.durationMs,
                outputUsage: displayedVisionTextHistoryItem.usage
            };
        }

        if (displayedBatch || !selectedTask) {
            return {
                outputBatch: displayedBatch,
                outputText: '',
                outputStructured: null,
                outputIsLoading: false,
                outputStreaming: undefined,
                outputMode: selectedTask?.mode === 'edit' ? 'edit' : 'generate',
                outputSourceLabel: undefined,
                outputCreatedAt: undefined,
                outputDurationMs: undefined,
                outputUsage: undefined
            };
        }

        if (selectedTask.mode === 'image-to-text') {
            const text = selectedTask.textResult?.text ?? selectedTask.streamingText;
            return {
                outputBatch: null,
                outputText: text,
                outputStructured: selectedTask.textResult?.structured ?? null,
                outputIsLoading:
                    selectedTask.status === 'queued' ||
                    selectedTask.status === 'running' ||
                    selectedTask.status === 'streaming',
                outputStreaming: undefined,
                outputMode: selectedTask.mode,
                outputSourceLabel: undefined,
                outputCreatedAt: undefined,
                outputDurationMs: selectedTask.textResult?.durationMs,
                outputUsage: selectedTask.textResult?.usage
            };
        }

        if (selectedTask.status === 'running' || selectedTask.status === 'streaming') {
            return {
                outputBatch: null,
                outputText: '',
                outputStructured: null,
                outputIsLoading: true,
                outputStreaming: selectedTask.streamingPreviews,
                outputMode: selectedTask.mode,
                outputSourceLabel: undefined,
                outputCreatedAt: undefined,
                outputDurationMs: undefined,
                outputUsage: undefined
            };
        }

        if (selectedTask.status === 'done' && selectedTask.result) {
            return {
                outputBatch: selectedTask.result.images,
                outputText: '',
                outputStructured: null,
                outputIsLoading: false,
                outputStreaming: undefined,
                outputMode: selectedTask.mode,
                outputSourceLabel: undefined,
                outputCreatedAt: undefined,
                outputDurationMs: undefined,
                outputUsage: undefined
            };
        }

        if (selectedTask.status === 'queued') {
            return {
                outputBatch: null,
                outputText: '',
                outputStructured: null,
                outputIsLoading: true,
                outputStreaming: undefined,
                outputMode: selectedTask.mode,
                outputSourceLabel: undefined,
                outputCreatedAt: undefined,
                outputDurationMs: undefined,
                outputUsage: undefined
            };
        }

        return {
            outputBatch: null,
            outputText: '',
            outputStructured: null,
            outputIsLoading: false,
            outputStreaming: undefined,
            outputMode: selectedTask.mode,
            outputSourceLabel: undefined,
            outputCreatedAt: undefined,
            outputDurationMs: undefined,
            outputUsage: undefined
        };
    }, [displayedBatch, displayedVisionTextHistoryItem, selectedTask]);

    const buildSubmitParams = React.useCallback(
        (formData: EditingFormData): SubmitParams => {
            const cfg = withAccountWorkbenchProvider(
                { ...loadConfig(), ...urlConfigOverridesRef.current },
                accountWorkbenchProvider
            );
            if (formData.taskMode === 'image-to-text') {
                const visionSelection = resolveVisionTextCatalogSelection(cfg, {
                    providerEndpointId:
                        formData.visionTextProviderInstanceId || cfg.selectedVisionTextProviderInstanceId || undefined
                });
                const selectedEndpoint = visionSelection.endpoint;
                if (!selectedEndpoint || !visionSelection.catalogEntry || !visionSelection.modelId) {
                    throw new Error('请先在图生文与多模态设置中选择端点和模型。');
                }
                const selectedVisionInstance = createVisionTextProviderInstanceFromEndpoint(selectedEndpoint, {
                    modelIds: [visionSelection.modelId],
                    apiCompatibility: visionSelection.apiCompatibility
                });
                const credentials = resolveVisionTextCredentialsFromCatalog(cfg, selectedVisionInstance);
                const usesAnthropicMessages =
                    selectedEndpoint.protocol === 'anthropic-messages' ||
                    selectedEndpoint.protocol === 'anthropic-compatible-messages' ||
                    selectedVisionInstance.kind === 'anthropic' ||
                    selectedVisionInstance.kind === 'anthropic-compatible';
                const directLinkRestriction = getClientDirectLinkRestriction({
                    enabled: clientDirectLinkPriority,
                    providers: usesAnthropicMessages ? ['anthropic'] : ['openai'],
                    openaiApiBaseUrl: usesAnthropicMessages
                        ? undefined
                        : credentials.apiBaseUrl || cfg.openaiApiBaseUrl,
                    additionalOpenaiCompatibleBaseUrl:
                        !usesAnthropicMessages && selectedEndpoint.provider === 'openai-compatible'
                            ? credentials.apiBaseUrl
                            : undefined,
                    anthropicApiBaseUrl: usesAnthropicMessages ? credentials.apiBaseUrl : undefined
                });
                const connectionMode = directLinkRestriction ? 'direct' : cfg.connectionMode;

                return {
                    mode: 'image-to-text' as const,
                    model: visionSelection.modelId,
                    prompt: formData.prompt,
                    imageFiles: formData.imageFiles,
                    connectionMode,
                    providerKind: selectedVisionInstance.kind,
                    providerProtocol: selectedEndpoint.protocol,
                    providerInstances: [selectedVisionInstance],
                    providerInstanceId: selectedVisionInstance.id,
                    taskType: formData.visionTextTaskType,
                    detail: formData.visionTextDetail,
                    responseFormat: formData.visionTextResponseFormat,
                    streamingEnabled: formData.visionTextStreamingEnabled,
                    structuredOutputEnabled: formData.visionTextStructuredOutputEnabled,
                    maxOutputTokens: formData.visionTextMaxOutputTokens,
                    systemPrompt: formData.visionTextSystemPrompt,
                    apiCompatibility: selectedVisionInstance.apiCompatibility,
                    apiKey: credentials.apiKey || undefined,
                    apiBaseUrl: credentials.apiBaseUrl || undefined,
                    openaiApiKey: cfg.openaiApiKey || undefined,
                    openaiApiBaseUrl: cfg.openaiApiBaseUrl || undefined,
                    passwordHash: clientPasswordHash || undefined,
                    imageStorageMode: cfg.imageStorageMode,
                    imageStoragePath: cfg.imageStoragePath || undefined,
                    workspaceScope: currentWorkspaceTaskScope,
                    runDetails: createVisionTextTaskRunDetails({
                        providerKind: selectedVisionInstance.kind,
                        providerLabel: getVisionTextProviderKindLabel(selectedVisionInstance.kind),
                        providerProtocol: selectedEndpoint.protocol,
                        providerInstanceName: selectedVisionInstance.name,
                        providerInstanceId: selectedVisionInstance.id,
                        endpointName: selectedEndpoint.name,
                        endpointId: selectedEndpoint.id,
                        apiBaseUrl: credentials.apiBaseUrl || selectedEndpoint.apiBaseUrl || cfg.openaiApiBaseUrl,
                        connectionMode,
                        model: visionSelection.modelId,
                        taskType: formData.visionTextTaskType,
                        detail: formData.visionTextDetail,
                        responseFormat: formData.visionTextResponseFormat,
                        streamingEnabled: formData.visionTextStreamingEnabled,
                        structuredOutputEnabled: formData.visionTextStructuredOutputEnabled,
                        maxOutputTokens: formData.visionTextMaxOutputTokens,
                        systemPrompt: formData.visionTextSystemPrompt,
                        imageCount: formData.imageFiles.length,
                        apiCompatibility: selectedVisionInstance.apiCompatibility
                    })
                };
            }

            const imageModelDefinition = getImageModel(formData.model, cfg.customImageModels);
            const provider = imageModelDefinition.provider;
            const providerConfig = getProviderCredentialConfig(cfg, provider, formData.providerInstanceId);
            const providerEndpoint = cfg.providerEndpoints.find(
                (endpoint) => endpoint.id === providerConfig.providerInstanceId
            );
            const providerEndpointSource = providerEndpoint
                ? getProviderEndpointSource(providerEndpoint)
                : 'external-local';
            const accountManaged = providerEndpointSource === 'account-managed';
            const submitOpenaiApiKey = provider === 'openai' ? providerConfig.apiKey : cfg.openaiApiKey;
            const submitOpenaiApiBaseUrl = provider === 'openai' ? providerConfig.apiBaseUrl : cfg.openaiApiBaseUrl;
            const submitGeminiApiKey = provider === 'google' ? providerConfig.apiKey : cfg.geminiApiKey;
            const submitGeminiApiBaseUrl = provider === 'google' ? providerConfig.apiBaseUrl : cfg.geminiApiBaseUrl;
            const submitSensenovaApiKey = provider === 'sensenova' ? providerConfig.apiKey : cfg.sensenovaApiKey;
            const submitSensenovaApiBaseUrl =
                provider === 'sensenova' ? providerConfig.apiBaseUrl : cfg.sensenovaApiBaseUrl;
            const submitSeedreamApiKey = provider === 'seedream' ? providerConfig.apiKey : cfg.seedreamApiKey;
            const submitSeedreamApiBaseUrl =
                provider === 'seedream' ? providerConfig.apiBaseUrl : cfg.seedreamApiBaseUrl;
            const connectionMode = accountManaged
                ? 'proxy'
                : resolveClientDirectLinkConnectionMode(cfg, {
                      clientDirectLinkPriority,
                      model: formData.model,
                      providerInstanceId: formData.providerInstanceId
                  });
            const requestStreamingEnabled = accountManaged ? false : enableStreaming;
            const hasSourceImages = formData.taskMode === 'image-edit' && formData.imageFiles.length > 0;
            const sizeToSend = resolveImageRequestSize(
                formData.size,
                formData.model,
                formData.customWidth,
                formData.customHeight,
                cfg.customImageModels
            );
            const openAICompatibleProviderDefaults = getOpenAICompatibleProviderDefaults(provider);
            const defaultProviderOptions = openAICompatibleProviderDefaults
                ? hasSourceImages
                    ? openAICompatibleProviderDefaults.defaultEditParams
                    : openAICompatibleProviderDefaults.defaultGenerateParams
                : undefined;
            const taskProviderOptions = mergeProviderOptions(
                defaultProviderOptions,
                imageModelDefinition.providerOptions,
                formData.providerOptions
            );
            const commonImageRunDetails = {
                provider,
                providerLabel: providerConfig.providerLabel,
                providerInstanceName: providerConfig.providerInstanceName,
                providerInstanceId: providerConfig.providerInstanceId,
                apiBaseUrl: accountManaged ? '' : providerConfig.apiBaseUrl || getProviderDefaultBaseUrl(provider),
                connectionMode,
                model: formData.model,
                modelLabel: imageModelDefinition.label,
                n: formData.n,
                providerOptions: Object.keys(taskProviderOptions).length > 0 ? taskProviderOptions : undefined
            };

            if (!hasSourceImages) {
                return {
                    mode: 'generate' as const,
                    model: formData.model,
                    prompt: formData.prompt,
                    n: formData.n,
                    size: sizeToSend,
                    quality: formData.quality,
                    output_format: formData.output_format,
                    output_compression: formData.output_compression,
                    background: formData.background,
                    moderation: formData.moderation,
                    enableStreaming: requestStreamingEnabled,
                    partialImages,
                    connectionMode,
                    providerInstanceId: formData.providerInstanceId,
                    providerEndpointSource,
                    providerEndpointName: providerEndpoint?.name,
                    providerEndpointProvider: providerEndpoint?.provider,
                    providerEndpointProtocol: providerEndpoint?.protocol,
                    apiKey: accountManaged ? undefined : submitOpenaiApiKey || undefined,
                    apiBaseUrl: accountManaged ? undefined : submitOpenaiApiBaseUrl || undefined,
                    geminiApiKey: submitGeminiApiKey || undefined,
                    geminiApiBaseUrl: submitGeminiApiBaseUrl || undefined,
                    sensenovaApiKey: submitSensenovaApiKey || undefined,
                    sensenovaApiBaseUrl: submitSensenovaApiBaseUrl || undefined,
                    seedreamApiKey: submitSeedreamApiKey || undefined,
                    seedreamApiBaseUrl: submitSeedreamApiBaseUrl || undefined,
                    customImageModels: cfg.customImageModels,
                    providerOptions: formData.providerOptions,
                    passwordHash: clientPasswordHash || undefined,
                    imageStorageMode: cfg.imageStorageMode,
                    imageStoragePath: cfg.imageStoragePath || undefined,
                    workspaceScope: currentWorkspaceTaskScope,
                    ...(showcaseAttribution ? { showcaseAttribution: showcaseAttribution.metadata } : {}),
                    runDetails: createImageTaskRunDetails({
                        ...commonImageRunDetails,
                        mode: 'generate',
                        size: sizeToSend,
                        quality: formData.quality,
                        outputFormat: formData.output_format,
                        outputCompression: formData.output_compression,
                        background: formData.background,
                        moderation: formData.moderation,
                        enableStreaming: requestStreamingEnabled,
                        partialImages
                    })
                };
            } else {
                const imageReferenceConstraints = getImageReferenceConstraints(formData.model, {
                    customImageModels: cfg.customImageModels,
                    outputCount: formData.n
                });
                const imageReferenceValidation = validateImageReferenceFiles(
                    formData.imageFiles,
                    imageReferenceConstraints
                );
                if (!imageReferenceValidation.valid) {
                    throw new Error(getImageReferenceNotice(imageReferenceValidation.issue));
                }

                return {
                    mode: 'edit' as const,
                    model: formData.model,
                    prompt: formData.prompt,
                    n: formData.n,
                    size: sizeToSend === 'auto' ? undefined : sizeToSend,
                    quality: formData.quality === 'auto' ? undefined : formData.quality,
                    imageFiles: formData.imageFiles,
                    maskFile: formData.maskFile,
                    enableStreaming: requestStreamingEnabled,
                    partialImages,
                    connectionMode,
                    providerInstanceId: formData.providerInstanceId,
                    providerEndpointSource,
                    providerEndpointName: providerEndpoint?.name,
                    providerEndpointProvider: providerEndpoint?.provider,
                    providerEndpointProtocol: providerEndpoint?.protocol,
                    apiKey: accountManaged ? undefined : submitOpenaiApiKey || undefined,
                    apiBaseUrl: accountManaged ? undefined : submitOpenaiApiBaseUrl || undefined,
                    geminiApiKey: submitGeminiApiKey || undefined,
                    geminiApiBaseUrl: submitGeminiApiBaseUrl || undefined,
                    sensenovaApiKey: submitSensenovaApiKey || undefined,
                    sensenovaApiBaseUrl: submitSensenovaApiBaseUrl || undefined,
                    seedreamApiKey: submitSeedreamApiKey || undefined,
                    seedreamApiBaseUrl: submitSeedreamApiBaseUrl || undefined,
                    customImageModels: cfg.customImageModels,
                    providerOptions: formData.providerOptions,
                    passwordHash: clientPasswordHash || undefined,
                    imageStorageMode: cfg.imageStorageMode,
                    imageStoragePath: cfg.imageStoragePath || undefined,
                    workspaceScope: currentWorkspaceTaskScope,
                    ...(showcaseAttribution ? { showcaseAttribution: showcaseAttribution.metadata } : {}),
                    runDetails: createImageTaskRunDetails({
                        ...commonImageRunDetails,
                        mode: 'edit',
                        size: sizeToSend === 'auto' ? undefined : sizeToSend,
                        quality: formData.quality === 'auto' ? undefined : formData.quality,
                        outputFormat: formData.output_format,
                        outputCompression: formData.output_format === 'png' ? undefined : formData.output_compression,
                        imageCount: formData.imageFiles.length,
                        hasMask: Boolean(formData.maskFile),
                        enableStreaming: requestStreamingEnabled,
                        partialImages
                    })
                };
            }
        },
        [
            accountWorkbenchProvider,
            clientDirectLinkPriority,
            clientPasswordHash,
            currentWorkspaceTaskScope,
            enableStreaming,
            getImageReferenceNotice,
            partialImages,
            showcaseAttribution
        ]
    );

    const openConfigurationGuidanceTarget = React.useCallback((target: ConfigurationGuidanceTarget) => {
        setSettingsOpenTarget((current) => ({
            ...target,
            nonce: (current?.nonce ?? 0) + 1
        }));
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

    const submitVideoTaskFromForm = React.useCallback(
        async (formData: EditingFormData, sourceImages: File[], taskMode: 'text-to-video' | 'image-to-video') => {
            const cfg = { ...loadConfig(), ...urlConfigOverridesRef.current };
            const videoTaskCapability = taskMode === 'image-to-video' ? 'video.imageToVideo' : 'video.generate';
            const selectedEntry = formData.videoCatalogEntryId
                ? findModelCatalogEntry(cfg, { catalogEntryId: formData.videoCatalogEntryId })
                : null;
            const selectedVideoEntry =
                selectedEntry &&
                selectedEntry.enabled !== false &&
                selectedEntry.capabilities.tasks.includes(videoTaskCapability) &&
                !isPendingVideoPlaceholderEntry(selectedEntry)
                    ? selectedEntry
                    : null;
            const modelEntry =
                selectedVideoEntry ||
                pickVideoDefaultCatalogEntry(
                    cfg,
                    taskMode,
                    formData.providerInstanceId || cfg.selectedProviderInstanceId
                ) ||
                resolveDefaultModelCatalogEntry(cfg, videoTaskCapability);

            if (!modelEntry) {
                showConfigurationRequiredNotice('video', { taskCapability: videoTaskCapability });
                return;
            }

            const endpoint = cfg.providerEndpoints.find((item) => item.id === modelEntry.providerEndpointId);
            if (!endpoint) {
                showConfigurationRequiredNotice('video', { taskCapability: videoTaskCapability });
                return;
            }

            if (!endpoint.apiKey?.trim()) {
                showConfigurationRequiredNotice('video', {
                    intent: 'edit-endpoint',
                    providerEndpointId: endpoint.id,
                    taskCapability: videoTaskCapability
                });
                return;
            }

            const parameters = buildVideoGenerationParametersFromDefaults(cfg, taskMode);
            const sourcePersistResult = await persistHistorySourceImages(sourceImages, {
                storageMode: cfg.imageStorageMode,
                desktopStoragePath: cfg.imageStoragePath || undefined,
                passwordHash: clientPasswordHash || undefined,
                source: 'uploaded',
                timestamp: Date.now()
            });
            if (sourcePersistResult.failedCount > 0) {
                addNotice(t('video.notice.sourceAssetsPartial', { count: sourcePersistResult.failedCount }), 'warning');
            }
            const sourceAssetRefs: VideoSourceAssetRef[] = sourcePersistResult.refs.map((ref, index) => ({
                filename: ref.filename,
                role: buildVideoSourceRole(taskMode, index),
                storageModeUsed: ref.storageModeUsed,
                mimeType: ref.mimeType,
                size: ref.size,
                width: ref.width,
                height: ref.height,
                sha256: ref.sha256,
                source:
                    ref.source === 'history-image' ||
                    ref.source === 'remote-url' ||
                    ref.source === 'restored' ||
                    ref.source === 'clipboard'
                        ? ref.source
                        : 'uploaded',
                syncStatus: ref.syncStatus
            }));
            const sourceImagePayload = await Promise.all(
                sourceImages.map(async (file, index) => ({
                    filename: file.name,
                    mimeType: getFileMimeType(file),
                    role: sourceAssetRefs[index].role,
                    bytes: await fileToUint8Array(file)
                }))
            );
            const submitInput: VideoTaskSubmitInput = {
                connectionMode: videoConnectionMode,
                taskMode,
                endpoint,
                catalogEntry: modelEntry,
                prompt: formData.prompt,
                parameters,
                sourceImages: sourceImagePayload,
                sourceAssetRefs,
                workspaceScope: currentWorkspaceTaskScope,
                passwordHash: clientPasswordHash || undefined,
                autoDownload: cfg.videoTaskDefaults.autoDownloadEnabled
            };

            const record = await videoManager.submit(submitInput);
            if (record) {
                announceGenerationStatus(
                    taskMode === 'image-to-video'
                        ? t('video.notice.submittedImageToVideo')
                        : t('video.notice.submittedTextToVideo')
                );
                scrollToImageOutputOnMobile();
            }
        },
        [
            addNotice,
            announceGenerationStatus,
            clientPasswordHash,
            currentWorkspaceTaskScope,
            scrollToImageOutputOnMobile,
            showConfigurationRequiredNotice,
            t,
            videoConnectionMode,
            videoManager
        ]
    );

    const currentBatchSourceImageNames = React.useMemo(
        () => editImageFiles.map((file) => file.name).slice(0, 12),
        [editImageFiles]
    );

    const buildCurrentBatchFormSnapshot = React.useCallback((): BatchPlanFormSnapshot => {
        const fallbackSnapshot: BatchPlanFormSnapshot = {
            taskMode: editImageFiles.length > 0 ? 'image-edit' : 'image-generate',
            n: editN[0],
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: editQuality,
            output_format: outputFormat,
            ...(outputFormat === 'jpeg' || outputFormat === 'webp' ? { output_compression: compression[0] } : {}),
            background,
            moderation,
            model: editModel,
            providerInstanceId
        };
        return resolveActiveBatchPlanFormSnapshot(editingFormRef.current?.getBatchFormSnapshot(), fallbackSnapshot);
    }, [
        background,
        compression,
        editCustomHeight,
        editCustomWidth,
        editImageFiles.length,
        editModel,
        editN,
        editQuality,
        editSize,
        moderation,
        outputFormat,
        providerInstanceId
    ]);

    const persistBatchDraft = React.useCallback((nextDraft: BatchPlanDraft) => {
        saveBatchPlanDraft(nextDraft);
        setBatchPlanDraft(nextDraft);
    }, []);

    const handleOpenBatchPlanner = React.useCallback(
        (snapshot: BatchPlanFormSnapshot, prompt: string) => {
            if (batchDisabledByShare) {
                addNotice(t('batch.error.disabledByShare'), 'warning');
                return;
            }
            setBatchPlannerPrompt(prompt);
            setBatchPlanPreviewError(null);
            setIsBatchPlannerOpen(true);
        },
        [addNotice, batchDisabledByShare, t]
    );

    const handleOpenBatchSettings = React.useCallback(() => {
        setIsBatchPlannerOpen(false);
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('batch'));
    }, [openConfigurationGuidanceTarget]);

    const handleOpenVisionTextSettings = React.useCallback(() => {
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('visionText'));
    }, [openConfigurationGuidanceTarget]);

    const handleOpenPromptPolishSettings = React.useCallback(() => {
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('polish'));
    }, [openConfigurationGuidanceTarget]);

    const handleOpenVideoSettings = React.useCallback(() => {
        openConfigurationGuidanceTarget(getConfigurationGuidanceTarget('video'));
    }, [openConfigurationGuidanceTarget]);

    const handleRecoverBatchPrompt = React.useCallback(
        (prompt: string) => {
            setWorkbenchPrompt(prompt);
            scrollToEditForm();
        },
        [scrollToEditForm, setWorkbenchPrompt]
    );

    const handlePlanBatch = React.useCallback(
        async (params: {
            planningMode: BatchPlanDraft['planningMode'];
            countMode: BatchPlanDraft['countMode'];
            targetCount?: number;
            maxCount: number;
            adjustmentInstruction: string;
        }) => {
            if (batchDisabledByShare) {
                const message = t('batch.error.disabledByShare');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }
            const sourceText = getWorkbenchPrompt().trim();
            const sourceImageCount = editImageFiles.length;
            const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
            const formSnapshot = buildCurrentBatchFormSnapshot();

            setIsBatchPlanning(true);
            setBatchPlanPreviewError(null);
            setBatchImageEditRuntime(null);

            try {
                const result = await planBatchPrompts({
                    sourceText,
                    sourceImageCount,
                    planningMode: params.planningMode,
                    countMode: params.countMode,
                    ...(params.targetCount !== undefined ? { targetCount: params.targetCount } : {}),
                    maxCount: params.maxCount,
                    adjustmentInstruction: params.adjustmentInstruction,
                    previousPlan: storedDraft?.preview ?? null,
                    config: appConfig,
                    clientDirectLinkPriority,
                    passwordHash: clientPasswordHash
                });

                const nextDraft: BatchPlanDraft = {
                    source: 'ai-plan',
                    sourceText,
                    sourceImageCount,
                    sourceImageNames: currentBatchSourceImageNames,
                    planningMode: params.planningMode,
                    countMode: params.countMode,
                    ...(params.targetCount !== undefined ? { targetCount: params.targetCount } : {}),
                    maxCount: params.maxCount,
                    adjustmentInstruction: params.adjustmentInstruction,
                    formSnapshot,
                    preview: result.plan,
                    updatedAt: Date.now()
                };
                persistBatchDraft(nextDraft);
            } catch (batchError) {
                const message = batchError instanceof Error ? batchError.message : t('batch.dialog.submitError');
                if (isConfigurationRequiredMessage(message)) {
                    setBatchPlanPreviewError(t(CONFIGURATION_REQUIRED_MESSAGE_KEY));
                    showConfigurationRequiredNotice('batch');
                } else {
                    setBatchPlanPreviewError(message);
                }
                throw batchError;
            } finally {
                setIsBatchPlanning(false);
            }
        },
        [
            appConfig,
            batchPlanDraft,
            batchDisabledByShare,
            buildCurrentBatchFormSnapshot,
            clientDirectLinkPriority,
            clientPasswordHash,
            currentBatchSourceImageNames,
            editImageFiles.length,
            getWorkbenchPrompt,
            persistBatchDraft,
            addNotice,
            showConfigurationRequiredNotice,
            t
        ]
    );

    const handleBatchPlanChange = React.useCallback(
        (plan: BatchPlan) => {
            const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
            if (!storedDraft) return;
            persistBatchDraft({
                ...storedDraft,
                preview: plan,
                updatedAt: Date.now()
            });
            setBatchPlanPreviewError(null);
        },
        [batchPlanDraft, persistBatchDraft]
    );

    const handleLocalBatchPlan = React.useCallback(
        (draft: BatchPlanDraft, runtime?: BatchImageEditRuntime) => {
            persistBatchDraft({
                ...draft,
                formSnapshot: buildCurrentBatchFormSnapshot(),
                updatedAt: Date.now()
            });
            setBatchImageEditRuntime(runtime ?? null);
            setBatchPlanPreviewError(null);
        },
        [buildCurrentBatchFormSnapshot, persistBatchDraft]
    );

    const handleRegenerateBatchPlan = React.useCallback(
        async (instruction: string) => {
            if (batchDisabledByShare) {
                const message = t('batch.error.disabledByShare');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }
            const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
            if (!storedDraft || !storedDraft.preview) return;

            setIsBatchPlanning(true);
            setBatchPlanPreviewError(null);
            setBatchImageEditRuntime(null);

            try {
                const sourceText = getWorkbenchPrompt().trim();
                const sourceImageCount = editImageFiles.length;
                const result = await planBatchPrompts({
                    sourceText,
                    sourceImageCount,
                    planningMode: storedDraft.planningMode,
                    countMode: storedDraft.countMode,
                    ...(storedDraft.targetCount !== undefined ? { targetCount: storedDraft.targetCount } : {}),
                    maxCount: storedDraft.maxCount,
                    adjustmentInstruction: instruction,
                    previousPlan: storedDraft.preview,
                    config: appConfig,
                    clientDirectLinkPriority,
                    passwordHash: clientPasswordHash
                });

                persistBatchDraft({
                    ...storedDraft,
                    sourceText,
                    sourceImageCount,
                    sourceImageNames: currentBatchSourceImageNames,
                    preview: result.plan,
                    updatedAt: Date.now()
                });
            } catch (batchError) {
                const message = batchError instanceof Error ? batchError.message : t('batch.dialog.submitError');
                if (isConfigurationRequiredMessage(message)) {
                    setBatchPlanPreviewError(t(CONFIGURATION_REQUIRED_MESSAGE_KEY));
                    showConfigurationRequiredNotice('batch');
                } else {
                    setBatchPlanPreviewError(message);
                }
            } finally {
                setIsBatchPlanning(false);
            }
        },
        [
            addNotice,
            appConfig,
            batchPlanDraft,
            batchDisabledByShare,
            clientDirectLinkPriority,
            clientPasswordHash,
            currentBatchSourceImageNames,
            editImageFiles.length,
            getWorkbenchPrompt,
            persistBatchDraft,
            showConfigurationRequiredNotice,
            t
        ]
    );

    const handleDismissBatchPlan = React.useCallback(() => {
        const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
        if (!storedDraft) return;
        persistBatchDraft({
            ...storedDraft,
            preview: null,
            updatedAt: Date.now()
        });
        setBatchPlanPreviewError(null);
    }, [batchPlanDraft, persistBatchDraft]);

    const resolveBatchTaskOverrides = React.useCallback(
        (
            task: BatchPlanItem,
            formSnapshot: BatchPlanFormSnapshot,
            useSourceImages: boolean
        ): { overrides: BatchTaskOverrides; ignoredFields: string[] } => {
            const rawOverrides = task.overrides ?? {};
            const resolvedOverrides: BatchTaskOverrides = {};
            const ignoredFields: string[] = [];
            const requestedModel = rawOverrides.model?.trim();
            const selectedModel = requestedModel
                ? (getAllImageModels(appConfig.customImageModels).find((model) => model.id === requestedModel) ?? null)
                : null;
            const taskModelDefinition =
                selectedModel && (!useSourceImages || selectedModel.supportsEditing)
                    ? selectedModel
                    : getImageModel(formSnapshot.model, appConfig.customImageModels);

            if (rawOverrides.n !== undefined) {
                resolvedOverrides.n = clampBatchOverrideImageCount(rawOverrides.n);
            }

            const requestedSize = rawOverrides.size?.trim();
            if (requestedSize) {
                const presetDimensions = getPresetDimensions(
                    requestedSize,
                    taskModelDefinition.id as EditingFormData['model'],
                    appConfig.customImageModels
                );
                const explicitCustomSize = /^\d+x\d+$/u.test(requestedSize) && taskModelDefinition.supportsCustomSize;
                if (
                    requestedSize === 'auto' ||
                    (requestedSize === 'custom' && taskModelDefinition.supportsCustomSize) ||
                    presetDimensions ||
                    explicitCustomSize
                ) {
                    resolvedOverrides.size = requestedSize;
                } else {
                    ignoredFields.push('size');
                }
            }

            if (rawOverrides.quality !== undefined) {
                if (
                    (rawOverrides.quality === 'low' ||
                        rawOverrides.quality === 'medium' ||
                        rawOverrides.quality === 'high' ||
                        rawOverrides.quality === 'auto') &&
                    taskModelDefinition.supportsQuality
                ) {
                    resolvedOverrides.quality = rawOverrides.quality;
                } else {
                    ignoredFields.push('quality');
                }
            }

            if (rawOverrides.output_format !== undefined) {
                if (
                    (rawOverrides.output_format === 'png' ||
                        rawOverrides.output_format === 'jpeg' ||
                        rawOverrides.output_format === 'webp') &&
                    taskModelDefinition.supportsOutputFormat
                ) {
                    resolvedOverrides.output_format = rawOverrides.output_format;
                } else {
                    ignoredFields.push('output_format');
                }
            }

            const resolvedOutputFormat = resolvedOverrides.output_format || formSnapshot.output_format;
            if (rawOverrides.output_compression !== undefined) {
                if (
                    taskModelDefinition.supportsCompression &&
                    (resolvedOutputFormat === 'jpeg' || resolvedOutputFormat === 'webp') &&
                    Number.isFinite(rawOverrides.output_compression)
                ) {
                    resolvedOverrides.output_compression = Math.max(
                        0,
                        Math.min(100, Math.round(rawOverrides.output_compression))
                    );
                } else {
                    ignoredFields.push('output_compression');
                }
            }

            if (rawOverrides.background !== undefined) {
                if (
                    (rawOverrides.background === 'transparent' ||
                        rawOverrides.background === 'opaque' ||
                        rawOverrides.background === 'auto') &&
                    taskModelDefinition.supportsBackground
                ) {
                    resolvedOverrides.background = rawOverrides.background;
                } else {
                    ignoredFields.push('background');
                }
            }
            if (rawOverrides.moderation !== undefined) {
                if (
                    (rawOverrides.moderation === 'low' || rawOverrides.moderation === 'auto') &&
                    taskModelDefinition.supportsModeration
                ) {
                    resolvedOverrides.moderation = rawOverrides.moderation;
                } else {
                    ignoredFields.push('moderation');
                }
            }

            if (requestedModel) {
                if (selectedModel && (!useSourceImages || selectedModel.supportsEditing)) {
                    resolvedOverrides.model = requestedModel;
                } else {
                    ignoredFields.push('model');
                }
            }

            const modelForProvider = (resolvedOverrides.model || formSnapshot.model) as EditingFormData['model'];
            const modelProvider = getImageModel(modelForProvider, appConfig.customImageModels).provider;
            const overrideProviderInstanceId = rawOverrides.providerInstanceId?.trim();
            if (overrideProviderInstanceId) {
                const providerInstance = getProviderInstance(
                    appConfig.providerInstances,
                    modelProvider,
                    overrideProviderInstanceId
                );
                if (providerInstance.id === overrideProviderInstanceId) {
                    resolvedOverrides.providerInstanceId = overrideProviderInstanceId;
                } else {
                    ignoredFields.push('providerInstanceId');
                }
            }

            return { overrides: resolvedOverrides, ignoredFields };
        },
        [appConfig.customImageModels, appConfig.providerInstances]
    );

    const submitBatchPlanPreview = React.useCallback(() => {
        if (batchDisabledByShare) {
            const message = t('batch.error.disabledByShare');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }
        const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
        if (!storedDraft || !storedDraft.preview) return;
        const plan = storedDraft.preview;

        const enabledTasks = plan.tasks.filter((task) => task.enabled && task.prompt.trim());
        if (enabledTasks.length === 0) return;

        if (isBatchImageEditPlan(plan)) {
            if (!batchImageEditRuntime || batchImageEditRuntime.inputs.length === 0) {
                const message = t('batch.imageEdit.error.filesMissing');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }

            const runtimeInputById = new Map(batchImageEditRuntime.inputs.map((input) => [input.id, input]));
            const formSnapshot = buildCurrentBatchFormSnapshot();
            const snapshotModel = formSnapshot.model as EditingFormData['model'];
            const snapshotModelDefinition = getImageModel(snapshotModel, appConfig.customImageModels);
            if (!snapshotModelDefinition.supportsEditing) {
                const message = t('batch.error.editUnsupported');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }
            if (plan.sharedReferenceImageCount > 0 && editImageFiles.length === 0) {
                const message = t('batch.error.sourceImagesMissing');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }

            const batchLabel = plan.summary.trim() || t('batch.defaultLabel');
            const ignoredOverrideFields = new Set<string>();
            let paramsList: SubmitParams[];
            try {
                paramsList = (enabledTasks as BatchImageEditPlanItem[]).map((task, index) => {
                    const runtimeInput = runtimeInputById.get(task.inputImageId);
                    if (!runtimeInput) {
                        throw new Error(t('batch.imageEdit.error.filesMissing'));
                    }
                    const { overrides, ignoredFields } = resolveBatchTaskOverrides(task, formSnapshot, true);
                    ignoredFields.forEach((field) => ignoredOverrideFields.add(field));
                    const taskModel = (overrides.model || snapshotModel) as EditingFormData['model'];
                    const taskOutputFormat = overrides.output_format || formSnapshot.output_format;
                    const formData: EditingFormData = {
                        taskMode: 'image-edit',
                        prompt: task.prompt.trim(),
                        n: overrides.n ?? formSnapshot.n,
                        size: (overrides.size ?? formSnapshot.size) as EditingFormData['size'],
                        customWidth: formSnapshot.customWidth,
                        customHeight: formSnapshot.customHeight,
                        quality: overrides.quality ?? formSnapshot.quality,
                        output_format: taskOutputFormat,
                        ...(overrides.output_compression !== undefined
                            ? { output_compression: overrides.output_compression }
                            : formSnapshot.output_compression !== undefined
                              ? { output_compression: formSnapshot.output_compression }
                              : {}),
                        background: overrides.background ?? formSnapshot.background,
                        moderation: overrides.moderation ?? formSnapshot.moderation,
                        imageFiles: [runtimeInput.file, ...editImageFiles],
                        maskFile: null,
                        model: taskModel,
                        providerInstanceId:
                            overrides.providerInstanceId ??
                            getImageModel(taskModel, appConfig.customImageModels).instanceId ??
                            formSnapshot.providerInstanceId,
                        providerOptions: formSnapshot.providerOptions,
                        videoCatalogEntryId: videoCatalogEntryId,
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
                    };
                    if (taskOutputFormat === 'png') {
                        delete formData.output_compression;
                    }
                    return {
                        ...buildSubmitParams(formData),
                        batchId: plan.batchId,
                        batchIndex: index + 1,
                        batchTotal: enabledTasks.length,
                        batchLabel,
                        batchInputImageId: task.inputImageId,
                        batchInputImageFilename: task.inputImageFilename,
                        batchInputImageRelativePath: task.inputImageRelativePath,
                        batchInputImageOrder: task.inputImageOrder,
                        batchVariantIndex: task.variantIndex ?? 1,
                        batchVariantTotal: task.variantTotal ?? 1
                    };
                });
            } catch (error) {
                const message = error instanceof Error ? error.message : t('batch.error.invalidParams');
                setBatchPlanPreviewError(message);
                addNotice(message, 'warning');
                return;
            }

            if (ignoredOverrideFields.size > 0) {
                addNotice(
                    t('batch.warning.json.overridesIgnoredFields', {
                        fields: Array.from(ignoredOverrideFields).join(', ')
                    }),
                    'warning'
                );
            }

            const taskIds = submitTasks(paramsList);
            if (taskIds.length > 0) {
                setSelectedTaskId(taskIds[0]);
            }
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
            persistBatchDraft({
                ...storedDraft,
                preview: null,
                updatedAt: Date.now()
            });
            setBatchImageEditRuntime(null);
            setPendingLargeBatchConfirmCount(0);
            setBatchPlanPreviewError(null);
            addNotice(t('batch.notice.created', { count: enabledTasks.length }), 'success');
            announceGenerationStatus(t('batch.notice.announced', { count: enabledTasks.length }));
            scrollToImageOutputOnMobile();
            return;
        }

        const planWantsSourceImages = plan.sourceImageCount > 0;
        if (planWantsSourceImages && editImageFiles.length === 0) {
            const message = t('batch.error.sourceImagesMissing');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }

        const formSnapshot = buildCurrentBatchFormSnapshot();
        const snapshotModel = formSnapshot.model as EditingFormData['model'];
        const snapshotModelDefinition = getImageModel(snapshotModel, appConfig.customImageModels);
        if (planWantsSourceImages && !snapshotModelDefinition.supportsEditing) {
            const message = t('batch.error.editUnsupported');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }

        const batchLabel = plan.summary.trim() || t('batch.defaultLabel');
        const ignoredOverrideFields = new Set<string>();
        let paramsList: SubmitParams[];
        try {
            paramsList = enabledTasks.map((task, index) => {
                const useSourceImages = planWantsSourceImages;
                const { overrides, ignoredFields } = resolveBatchTaskOverrides(task, formSnapshot, useSourceImages);
                ignoredFields.forEach((field) => ignoredOverrideFields.add(field));
                const taskModel = (overrides.model || snapshotModel) as EditingFormData['model'];
                const taskOutputFormat = overrides.output_format || formSnapshot.output_format;
                const formData: EditingFormData = {
                    taskMode: useSourceImages ? 'image-edit' : 'image-generate',
                    prompt: task.prompt.trim(),
                    n: overrides.n ?? formSnapshot.n,
                    size: (overrides.size ?? formSnapshot.size) as EditingFormData['size'],
                    customWidth: formSnapshot.customWidth,
                    customHeight: formSnapshot.customHeight,
                    quality: overrides.quality ?? formSnapshot.quality,
                    output_format: taskOutputFormat,
                    ...(overrides.output_compression !== undefined
                        ? { output_compression: overrides.output_compression }
                        : formSnapshot.output_compression !== undefined
                          ? { output_compression: formSnapshot.output_compression }
                          : {}),
                    background: overrides.background ?? formSnapshot.background,
                    moderation: overrides.moderation ?? formSnapshot.moderation,
                    imageFiles: useSourceImages ? editImageFiles : [],
                    maskFile: null,
                    model: taskModel,
                    providerInstanceId:
                        overrides.providerInstanceId ??
                        getImageModel(taskModel, appConfig.customImageModels).instanceId ??
                        formSnapshot.providerInstanceId,
                    providerOptions: formSnapshot.providerOptions,
                    videoCatalogEntryId: videoCatalogEntryId,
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
                };
                if (taskOutputFormat === 'png') {
                    delete formData.output_compression;
                }
                return {
                    ...buildSubmitParams(formData),
                    batchId: plan.batchId,
                    batchIndex: index + 1,
                    batchTotal: enabledTasks.length,
                    batchLabel
                };
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : t('batch.error.invalidParams');
            setBatchPlanPreviewError(message);
            addNotice(message, 'warning');
            return;
        }

        if (ignoredOverrideFields.size > 0) {
            addNotice(
                t('batch.warning.json.overridesIgnoredFields', {
                    fields: Array.from(ignoredOverrideFields).join(', ')
                }),
                'warning'
            );
        }

        const taskIds = submitTasks(paramsList);
        if (taskIds.length > 0) {
            setSelectedTaskId(taskIds[0]);
        }
        setDisplayedBatch(null);
        setDisplayedVisionTextHistoryItem(null);
        persistBatchDraft({
            ...storedDraft,
            preview: null,
            updatedAt: Date.now()
        });
        setPendingLargeBatchConfirmCount(0);
        setBatchPlanPreviewError(null);
        addNotice(t('batch.notice.created', { count: enabledTasks.length }), 'success');
        announceGenerationStatus(t('batch.notice.announced', { count: enabledTasks.length }));
        scrollToImageOutputOnMobile();
    }, [
        addNotice,
        announceGenerationStatus,
        appConfig.customImageModels,
        batchImageEditRuntime,
        batchPlanDraft,
        batchDisabledByShare,
        buildCurrentBatchFormSnapshot,
        buildSubmitParams,
        editImageFiles,
        persistBatchDraft,
        resolveBatchTaskOverrides,
        scrollToImageOutputOnMobile,
        submitTasks,
        t,
        videoCatalogEntryId,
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
    ]);

    const handleConfirmBatchPlan = React.useCallback(() => {
        const storedDraft = batchPlanDraft ?? loadBatchPlanDraft();
        const enabledCount =
            storedDraft?.preview?.tasks.filter((task) => task.enabled && task.prompt.trim()).length ?? 0;
        const threshold = batchFeatureConfig.confirmLargeBatchThreshold;
        if (enabledCount > 0 && threshold > 0 && enabledCount > threshold) {
            setPendingLargeBatchConfirmCount(enabledCount);
            return;
        }
        submitBatchPlanPreview();
    }, [batchFeatureConfig.confirmLargeBatchThreshold, batchPlanDraft, submitBatchPlanPreview]);

    const handleEditSubmit = React.useCallback(
        (formData: EditingFormData) => {
            setError(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
            if (formData.taskMode === 'text-to-video' || formData.taskMode === 'image-to-video') {
                const sourceImages = formData.imageFiles;
                const taskMode = sourceImages.length > 0 ? 'image-to-video' : 'text-to-video';
                void submitVideoTaskFromForm(formData, sourceImages, taskMode);
                return;
            }
            let submitParams: SubmitParams;
            try {
                submitParams = buildSubmitParams(formData);
            } catch (error) {
                const message = error instanceof Error ? error.message : '任务参数无效。';
                if (isConfigurationRequiredMessage(message)) {
                    const target = getConfigurationGuidanceTargetForMessage(
                        message,
                        formData.taskMode === 'image-to-text' ? 'visionText' : 'image',
                        { source: 'workbench' }
                    );
                    setError(message);
                    addNotice(t(CONFIGURATION_REQUIRED_MESSAGE_KEY), {
                        tone: 'warning',
                        durationMs: 8000,
                        action: target
                            ? {
                                  label: t(CONFIGURATION_REQUIRED_ACTION_KEY),
                                  onClick: () => openConfigurationGuidanceTarget(target)
                              }
                            : undefined
                    });
                } else {
                    setError(message);
                    addNotice(message, 'warning');
                }
                return;
            }
            const taskId = submitTask(submitParams);
            setSelectedTaskId(taskId);
            announceGenerationStatus(
                formData.taskMode === 'image-to-text'
                    ? '已提交图生文任务，结果区会显示文本输出。'
                    : formData.taskMode === 'image-edit'
                      ? '已提交编辑任务，结果区会显示处理进度。'
                      : '已提交生成任务，结果区会显示处理进度。'
            );
            scrollToImageOutputOnMobile();
        },
        [
            addNotice,
            announceGenerationStatus,
            buildSubmitParams,
            openConfigurationGuidanceTarget,
            scrollToImageOutputOnMobile,
            submitVideoTaskFromForm,
            submitTask,
            t
        ]
    );

    const handleReplacePromptFromText = React.useCallback(
        (prompt: string) => {
            setWorkbenchPrompt(prompt);
            setTaskMode('image-generate');
            scrollToEditForm();
        },
        [scrollToEditForm, setWorkbenchPrompt]
    );

    const handleAppendPromptFromText = React.useCallback(
        (prompt: string) => {
            appendWorkbenchPrompt(prompt);
            setTaskMode('image-generate');
            scrollToEditForm();
        },
        [appendWorkbenchPrompt, scrollToEditForm]
    );

    const handleSendTextToGenerator = React.useCallback(
        (prompt: string) => {
            setWorkbenchPrompt(prompt);
            setTaskMode('image-generate');
            scrollToEditForm();
        },
        [scrollToEditForm, setWorkbenchPrompt]
    );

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

    const handleEditSubmitRef = React.useRef(handleEditSubmit);
    React.useEffect(() => {
        handleEditSubmitRef.current = handleEditSubmit;
    }, [handleEditSubmit]);

    const applyResolvedUrlParams = React.useCallback(
        (parsed: ParsedUrlParams, consumed: ConsumedKeys, currentUrl: string, options: ApplyUrlParamsOptions = {}) => {
            setPromoProfileId(parsed.promoProfileId ?? null);
            if (parsed.prompt) {
                setWorkbenchPrompt(parsed.prompt);
            }
            setBatchDisabledByShare(parsed.disableBatch === true);

            const currentConfig: AppConfig = { ...loadConfig(), ...urlConfigOverridesRef.current };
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
            if (parsed.videoCatalogEntryId) {
                setVideoCatalogEntryId(parsed.videoCatalogEntryId);
            }

            if (Object.keys(configUpdates).length > 0) {
                if (options.persistConfig) saveConfig(configUpdates);
                urlConfigOverridesRef.current = { ...urlConfigOverridesRef.current, ...configUpdates };
                setStoredAppConfig((prev) => ({ ...prev, ...configUpdates }));
            }

            const resolvedProviderInstanceId =
                typeof configUpdates.selectedProviderInstanceId === 'string'
                    ? configUpdates.selectedProviderInstanceId
                    : parsed.providerInstanceId;
            if (resolvedProviderInstanceId) setProviderInstanceId(resolvedProviderInstanceId);

            const cleanedUrl = buildCleanedUrl(currentUrl, consumed);
            if (cleanedUrl !== currentUrl) {
                window.history.replaceState(null, '', cleanedUrl);
            }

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
            clientDirectLinkPriority,
            visionTextApiCompatibility,
            visionTextDetail,
            visionTextMaxOutputTokens,
            visionTextModelId,
            visionTextProviderInstanceId,
            visionTextResponseFormat,
            visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled,
            visionTextSystemPrompt,
            visionTextTaskType,
            setWorkbenchPrompt
        ]
    );

    const promptForSharedSyncConfig = React.useCallback((syncConfigFromShare: SharedSyncConfig | undefined) => {
        if (!syncConfigFromShare) return;
        setPendingSharedSyncConfigChoice({ sharedSyncConfig: syncConfigFromShare });
    }, []);

    const applyUrlParams = React.useCallback(
        (parsed: ParsedUrlParams, consumed: ConsumedKeys, currentUrl: string) => {
            const storedConfig = loadConfig();
            if (hasMatchingStoredSharedConfig(parsed, storedConfig)) {
                applyResolvedUrlParams(parsed, consumed, currentUrl, {
                    suppressModelPreferenceSave: true
                });
                promptForSharedSyncConfig(parsed.syncConfig);
                return;
            }

            if (shouldPromptForConfigPersistence(parsed)) {
                const currentConfig = { ...storedConfig, ...urlConfigOverridesRef.current };
                const provider = getImageModel(parsed.model, currentConfig.customImageModels).provider;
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
        [applyResolvedUrlParams, promptForSharedSyncConfig]
    );

    const applyShareUrlText = React.useCallback(
        (text: string): ShareTextApplyResult => {
            if (typeof window === 'undefined') return { recognized: false };

            const shareUrl = findShareUrlInText(text, window.location.href);
            if (!shareUrl) return { recognized: false };

            const encryptedPayload = getSecureSharePayload(shareUrl.search);
            if (encryptedPayload) {
                const { parsed: publicParsed, consumed: publicConsumed } = parseUrlParams(shareUrl.search);
                const autoUnlockPassword = getSecureSharePasswordFromHash(shareUrl.hash);
                if (publicParsed.promoProfileId?.trim()) setPromoProfileId(publicParsed.promoProfileId.trim());
                secureSharePublicParamsRef.current = publicParsed;
                secureShareUrlRef.current = window.location.href;
                secureShareConsumedRef.current = {
                    prompt: true,
                    promoProfileId: publicConsumed.promoProfileId,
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
                    secureShareKey: Boolean(autoUnlockPassword),
                    shareSource: true
                };
                secureShareAutoPasswordRef.current = autoUnlockPassword ?? null;
                setIsAutoUnlockingSecureShare(Boolean(autoUnlockPassword));
                setSecureSharePayload(encryptedPayload);
                setSecureShareDismissed(false);
                setSecureShareError('');
                addNotice(
                    autoUnlockPassword ? '已识别加密分享链接，正在自动解密。' : '已识别加密分享链接，请输入解密密码。',
                    'info'
                );
                return { recognized: true, kind: 'secure' };
            }

            const { parsed, consumed } = parseUrlParams(shareUrl.search);
            applyUrlParams(parsed, consumed, window.location.href);
            addNotice('已识别分享链接并应用参数。', 'success');
            return {
                recognized: true,
                kind: 'plain',
                hasPrompt: parsed.prompt !== undefined
            };
        },
        [addNotice, applyUrlParams]
    );

    React.useEffect(() => {
        applyShareUrlTextRef.current = applyShareUrlText;
    }, [applyShareUrlText]);

    React.useEffect(() => {
        if (!isMobileTauriClient) return;

        if (!isLikelyShareTextCandidate(settledEditPrompt)) {
            lastPromptShareRecognitionRef.current = null;
            return;
        }

        if (lastPromptShareRecognitionRef.current === settledEditPrompt) return;

        const result = applyShareUrlTextRef.current(settledEditPrompt);
        if (!result.recognized) return;

        lastPromptShareRecognitionRef.current = settledEditPrompt;
        if (result.kind === 'secure' || !result.hasPrompt) {
            setWorkbenchPrompt('');
        }
    }, [isMobileTauriClient, settledEditPrompt, setWorkbenchPrompt]);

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
        applyResolvedUrlParams(pending.parsed, pending.consumed, pending.currentUrl, {
            persistConfig: true
        });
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
        addNotice('云存储同步配置已保存。可以在历史面板右上角继续手动同步或恢复。', 'success');
    }, [addNotice, pendingSharedSyncConfigChoice]);

    const handleSaveSharedSyncConfigAndRestore = React.useCallback(() => {
        if (!pendingSharedSyncConfigChoice) return;
        const { sharedSyncConfig } = pendingSharedSyncConfigChoice;
        saveSyncConfig(sharedSyncConfig.config);
        setPendingSharedSyncConfigChoice(null);
        const runSharedRestore = runSharedSyncRestoreRef.current;
        if (runSharedRestore) {
            runSharedRestore(sharedSyncConfig.restoreOptions);
        } else {
            addNotice('云存储配置已保存。稍后可在历史面板右上角点击云同步恢复。', 'success');
        }
    }, [addNotice, pendingSharedSyncConfigChoice]);

    const handleIgnoreSharedSyncConfig = React.useCallback(() => {
        setPendingSharedSyncConfigChoice(null);
    }, []);

    React.useEffect(() => {
        if (!pendingSharedSyncConfigChoice?.sharedSyncConfig.restoreOptions.autoRestore) {
            sharedSyncAutoRestoreConsumedRef.current = false;
            return;
        }
        if (sharedSyncAutoRestoreConsumedRef.current) return;
        sharedSyncAutoRestoreConsumedRef.current = true;
        handleSaveSharedSyncConfigAndRestore();
    }, [handleSaveSharedSyncConfigAndRestore, pendingSharedSyncConfigChoice]);

    React.useEffect(() => {
        if (!formPreferencesLoaded || !serverRuntimeConfigLoaded || urlInitDoneRef.current) return;
        urlInitDoneRef.current = true;

        if (typeof window === 'undefined') return;
        try {
            const currentUrl = window.location.href;
            const encryptedPayload = getSecureSharePayload(window.location.search);
            if (encryptedPayload) {
                const { parsed: publicParsed, consumed: publicConsumed } = parseUrlParams(window.location.search);
                const autoUnlockPassword = getSecureSharePasswordFromHash(window.location.hash);
                if (publicParsed.promoProfileId?.trim()) setPromoProfileId(publicParsed.promoProfileId.trim());
                secureSharePublicParamsRef.current = publicParsed;
                secureShareUrlRef.current = currentUrl;
                secureShareConsumedRef.current = {
                    prompt: true,
                    promoProfileId: publicConsumed.promoProfileId,
                    apiKey: true,
                    baseUrl: true,
                    model: true,
                    providerInstanceId: true,
                    autostart: true,
                    syncConfig: true,
                    apiKeyTempOnly: true,
                    disableBatch: true,
                    secureShare: true,
                    secureShareKey: Boolean(autoUnlockPassword),
                    shareSource: true
                };
                secureShareAutoPasswordRef.current = autoUnlockPassword ?? null;
                setIsAutoUnlockingSecureShare(Boolean(autoUnlockPassword));
                setSecureSharePayload(encryptedPayload);
                setSecureShareDismissed(false);
                setSecureShareError('');
                return;
            }

            const { parsed, consumed } = parseUrlParams(window.location.search);
            applyUrlParams(parsed, consumed, currentUrl);
        } catch {
            console.error('Failed to initialize from URL params.');
        }
    }, [applyUrlParams, formPreferencesLoaded, serverRuntimeConfigLoaded]);

    const handleSecureShareUnlock = React.useCallback(
        async (password: string) => {
            if (!secureSharePayload) return;
            setIsUnlockingSecureShare(true);
            setSecureShareError('');

            try {
                const parsed = await decryptShareParams(secureSharePayload, password);
                let currentSecureShareUrl = secureShareUrlRef.current || window.location.href;
                let consumedForApply: ConsumedKeys = secureShareConsumedRef.current ?? {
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

                if (consumedForApply.secureShareKey) {
                    const keylessUrl = buildCleanedUrl(currentSecureShareUrl, {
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
                        secureShare: false,
                        secureShareKey: true
                    });
                    if (keylessUrl !== currentSecureShareUrl) window.history.replaceState(null, '', keylessUrl);
                    currentSecureShareUrl = keylessUrl;
                    consumedForApply = { ...consumedForApply, secureShareKey: false };
                    secureShareUrlRef.current = keylessUrl;
                    secureShareConsumedRef.current = consumedForApply;
                }

                const publicParsed = secureSharePublicParamsRef.current;
                const parsedForApply: ParsedUrlParams = { ...parsed };
                if (publicParsed?.promoProfileId && !parsedForApply.promoProfileId) {
                    parsedForApply.promoProfileId = publicParsed.promoProfileId;
                }

                applyUrlParams(parsedForApply, consumedForApply, currentSecureShareUrl);
                secureSharePublicParamsRef.current = null;
                setSecureSharePayload(null);
                setSecureShareDismissed(false);
            } catch (error) {
                const consumed = secureShareConsumedRef.current;
                if (consumed?.secureShareKey) {
                    const currentSecureShareUrl = secureShareUrlRef.current || window.location.href;
                    const cleanedUrl = buildCleanedUrl(currentSecureShareUrl, {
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
                        secureShare: false,
                        secureShareKey: true
                    });
                    if (cleanedUrl !== currentSecureShareUrl) window.history.replaceState(null, '', cleanedUrl);
                    secureShareUrlRef.current = cleanedUrl;
                    secureShareConsumedRef.current = { ...consumed, secureShareKey: false };
                }
                setSecureShareError(error instanceof Error ? error.message : '加密分享链接解密失败。');
            } finally {
                setIsUnlockingSecureShare(false);
                setIsAutoUnlockingSecureShare(false);
            }
        },
        [applyUrlParams, secureSharePayload]
    );

    React.useEffect(() => {
        if (!secureSharePayload || isUnlockingSecureShare) return;
        const autoUnlockPassword = secureShareAutoPasswordRef.current;
        if (!autoUnlockPassword) return;
        secureShareAutoPasswordRef.current = null;
        void handleSecureShareUnlock(autoUnlockPassword);
    }, [handleSecureShareUnlock, isUnlockingSecureShare, secureSharePayload]);

    const handleHistorySelect = React.useCallback(
        (item: HistoryMetadata) => {
            setDisplayedVisionTextHistoryItem(null);
            const originalStorageMode = item.storageModeUsed || 'fs';

            const selectedBatch = item.images.map((imgInfo) => {
                const path = getHistoryImagePath(imgInfo, originalStorageMode);

                if (path) {
                    return { path, filename: imgInfo.filename };
                } else {
                    setError(`Image ${imgInfo.filename} could not be loaded.`);
                    return null;
                }
            });

            const validImages = selectedBatch.filter(Boolean) as { path: string; filename: string; size?: number }[];
            if (validImages.length > 0) {
                setDisplayedBatch(validImages);
                setImageOutputView(validImages.length > 1 ? 'grid' : 0);
            }
        },
        [getHistoryImagePath]
    );

    const getVisionTextSourceImageSrc = React.useCallback(
        (ref: VisionTextSourceImageRef): string | undefined => {
            return getHistoryImagePath(
                {
                    filename: ref.filename,
                    ...(ref.path ? { path: ref.path } : {}),
                    ...(typeof ref.size === 'number' ? { size: ref.size } : {}),
                    ...(ref.syncStatus ? { syncStatus: ref.syncStatus } : {})
                },
                ref.storageModeUsed
            );
        },
        [getHistoryImagePath]
    );

    const handleVisionTextHistorySelect = React.useCallback(
        async (item: VisionTextHistoryMetadata) => {
            setError(null);
            setDisplayedBatch(null);
            setDisplayedVideoHistoryItem(null);
            setSelectedTaskId(null);
            setDisplayedVisionTextHistoryItem(item);
            setActiveHistoryTab('vision-text');
            setWorkbenchPrompt(item.prompt);
            setVisionTextTaskType(item.taskType);
            setVisionTextDetail(item.detail);
            setVisionTextResponseFormat(item.responseFormat);
            setVisionTextStructuredOutputEnabled(item.structuredOutputEnabled);
            setVisionTextMaxOutputTokens(item.maxOutputTokens);
            setVisionTextProviderInstanceId(item.providerInstanceId);
            setVisionTextModelId(item.model);
            setVisionTextApiCompatibility(item.apiCompatibility);

            const restoredFiles: File[] = [];
            let missingCount = 0;
            for (const sourceImage of item.sourceImages) {
                const file = await loadHistoryAssetAsFile(sourceImage, {
                    desktopStoragePath: appConfig.imageStoragePath || undefined,
                    passwordHash: clientPasswordHash
                });
                if (file) {
                    restoredFiles.push(file);
                } else {
                    missingCount += 1;
                }
            }

            setEditImageFiles(restoredFiles);
            setEditSourceImagePreviewUrls(restoredFiles.map((file) => URL.createObjectURL(file)));
            setTaskMode('image-to-text');
            if (missingCount > 0) {
                addNotice(`已恢复图生文结果，${missingCount} 张源图待恢复。`, 'warning');
            }
            scrollToEditForm();
        },
        [addNotice, appConfig.imageStoragePath, clientPasswordHash, scrollToEditForm, setWorkbenchPrompt]
    );

    const handleVideoHistorySelect = React.useCallback((item: VideoHistoryMetadata) => {
        setError(null);
        setDisplayedBatch(null);
        setDisplayedVisionTextHistoryItem(null);
        setSelectedTaskId(null);
        setDisplayedVideoHistoryItem(item);
        setActiveHistoryTab('video');
    }, []);

    const leftResourcePane = React.useMemo(
        () => workspaceLayout.panes.find((pane) => pane.id === LEFT_RESOURCE_PANE_ID),
        [workspaceLayout.panes]
    );
    const rightResourcePane = React.useMemo(
        () => workspaceLayout.panes.find((pane) => pane.id === RIGHT_RESOURCE_PANE_ID),
        [workspaceLayout.panes]
    );

    const leftWorkspacePanelActive = Boolean(leftResourcePane?.active);
    const leftWorkspacePanelCollapsed = Boolean(leftResourcePane?.collapsed);
    const leftWorkspacePanelWidth =
        leftResourcePane?.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth);
    const rightWorkspacePanelActive = Boolean(rightResourcePane?.active);
    const rightWorkspacePanelCollapsed = Boolean(rightResourcePane?.collapsed);
    const rightWorkspacePanelWidth =
        rightResourcePane?.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth);
    const workspaceFeatureMenuRightBoundary =
        rightWorkspacePanelActive && !rightWorkspacePanelCollapsed
            ? Math.max(0, workspaceContainerWidth - rightWorkspacePanelWidth - 12)
            : workspaceContainerWidth;

    React.useEffect(() => {
        const updateLayoutFromViewport = () => {
            const width = window.innerWidth;
            setWorkspaceContainerWidth(width);
            const loaded = loadWorkspaceLayoutState(width);
            setWorkspaceCanSplit(loaded.canSplit);
            const preferences = loadWorkspacePanelPreferences();
            const duplicateSideTabs = preferences.leftTab === preferences.rightTab;
            const layout =
                duplicateSideTabs && loaded.leftPane.active && loaded.rightPane.active
                    ? {
                          ...loaded.layout,
                          panes: loaded.layout.panes.map((pane) =>
                              pane.id ===
                              (loaded.layout.activeAuxiliaryPaneId === LEFT_RESOURCE_PANE_ID
                                  ? RIGHT_RESOURCE_PANE_ID
                                  : LEFT_RESOURCE_PANE_ID)
                                  ? { ...pane, active: false, collapsed: false }
                                  : pane
                          )
                      }
                    : loaded.layout;
            setWorkspaceLayout(layout);
            if (layout !== loaded.layout) saveWorkspaceLayoutState({ ...layout, lastUpdatedAt: Date.now() });
            setLeftWorkspacePanelTab(preferences.leftTab);
            setRightWorkspacePanelTab(preferences.rightTab);
            setAssetLibraryInitialTab(preferences.lastTab === 'workspaces' ? 'assets' : preferences.lastTab);
        };

        updateLayoutFromViewport();
        window.addEventListener('resize', updateLayoutFromViewport);
        return () => window.removeEventListener('resize', updateLayoutFromViewport);
    }, []);

    const persistWorkspaceLayout = React.useCallback((layout: WorkspaceLayoutState) => {
        saveWorkspaceLayoutState({ ...layout, lastUpdatedAt: Date.now() });
    }, []);

    const updateResourcePane = React.useCallback(
        (
            side: 'left' | 'right',
            updater: (pane: NonNullable<typeof rightResourcePane>) => NonNullable<typeof rightResourcePane>,
            options: { persist?: boolean } = { persist: true }
        ) => {
            setWorkspaceLayout((current) => {
                const normalized = normalizeWorkspaceLayoutState(current, workspaceContainerWidth);
                const paneId = side === 'left' ? LEFT_RESOURCE_PANE_ID : RIGHT_RESOURCE_PANE_ID;
                const currentPane = side === 'left' ? normalized.leftPane : normalized.rightPane;
                const otherPane = side === 'left' ? normalized.rightPane : normalized.leftPane;
                const nextPane = updater(currentPane);
                const activeAuxiliaryPaneId = nextPane.active
                    ? paneId
                    : normalized.layout.activeAuxiliaryPaneId === paneId
                      ? otherPane.active
                          ? otherPane.id
                          : undefined
                      : normalized.layout.activeAuxiliaryPaneId;
                const nextLayout: WorkspaceLayoutState = {
                    ...normalized.layout,
                    panes: normalized.layout.panes.map((pane) => (pane.id === paneId ? nextPane : pane)),
                    activeAuxiliaryPaneId,
                    lastUpdatedAt: Date.now()
                };
                if (options.persist !== false) persistWorkspaceLayout(nextLayout);
                return nextLayout;
            });
        },
        [persistWorkspaceLayout, workspaceContainerWidth]
    );

    const handleOpenAssetLibrarySurface = React.useCallback(
        (tab: 'assets' | 'inspiration' = 'assets', surface: WorkspaceOpenSurface = 'default') => {
            setAssetLibraryInitialTab(tab);
            saveWorkspacePanelPreferences({
                lastTab: tab,
                lastFeature: tab === 'inspiration' ? 'inspiration-hub' : 'asset-library'
            });

            if (surface === 'external') {
                setAssetLibraryOpen(true);
                return;
            }

            const preferences = loadWorkspacePanelPreferences();
            const preferredSide = tab === 'inspiration' ? preferences.inspirationDockSide : preferences.assetsDockSide;
            const side = surface === 'left' || surface === 'right' ? surface : preferredSide;
            const wantsDrawer = surface === 'drawer' || preferences.defaultDesktopSurface === 'drawer';
            const canUseSplit =
                surface === 'split' ||
                surface === 'left' ||
                surface === 'right' ||
                (surface === 'default' && !wantsDrawer && window.innerWidth >= WORKSPACE_SPLIT_DEFAULT_VIEWPORT_PX);

            if (!workspaceCanSplit || !canUseSplit) {
                setAssetLibraryOpen(true);
                if ((surface === 'split' || surface === 'left' || surface === 'right') && !workspaceCanSplit) {
                    addNotice(t('workspace.notice.splitUnavailable'), 'info');
                }
                return;
            }

            setAssetLibraryOpen(false);
            if (side === 'left') setLeftWorkspacePanelTab(tab);
            else setRightWorkspacePanelTab(tab);
            saveWorkspacePanelPreferences({
                [tab === 'inspiration' ? 'inspirationDockSide' : 'assetsDockSide']: side,
                [side === 'left' ? 'leftTab' : 'rightTab']: tab
            });
            updateResourcePane(side, (pane) => ({
                ...pane,
                active: true,
                collapsed: false,
                sizePx: pane.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth),
                previousSizePx:
                    pane.previousSizePx ?? pane.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth)
            }));
            const oppositeSide = side === 'left' ? 'right' : 'left';
            const oppositeActive = side === 'left' ? rightWorkspacePanelActive : leftWorkspacePanelActive;
            const oppositeTab = side === 'left' ? rightWorkspacePanelTab : leftWorkspacePanelTab;
            if (oppositeActive && oppositeTab === tab) {
                updateResourcePane(oppositeSide, (pane) => ({
                    ...pane,
                    active: false,
                    collapsed: false,
                    previousSizePx: pane.collapsed
                        ? (pane.previousSizePx ?? pane.sizePx)
                        : (pane.sizePx ?? pane.previousSizePx)
                }));
            }
        },
        [
            addNotice,
            leftWorkspacePanelActive,
            leftWorkspacePanelTab,
            rightWorkspacePanelActive,
            rightWorkspacePanelTab,
            t,
            updateResourcePane,
            workspaceCanSplit,
            workspaceContainerWidth
        ]
    );

    const handleOpenCreativeWorkspacesSurface = React.useCallback(
        (surface: WorkspaceOpenSurface = 'default') => {
            saveWorkspacePanelPreferences({
                lastTab: 'workspaces',
                lastFeature: 'creative-workspaces'
            });
            const preferences = loadWorkspacePanelPreferences();
            const side = surface === 'left' || surface === 'right' ? surface : preferences.workspacesDockSide;
            const wantsDrawer = surface === 'drawer' || preferences.defaultDesktopSurface === 'drawer';
            const canUseSplit =
                surface === 'split' ||
                surface === 'left' ||
                surface === 'right' ||
                (surface === 'default' && !wantsDrawer && window.innerWidth >= WORKSPACE_SPLIT_DEFAULT_VIEWPORT_PX);

            if (!workspaceCanSplit || !canUseSplit) {
                setCreativeWorkspacesOpen(true);
                if ((surface === 'split' || surface === 'left' || surface === 'right') && !workspaceCanSplit) {
                    addNotice(t('workspace.notice.splitUnavailable'), 'info');
                }
                return;
            }

            setCreativeWorkspacesOpen(false);
            if (side === 'left') setLeftWorkspacePanelTab('workspaces');
            else setRightWorkspacePanelTab('workspaces');
            saveWorkspacePanelPreferences({
                workspacesDockSide: side,
                [side === 'left' ? 'leftTab' : 'rightTab']: 'workspaces'
            });
            updateResourcePane(side, (pane) => ({
                ...pane,
                active: true,
                collapsed: false,
                sizePx: pane.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth),
                previousSizePx:
                    pane.previousSizePx ?? pane.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth)
            }));
            const oppositeSide = side === 'left' ? 'right' : 'left';
            const oppositeActive = side === 'left' ? rightWorkspacePanelActive : leftWorkspacePanelActive;
            const oppositeTab = side === 'left' ? rightWorkspacePanelTab : leftWorkspacePanelTab;
            if (oppositeActive && oppositeTab === 'workspaces') {
                updateResourcePane(oppositeSide, (pane) => ({
                    ...pane,
                    active: false,
                    collapsed: false,
                    previousSizePx: pane.collapsed
                        ? (pane.previousSizePx ?? pane.sizePx)
                        : (pane.sizePx ?? pane.previousSizePx)
                }));
            }
        },
        [
            addNotice,
            leftWorkspacePanelActive,
            leftWorkspacePanelTab,
            rightWorkspacePanelActive,
            rightWorkspacePanelTab,
            t,
            updateResourcePane,
            workspaceCanSplit,
            workspaceContainerWidth
        ]
    );

    const handleUseAssetLibraryFiles = React.useCallback(
        (files: File[]) => {
            if (addImageFilesToEdit(files)) {
                scrollToEditForm();
                return true;
            }
            return false;
        },
        [addImageFilesToEdit, scrollToEditForm]
    );

    const openShowcaseGuide = React.useCallback(
        async (topicSlug: string, caseSlug: string) => {
            const result = await loadShowcaseCatalog({ appConfig });
            const topic = getShowcaseTopic(result.catalog, topicSlug);
            const showcaseCase = topic ? getShowcaseCase(result.catalog, topic, caseSlug) : null;
            if (!topic || !showcaseCase) {
                addNotice(t('showcase.notice.caseUnavailable'), 'warning');
                return;
            }
            if (!isExecutableShowcaseCase(showcaseCase)) {
                addNotice(
                    t('showcase.notice.recipeUnsupported', {
                        version: showcaseCase.unsupportedRecipeVersion ?? '?'
                    }),
                    'warning'
                );
                return;
            }
            trackShowcaseAnalyticsEvent({
                event: 'showcase_recipe_prepare',
                topicId: topic.id,
                caseId: showcaseCase.id,
                catalogRevision: result.catalog.catalogRevision,
                recipeVersion: showcaseCase.recipe.version,
                entryPoint: 'workbench'
            });
            setShowcaseCatalog(result.catalog);
            setShowcaseGuideTopic(topic);
            setShowcaseGuideCase(showcaseCase);
            setShowcaseGuideOpen(true);
        },
        [addNotice, appConfig, t]
    );

    React.useEffect(() => {
        if (typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const topicSlug = params.get('showcaseTopic')?.trim();
        const caseSlug = params.get('showcaseCase')?.trim();
        if (!topicSlug || !caseSlug) return;

        params.delete('showcaseTopic');
        params.delete('showcaseCase');
        const query = params.toString();
        window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
        );
        void openShowcaseGuide(topicSlug, caseSlug);
    }, [openShowcaseGuide]);

    const handleApplyShowcaseGuide = React.useCallback(
        (submission: ShowcaseGuideSubmission) => {
            if (!showcaseGuideTopic || !showcaseGuideCase || showcaseModelCompatibility?.compatible === false) return;
            const currentPrompt = getWorkbenchPrompt();
            const nextPrompt = applyShowcasePrompt(currentPrompt, submission.prompt, submission.promptMode);
            const recipeValues = resolveShowcaseRecipeWorkbenchValues(showcaseGuideCase.recipe, submission.prompt);
            const nextFiles =
                submission.imageMode === 'append' ? [...editImageFiles, ...submission.files] : submission.files;

            const validation = validateImageReferenceFiles(nextFiles, {
                ...getImageReferenceConstraints(editModel, {
                    customImageModels: appConfig.customImageModels,
                    outputCount: recipeValues.n ?? editN[0]
                })
            });
            if (!validation.valid) {
                addNotice(getImageReferenceNotice(validation.issue), 'warning');
                return;
            }

            setEditImageFiles(nextFiles);
            setEditSourceImagePreviewUrls((currentUrls) => [
                ...(submission.imageMode === 'append' ? currentUrls : []),
                ...submission.files.map((file) => URL.createObjectURL(file))
            ]);
            setWorkbenchPrompt(nextPrompt, { focus: false });
            setTaskMode(recipeValues.taskMode);
            if (recipeValues.n !== undefined) setEditN([recipeValues.n]);
            if (recipeValues.size) {
                setEditSize(recipeValues.size);
                setScenarioSelectedEditSize(null);
            }
            if (recipeValues.customWidth !== undefined && recipeValues.customHeight !== undefined) {
                setEditSize('custom');
                setScenarioSelectedEditSize(null);
                setEditCustomWidth(recipeValues.customWidth);
                setEditCustomHeight(recipeValues.customHeight);
            } else if (recipeValues.scenarioId) {
                const scenarioOption = getScenarioSizeOptions(editModel, appConfig.customImageModels).find(
                    (option) => option.source.id === recipeValues.scenarioId && option.valid
                );
                if (scenarioOption) {
                    setEditSize(scenarioOption.modelSize);
                    setScenarioSelectedEditSize(scenarioOption.modelSize);
                    if (scenarioOption.modelSize === 'custom') {
                        setEditCustomWidth(scenarioOption.width);
                        setEditCustomHeight(scenarioOption.height);
                    }
                } else {
                    addNotice(t('showcase.notice.scenarioUnavailable'), 'warning');
                }
            }
            if (recipeValues.quality) setEditQuality(recipeValues.quality);
            if (recipeValues.outputFormat) setOutputFormat(recipeValues.outputFormat);
            if (recipeValues.outputCompression !== undefined) setCompression([recipeValues.outputCompression]);
            if (recipeValues.background) setBackground(recipeValues.background);
            if (recipeValues.moderation) setModeration(recipeValues.moderation);
            setShowcaseAttribution({
                metadata: {
                    topicId: showcaseGuideTopic.id,
                    caseId: showcaseGuideCase.id,
                    recipeVersion: showcaseGuideCase.recipe.version,
                    catalogRevision: showcaseCatalog?.catalogRevision ?? 'builtin'
                },
                topicSlug: showcaseGuideTopic.slug,
                caseSlug: showcaseGuideCase.slug,
                topicTitle: showcaseGuideTopic.title[language],
                caseTitle: showcaseGuideCase.title[language]
            });
            trackShowcaseAnalyticsEvent({
                event: 'showcase_recipe_apply',
                topicId: showcaseGuideTopic.id,
                caseId: showcaseGuideCase.id,
                catalogRevision: showcaseCatalog?.catalogRevision ?? 'builtin',
                recipeVersion: showcaseGuideCase.recipe.version,
                entryPoint: 'workbench'
            });

            setShowcaseGuideOpen(false);
            addNotice(
                t('showcase.notice.recipeLoaded', {
                    topic: showcaseGuideTopic.title[language],
                    case: showcaseGuideCase.title[language]
                }),
                'success'
            );
            window.setTimeout(scrollToEditForm, 50);
        },
        [
            addNotice,
            appConfig.customImageModels,
            editImageFiles,
            editModel,
            editN,
            getImageReferenceNotice,
            getWorkbenchPrompt,
            language,
            scrollToEditForm,
            setWorkbenchPrompt,
            showcaseGuideCase,
            showcaseGuideTopic,
            showcaseModelCompatibility?.compatible,
            showcaseCatalog?.catalogRevision,
            t
        ]
    );

    const loadShowcaseHistoryImage = React.useCallback(
        async (entry: HistoryMetadata, imageIndex: number): Promise<File | null> => {
            const image = entry.images[imageIndex];
            if (!image) return null;
            return loadHistoryAssetAsFile(
                {
                    filename: image.filename,
                    path: image.path,
                    storageModeUsed: entry.storageModeUsed ?? effectiveStorageModeClient,
                    size: image.size,
                    source: 'history-image'
                },
                {
                    desktopStoragePath: appConfig.imageStoragePath || undefined,
                    passwordHash: clientPasswordHash
                }
            );
        },
        [appConfig.imageStoragePath, clientPasswordHash]
    );

    const handleWorkspacePanelTabChange = React.useCallback((side: 'left' | 'right', tab: WorkspacePanelTab) => {
        if (side === 'left') setLeftWorkspacePanelTab(tab);
        else setRightWorkspacePanelTab(tab);
        if (tab !== 'workspaces') setAssetLibraryInitialTab(tab);
        saveWorkspacePanelPreferences({
            lastTab: tab,
            lastFeature:
                tab === 'workspaces'
                    ? 'creative-workspaces'
                    : tab === 'inspiration'
                      ? 'inspiration-hub'
                      : 'asset-library',
            [side === 'left' ? 'leftTab' : 'rightTab']: tab
        });
    }, []);

    const handleWorkspacePanelClose = React.useCallback(
        (side: 'left' | 'right') => {
            updateResourcePane(side, (pane) => ({
                ...pane,
                active: false,
                collapsed: false,
                previousSizePx: pane.collapsed
                    ? (pane.previousSizePx ?? pane.sizePx)
                    : (pane.sizePx ?? pane.previousSizePx)
            }));
        },
        [updateResourcePane]
    );

    const handleWorkspacePanelCollapseChange = React.useCallback(
        (side: 'left' | 'right', collapsed: boolean) => {
            updateResourcePane(side, (pane) => {
                const fallbackSize = getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth);
                if (collapsed) {
                    return {
                        ...pane,
                        collapsed: true,
                        previousSizePx: pane.sizePx ?? pane.previousSizePx ?? fallbackSize,
                        sizePx: WORKSPACE_RIGHT_COLLAPSED_WIDTH_PX
                    };
                }
                const restoredSize = Math.min(
                    Math.max(pane.previousSizePx ?? fallbackSize, WORKSPACE_RIGHT_MIN_WIDTH_PX),
                    getWorkspaceRightPaneMaxWidth(workspaceContainerWidth)
                );
                return {
                    ...pane,
                    collapsed: false,
                    sizePx: restoredSize,
                    previousSizePx: restoredSize
                };
            });
        },
        [updateResourcePane, workspaceContainerWidth]
    );

    const handleWorkspacePanelWidthChange = React.useCallback(
        (side: 'left' | 'right', widthPx: number, options?: { persist?: boolean }) => {
            updateResourcePane(
                side,
                (pane) => ({
                    ...pane,
                    collapsed: false,
                    sizePx: widthPx,
                    sizeRatio: workspaceContainerWidth > 0 ? widthPx / workspaceContainerWidth : pane.sizeRatio,
                    previousSizePx: widthPx
                }),
                { persist: options?.persist !== false }
            );
        },
        [updateResourcePane, workspaceContainerWidth]
    );

    const handleWorkspacePanelResizeEnd = React.useCallback(
        (side: 'left' | 'right', widthPx: number) => {
            handleWorkspacePanelWidthChange(side, widthPx);
        },
        [handleWorkspacePanelWidthChange]
    );

    const handleWorkspacePanelReset = React.useCallback(
        (side: 'left' | 'right') => {
            handleWorkspacePanelWidthChange(side, getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth));
        },
        [handleWorkspacePanelWidthChange, workspaceContainerWidth]
    );

    const restoreVideoHistoryToWorkbench = React.useCallback(
        async (item: VideoHistoryMetadata) => {
            setError(null);
            setDisplayedBatch(null);
            setDisplayedVisionTextHistoryItem(null);
            setDisplayedVideoHistoryItem(item);
            setSelectedTaskId(null);
            setWorkbenchPrompt(item.prompt);
            setTaskMode(item.type);
            setProviderInstanceId(item.providerEndpointId);
            setVideoCatalogEntryId(item.catalogEntryId ?? '');

            const restoredFiles: File[] = [];
            let missingCount = 0;
            for (const sourceAsset of item.sourceAssets) {
                const source =
                    sourceAsset.source === 'generated-image'
                        ? 'history-image'
                        : sourceAsset.source === 'remote-url'
                          ? 'remote-url'
                          : sourceAsset.source === 'restored'
                            ? 'restored'
                            : sourceAsset.source === 'clipboard'
                              ? 'clipboard'
                              : 'uploaded';
                const storageModeUsed =
                    sourceAsset.storageModeUsed === 'fs' || sourceAsset.storageModeUsed === 'indexeddb'
                        ? sourceAsset.storageModeUsed
                        : 'indexeddb';
                const file = await loadHistoryAssetAsFile(
                    {
                        filename: sourceAsset.filename,
                        storageModeUsed,
                        mimeType: sourceAsset.mimeType,
                        size: sourceAsset.size,
                        source
                    },
                    {
                        desktopStoragePath: appConfig.imageStoragePath || undefined,
                        passwordHash: clientPasswordHash
                    }
                );
                if (file) {
                    restoredFiles.push(file);
                } else {
                    missingCount += 1;
                }
            }

            setEditImageFiles(restoredFiles);
            setEditSourceImagePreviewUrls(restoredFiles.map((file) => URL.createObjectURL(file)));
            if (missingCount > 0) {
                addNotice(t('video.notice.historyRestoredWithMissingSources', { count: missingCount }), 'warning');
            }
            scrollToEditForm();
        },
        [addNotice, appConfig.imageStoragePath, clientPasswordHash, scrollToEditForm, setWorkbenchPrompt, t]
    );

    const handleRegenerateVideoHistory = React.useCallback(
        async (item: VideoHistoryMetadata) => {
            await restoreVideoHistoryToWorkbench(item);
            addNotice(t('video.notice.historyRestored'), 'info');
        },
        [addNotice, restoreVideoHistoryToWorkbench, t]
    );

    const handleCopyVideoPrompt = React.useCallback(
        async (prompt: string) => {
            const copied = await copyTextToClipboard(prompt);
            addNotice(
                copied ? t('video.notice.promptCopied') : t('video.notice.promptCopyFailed'),
                copied ? 'success' : 'error'
            );
        },
        [addNotice, t]
    );

    const handleCopyVideoTaskId = React.useCallback(
        async (taskId: string) => {
            const copied = await copyTextToClipboard(taskId);
            addNotice(
                copied ? t('video.notice.taskIdCopied') : t('video.notice.taskIdCopyFailed'),
                copied ? 'success' : 'error'
            );
        },
        [addNotice, t]
    );

    const removeVideoHistoryEntries = React.useCallback(
        async (ids: readonly string[]) => {
            const idSet = new Set(ids);
            if (idSet.size === 0) return;
            const itemsToDelete = videoHistory.filter((item) => idSet.has(item.id));
            if (itemsToDelete.length === 0) return;

            const nextHistory = videoHistory.filter((item) => !idSet.has(item.id));
            const sourceReferenceCounts = getHistoryAssetReferenceCounts(history, visionTextHistory);
            nextHistory.forEach((entry) => {
                entry.sourceAssets.forEach((asset) => {
                    sourceReferenceCounts.set(asset.filename, (sourceReferenceCounts.get(asset.filename) ?? 0) + 1);
                });
            });

            const refsToMaybeDelete = itemsToDelete.flatMap((item) =>
                item.sourceAssets
                    .filter((asset) => asset.storageModeUsed !== 'url')
                    .map((asset) => ({
                        filename: asset.filename,
                        storageModeUsed: asset.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                        mimeType: asset.mimeType,
                        size: asset.size,
                        source: 'history-image' as const
                    }))
            );
            const deletedFilenames = await deleteUnreferencedHistoryAssets(refsToMaybeDelete, sourceReferenceCounts, {
                desktopStoragePath: appConfig.imageStoragePath || undefined,
                passwordHash: clientPasswordHash
            });
            for (const filename of deletedFilenames) {
                blobUrlStore.delete(filename);
            }

            const resultFilenamesToMaybeDelete = itemsToDelete.flatMap((item) =>
                item.resultAssets.filter((asset) => asset.storageModeUsed !== 'url').map((asset) => asset.filename)
            );
            const deletedVideoFilenames = await deleteUnreferencedVideoAssets(
                resultFilenamesToMaybeDelete,
                getVideoAssetReferenceCounts(nextHistory)
            );
            for (const filename of deletedVideoFilenames) {
                videoBlobUrlStore.delete(filename);
            }

            setVideoHistory(nextHistory);
            if (displayedVideoHistoryItem && idSet.has(displayedVideoHistoryItem.id)) {
                setDisplayedVideoHistoryItem(null);
            }
            addNotice(t('video.notice.deletedHistory', { count: itemsToDelete.length }), 'success');
        },
        [
            addNotice,
            appConfig.imageStoragePath,
            clientPasswordHash,
            displayedVideoHistoryItem,
            history,
            t,
            videoHistory,
            visionTextHistory
        ]
    );

    const handleDeleteVideoHistoryRequest = React.useCallback(
        (item: VideoHistoryMetadata) => {
            void removeVideoHistoryEntries([item.id]);
        },
        [removeVideoHistoryEntries]
    );

    const handleDeleteSelectedVideoHistory = React.useCallback(
        (ids: string[]) => {
            if (ids.length === 0) return false;
            void removeVideoHistoryEntries(ids);
            return true;
        },
        [removeVideoHistoryEntries]
    );

    const handleMoveSelectedVideoHistoryToWorkspace = React.useCallback(
        async (workspaceId: string, ids: string[]) => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) {
                addNotice(t('history.batchMove.notice.missingWorkspace'), 'error');
                return false;
            }
            const targetName = getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            const result = moveHistoryEntriesToWorkspace(
                videoHistory,
                ids,
                { workspaceId, workspaceNameSnapshot: targetName },
                (entry) => entry.id
            );
            if (result.moved.length === 0) {
                addNotice(
                    result.unchanged.length > 0
                        ? t('history.batchMove.notice.alreadyInTarget')
                        : t('history.batchMove.notice.emptySelection'),
                    'warning'
                );
                return false;
            }
            setVideoHistory(result.entries);
            if (displayedVideoHistoryItem && ids.includes(displayedVideoHistoryItem.id)) {
                setDisplayedVideoHistoryItem(
                    result.entries.find((entry) => entry.id === displayedVideoHistoryItem.id) ?? null
                );
            }
            addNotice(
                t('history.batchMove.notice.success', { count: result.moved.length, name: targetName }),
                'success'
            );
            return true;
        },
        [addNotice, creativeWorkspaces.workspaces, defaultWorkspaceName, displayedVideoHistoryItem, t, videoHistory]
    );

    const handleClearVideoHistory = React.useCallback(() => {
        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        const scopedItems = videoHistory.filter((item) => getScopedWorkspaceId(item) === targetWorkspaceId);
        if (scopedItems.length === 0) return;
        const nextVideoHistory = videoHistory.filter((item) => getScopedWorkspaceId(item) !== targetWorkspaceId);
        const sourceRefsToMaybeDelete = scopedItems.flatMap((item) =>
            item.sourceAssets
                .filter((asset) => asset.storageModeUsed !== 'url')
                .map((asset) => ({
                    filename: asset.filename,
                    storageModeUsed: asset.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                    mimeType: asset.mimeType,
                    size: asset.size,
                    source: 'uploaded' as const
                }))
        );
        const resultFilenamesToMaybeDelete = scopedItems.flatMap((item) =>
            item.resultAssets.filter((asset) => asset.storageModeUsed !== 'url').map((asset) => asset.filename)
        );
        const referenceCounts = getHistoryAssetReferenceCounts(history, visionTextHistory);
        void deleteUnreferencedHistoryAssets(sourceRefsToMaybeDelete, referenceCounts, {
            desktopStoragePath: appConfig.imageStoragePath || undefined,
            passwordHash: clientPasswordHash
        }).then((deletedFilenames) => {
            for (const filename of deletedFilenames) {
                blobUrlStore.delete(filename);
            }
        });
        void deleteUnreferencedVideoAssets(
            resultFilenamesToMaybeDelete,
            getVideoAssetReferenceCounts(nextVideoHistory)
        ).then((deletedFilenames) => {
            for (const filename of deletedFilenames) {
                videoBlobUrlStore.delete(filename);
            }
        });
        setVideoHistory(nextVideoHistory);
        if (displayedVideoHistoryItem && getScopedWorkspaceId(displayedVideoHistoryItem) === targetWorkspaceId) {
            setDisplayedVideoHistoryItem(null);
        }
        addNotice(t('video.notice.clearedHistory'), 'success');
    }, [
        addNotice,
        appConfig.imageStoragePath,
        clientPasswordHash,
        creativeWorkspaces.activeWorkspaceId,
        displayedVideoHistoryItem,
        history,
        historyWorkspaceScope,
        t,
        videoHistory,
        visionTextHistory
    ]);

    const removeVisionTextHistoryEntries = React.useCallback(
        async (ids: readonly string[]) => {
            const idSet = new Set(ids);
            if (idSet.size === 0) return;

            const itemsToDelete = visionTextHistory.filter((item) => idSet.has(item.id));
            if (itemsToDelete.length === 0) return;

            const nextHistory = visionTextHistory.filter((item) => !idSet.has(item.id));
            const refsToMaybeDelete = itemsToDelete.flatMap((item) => item.sourceImages);
            const referenceCounts = getHistoryAssetReferenceCounts(history, nextHistory);
            const deletedFilenames = await deleteUnreferencedHistoryAssets(refsToMaybeDelete, referenceCounts, {
                desktopStoragePath: appConfig.imageStoragePath || undefined,
                passwordHash: clientPasswordHash
            });
            for (const filename of deletedFilenames) {
                blobUrlStore.delete(filename);
            }

            setVisionTextHistory(nextHistory);
            if (displayedVisionTextHistoryItem && idSet.has(displayedVisionTextHistoryItem.id)) {
                setDisplayedVisionTextHistoryItem(null);
            }
            addNotice(`已删除 ${itemsToDelete.length} 条图生文历史。`, 'success');
        },
        [
            addNotice,
            appConfig.imageStoragePath,
            clientPasswordHash,
            displayedVisionTextHistoryItem,
            history,
            visionTextHistory
        ]
    );

    const handleDeleteVisionTextHistoryRequest = React.useCallback(
        (item: VisionTextHistoryMetadata) => {
            if (skipDeleteConfirmation) {
                void removeVisionTextHistoryEntries([item.id]);
                return;
            }
            setDialogCheckboxStateSkipConfirm(skipDeleteConfirmation);
            setVisionTextItemToDeleteConfirm(item);
        },
        [removeVisionTextHistoryEntries, skipDeleteConfirmation]
    );

    const handleDeleteSelectedVisionTextHistory = React.useCallback(
        (ids: string[]) => {
            if (ids.length === 0) return false;
            if (skipDeleteConfirmation) {
                void removeVisionTextHistoryEntries(ids);
                return true;
            }
            setPendingVisionTextBatchDeleteIds(ids);
            return false;
        },
        [removeVisionTextHistoryEntries, skipDeleteConfirmation]
    );

    const handleMoveSelectedVisionTextHistoryToWorkspace = React.useCallback(
        async (workspaceId: string, ids: string[]) => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) {
                addNotice(t('history.batchMove.notice.missingWorkspace'), 'error');
                return false;
            }
            const targetName = getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            const result = moveHistoryEntriesToWorkspace(
                visionTextHistory,
                ids,
                { workspaceId, workspaceNameSnapshot: targetName },
                (entry) => entry.id
            );
            if (result.moved.length === 0) {
                addNotice(
                    result.unchanged.length > 0
                        ? t('history.batchMove.notice.alreadyInTarget')
                        : t('history.batchMove.notice.emptySelection'),
                    'warning'
                );
                return false;
            }
            setVisionTextHistory(result.entries);
            if (displayedVisionTextHistoryItem && ids.includes(displayedVisionTextHistoryItem.id)) {
                setDisplayedVisionTextHistoryItem(
                    result.entries.find((entry) => entry.id === displayedVisionTextHistoryItem.id) ?? null
                );
            }
            addNotice(
                t('history.batchMove.notice.success', { count: result.moved.length, name: targetName }),
                'success'
            );
            return true;
        },
        [
            addNotice,
            creativeWorkspaces.workspaces,
            defaultWorkspaceName,
            displayedVisionTextHistoryItem,
            t,
            visionTextHistory
        ]
    );

    const handleConfirmVisionTextDeletion = React.useCallback(() => {
        if (!visionTextItemToDeleteConfirm) return;
        const item = visionTextItemToDeleteConfirm;
        setVisionTextItemToDeleteConfirm(null);
        setSkipDeleteConfirmation(dialogCheckboxStateSkipConfirm);
        void removeVisionTextHistoryEntries([item.id]);
    }, [dialogCheckboxStateSkipConfirm, removeVisionTextHistoryEntries, visionTextItemToDeleteConfirm]);

    const handleCancelVisionTextDeletion = React.useCallback(() => {
        setVisionTextItemToDeleteConfirm(null);
    }, []);

    const confirmVisionTextBatchDelete = React.useCallback(() => {
        const ids = pendingVisionTextBatchDeleteIds;
        if (ids.length === 0) return;
        setPendingVisionTextBatchDeleteIds([]);
        void removeVisionTextHistoryEntries(ids);
    }, [pendingVisionTextBatchDeleteIds, removeVisionTextHistoryEntries]);

    const handleClearVisionTextHistory = React.useCallback(() => {
        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        if (!visionTextHistory.some((item) => getScopedWorkspaceId(item) === targetWorkspaceId)) return;
        setIsClearVisionTextHistoryDialogOpen(true);
    }, [creativeWorkspaces.activeWorkspaceId, historyWorkspaceScope, visionTextHistory]);

    const handleConfirmClearVisionTextHistory = React.useCallback(() => {
        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        const scopedItems = visionTextHistory.filter((item) => getScopedWorkspaceId(item) === targetWorkspaceId);
        if (scopedItems.length === 0) return;
        setIsClearVisionTextHistoryDialogOpen(false);
        const nextVisionTextHistory = visionTextHistory.filter(
            (item) => getScopedWorkspaceId(item) !== targetWorkspaceId
        );
        const refsToMaybeDelete = scopedItems.flatMap((item) => item.sourceImages);
        const referenceCounts = getHistoryAssetReferenceCounts(history, nextVisionTextHistory);
        void deleteUnreferencedHistoryAssets(refsToMaybeDelete, referenceCounts, {
            desktopStoragePath: appConfig.imageStoragePath || undefined,
            passwordHash: clientPasswordHash
        }).then((deletedFilenames) => {
            for (const filename of deletedFilenames) {
                blobUrlStore.delete(filename);
            }
        });

        setVisionTextHistory(nextVisionTextHistory);
        if (
            displayedVisionTextHistoryItem &&
            getScopedWorkspaceId(displayedVisionTextHistoryItem) === targetWorkspaceId
        ) {
            setDisplayedVisionTextHistoryItem(null);
        }
        addNotice(t('creativeWorkspaces.notice.clearedVisionTextHistory'), 'success');
    }, [
        addNotice,
        appConfig.imageStoragePath,
        clientPasswordHash,
        creativeWorkspaces.activeWorkspaceId,
        displayedVisionTextHistoryItem,
        history,
        historyWorkspaceScope,
        t,
        visionTextHistory
    ]);

    const handleOpenClearHistoryDialog = React.useCallback(() => {
        setClearHistoryRemoteWithLocal(false);
        setIsClearHistoryDialogOpen(true);
    }, []);

    const handleDeleteExampleHistoryItem = React.useCallback((item: ExampleHistoryMetadata) => {
        setHiddenExampleHistoryIds((prev) => {
            const next = new Set(prev);
            next.add(item.timestamp);
            saveHiddenExampleHistoryIds(Array.from(next));
            return next;
        });
    }, []);

    const handleConfirmClearHistory = React.useCallback(async () => {
        setIsClearHistoryDialogOpen(false);
        setError(null);

        const targetWorkspaceId =
            historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID
                ? creativeWorkspaces.activeWorkspaceId
                : historyWorkspaceScope;
        const scopedHistory = history.filter((entry) => getScopedWorkspaceId(entry) === targetWorkspaceId);
        if (scopedHistory.length === 0) return;
        const snapshot = history;
        const snapshotRemoteFlag = clearHistoryRemoteWithLocal;

        try {
            const remainingHistory = history.filter((entry) => getScopedWorkspaceId(entry) !== targetWorkspaceId);
            const filenamesToDelete = Array.from(
                new Set(scopedHistory.flatMap((entry) => entry.images.map((image) => image.filename)))
            ).filter((filename) => !getHistoryAssetReferenceCounts(remainingHistory, visionTextHistory).has(filename));
            const latestSyncConfig = loadSyncConfig();
            const shouldDeleteRemote = Boolean(
                snapshotRemoteFlag &&
                isS3SyncConfigConfigured(latestSyncConfig?.s3) &&
                latestSyncConfig?.s3.allowRemoteDeletion
            );

            skipNextHistorySaveRef.current = true;
            setHistory(remainingHistory);
            setClearHistoryRemoteWithLocal(false);

            let finalized = false;
            const finalizePurge = async () => {
                if (finalized) return;
                finalized = true;
                try {
                    if (effectiveStorageModeClient === 'indexeddb') {
                        await db.images.where('filename').anyOf(filenamesToDelete).delete();
                        filenamesToDelete.forEach((filename) => {
                            blobUrlStore.delete(filename);
                        });
                    }
                    const localStorageSaved = saveImageHistory(remainingHistory);
                    if (!localStorageSaved) {
                        throw new Error('无法保存清空后的生成历史记录。');
                    }
                    if (shouldDeleteRemote && filenamesToDelete.length > 0) {
                        void deleteRemoteHistoryImagesRef.current(filenamesToDelete, remainingHistory);
                    }
                } catch (e) {
                    console.error('Failed during deferred history purge:', e);
                    setError(`Failed to clear history: ${e instanceof Error ? e.message : String(e)}`);
                }
            };

            let undone = false;
            const timer = window.setTimeout(() => {
                if (undone) return;
                void finalizePurge();
            }, 5000);

            addNotice('历史已清空，5 秒内可撤销恢复。', {
                tone: 'success',
                durationMs: 5000,
                action: {
                    label: '撤销',
                    onClick: () => {
                        if (finalized) return;
                        undone = true;
                        window.clearTimeout(timer);
                        skipNextHistorySaveRef.current = true;
                        setHistory(snapshot);
                        setClearHistoryRemoteWithLocal(snapshotRemoteFlag);
                    }
                }
            });
        } catch (e) {
            console.error('Failed during history clearing:', e);
            setError(`Failed to clear history: ${e instanceof Error ? e.message : String(e)}`);
        }
    }, [
        addNotice,
        clearHistoryRemoteWithLocal,
        creativeWorkspaces.activeWorkspaceId,
        history,
        historyWorkspaceScope,
        visionTextHistory
    ]);

    const handleSendToEdit = React.useCallback(
        async (filename: string) => {
            setError(null);

            const alreadyExists = editImageFiles.some((file) => file.name === filename);
            if (alreadyExists) {
                return;
            }

            try {
                let blob: Blob | undefined;
                let mimeType: string = 'image/png';

                const cachedUrl = blobUrlStore.getCached(filename);
                const historyImage = history
                    .flatMap((entry) => entry.images)
                    .find((image) => image.filename === filename);
                const record = await db.images.get(filename);

                if (record?.blob) {
                    blob = record.blob;
                    mimeType = blob.type || mimeType;
                } else if (cachedUrl) {
                    const proxyUrl = getFetchableImageUrl(cachedUrl, clientPasswordHash);
                    if (isTauriDesktop()) {
                        try {
                            const extUrl = new URL(cachedUrl, window.location.href);
                            if (
                                (extUrl.protocol === 'http:' || extUrl.protocol === 'https:') &&
                                extUrl.origin !== window.location.origin
                            ) {
                                const image = await invokeDesktopCommand<DesktopRemoteImageResponse>(
                                    'proxy_remote_image_with_type',
                                    {
                                        url: cachedUrl,
                                        proxyConfig: desktopProxyConfig
                                    }
                                );
                                blob = new Blob([new Uint8Array(image.bytes)], { type: image.contentType });
                                mimeType = blob.type || mimeType;
                            } else if (proxyUrl) {
                                const response = await fetch(proxyUrl);
                                if (!response.ok)
                                    throw new Error(
                                        await getApiResponseErrorMessage(response, 'Failed to fetch image.')
                                    );
                                blob = await response.blob();
                                mimeType = blob.type || mimeType;
                            }
                        } catch (proxyError) {
                            console.warn('Desktop remote cached image proxy failed while sending to edit:', proxyError);
                        }
                    } else if (proxyUrl) {
                        const response = await fetch(proxyUrl);
                        if (!response.ok) {
                            throw new Error(await getApiResponseErrorMessage(response, 'Failed to fetch image.'));
                        }
                        blob = await response.blob();
                        mimeType = blob.type || mimeType;
                    }
                } else if (historyImage?.path) {
                    if (isTauriDesktop() && !isBrowserAddressableImagePath(historyImage.path)) {
                        try {
                            const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                                filename,
                                customStoragePath: appConfig.imageStoragePath || undefined
                            });
                            blob = new Blob([new Uint8Array(bytes)], {
                                type: getImageMimeTypeFromFilename(filename)
                            });
                            mimeType = blob.type || mimeType;
                        } catch (localError) {
                            console.warn('Desktop local history image read failed while sending to edit:', localError);
                            const response = await fetch(convertFileSrc(historyImage.path));
                            if (!response.ok) {
                                throw new Error(
                                    await getApiResponseErrorMessage(response, 'Failed to fetch local desktop image.')
                                );
                            }
                            blob = await response.blob();
                            mimeType = response.headers.get('Content-Type') || blob.type || mimeType;
                        }
                    } else {
                        const proxyUrl = getFetchableImageUrl(historyImage.path, clientPasswordHash);
                        if (isTauriDesktop()) {
                            try {
                                const extUrl = new URL(historyImage.path, window.location.href);
                                if (
                                    (extUrl.protocol === 'http:' || extUrl.protocol === 'https:') &&
                                    extUrl.origin !== window.location.origin
                                ) {
                                    const image = await invokeDesktopCommand<DesktopRemoteImageResponse>(
                                        'proxy_remote_image_with_type',
                                        {
                                            url: historyImage.path,
                                            proxyConfig: desktopProxyConfig
                                        }
                                    );
                                    blob = new Blob([new Uint8Array(image.bytes)], { type: image.contentType });
                                    mimeType = blob.type || mimeType;
                                } else if (proxyUrl) {
                                    const response = await fetch(proxyUrl);
                                    if (!response.ok)
                                        throw new Error(
                                            await getApiResponseErrorMessage(response, 'Failed to fetch image.')
                                        );
                                    blob = await response.blob();
                                    mimeType = response.headers.get('Content-Type') || blob.type || mimeType;
                                }
                            } catch (proxyError) {
                                console.warn(
                                    'Desktop remote history image proxy failed while sending to edit:',
                                    proxyError
                                );
                            }
                        } else if (proxyUrl) {
                            const response = await fetch(proxyUrl);
                            if (!response.ok) {
                                throw new Error(await getApiResponseErrorMessage(response, 'Failed to fetch image.'));
                            }
                            blob = await response.blob();
                            mimeType = response.headers.get('Content-Type') || blob.type || mimeType;
                        }
                    }
                } else if (effectiveStorageModeClient === 'fs') {
                    if (isTauriDesktop()) {
                        const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                            filename,
                            customStoragePath: appConfig.imageStoragePath || undefined
                        });
                        blob = new Blob([new Uint8Array(bytes)]);
                        mimeType = blob.type || mimeType;
                    } else {
                        const response = await fetch(`/api/image/${filename}`);
                        if (!response.ok) {
                            throw new Error(await getApiResponseErrorMessage(response, 'Failed to fetch image.'));
                        }
                        blob = await response.blob();
                        mimeType = response.headers.get('Content-Type') || mimeType;
                    }
                } else {
                    throw new Error(`Image ${filename} not found.`);
                }

                if (!blob) {
                    throw new Error(`Could not retrieve image data for ${filename}.`);
                }

                const newFile = new File([blob], filename, { type: mimeType });
                const newPreviewUrl = URL.createObjectURL(blob);

                setEditImageFiles([newFile]);
                setEditSourceImagePreviewUrls([newPreviewUrl]);
                setTaskMode('image-edit');
                addNotice('已发送到编辑区', 'success');
            } catch (err: unknown) {
                console.error('Error sending image to edit:', err);
                const errorMessage = err instanceof Error ? err.message : '无法发送图片到编辑模式。';
                setError(errorMessage);
            }
        },
        [addNotice, appConfig.imageStoragePath, clientPasswordHash, desktopProxyConfig, editImageFiles, history]
    );

    const executeDeleteItem = React.useCallback(
        async (item: HistoryMetadata, options?: { deleteRemote?: boolean }) => {
            if (!item) return;
            setError(null);

            const { images: imagesInEntry, storageModeUsed, timestamp } = item;
            const filenamesToDelete = imagesInEntry
                .map((img) => img.filename)
                .filter((filename) => !getHistoryAssetReferenceCounts([], visionTextHistory).has(filename));
            const nextHistory = history.filter((h) => h.timestamp !== timestamp);

            try {
                if (filenamesToDelete.length > 0 && storageModeUsed === 'indexeddb') {
                    await db.images.where('filename').anyOf(filenamesToDelete).delete();
                    filenamesToDelete.forEach((fn) => {
                        blobUrlStore.delete(fn);
                    });
                } else if (filenamesToDelete.length > 0 && storageModeUsed === 'fs') {
                    if (isTauriDesktop()) {
                        const results = await invokeDesktopCommand<
                            Array<{ filename: string; success: boolean; error?: string }>
                        >('delete_local_images', {
                            filenames: filenamesToDelete,
                            customStoragePath: appConfig.imageStoragePath || undefined
                        });
                        const failed = results.filter((r) => !r.success);
                        if (failed.length > 0 && failed.length === results.length) {
                            throw new Error(
                                failed
                                    .map((r) => r.error)
                                    .filter(Boolean)
                                    .join('; ')
                            );
                        }
                        if (failed.length > 0) {
                            addNotice(`历史条目已移除，但 ${failed.length} 个本地文件删除失败。`, 'warning');
                            setError(
                                failed
                                    .slice(0, 3)
                                    .map((r) => `${r.filename}: ${r.error || '删除失败'}`)
                                    .join('\n')
                            );
                        }
                    } else {
                        const apiPayload: { filenames: string[]; passwordHash?: string } = {
                            filenames: filenamesToDelete
                        };
                        if (isPasswordRequiredByBackend && clientPasswordHash) {
                            apiPayload.passwordHash = clientPasswordHash;
                        }

                        const response = await fetch('/api/image-delete', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(apiPayload)
                        });

                        const result = await response.json();
                        if (!response.ok) {
                            throw new Error(result.error || `API deletion failed with status ${response.status}`);
                        }
                    }
                }

                setHistory(nextHistory);
                if (options?.deleteRemote) {
                    void deleteRemoteHistoryImagesRef.current(filenamesToDelete, nextHistory);
                }
            } catch (e: unknown) {
                console.error('Error during item deletion:', e);
                const message = e instanceof Error ? e.message : 'An unexpected error occurred during deletion.';
                setError(message);
                addNotice(message, 'error');
            } finally {
                setItemToDeleteConfirm(null);
                setDeleteRemoteWithLocal(false);
            }
        },
        [
            addNotice,
            appConfig.imageStoragePath,
            isPasswordRequiredByBackend,
            clientPasswordHash,
            history,
            visionTextHistory
        ]
    );

    const handleRequestDeleteItem = React.useCallback(
        (item: HistoryMetadata) => {
            const latestConfig = loadSyncConfig();
            const shouldOfferRemoteDelete =
                isS3SyncConfigConfigured(latestConfig?.s3) && Boolean(latestConfig?.s3.allowRemoteDeletion);
            if (!skipDeleteConfirmation || shouldOfferRemoteDelete) {
                setDialogCheckboxStateSkipConfirm(skipDeleteConfirmation);
                setDeleteRemoteWithLocal(false);
                setItemToDeleteConfirm(item);
            } else {
                executeDeleteItem(item, { deleteRemote: false });
            }
        },
        [skipDeleteConfirmation, executeDeleteItem]
    );

    const handleConfirmDeletion = React.useCallback(() => {
        if (itemToDeleteConfirm) {
            executeDeleteItem(itemToDeleteConfirm, { deleteRemote: deleteRemoteWithLocal });
            setSkipDeleteConfirmation(dialogCheckboxStateSkipConfirm);
        }
    }, [itemToDeleteConfirm, executeDeleteItem, deleteRemoteWithLocal, dialogCheckboxStateSkipConfirm]);

    const handleCancelDeletion = React.useCallback(() => {
        setItemToDeleteConfirm(null);
        setDeleteRemoteWithLocal(false);
    }, []);

    const [selectedIds, setSelectedIds] = React.useState<Set<number>>(new Set());
    const [selectionMode, setSelectionMode] = React.useState(false);

    const handleToggleSelectionMode = React.useCallback(() => {
        setSelectionMode((prev) => !prev);
        setSelectedIds(new Set());
    }, []);

    const handleSelectItem = React.useCallback((id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    }, []);

    const handleSelectAll = React.useCallback((ids: number[]) => {
        setSelectedIds(new Set(ids));
    }, []);

    const handleReplaceSelectedItems = React.useCallback((ids: number[]) => {
        setSelectedIds(new Set(ids));
    }, []);

    const handleCancelSelection = React.useCallback(() => {
        setSelectedIds(new Set());
        setSelectionMode(false);
    }, []);

    const resolveHistoryImageBlob = React.useCallback(
        async (image: HistoryImage, storageMode: ImageStorageMode) => {
            const { filename } = image;

            if (image.path) {
                if (isTauriDesktop() && !isBrowserAddressableImagePath(image.path)) {
                    try {
                        const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                            filename,
                            customStoragePath: appConfig.imageStoragePath || undefined
                        });
                        return new Blob([new Uint8Array(bytes)], {
                            type: getImageMimeTypeFromFilename(filename)
                        });
                    } catch (localError) {
                        console.warn(
                            'Desktop local history image read failed, falling back to asset fetch:',
                            localError
                        );
                        const response = await fetch(convertFileSrc(image.path));
                        if (!response.ok) {
                            throw new Error(
                                await getApiResponseErrorMessage(response, `图片下载失败：${image.filename}`)
                            );
                        }
                        return response.blob();
                    }
                }

                if (isTauriDesktop()) {
                    try {
                        const extUrl = new URL(image.path, window.location.href);
                        if (
                            (extUrl.protocol === 'http:' || extUrl.protocol === 'https:') &&
                            extUrl.origin !== window.location.origin
                        ) {
                            const proxiedImage = await invokeDesktopCommand<DesktopRemoteImageResponse>(
                                'proxy_remote_image_with_type',
                                {
                                    url: image.path,
                                    proxyConfig: desktopProxyConfig
                                }
                            );
                            return new Blob([new Uint8Array(proxiedImage.bytes)], { type: proxiedImage.contentType });
                        }
                    } catch (proxyError) {
                        console.warn('Desktop remote image proxy failed, falling back to fetch:', proxyError);
                    }
                }
                const proxyUrl = getFetchableImageUrl(image.path, clientPasswordHash);
                if (proxyUrl) {
                    const response = await fetch(proxyUrl);
                    if (!response.ok) {
                        throw new Error(await getApiResponseErrorMessage(response, `图片下载失败：${image.filename}`));
                    }
                    return response.blob();
                }
            }

            if (storageMode === 'indexeddb') {
                const cachedUrl = blobUrlStore.getCached(filename);
                if (cachedUrl) {
                    const response = await fetch(cachedUrl);
                    if (!response.ok) {
                        throw new Error(await getApiResponseErrorMessage(response, `无法读取图片缓存：${filename}`));
                    }

                    return response.blob();
                }

                const record = await db.images.get(filename);
                if (record?.blob) {
                    return record.blob;
                }

                throw new Error(`图片不存在：${filename}`);
            }

            if (isTauriDesktop()) {
                try {
                    const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                        filename,
                        customStoragePath: appConfig.imageStoragePath || undefined
                    });
                    return new Blob([new Uint8Array(bytes)], {
                        type: getImageMimeTypeFromFilename(filename)
                    });
                } catch (localError) {
                    console.warn(
                        'Desktop local history image read failed, falling back to API image route:',
                        localError
                    );
                }
            }

            const response = await fetch(`/api/image/${filename}`);
            if (!response.ok) {
                throw new Error(await getApiResponseErrorMessage(response, `图片下载失败：${filename}`));
            }
            return response.blob();
        },

        [appConfig.imageStoragePath, clientPasswordHash, desktopProxyConfig]
    );

    const triggerBrowserDownload = React.useCallback((blob: Blob, downloadName: string) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');

        anchor.href = url;
        anchor.download = downloadName;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
    }, []);

    const saveImageToDesktopDownloads = React.useCallback(
        async (imageBytes: number[], downloadName: string): Promise<{ path: string; filename: string } | null> => {
            if (!isTauriDesktop()) return null;
            return invokeDesktopCommand<{ path: string; filename: string }>('save_image_to_downloads', {
                filename: downloadName,
                bytes: imageBytes
            });
        },
        []
    );

    const handleDownloadSingle = React.useCallback(
        async (item: HistoryMetadata) => {
            const storageMode = item.storageModeUsed || 'fs';
            const ext = item.output_format || 'png';
            const timestamp = item.timestamp;

            setError(null);
            const totalImages = item.images.length;
            if (totalImages > 0) {
                addNotice(`开始下载 ${totalImages} 张图片...`, 'info');
            }

            try {
                let downloadedCount = 0;
                for (let i = 0; i < item.images.length; i++) {
                    const image = item.images[i];
                    const blob = await resolveHistoryImageBlob(image, storageMode);
                    const downloadName = `history-${timestamp}-${i + 1}.${ext}`;

                    if (isTauriDesktop()) {
                        const saveResult = await saveImageToDesktopDownloads(
                            Array.from(new Uint8Array(await blob.arrayBuffer())),
                            downloadName
                        );
                        if (saveResult) {
                            console.log(`Saved to downloads: ${saveResult.path}`);
                        } else {
                            triggerBrowserDownload(blob, downloadName);
                        }
                    } else {
                        triggerBrowserDownload(blob, downloadName);
                    }
                    downloadedCount += 1;
                    await new Promise((resolve) => setTimeout(resolve, 200));
                }
                addNotice(
                    isTauriDesktop()
                        ? `已保存 ${downloadedCount} 张图片到系统下载目录。`
                        : `已触发 ${downloadedCount} 张图片下载。`,
                    'success'
                );
            } catch (e: unknown) {
                console.error('Error downloading history item:', e);
                const message = e instanceof Error ? e.message : '下载图片时发生未知错误。';
                setError(message);
                addNotice(message, 'error');
            }
        },
        [addNotice, resolveHistoryImageBlob, triggerBrowserDownload, saveImageToDesktopDownloads]
    );

    const handleDownloadAllSelected = React.useCallback(async () => {
        const selectedItems = history.filter((h) => selectedIds.has(h.timestamp));
        const totalImages = selectedItems.reduce((total, item) => total + item.images.length, 0);

        setError(null);

        if (totalImages === 0) {
            addNotice('没有可下载的选中图片。', 'warning');
            return;
        }

        addNotice(`开始批量下载 ${totalImages} 张图片...`, 'info');

        let processedCount = 0;
        let downloadedCount = 0;
        const failures: string[] = [];

        for (const item of selectedItems) {
            const storageMode = item.storageModeUsed || 'fs';
            const ext = item.output_format || 'png';
            const timestamp = item.timestamp;

            for (let i = 0; i < item.images.length; i++) {
                const downloadName = `history-${timestamp}-${i + 1}.${ext}`;
                try {
                    const image = item.images[i];
                    const blob = await resolveHistoryImageBlob(image, storageMode);

                    if (isTauriDesktop()) {
                        const saveResult = await saveImageToDesktopDownloads(
                            Array.from(new Uint8Array(await blob.arrayBuffer())),
                            downloadName
                        );
                        if (saveResult) {
                            console.log(`Saved to downloads: ${saveResult.path}`);
                        } else {
                            triggerBrowserDownload(blob, downloadName);
                        }
                    } else {
                        triggerBrowserDownload(blob, downloadName);
                    }
                    downloadedCount += 1;
                } catch (e: unknown) {
                    console.error(`Error downloading ${downloadName}:`, e);
                    const message = e instanceof Error ? e.message : '未知错误';
                    failures.push(`${downloadName}: ${message}`);
                } finally {
                    processedCount += 1;
                    if (processedCount === 1 || processedCount === totalImages || processedCount % 5 === 0) {
                        addNotice(`批量下载进度 ${processedCount}/${totalImages}`, 'info');
                    }
                    await new Promise((resolve) => setTimeout(resolve, 300));
                }
            }
        }

        if (failures.length > 0) {
            const message = `批量下载完成 ${downloadedCount}/${totalImages} 张，${failures.length} 张失败。`;
            setError(`${message}\n${failures.slice(0, 3).join('\n')}`);
            addNotice(message, downloadedCount > 0 ? 'warning' : 'error');
            return;
        }

        addNotice(
            isTauriDesktop()
                ? `已保存 ${downloadedCount} 张图片到系统下载目录。`
                : `已触发 ${downloadedCount} 张图片下载。`,
            'success'
        );
    }, [addNotice, history, selectedIds, resolveHistoryImageBlob, triggerBrowserDownload, saveImageToDesktopDownloads]);

    const executeBatchDelete = React.useCallback(
        async (options?: { deleteRemote?: boolean }) => {
            setError(null);
            const itemsToDelete = history.filter((h) => selectedIds.has(h.timestamp));
            if (itemsToDelete.length === 0) {
                addNotice('没有选中的历史条目可删除。', 'warning');
                return;
            }

            const fsFilenames: string[] = [];
            const indexedDbFilenames: string[] = [];
            const timestampsToDelete = new Set<number>();
            const partialDeleteFailures: string[] = [];
            const visionSourceReferenceCounts = getHistoryAssetReferenceCounts([], visionTextHistory);

            for (const item of itemsToDelete) {
                const storageMode = item.storageModeUsed || 'fs';
                const filenames = item.images
                    .map((img) => img.filename)
                    .filter((filename) => !visionSourceReferenceCounts.has(filename));
                if (storageMode === 'indexeddb') {
                    indexedDbFilenames.push(...filenames);
                } else {
                    fsFilenames.push(...filenames);
                }
                timestampsToDelete.add(item.timestamp);
            }

            try {
                if (indexedDbFilenames.length > 0) {
                    await db.images.where('filename').anyOf(indexedDbFilenames).delete();
                    indexedDbFilenames.forEach((fn) => {
                        blobUrlStore.delete(fn);
                    });
                }

                if (fsFilenames.length > 0) {
                    if (isTauriDesktop()) {
                        const results = await invokeDesktopCommand<
                            Array<{ filename: string; success: boolean; error?: string }>
                        >('delete_local_images', {
                            filenames: fsFilenames,
                            customStoragePath: appConfig.imageStoragePath || undefined
                        });
                        const failed = results.filter((r) => !r.success);
                        if (failed.length > 0 && failed.length === results.length) {
                            throw new Error(
                                failed
                                    .map((r) => r.error)
                                    .filter(Boolean)
                                    .join('; ')
                            );
                        }
                        if (failed.length > 0) {
                            partialDeleteFailures.push(...failed.map((r) => `${r.filename}: ${r.error || '删除失败'}`));
                        }
                    } else {
                        const apiPayload: { filenames: string[]; passwordHash?: string } = {
                            filenames: fsFilenames
                        };
                        if (isPasswordRequiredByBackend && clientPasswordHash) {
                            apiPayload.passwordHash = clientPasswordHash;
                        }

                        const response = await fetch('/api/image-delete', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(apiPayload)
                        });

                        const result = await response.json();
                        if (!response.ok) {
                            throw new Error(result.error || `API deletion failed with status ${response.status}`);
                        }
                    }
                }

                const nextHistory = history.filter((h) => !timestampsToDelete.has(h.timestamp));
                setHistory(nextHistory);
                setSelectedIds(new Set());
                setSelectionMode(false);
                if (options?.deleteRemote) {
                    void deleteRemoteHistoryImagesRef.current([...indexedDbFilenames, ...fsFilenames], nextHistory);
                }
                if (partialDeleteFailures.length > 0) {
                    addNotice(
                        `已删除 ${itemsToDelete.length} 个历史条目，${partialDeleteFailures.length} 个本地文件删除失败。`,
                        'warning'
                    );
                    setError(partialDeleteFailures.slice(0, 3).join('\n'));
                } else {
                    addNotice(`已删除 ${itemsToDelete.length} 个历史条目。`, 'success');
                }
            } catch (e: unknown) {
                console.error('Error during bulk deletion:', e);
                const message = e instanceof Error ? e.message : 'An unexpected error occurred during bulk deletion.';
                setError(message);
                addNotice(message, 'error');
            }
        },
        [
            addNotice,
            appConfig.imageStoragePath,
            selectedIds,
            history,
            isPasswordRequiredByBackend,
            clientPasswordHash,
            visionTextHistory
        ]
    );

    const handleDeleteSelected = React.useCallback(() => {
        if (selectedIds.size === 0) return;
        const latestConfig = loadSyncConfig();
        const shouldOfferRemoteDelete =
            isS3SyncConfigConfigured(latestConfig?.s3) && Boolean(latestConfig?.s3.allowRemoteDeletion);
        if (skipDeleteConfirmation && !shouldOfferRemoteDelete) {
            void executeBatchDelete({ deleteRemote: false });
            return;
        }
        setBatchDeleteRemoteWithLocal(false);
        setPendingBatchDelete(selectedIds.size);
    }, [selectedIds.size, skipDeleteConfirmation, executeBatchDelete]);

    const confirmBatchDelete = React.useCallback(() => {
        setPendingBatchDelete(0);
        void executeBatchDelete({ deleteRemote: batchDeleteRemoteWithLocal });
    }, [executeBatchDelete, batchDeleteRemoteWithLocal]);

    // --- S3 Snapshot Sync ---
    const [isSyncing, setIsSyncing] = React.useState(false);
    const [syncStatus, setSyncStatus] = React.useState<SyncStatusDetails | null>(null);
    const [syncConfig, setSyncConfig] = React.useState<SyncProviderConfig | null>(null);
    const [pendingImageSyncConfirmation, setPendingImageSyncConfirmation] =
        React.useState<PendingImageSyncConfirmation | null>(null);
    const hasConfiguredNetworkSync = isS3SyncConfigConfigured(syncConfig?.s3);
    const showCloudSyncFeatures = hasConfiguredNetworkSync || !syncConfig?.ui.hideWhenUnconfigured;
    const showRemoteDeleteOption = hasConfiguredNetworkSync && Boolean(syncConfig?.s3.allowRemoteDeletion);
    const hasActiveImageTasks = React.useMemo(
        () =>
            tasks.some((task) => task.status === 'queued' || task.status === 'running' || task.status === 'streaming'),
        [tasks]
    );
    const hasForegroundLongRunningWork = isSyncing || hasActiveImageTasks;
    const wakeLock = useScreenWakeLock(hasForegroundLongRunningWork);

    React.useEffect(() => {
        if (!hasForegroundLongRunningWork) {
            wakeLockNoticeShownRef.current = false;
            backgroundWorkNoticeShownRef.current = false;
            return;
        }

        if (wakeLockNoticeShownRef.current) return;
        if (!wakeLock.supported || wakeLock.error) {
            wakeLockNoticeShownRef.current = true;
            addNotice(
                '当前浏览器无法保持屏幕唤醒。同步或生成图片时请保持页面前台运行，锁屏/切后台可能会暂停请求。',
                'warning'
            );
        }
    }, [addNotice, hasForegroundLongRunningWork, wakeLock.error, wakeLock.supported]);

    React.useEffect(() => {
        if (!hasForegroundLongRunningWork) return;

        const handleVisibilityChange = () => {
            if (document.visibilityState !== 'hidden' || backgroundWorkNoticeShownRef.current) return;
            backgroundWorkNoticeShownRef.current = true;
            addNotice('页面进入后台后，移动浏览器可能暂停同步或图片生成请求。', 'warning');
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, [addNotice, hasForegroundLongRunningWork]);

    const getSyncContext = React.useCallback(
        (config: SyncProviderConfig, startedAt: number): Partial<SyncResult> => ({
            bucket: config.s3.bucket,
            basePrefix: buildBasePrefix(config.s3.profileId, config.s3.prefix),
            startedAt
        }),
        []
    );

    const updateSyncStatus = React.useCallback(
        (
            operationLabel: string,
            result?: Partial<SyncResult>,
            options?: Parameters<typeof createSyncStatusDetails>[2]
        ) => {
            setSyncStatus(createSyncStatusDetails(operationLabel, result, options));
        },
        []
    );

    const addSyncWarnings = React.useCallback(
        (warnings: string[] | undefined) => {
            for (const warning of warnings ?? []) {
                addNotice(warning, 'warning');
            }
        },
        [addNotice]
    );

    React.useEffect(() => {
        const refreshSyncConfig = () => setSyncConfig(loadSyncConfig());
        refreshSyncConfig();
        window.addEventListener(SYNC_CONFIG_CHANGED_EVENT, refreshSyncConfig);
        window.addEventListener('storage', refreshSyncConfig);
        return () => {
            window.removeEventListener(SYNC_CONFIG_CHANGED_EVENT, refreshSyncConfig);
            window.removeEventListener('storage', refreshSyncConfig);
        };
    }, []);

    const requireSyncConfig = React.useCallback((): SyncProviderConfig | null => {
        const config = loadSyncConfig();
        setSyncConfig(config);
        if (!isS3SyncConfigConfigured(config?.s3)) {
            const message = '请先在系统设置中配置 S3 兼容对象存储。';
            setError(message);
            addNotice(message, 'warning');
            return null;
        }
        return config;
    }, [addNotice]);

    const handleSyncAutoSyncChange = React.useCallback(
        (enabled: boolean) => {
            const config = loadSyncConfig();
            setSyncConfig(config);
            if (!config || !isS3SyncConfigConfigured(config.s3)) {
                addNotice(t('sync.notice.missingConfig'), 'warning');
                return;
            }

            const nextConfig: SyncProviderConfig = {
                ...config,
                autoSync: {
                    ...config.autoSync,
                    enabled
                },
                updatedAt: Date.now()
            };
            saveSyncConfig(nextConfig);
            setSyncConfig(nextConfig);

            if (!enabled) {
                autoSyncPendingRef.current = null;
                if (autoSyncTimerRef.current !== null) {
                    window.clearTimeout(autoSyncTimerRef.current);
                    autoSyncTimerRef.current = null;
                }
            }

            addNotice(enabled ? t('sync.notice.autoSyncEnabled') : t('sync.notice.autoSyncDisabled'), 'success');
        },
        [addNotice, t]
    );

    const performAutoSync = React.useCallback(async () => {
        if (autoSyncInFlightRef.current) return;
        const pending = autoSyncPendingRef.current;
        if (!pending || !hasAnyAutoSyncScope(pending.scopes)) return;

        const config = loadSyncConfig();
        setSyncConfig(config);
        if (!config?.autoSync.enabled || !isS3SyncConfigConfigured(config.s3)) {
            autoSyncPendingRef.current = null;
            return;
        }

        const scopes = intersectAutoSyncScopes(pending.scopes, config.autoSync.scopes);
        if (!hasAnyAutoSyncScope(scopes)) {
            autoSyncPendingRef.current = null;
            return;
        }

        autoSyncPendingRef.current = null;
        autoSyncInFlightRef.current = true;
        const startedAt = Date.now();
        const shouldUploadImages = scopes.imageBlobs && pending.since !== undefined;
        const mode = shouldUploadImages ? 'full' : 'metadata';
        const scopeLabel = shouldUploadImages ? formatImageSyncScopeLabel(pending.since) : '配置和记录';
        const context = getSyncContext(config, startedAt);

        setIsSyncing(true);
        updateSyncStatus(
            `自动同步${scopeLabel}…`,
            { ...context, operation: 'upload', mode, phase: 'snapshot' },
            { operation: shouldUploadImages ? 'upload-images' : 'upload-metadata', inProgress: true, done: false }
        );

        try {
            const result = await uploadSnapshot({
                config,
                appConfig: loadConfig(),
                mode,
                since: shouldUploadImages ? pending.since : undefined,
                syncScopes: scopes,
                onProgress: (r) => {
                    const operation = shouldUploadImages ? 'upload-images' : 'upload-metadata';
                    const progressResult = { ...context, ...r };
                    if (r.phase === 'upload-images' && shouldUploadImages) {
                        updateSyncStatus(
                            r.totalImages > 0
                                ? `自动上传${scopeLabel} ${r.completedImages}/${r.totalImages}`
                                : `自动同步${scopeLabel}清单…`,
                            progressResult,
                            { operation, inProgress: true, done: false }
                        );
                    } else if (r.phase === 'upload-manifest') {
                        updateSyncStatus(`自动上传${scopeLabel}清单…`, progressResult, {
                            operation,
                            inProgress: true,
                            done: false
                        });
                    } else {
                        updateSyncStatus(`自动同步${scopeLabel}…`, progressResult, {
                            operation,
                            inProgress: true,
                            done: false
                        });
                    }
                }
            });

            if (result.ok) {
                updateSyncStatus(
                    `自动同步${scopeLabel}完成`,
                    { ...context, ...result },
                    {
                        operation: shouldUploadImages ? 'upload-images' : 'upload-metadata',
                        inProgress: false,
                        done: true,
                        success: true
                    }
                );
                addSyncWarnings(result.warnings);
                if (shouldUploadImages) {
                    refreshImageHistoryFromStorage();
                }
            } else {
                const message = result.error || '自动同步失败。';
                updateSyncStatus(
                    `自动同步${scopeLabel}失败`,
                    { ...context, ...result, error: message },
                    {
                        operation: shouldUploadImages ? 'upload-images' : 'upload-metadata',
                        inProgress: false,
                        done: true,
                        success: false
                    }
                );
                addNotice(message, 'error');
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : '自动同步失败。';
            updateSyncStatus(
                `自动同步${scopeLabel}失败`,
                {
                    ...context,
                    operation: 'upload',
                    mode,
                    phase: 'snapshot',
                    completedAt: Date.now(),
                    error: message
                },
                {
                    operation: shouldUploadImages ? 'upload-images' : 'upload-metadata',
                    inProgress: false,
                    done: true,
                    success: false
                }
            );
            addNotice(message, 'error');
        } finally {
            autoSyncInFlightRef.current = false;
            setIsSyncing(false);
            const queuedAutoSync = autoSyncPendingRef.current as AutoSyncPendingState | null;
            if (queuedAutoSync && hasAnyAutoSyncScope(queuedAutoSync.scopes)) {
                const latestConfig = loadSyncConfig();
                const delay = latestConfig?.autoSync.debounceMs ?? 3000;
                autoSyncTimerRef.current = window.setTimeout(() => {
                    autoSyncTimerRef.current = null;
                    void performAutoSync();
                }, delay);
            }
        }
    }, [addNotice, addSyncWarnings, getSyncContext, refreshImageHistoryFromStorage, updateSyncStatus]);

    const scheduleAutoSync = React.useCallback(
        (requestedScopes: Partial<SyncAutoSyncScopes>, options?: { since?: number }) => {
            if (autoSyncSuppressedRef.current) return;

            const config = loadSyncConfig();
            setSyncConfig(config);
            if (!config?.autoSync.enabled || !isS3SyncConfigConfigured(config.s3)) return;

            const scopes = intersectAutoSyncScopes(requestedScopes, config.autoSync.scopes);
            if (!hasAnyAutoSyncScope(scopes)) return;

            const current = autoSyncPendingRef.current ?? { scopes: createEmptyAutoSyncScopes() };
            const nextSince =
                options?.since === undefined
                    ? current.since
                    : current.since === undefined
                      ? options.since
                      : Math.min(current.since, options.since);
            autoSyncPendingRef.current = {
                scopes: mergeAutoSyncScopes(current.scopes, scopes),
                since: nextSince
            };

            if (autoSyncTimerRef.current !== null) {
                window.clearTimeout(autoSyncTimerRef.current);
            }
            autoSyncTimerRef.current = window.setTimeout(() => {
                autoSyncTimerRef.current = null;
                void performAutoSync();
            }, config.autoSync.debounceMs);
        },
        [performAutoSync]
    );

    React.useEffect(() => {
        return () => {
            if (autoSyncTimerRef.current !== null) {
                window.clearTimeout(autoSyncTimerRef.current);
            }
        };
    }, []);

    React.useEffect(() => {
        const handleConfigAutoSync = (event: Event) => {
            const changedKeys = (event as CustomEvent<{ changedKeys?: string[] }>).detail?.changedKeys ?? [];
            if (changedKeys.length === 0) return;

            const hasPolishingChange = changedKeys.some((key) =>
                POLISHING_PROMPT_CONFIG_KEYS.has(key as keyof AppConfig)
            );
            const hasAppConfigChange = changedKeys.some(
                (key) => !POLISHING_PROMPT_CONFIG_KEYS.has(key as keyof AppConfig)
            );
            scheduleAutoSync({
                appConfig: hasAppConfigChange,
                polishingPrompts: hasPolishingChange
            });
        };
        const handlePromptHistoryAutoSync = () => scheduleAutoSync({ promptHistory: true });
        const handlePromptTemplatesAutoSync = () => scheduleAutoSync({ promptTemplates: true });

        window.addEventListener(CONFIG_CHANGED_EVENT, handleConfigAutoSync);
        window.addEventListener(PROMPT_HISTORY_CHANGED_EVENT, handlePromptHistoryAutoSync);
        window.addEventListener(USER_PROMPT_TEMPLATES_CHANGED_EVENT, handlePromptTemplatesAutoSync);
        return () => {
            window.removeEventListener(CONFIG_CHANGED_EVENT, handleConfigAutoSync);
            window.removeEventListener(PROMPT_HISTORY_CHANGED_EVENT, handlePromptHistoryAutoSync);
            window.removeEventListener(USER_PROMPT_TEMPLATES_CHANGED_EVENT, handlePromptTemplatesAutoSync);
        };
    }, [scheduleAutoSync]);

    React.useEffect(() => {
        if (isInitialLoad) return;

        const previousHistory = historyAutoSyncBaselineRef.current;
        if (!previousHistory) {
            historyAutoSyncBaselineRef.current = history;
            return;
        }
        if (skipNextHistoryAutoSyncRef.current) {
            skipNextHistoryAutoSyncRef.current = false;
            historyAutoSyncBaselineRef.current = history;
            return;
        }

        const previousTimestamps = collectHistoryImageTimestamps(previousHistory);
        const currentTimestamps = collectHistoryImageTimestamps(history);
        const changedTimestamps: number[] = [];

        for (const [filename, timestamp] of currentTimestamps) {
            if (previousTimestamps.get(filename) !== timestamp) {
                changedTimestamps.push(timestamp);
            }
        }

        historyAutoSyncBaselineRef.current = history;
        if (changedTimestamps.length === 0) return;

        scheduleAutoSync(
            { imageHistory: true, imageBlobs: true },
            { since: Math.max(0, Math.min(...changedTimestamps) - 1000) }
        );
    }, [history, isInitialLoad, scheduleAutoSync]);

    const deleteRemoteHistoryImages = React.useCallback(
        async (filenames: string[], nextHistory: HistoryMetadata[]): Promise<boolean> => {
            const config = requireSyncConfig();
            if (!config) return false;
            if (!config.s3.allowRemoteDeletion) {
                const message =
                    '远端删除同步未开启。已保留云存储中的图片；如需同步删除，请先在云存储同步设置中开启远端删除。';
                addNotice(message, 'warning');
                return false;
            }

            const startedAt = Date.now();
            const context = getSyncContext(config, startedAt);
            setIsSyncing(true);
            updateSyncStatus(
                '正在删除远端图片…',
                { ...context, operation: 'upload', mode: 'metadata', phase: 'upload-images' },
                { operation: 'upload-images', inProgress: true, done: false }
            );

            try {
                const result = await deleteRemoteImages({
                    config,
                    filenames,
                    imageHistory: nextHistory,
                    onProgress: (r) => {
                        updateSyncStatus(
                            r.phase === 'upload-manifest'
                                ? '正在更新远端删除清单…'
                                : `正在删除远端图片 ${r.completedImages}/${r.totalImages}`,
                            { ...context, ...r },
                            { operation: 'upload-images', inProgress: true, done: false }
                        );
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        '远端图片删除完成',
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    addNotice(`已同步删除 ${result.completedImages} 个远端图片对象。`, 'success');
                    return true;
                }

                const message = result.error || '远端图片删除失败。';
                updateSyncStatus(
                    '远端图片删除失败',
                    { ...context, ...result, error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                addNotice(`本地已删除，远端删除失败：${message}`, 'warning');
                return false;
            } catch (error) {
                const message = error instanceof Error ? error.message : '远端图片删除失败。';
                updateSyncStatus(
                    '远端图片删除失败',
                    {
                        ...context,
                        operation: 'upload',
                        mode: 'metadata',
                        phase: 'upload-images',
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                addNotice(`本地已删除，远端删除失败：${message}`, 'warning');
                return false;
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, getSyncContext, requireSyncConfig, updateSyncStatus]
    );

    React.useEffect(() => {
        deleteRemoteHistoryImagesRef.current = deleteRemoteHistoryImages;
    }, [deleteRemoteHistoryImages]);

    const handleSyncUploadMetadata = React.useCallback(async () => {
        setIsSyncing(true);
        const startedAt = Date.now();
        updateSyncStatus(
            '正在打包配置和记录…',
            { operation: 'upload', mode: 'metadata', phase: 'snapshot', startedAt },
            { operation: 'upload-metadata', inProgress: true, done: false }
        );
        setError(null);

        try {
            const config = requireSyncConfig();
            if (!config) {
                setSyncStatus(null);
                return;
            }
            if (!flushImageHistoryForSync()) {
                return;
            }
            const context = getSyncContext(config, startedAt);
            updateSyncStatus(
                '正在打包配置和记录…',
                { ...context, operation: 'upload', mode: 'metadata', phase: 'snapshot' },
                { operation: 'upload-metadata', inProgress: true, done: false }
            );

            const result = await uploadSnapshot({
                config,
                appConfig: loadConfig(),
                mode: 'metadata',
                onProgress: (r) => {
                    const progressResult = { ...context, ...r };
                    if (r.phase === 'upload-images') {
                        updateSyncStatus('准备配置和记录清单…', progressResult, {
                            operation: 'upload-metadata',
                            inProgress: true,
                            done: false
                        });
                    } else if (r.phase === 'upload-manifest') {
                        updateSyncStatus('上传配置和记录清单…', progressResult, {
                            operation: 'upload-metadata',
                            inProgress: true,
                            done: false
                        });
                    } else {
                        updateSyncStatus('正在打包配置和记录…', progressResult, {
                            operation: 'upload-metadata',
                            inProgress: true,
                            done: false
                        });
                    }
                }
            });

            if (result.ok) {
                updateSyncStatus(
                    '配置和记录同步完成',
                    { ...context, ...result },
                    { operation: 'upload-metadata', inProgress: false, done: true, success: true }
                );
                addNotice(`配置和记录已同步到 S3：${result.manifestKey || context.basePrefix}`, 'success');
                addSyncWarnings(result.warnings);
            } else {
                const msg = result.error || '上传快照时发生未知错误。';
                updateSyncStatus(
                    '配置和记录同步失败',
                    { ...context, ...result, error: msg },
                    { operation: 'upload-metadata', inProgress: false, done: true, success: false }
                );
                setError(msg);
                addNotice(msg, 'error');
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'S3 上传失败。';
            updateSyncStatus(
                '配置和记录同步失败',
                {
                    operation: 'upload',
                    mode: 'metadata',
                    phase: 'snapshot',
                    startedAt,
                    completedAt: Date.now(),
                    error: message
                },
                { operation: 'upload-metadata', inProgress: false, done: true, success: false }
            );
            setError(message);
            addNotice(message, 'error');
        } finally {
            setIsSyncing(false);
        }
    }, [addNotice, addSyncWarnings, flushImageHistoryForSync, getSyncContext, requireSyncConfig, updateSyncStatus]);

    const createImageSyncScopes = React.useCallback(
        (): SyncAutoSyncScopes => ({
            appConfig: false,
            polishingPrompts: false,
            promptHistory: false,
            promptTemplates: false,
            imageHistory: true,
            imageBlobs: true,
            visionTextHistory: false,
            visionTextSourceImages: false,
            videoHistory: false,
            videoSourceImages: false,
            videoThumbnails: false,
            videoFiles: false
        }),
        []
    );

    const executeSyncUploadImages = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel =
                options.scopeLabel ??
                (options.filenames?.length
                    ? `${options.filenames.length} 张选中图片`
                    : formatImageSyncScopeLabel(options.since));
            const actionLabel = options.force ? `强制同步${scopeLabel}` : `同步${scopeLabel}`;
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                `正在打包${scopeLabel}…`,
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync()) {
                    return;
                }
                const context = getSyncContext(config, startedAt);
                updateSyncStatus(
                    `正在打包${scopeLabel}…`,
                    { ...context, operation: 'upload', mode: 'full', phase: 'snapshot' },
                    { operation: 'upload-images', inProgress: true, done: false }
                );

                const result = await uploadSnapshot({
                    config,
                    appConfig: loadConfig(),
                    mode: 'full',
                    force: options.force,
                    since: options.since,
                    filenames: options.filenames,
                    syncScopes: createImageSyncScopes(),
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r };
                        if (r.phase === 'upload-images') {
                            if (r.totalImages === 0) {
                                updateSyncStatus(`无${scopeLabel}需要上传`, progressResult, {
                                    operation: 'upload-images',
                                    inProgress: true,
                                    done: false
                                });
                            } else {
                                updateSyncStatus(
                                    `上传${scopeLabel} ${r.completedImages}/${r.totalImages}`,
                                    progressResult,
                                    { operation: 'upload-images', inProgress: true, done: false }
                                );
                            }
                        } else if (r.phase === 'upload-manifest') {
                            updateSyncStatus(`上传${scopeLabel}清单…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        } else {
                            updateSyncStatus(`正在打包${scopeLabel}…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        }
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        `${actionLabel}完成`,
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages ? `，跳过 ${result.skippedImages} 张已存在图片` : '';
                    addNotice(
                        `${actionLabel}完成${skippedText}：${result.manifestKey || context.basePrefix}`,
                        'success'
                    );
                    addSyncWarnings(result.warnings);
                    refreshImageHistoryFromStorage();
                } else {
                    const msg = result.error || '上传快照时发生未知错误。';
                    updateSyncStatus(
                        `${actionLabel}失败`,
                        { ...context, ...result, error: msg },
                        { operation: 'upload-images', inProgress: false, done: true, success: false }
                    );
                    setError(msg);
                    addNotice(msg, 'error');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : 'S3 上传失败。';
                updateSyncStatus(
                    `${actionLabel}失败`,
                    {
                        operation: 'upload',
                        mode: 'full',
                        phase: 'snapshot',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            addSyncWarnings,
            createImageSyncScopes,
            flushImageHistoryForSync,
            getSyncContext,
            refreshImageHistoryFromStorage,
            requireSyncConfig,
            updateSyncStatus
        ]
    );

    const handleSyncHistoryItem = React.useCallback(
        async (item: HistoryMetadata) => {
            const filenames = Array.from(new Set(item.images.map((image) => image.filename).filter(Boolean)));
            if (filenames.length === 0) return;

            const imageCountLabel = filenames.length === 1 ? '当前图片' : `当前 ${filenames.length} 张图片`;
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                `正在同步${imageCountLabel}…`,
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync()) {
                    return;
                }

                const preview = await previewUploadSnapshot({
                    config,
                    filenames,
                    syncScopes: createImageSyncScopes()
                });
                if (preview.totalImages === 0) {
                    const message = '当前历史图片无法读取本地文件，未执行云同步。';
                    updateSyncStatus(
                        '当前图片同步失败',
                        {
                            operation: 'upload',
                            mode: 'full',
                            phase: 'snapshot',
                            startedAt,
                            completedAt: Date.now(),
                            error: message
                        },
                        { operation: 'upload-images', inProgress: false, done: true, success: false }
                    );
                    addNotice(message, 'warning');
                    return;
                }

                const context = getSyncContext(config, startedAt);
                const result = await uploadSnapshot({
                    config,
                    appConfig: loadConfig(),
                    mode: 'full',
                    filenames,
                    syncScopes: createImageSyncScopes(),
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r };
                        if (r.phase === 'upload-images') {
                            updateSyncStatus(
                                r.totalImages > 0
                                    ? `上传${imageCountLabel} ${r.completedImages}/${r.totalImages}`
                                    : `同步${imageCountLabel}清单…`,
                                progressResult,
                                { operation: 'upload-images', inProgress: true, done: false }
                            );
                        } else if (r.phase === 'upload-manifest') {
                            updateSyncStatus(`上传${imageCountLabel}清单…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        } else {
                            updateSyncStatus(`正在同步${imageCountLabel}…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        }
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        `${imageCountLabel}同步完成`,
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages ? `，跳过 ${result.skippedImages} 张已存在图片` : '';
                    addNotice(`${imageCountLabel}已同步到云存储${skippedText}。`, 'success');
                    addSyncWarnings(result.warnings);
                    refreshImageHistoryFromStorage();
                    return;
                }

                const message = result.error || '当前图片同步失败。';
                updateSyncStatus(
                    '当前图片同步失败',
                    { ...context, ...result, error: message },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } catch (error) {
                const message = error instanceof Error ? error.message : '当前图片同步失败。';
                updateSyncStatus(
                    '当前图片同步失败',
                    {
                        operation: 'upload',
                        mode: 'full',
                        phase: 'snapshot',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            addSyncWarnings,
            createImageSyncScopes,
            flushImageHistoryForSync,
            getSyncContext,
            refreshImageHistoryFromStorage,
            requireSyncConfig,
            updateSyncStatus
        ]
    );

    const createVisionTextSyncScopes = React.useCallback(
        (): SyncAutoSyncScopes => ({
            appConfig: false,
            polishingPrompts: false,
            promptHistory: false,
            promptTemplates: false,
            imageHistory: false,
            imageBlobs: false,
            visionTextHistory: true,
            visionTextSourceImages: true,
            videoHistory: false,
            videoSourceImages: false,
            videoThumbnails: false,
            videoFiles: false
        }),
        []
    );

    const createFullHistorySyncScopes = React.useCallback(
        (): SyncAutoSyncScopes => ({
            appConfig: false,
            polishingPrompts: false,
            promptHistory: false,
            promptTemplates: false,
            imageHistory: true,
            imageBlobs: true,
            visionTextHistory: true,
            visionTextSourceImages: true,
            videoHistory: true,
            videoSourceImages: true,
            videoThumbnails: true,
            videoFiles: false
        }),
        []
    );

    const executeSyncUploadFullHistory = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel = formatFullHistorySyncScopeLabel(options.since);
            const actionLabel = options.force ? `强制同步${scopeLabel}` : `同步${scopeLabel}`;
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                `正在打包${scopeLabel}…`,
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync() || !flushVisionTextHistoryForSync()) return;

                const context = getSyncContext(config, startedAt);
                const result = await uploadSnapshot({
                    config,
                    appConfig: loadConfig(),
                    mode: 'full',
                    force: options.force,
                    since: options.since,
                    syncScopes: createFullHistorySyncScopes(),
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r };
                        if (r.phase === 'upload-images') {
                            updateSyncStatus(
                                r.totalImages > 0
                                    ? `上传${scopeLabel}图片和源图 ${r.completedImages}/${r.totalImages}`
                                    : `同步${scopeLabel}清单…`,
                                progressResult,
                                { operation: 'upload-images', inProgress: true, done: false }
                            );
                        } else if (r.phase === 'upload-manifest') {
                            updateSyncStatus(`上传${scopeLabel}清单…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        } else {
                            updateSyncStatus(`正在打包${scopeLabel}…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        }
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        `${actionLabel}完成`,
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages ? `，跳过 ${result.skippedImages} 张已存在图片` : '';
                    addNotice(
                        `${actionLabel}完成${skippedText}：${result.manifestKey || context.basePrefix}`,
                        'success'
                    );
                    addSyncWarnings(result.warnings);
                    refreshImageHistoryFromStorage();
                    refreshVisionTextHistoryFromStorage();
                } else {
                    const msg = result.error || '上传快照时发生未知错误。';
                    updateSyncStatus(
                        `${actionLabel}失败`,
                        { ...context, ...result, error: msg },
                        { operation: 'upload-images', inProgress: false, done: true, success: false }
                    );
                    setError(msg);
                    addNotice(msg, 'error');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : '完整历史同步失败。';
                updateSyncStatus(
                    `${actionLabel}失败`,
                    {
                        operation: 'upload',
                        mode: 'full',
                        phase: 'snapshot',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            addSyncWarnings,
            createFullHistorySyncScopes,
            flushImageHistoryForSync,
            flushVisionTextHistoryForSync,
            getSyncContext,
            refreshImageHistoryFromStorage,
            refreshVisionTextHistoryFromStorage,
            requireSyncConfig,
            updateSyncStatus
        ]
    );

    const executeSyncUploadVisionText = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel =
                options.scopeLabel ??
                (options.filenames?.length ? '当前图生文' : formatVisionTextSyncScopeLabel(options.since));
            const actionLabel = options.force ? `强制同步${scopeLabel}` : `同步${scopeLabel}`;
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                `正在打包${scopeLabel}…`,
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushVisionTextHistoryForSync()) return;

                const context = getSyncContext(config, startedAt);
                const result = await uploadSnapshot({
                    config,
                    appConfig: loadConfig(),
                    mode: 'full',
                    force: options.force,
                    since: options.since,
                    filenames: options.filenames,
                    syncScopes: createVisionTextSyncScopes(),
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r };
                        if (r.phase === 'upload-images') {
                            updateSyncStatus(
                                r.totalImages > 0
                                    ? `上传${scopeLabel}源图 ${r.completedImages}/${r.totalImages}`
                                    : `同步${scopeLabel}清单…`,
                                progressResult,
                                { operation: 'upload-images', inProgress: true, done: false }
                            );
                        } else if (r.phase === 'upload-manifest') {
                            updateSyncStatus(`上传${scopeLabel}清单…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        } else {
                            updateSyncStatus(`正在打包${scopeLabel}…`, progressResult, {
                                operation: 'upload-images',
                                inProgress: true,
                                done: false
                            });
                        }
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        `${actionLabel}完成`,
                        { ...context, ...result },
                        { operation: 'upload-images', inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages ? `，跳过 ${result.skippedImages} 张已存在源图` : '';
                    addNotice(
                        `${actionLabel}完成${skippedText}：${result.manifestKey || context.basePrefix}`,
                        'success'
                    );
                    addSyncWarnings(result.warnings);
                    refreshVisionTextHistoryFromStorage();
                } else {
                    const msg = result.error || '图生文历史同步失败。';
                    updateSyncStatus(
                        `${actionLabel}失败`,
                        { ...context, ...result, error: msg },
                        { operation: 'upload-images', inProgress: false, done: true, success: false }
                    );
                    setError(msg);
                    addNotice(msg, 'error');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : '图生文历史同步失败。';
                updateSyncStatus(
                    `${actionLabel}失败`,
                    {
                        operation: 'upload',
                        mode: 'full',
                        phase: 'snapshot',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            addSyncWarnings,
            createVisionTextSyncScopes,
            flushVisionTextHistoryForSync,
            getSyncContext,
            refreshVisionTextHistoryFromStorage,
            requireSyncConfig,
            updateSyncStatus
        ]
    );

    const handleSyncFullHistoryUpload = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel = formatFullHistorySyncScopeLabel(options.since);
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                `正在统计${scopeLabel}同步内容…`,
                { operation: 'upload', mode: 'full', phase: 'snapshot', startedAt },
                { operation: 'upload-images', inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync() || !flushVisionTextHistoryForSync()) return;

                const preview = await previewUploadSnapshot({
                    config,
                    force: options.force,
                    since: options.since,
                    syncScopes: createFullHistorySyncScopes()
                });
                setSyncStatus(null);
                setPendingImageSyncConfirmation({
                    operation: 'upload',
                    target: 'all',
                    options,
                    title: `${options.force ? '强制同步' : '同步'}${scopeLabel}？`,
                    description: options.force
                        ? '强制同步会重新上传范围内的所有历史图片和图生文源图，即使远端已经存在同名内容。'
                        : '将同步图片历史、图生文历史以及对应图片文件，只上传需要补齐的内容。',
                    confirmLabel: options.force ? '强制同步' : '确认同步',
                    preview
                });
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : '统计完整历史同步内容失败。';
                updateSyncStatus(
                    '统计完整历史同步内容失败',
                    {
                        operation: 'upload',
                        mode: 'full',
                        phase: 'snapshot',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'upload-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            createFullHistorySyncScopes,
            flushImageHistoryForSync,
            flushVisionTextHistoryForSync,
            requireSyncConfig,
            updateSyncStatus
        ]
    );

    const handleSyncVisionTextHistoryItem = React.useCallback(
        async (item: VisionTextHistoryMetadata) => {
            const filenames = Array.from(new Set(item.sourceImages.map((image) => image.filename).filter(Boolean)));
            if (filenames.length === 0) return;
            await executeSyncUploadVisionText({ historyType: 'vision-text', filenames });
        },
        [executeSyncUploadVisionText]
    );

    const handleSyncSelectedHistoryItems = React.useCallback(
        async (ids: number[]) => {
            const selectedTimestampSet = new Set(ids);
            const selectedItems = history.filter((item) => selectedTimestampSet.has(item.timestamp));
            const filenames = Array.from(
                new Set(selectedItems.flatMap((item) => item.images.map((image) => image.filename).filter(Boolean)))
            );
            if (selectedItems.length === 0 || filenames.length === 0) {
                addNotice(t('sync.notice.selectedImagesEmpty'), 'warning');
                return;
            }

            await executeSyncUploadImages({
                historyType: 'image',
                filenames,
                scopeLabel: selectedItems.length === 1 ? '选中历史图片' : `选中 ${selectedItems.length} 项图片历史`
            });
        },
        [addNotice, executeSyncUploadImages, history, t]
    );

    const handleSyncSelectedVisionTextHistory = React.useCallback(
        async (ids: string[]) => {
            const selectedIdSet = new Set(ids);
            const selectedItems = visionTextHistory.filter((item) => selectedIdSet.has(item.id));
            const filenames = Array.from(
                new Set(
                    selectedItems.flatMap((item) => item.sourceImages.map((image) => image.filename).filter(Boolean))
                )
            );
            if (selectedItems.length === 0 || filenames.length === 0) {
                addNotice(t('sync.notice.selectedVisionTextEmpty'), 'warning');
                return;
            }

            await executeSyncUploadVisionText({
                historyType: 'vision-text',
                filenames,
                scopeLabel: selectedItems.length === 1 ? '选中图生文' : `选中 ${selectedItems.length} 项图生文`
            });
        },
        [addNotice, executeSyncUploadVisionText, t, visionTextHistory]
    );

    const runSyncRestore = React.useCallback(
        async (mode: RestoreSyncMode, options: ImageSyncActionOptions = {}) => {
            const isImageRestore = mode === 'images';
            const isVisionTextRestore = options.historyType === 'vision-text';
            const operation = isImageRestore ? 'restore-images' : 'restore-metadata';
            const scopeLabel = isImageRestore
                ? isVisionTextRestore
                    ? formatVisionTextSyncScopeLabel(options.since)
                    : formatImageSyncScopeLabel(options.since)
                : '配置和记录';
            const preparingLabel = isImageRestore ? `正在准备恢复${scopeLabel}…` : '正在准备恢复配置和记录…';
            const completeLabel = isImageRestore
                ? `${options.force ? '强制恢复' : '恢复'}${scopeLabel}完成`
                : '配置和记录恢复完成';
            const failedLabel = isImageRestore
                ? `${options.force ? '强制恢复' : '恢复'}${scopeLabel}失败`
                : '配置和记录恢复失败';
            setIsSyncing(true);
            autoSyncSuppressedRef.current = true;
            const startedAt = Date.now();
            updateSyncStatus(
                preparingLabel,
                {
                    operation: 'restore',
                    mode,
                    phase: 'download-manifest',
                    startedAt,
                    debug: [createSyncDebugEntry('restore:start', `Starting restore for ${scopeLabel}.`, startedAt)]
                },
                { operation, inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                if (!flushImageHistoryForSync()) {
                    return;
                }
                if ((isVisionTextRestore || !isImageRestore) && !flushVisionTextHistoryForSync()) {
                    return;
                }
                const context = getSyncContext(config, startedAt);
                updateSyncStatus(
                    '正在查找最新快照清单…',
                    { ...context, operation: 'restore', mode, phase: 'download-manifest' },
                    { operation, inProgress: true, done: false }
                );

                let manifestKey = options.manifestKey;
                if (!manifestKey) {
                    manifestKey = getLatestSyncManifestKey(config);
                    updateSyncStatus(
                        '正在读取最新快照清单…',
                        {
                            ...context,
                            operation: 'restore',
                            mode,
                            phase: 'download-manifest',
                            manifestKey,
                            debug: [
                                createSyncDebugEntry(
                                    'restore:manifest',
                                    `Reading latest manifest pointer: ${manifestKey}`,
                                    startedAt
                                )
                            ]
                        },
                        { operation, inProgress: true, done: false }
                    );
                }
                if (!manifestKey) {
                    const message = '未找到可用的 S3 快照。';
                    updateSyncStatus(
                        '未找到可用的 S3 快照',
                        {
                            ...context,
                            operation: 'restore',
                            mode,
                            phase: 'download-manifest',
                            completedAt: Date.now(),
                            error: message
                        },
                        { operation, inProgress: false, done: true, success: false }
                    );
                    addNotice(message, 'warning');
                    return;
                }

                updateSyncStatus(
                    isImageRestore ? `正在下载${scopeLabel}…` : '正在恢复配置和记录…',
                    { ...context, operation: 'restore', mode, phase: 'download-manifest', manifestKey },
                    { operation, inProgress: true, done: false }
                );

                const result = await downloadAndRestoreSnapshot(config, manifestKey, {
                    mode,
                    force: options.force,
                    since: options.since,
                    historyType: options.historyType,
                    onProgress: (r) => {
                        const progressResult = { ...context, ...r, manifestKey };
                        if (r.phase === 'download-images') {
                            updateSyncStatus(
                                `下载${scopeLabel} ${r.completedImages}/${r.totalImages}`,
                                progressResult,
                                { operation, inProgress: true, done: false }
                            );
                        } else if (r.phase === 'restore-images') {
                            updateSyncStatus(
                                `写入${scopeLabel} ${r.completedImages}/${r.totalImages}`,
                                progressResult,
                                { operation, inProgress: true, done: false }
                            );
                        } else if (r.phase === 'restore-metadata') {
                            updateSyncStatus('恢复配置和记录中…', progressResult, {
                                operation,
                                inProgress: true,
                                done: false
                            });
                        } else {
                            updateSyncStatus(
                                isImageRestore ? `恢复${scopeLabel}中…` : '恢复配置和记录中…',
                                progressResult,
                                { operation, inProgress: true, done: false }
                            );
                        }
                    }
                });

                if (result.ok) {
                    updateSyncStatus(
                        completeLabel,
                        { ...context, ...result, manifestKey },
                        { operation, inProgress: false, done: true, success: true }
                    );
                    const skippedText = result.skippedImages
                        ? `，跳过 ${result.skippedImages} 张本地已存在${isVisionTextRestore ? '源图' : '图片'}`
                        : '';
                    addNotice(`${completeLabel}${skippedText}：${manifestKey}`, 'success');
                    if (!isImageRestore) {
                        setStoredAppConfig(loadConfig());
                    }
                    refreshImageHistoryFromStorage();
                    refreshVisionTextHistoryFromStorage();
                    blobUrlStore.clearAll();
                    setDisplayedBatch(null);
                    setSelectedTaskId(null);
                } else {
                    const msg = result.error || '恢复快照时发生未知错误。';
                    updateSyncStatus(
                        failedLabel,
                        { ...context, ...result, manifestKey, error: msg },
                        { operation, inProgress: false, done: true, success: false }
                    );
                    setError(msg);
                    addNotice(msg, 'error');
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : '恢复快照时发生错误。';
                updateSyncStatus(
                    failedLabel,
                    {
                        operation: 'restore',
                        mode,
                        phase: 'download-manifest',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation, inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                autoSyncSuppressedRef.current = false;
                setIsSyncing(false);
            }
        },
        [
            addNotice,
            flushImageHistoryForSync,
            flushVisionTextHistoryForSync,
            getSyncContext,
            refreshImageHistoryFromStorage,
            refreshVisionTextHistoryFromStorage,
            requireSyncConfig,
            updateSyncStatus
        ]
    );

    React.useEffect(() => {
        runSharedSyncRestoreRef.current = (restoreOptions) => {
            const shouldRestoreImages = restoreOptions.imageRestoreScope !== 'none';
            if (!restoreOptions.restoreMetadata && !shouldRestoreImages) {
                addNotice('云存储同步配置已保存。这个分享链接未要求恢复配置、历史或图片。', 'success');
                return;
            }

            const mode: RestoreSyncMode = shouldRestoreImages
                ? restoreOptions.restoreMetadata
                    ? 'full'
                    : 'images'
                : 'metadata';
            const since =
                restoreOptions.imageRestoreScope === 'recent' && restoreOptions.recentMs
                    ? Date.now() - restoreOptions.recentMs
                    : undefined;

            addNotice('云存储同步配置已保存，开始按分享设置恢复。', 'info');
            void runSyncRestore(mode, { since });
        };
        return () => {
            runSharedSyncRestoreRef.current = null;
        };
    }, [addNotice, runSyncRestore]);

    const handleSyncRestoreMetadata = React.useCallback(() => runSyncRestore('metadata'), [runSyncRestore]);
    const handleRestoreFullHistory = React.useCallback(
        async (options: ImageSyncActionOptions = {}) => {
            const scopeLabel = formatFullHistorySyncScopeLabel(options.since);
            setIsSyncing(true);
            const startedAt = Date.now();
            updateSyncStatus(
                `正在统计${scopeLabel}恢复内容…`,
                {
                    operation: 'restore',
                    mode: 'images',
                    phase: 'download-manifest',
                    startedAt,
                    debug: [
                        createSyncDebugEntry('preview:start', `Preparing restore preview for ${scopeLabel}.`, startedAt)
                    ]
                },
                { operation: 'restore-images', inProgress: true, done: false }
            );
            setError(null);

            try {
                const config = requireSyncConfig();
                if (!config) {
                    setSyncStatus(null);
                    return;
                }
                const context = getSyncContext(config, startedAt);
                const manifestKey = getLatestSyncManifestKey(config);
                const preview = await previewRestoreSnapshot(config, manifestKey, {
                    mode: 'images',
                    force: options.force,
                    since: options.since,
                    onProgress: (r) => {
                        updateSyncStatus(
                            r.phase === 'download-images'
                                ? `正在检查本地已存在图片和源图 ${r.completedImages}/${r.totalImages}`
                                : '正在读取最新快照清单…',
                            { ...context, ...r, manifestKey },
                            { operation: 'restore-images', inProgress: true, done: false }
                        );
                    }
                });
                setSyncStatus(null);
                setPendingImageSyncConfirmation({
                    operation: 'restore',
                    target: 'all',
                    options: { ...options, manifestKey },
                    title: `${options.force ? '强制恢复' : '恢复'}${scopeLabel}？`,
                    description: options.force
                        ? '强制恢复会重新下载范围内的所有远端历史图片和图生文源图，并覆盖本地同名文件。'
                        : '将恢复图片历史和图生文历史对应的图片文件，跳过本地已经存在且内容匹配的内容。',
                    confirmLabel: options.force ? '强制恢复' : '确认恢复',
                    preview
                });
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : '统计完整历史恢复内容失败。';
                updateSyncStatus(
                    '统计完整历史恢复内容失败',
                    {
                        operation: 'restore',
                        mode: 'images',
                        phase: 'download-manifest',
                        startedAt,
                        completedAt: Date.now(),
                        error: message
                    },
                    { operation: 'restore-images', inProgress: false, done: true, success: false }
                );
                setError(message);
                addNotice(message, 'error');
            } finally {
                setIsSyncing(false);
            }
        },
        [addNotice, getSyncContext, requireSyncConfig, updateSyncStatus]
    );

    const handleConfirmImageSync = React.useCallback(() => {
        const pending = pendingImageSyncConfirmation;
        if (!pending) return;

        setPendingImageSyncConfirmation(null);
        if (pending.operation === 'upload') {
            if (pending.target === 'all') {
                void executeSyncUploadFullHistory(pending.options);
                return;
            }
            if (pending.target === 'vision-text') {
                void executeSyncUploadVisionText(pending.options);
                return;
            }
            void executeSyncUploadImages(pending.options);
            return;
        }

        void runSyncRestore('images', pending.options);
    }, [
        executeSyncUploadFullHistory,
        executeSyncUploadImages,
        executeSyncUploadVisionText,
        pendingImageSyncConfirmation,
        runSyncRestore
    ]);

    const scopedImageHistory = React.useMemo(
        () => filterByCreativeWorkspace(history, historyWorkspaceScope),
        [history, historyWorkspaceScope]
    );
    const scopedVisionTextHistory = React.useMemo(
        () => filterByCreativeWorkspace(visionTextHistory, historyWorkspaceScope),
        [historyWorkspaceScope, visionTextHistory]
    );
    const scopedVideoHistory = React.useMemo(
        () => filterByCreativeWorkspace(videoHistory, historyWorkspaceScope),
        [historyWorkspaceScope, videoHistory]
    );
    const workspaceHistoryStats = React.useMemo(
        () => buildWorkspaceHistoryStats({ imageHistory: history, visionTextHistory, videoHistory }),
        [history, videoHistory, visionTextHistory]
    );

    const runningWorkspaceIds = React.useMemo(() => {
        return collectRunningWorkspaceIds({ imageTasks: tasks, videoTasks: videoManager.tasks });
    }, [tasks, videoManager.tasks]);

    const handleCreateCreativeWorkspace = React.useCallback(
        (input: { name: string; description?: string; color?: string }) => {
            const result = creativeWorkspaces.createWorkspace(input);
            if (!result.ok) return result;
            setHistoryWorkspaceScope(result.workspace.id);
            addNotice(t('creativeWorkspaces.notice.created'), 'success');
            return { ok: true as const, workspaceId: result.workspace.id };
        },
        [addNotice, creativeWorkspaces, t]
    );

    const handleCreateCreativeWorkspaceForBatchMove = React.useCallback(
        (input: { name: string; description?: string; color?: string }) => {
            const result = creativeWorkspaces.createWorkspace(input, { activate: false });
            if (!result.ok) return result;
            addNotice(t('creativeWorkspaces.notice.created'), 'success');
            return { ok: true as const, workspaceId: result.workspace.id };
        },
        [addNotice, creativeWorkspaces, t]
    );

    const handleMoveSelectedImageHistoryToWorkspace = React.useCallback(
        async (workspaceId: string, ids: number[]) => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) {
                addNotice(t('history.batchMove.notice.missingWorkspace'), 'error');
                return false;
            }

            const targetName = getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            const result = moveHistoryEntriesToWorkspace(
                history,
                ids.map(String),
                { workspaceId, workspaceNameSnapshot: targetName },
                (entry) => String(entry.timestamp)
            );

            if (result.moved.length === 0) {
                addNotice(
                    result.unchanged.length > 0
                        ? t('history.batchMove.notice.alreadyInTarget')
                        : t('history.batchMove.notice.emptySelection'),
                    'warning'
                );
                return false;
            }

            setHistory(result.entries);
            setSelectedIds(new Set());
            setSelectionMode(false);
            addNotice(
                t('history.batchMove.notice.success', { count: result.moved.length, name: targetName }),
                'success'
            );
            return true;
        },
        [addNotice, creativeWorkspaces.workspaces, defaultWorkspaceName, history, t]
    );

    const handleEnterCreativeWorkspace = React.useCallback(
        (workspaceId: string) => {
            if (!creativeWorkspaces.enterWorkspace(workspaceId)) return;
            setHistoryWorkspaceScope(workspaceId);
            setSelectedIds(new Set());
            setSelectionMode(false);
        },
        [creativeWorkspaces]
    );

    const handleRenameCreativeWorkspace = React.useCallback(
        (workspaceId: string, name: string, description?: string, color?: string) =>
            creativeWorkspaces.renameWorkspace(workspaceId, name, description, color),
        [creativeWorkspaces]
    );

    const handleToggleCreativeWorkspacePinned = React.useCallback(
        (workspaceId: string, pinned: boolean) => {
            creativeWorkspaces.setWorkspacePinned(workspaceId, pinned);
        },
        [creativeWorkspaces]
    );

    const handleArchiveCreativeWorkspace = React.useCallback(
        (workspaceId: string, archived: boolean) => {
            if (!creativeWorkspaces.setWorkspaceArchived(workspaceId, archived)) return;
            if (archived && historyWorkspaceScope === workspaceId) {
                setHistoryWorkspaceScope(DEFAULT_CREATIVE_WORKSPACE_ID);
            }
        },
        [creativeWorkspaces, historyWorkspaceScope]
    );

    const handleDeleteCreativeWorkspace = React.useCallback(
        async (workspaceId: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (!workspace) return { ok: false, reason: 'missing' };

            const plan = buildWorkspaceDeletionPlan({
                workspaceId,
                imageHistory: history,
                visionTextHistory,
                videoHistory,
                runningWorkspaceIds
            });
            if (plan.blockedReasons.length > 0) {
                return { ok: false, reason: plan.blockedReasons[0] };
            }

            const imageTimestampSet = new Set(plan.localImageHistoryTimestamps);
            const visionTextIdSet = new Set(plan.localVisionTextHistoryIds);
            const videoIdSet = new Set(plan.localVideoHistoryIds);
            const imageItemsToDelete = history.filter((item) => imageTimestampSet.has(item.timestamp));
            const visionTextItemsToDelete = visionTextHistory.filter((item) => visionTextIdSet.has(item.id));
            const videoItemsToDelete = videoHistory.filter((item) => videoIdSet.has(item.id));
            const remainingImageHistory = history.filter((item) => !imageTimestampSet.has(item.timestamp));
            const remainingVisionTextHistory = visionTextHistory.filter((item) => !visionTextIdSet.has(item.id));
            const remainingVideoHistory = videoHistory.filter((item) => !videoIdSet.has(item.id));

            const historyAssetReferenceCounts = getHistoryAssetReferenceCounts(
                remainingImageHistory,
                remainingVisionTextHistory
            );
            for (const item of remainingVideoHistory) {
                for (const asset of item.sourceAssets) {
                    if (asset.storageModeUsed === 'url') continue;
                    historyAssetReferenceCounts.set(
                        asset.filename,
                        (historyAssetReferenceCounts.get(asset.filename) ?? 0) + 1
                    );
                }
            }

            const imageOutputRefs = imageItemsToDelete.flatMap((item) =>
                item.images.map((image) => ({
                    filename: image.filename,
                    path: image.path,
                    storageModeUsed: item.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                    size: image.size,
                    mimeType: getImageMimeTypeFromFilename(image.filename),
                    source: 'history-image' as const
                }))
            );
            const videoSourceRefs = videoItemsToDelete.flatMap((item) =>
                item.sourceAssets
                    .filter((asset) => asset.storageModeUsed !== 'url')
                    .map((asset) => ({
                        filename: asset.filename,
                        storageModeUsed: asset.storageModeUsed === 'fs' ? ('fs' as const) : ('indexeddb' as const),
                        mimeType: asset.mimeType,
                        size: asset.size,
                        source: 'uploaded' as const
                    }))
            );
            const deletedHistoryAssetFilenames = await deleteUnreferencedHistoryAssets(
                [
                    ...imageOutputRefs,
                    ...visionTextItemsToDelete.flatMap((item) => item.sourceImages),
                    ...videoSourceRefs
                ],
                historyAssetReferenceCounts,
                {
                    desktopStoragePath: appConfig.imageStoragePath || undefined,
                    passwordHash: clientPasswordHash
                }
            );
            for (const filename of deletedHistoryAssetFilenames) {
                blobUrlStore.delete(filename);
            }

            const videoResultFilenames = videoItemsToDelete.flatMap((item) =>
                item.resultAssets.filter((asset) => asset.storageModeUsed !== 'url').map((asset) => asset.filename)
            );
            const deletedVideoFilenames = await deleteUnreferencedVideoAssets(
                videoResultFilenames,
                getVideoAssetReferenceCounts(remainingVideoHistory)
            );
            for (const filename of deletedVideoFilenames) {
                videoBlobUrlStore.delete(filename);
            }

            const fallbackWorkspaceId =
                creativeWorkspaces.workspaces
                    .filter((item) => item.id !== workspaceId && item.status === 'active')
                    .sort(compareCreativeWorkspacesByDisplayOrder)[0]?.id ?? DEFAULT_CREATIVE_WORKSPACE_ID;

            setHistory(remainingImageHistory);
            setVisionTextHistory(remainingVisionTextHistory);
            setVideoHistory(remainingVideoHistory);
            if (displayedVisionTextHistoryItem && visionTextIdSet.has(displayedVisionTextHistoryItem.id)) {
                setDisplayedVisionTextHistoryItem(null);
            }
            if (displayedVideoHistoryItem && videoIdSet.has(displayedVideoHistoryItem.id)) {
                setDisplayedVideoHistoryItem(null);
            }
            if (
                displayedBatch &&
                imageItemsToDelete.some((item) =>
                    item.images.some((image) =>
                        displayedBatch.some((displayed) => displayed.filename === image.filename)
                    )
                )
            ) {
                setDisplayedBatch(null);
            }
            setSelectedIds((current) => {
                const next = new Set(current);
                for (const timestamp of imageTimestampSet) next.delete(timestamp);
                return next;
            });
            if (historyWorkspaceScope === workspaceId) {
                setHistoryWorkspaceScope(fallbackWorkspaceId);
            }

            const removed = creativeWorkspaces.removeWorkspaceMetadata(workspaceId);
            if (!removed) return { ok: false, reason: 'missing' };
            addNotice(t('creativeWorkspaces.notice.deleted'), 'success');
            return { ok: true };
        },
        [
            addNotice,
            appConfig.imageStoragePath,
            clientPasswordHash,
            creativeWorkspaces,
            displayedBatch,
            displayedVideoHistoryItem,
            displayedVisionTextHistoryItem,
            history,
            historyWorkspaceScope,
            runningWorkspaceIds,
            t,
            videoHistory,
            visionTextHistory
        ]
    );

    const creativeWorkspacesPanelProps = {
        workspaces: creativeWorkspaces.workspaces,
        activeWorkspaceId: creativeWorkspaces.activeWorkspaceId,
        historyScope: historyWorkspaceScope,
        statsByWorkspaceId: workspaceHistoryStats,
        onCreateWorkspace: handleCreateCreativeWorkspace,
        onEnterWorkspace: handleEnterCreativeWorkspace,
        onRenameWorkspace: handleRenameCreativeWorkspace,
        onToggleWorkspacePinned: handleToggleCreativeWorkspacePinned,
        onArchiveWorkspace: handleArchiveCreativeWorkspace,
        onDeleteWorkspace: handleDeleteCreativeWorkspace,
        onHistoryScopeChange: setHistoryWorkspaceScope
    };

    const getHistoryWorkspaceLabel = React.useCallback(
        (entry: { workspaceId?: string; workspaceNameSnapshot?: string }) => {
            const workspaceId = getScopedWorkspaceId(entry);
            const workspace = creativeWorkspaces.workspaces.find((item) => item.id === workspaceId);
            if (workspace) return getCreativeWorkspaceDisplayName(workspace, defaultWorkspaceName);
            return (
                getWorkspaceNameSnapshotDisplayName(workspaceId, entry.workspaceNameSnapshot, defaultWorkspaceName) ??
                workspaceId
            );
        },
        [creativeWorkspaces.workspaces, defaultWorkspaceName]
    );

    const batchPreviewPlan = batchPlanDraft?.preview ?? null;
    const batchPreviewSource = batchPlanDraft?.source ?? 'ai-plan';
    const batchPreviewImageEditPlan = isBatchImageEditPlan(batchPreviewPlan) ? batchPreviewPlan : null;
    const batchPreviewIsImageEditBatch = Boolean(batchPreviewImageEditPlan);
    const batchPreviewWantsSourceImages = Boolean(
        batchPreviewPlan && (batchPreviewIsImageEditBatch || batchPreviewPlan.sourceImageCount > 0)
    );
    const batchPreviewFormSnapshot = buildCurrentBatchFormSnapshot();
    const batchPreviewModelId = batchPreviewFormSnapshot.model;
    const batchPreviewModelDefinition = getImageModel(
        batchPreviewModelId as EditingFormData['model'],
        appConfig.customImageModels
    );
    const batchPreviewCompatibilityError = (() => {
        if (!batchPreviewPlan) return null;

        if (batchPreviewIsImageEditBatch) {
            if (!batchPreviewImageEditPlan || !batchImageEditRuntime || batchImageEditRuntime.inputs.length === 0) {
                return t('batch.imageEdit.error.filesMissing');
            }
            if (!batchPreviewModelDefinition.supportsEditing) {
                return t('batch.error.editUnsupported');
            }
            if (batchPreviewImageEditPlan.sharedReferenceImageCount > 0 && editImageFiles.length === 0) {
                return t('batch.error.sourceImagesMissing');
            }

            const runtimeInputById = new Map(batchImageEditRuntime.inputs.map((input) => [input.id, input]));
            const imageReferenceConstraints = getImageReferenceConstraints(batchPreviewFormSnapshot.model, {
                customImageModels: appConfig.customImageModels,
                outputCount: batchPreviewFormSnapshot.n
            });
            for (const task of batchPreviewImageEditPlan.tasks) {
                if (!task.enabled || !task.prompt.trim()) continue;
                const runtimeInput = runtimeInputById.get(task.inputImageId);
                if (!runtimeInput) return t('batch.imageEdit.error.filesMissing');
                const validation = validateImageReferenceFiles(
                    [runtimeInput.file, ...editImageFiles],
                    imageReferenceConstraints
                );
                if (!validation.valid) {
                    return getImageReferenceNotice(validation.issue);
                }
            }

            return null;
        }

        if (!batchPreviewWantsSourceImages) return null;
        if (editImageFiles.length === 0) return t('batch.error.sourceImagesMissing');
        return batchPreviewModelDefinition.supportsEditing ? null : t('batch.error.editUnsupported');
    })();
    const batchOutputError =
        batchPlanPreviewError ||
        batchPreviewCompatibilityError ||
        (batchPreviewPlan && batchDisabledByShare ? t('batch.error.disabledByShare') : null);

    return (
        <WorkbenchShell
            t={t}
            isGlobalDragOver={isGlobalDragOver}
            workspace={{
                left: {
                    tab: leftWorkspacePanelTab,
                    active: leftWorkspacePanelActive,
                    collapsed: leftWorkspacePanelCollapsed,
                    widthPx: leftWorkspacePanelWidth
                },
                right: {
                    tab: rightWorkspacePanelTab,
                    active: rightWorkspacePanelActive,
                    collapsed: rightWorkspacePanelCollapsed,
                    widthPx: rightWorkspacePanelWidth
                },
                currentSourceFiles: editImageFiles,
                creativeWorkspacesPanelProps,
                featureMenuRightBoundary: workspaceFeatureMenuRightBoundary,
                onPanelTabChange: handleWorkspacePanelTabChange,
                onPanelClose: handleWorkspacePanelClose,
                onPanelCollapseChange: handleWorkspacePanelCollapseChange,
                onPanelWidthChange: handleWorkspacePanelWidthChange,
                onPanelResizeEnd: handleWorkspacePanelResizeEnd,
                onPanelReset: handleWorkspacePanelReset,
                onUseAssetLibraryFiles: handleUseAssetLibraryFiles,
                onOpenAssetLibrarySurface: handleOpenAssetLibrarySurface
            }}
            header={{
                onConfigChange: handleConfigChange,
                settingsOpenTarget,
                promoProfileId
            }}
            dialogs={{
                password: {
                    isOpen: isPasswordDialogOpen,
                    onOpenChange: setIsPasswordDialogOpen,
                    onSave: handleSavePassword,
                    title: passwordDialogContext === 'retry' ? '需要密码认证' : '设置密码',
                    description:
                        passwordDialogContext === 'retry'
                            ? '服务器需要密码，或之前输入的密码不正确。请输入密码以继续。'
                            : '为 API 请求设置密码。'
                },
                secureShare: {
                    open: Boolean(secureSharePayload) && !secureShareDismissed && !isAutoUnlockingSecureShare,
                    isUnlocking: isUnlockingSecureShare,
                    errorMessage: secureShareError,
                    onUnlock: handleSecureShareUnlock,
                    shareId: secureSharePayload ?? undefined,
                    setDismissed: setSecureShareDismissed,
                    setErrorMessage: setSecureShareError
                },
                sharedConfigChoice: pendingSharedConfigChoice,
                onUseSharedConfigTemporarily: handleUseSharedConfigTemporarily,
                onSaveSharedConfigLocally: handleSaveSharedConfigLocally,
                onIgnoreSharedConfig: handleIgnoreSharedConfig,
                sharedSyncConfigChoice: pendingSharedSyncConfigChoice,
                onSaveSharedSyncConfigOnly: handleSaveSharedSyncConfigOnly,
                onSaveSharedSyncConfigAndRestore: handleSaveSharedSyncConfigAndRestore,
                onIgnoreSharedSyncConfig: handleIgnoreSharedSyncConfig,
                batchPlanning: {
                    open: isBatchPlannerOpen,
                    onOpenChange: setIsBatchPlannerOpen,
                    currentPrompt: batchPlannerPrompt,
                    currentSourceImageCount: editImageFiles.length,
                    currentSourceImageNames: currentBatchSourceImageNames,
                    isPlanning: isBatchPlanning,
                    onPlan: handlePlanBatch,
                    onLocalPlan: handleLocalBatchPlan,
                    onRecoverPrompt: handleRecoverBatchPrompt,
                    batchFeature: batchFeatureConfig,
                    hasBatchPlanningModel,
                    onOpenBatchSettings: handleOpenBatchSettings
                },
                assetLibrary: {
                    open: assetLibraryOpen,
                    onOpenChange: setAssetLibraryOpen,
                    initialTab: assetLibraryInitialTab,
                    currentSourceFiles: editImageFiles,
                    onUseAssetFiles: handleUseAssetLibraryFiles
                },
                creativeWorkspaces: {
                    open: creativeWorkspacesOpen,
                    onOpenChange: setCreativeWorkspacesOpen,
                    ...creativeWorkspacesPanelProps
                },
                featureMenu: {
                    onOpenAssetLibrary: handleOpenAssetLibrarySurface,
                    onOpenCreativeWorkspaces: handleOpenCreativeWorkspacesSurface,
                    rightBoundaryPx: workspaceFeatureMenuRightBoundary
                },
                syncConfirmation: {
                    pending: pendingImageSyncConfirmation,
                    onPendingChange: setPendingImageSyncConfirmation,
                    onConfirm: handleConfirmImageSync
                },
                largeBatchConfirmation: {
                    count: pendingLargeBatchConfirmCount,
                    title: t('batch.largeConfirm.title'),
                    description: t('batch.largeConfirm.description', {
                        count: pendingLargeBatchConfirmCount,
                        threshold: batchFeatureConfig.confirmLargeBatchThreshold
                    }),
                    cancelLabel: t('batch.largeConfirm.cancel'),
                    confirmLabel: t('batch.largeConfirm.confirm'),
                    onCancel: () => setPendingLargeBatchConfirmCount(0),
                    onConfirm: submitBatchPlanPreview
                },
                batchDelete: {
                    pendingBatchDelete,
                    onPendingBatchDeleteChange: setPendingBatchDelete,
                    batchDeleteRemoteWithLocal,
                    onBatchDeleteRemoteWithLocalChange: setBatchDeleteRemoteWithLocal,
                    showRemoteDeleteOption,
                    onConfirmBatchDelete: confirmBatchDelete,
                    visionTextItemToDeleteConfirm,
                    dialogCheckboxStateSkipConfirm,
                    onDialogCheckboxStateSkipConfirmChange: setDialogCheckboxStateSkipConfirm,
                    onCancelVisionTextDeletion: handleCancelVisionTextDeletion,
                    onConfirmVisionTextDeletion: handleConfirmVisionTextDeletion,
                    pendingVisionTextBatchDeleteIds,
                    onPendingVisionTextBatchDeleteIdsChange: setPendingVisionTextBatchDeleteIds,
                    onConfirmVisionTextBatchDelete: confirmVisionTextBatchDelete
                },
                clearHistory: {
                    open: isClearHistoryDialogOpen,
                    onOpenChange: (open) => {
                        setIsClearHistoryDialogOpen(open);
                        if (!open) setClearHistoryRemoteWithLocal(false);
                    },
                    onConfirm: handleConfirmClearHistory,
                    isIndexedDBMode: effectiveStorageModeClient === 'indexeddb',
                    showRemoteDeleteOption,
                    deleteRemoteValue: clearHistoryRemoteWithLocal,
                    onDeleteRemoteChange: setClearHistoryRemoteWithLocal
                },
                clearVisionTextHistory: {
                    open: isClearVisionTextHistoryDialogOpen,
                    onOpenChange: setIsClearVisionTextHistoryDialogOpen,
                    onConfirm: handleConfirmClearVisionTextHistory,
                    isIndexedDBMode: false,
                    title: '重大操作：清空图生文历史',
                    description:
                        '此操作将永久删除所有图生文结果及未被其他历史引用的源图数据，不可撤销。图片生成历史不会受到影响。',
                    confirmLabel: '清空历史'
                }
            }}
            generationAnnouncement={generationAnnouncement}
            editingFormRef={editingFormRef}
            editingFormProps={{
                onSubmit: handleEditSubmit,
                isPasswordRequiredByBackend,
                clientPasswordHash,
                onOpenPasswordDialog: handleOpenPasswordDialog,
                editModel,
                setEditModel,
                providerInstanceId,
                setProviderInstanceId,
                videoCatalogEntryId,
                setVideoCatalogEntryId,
                taskMode,
                setTaskMode,
                visionTextProviderInstanceId,
                setVisionTextProviderInstanceId,
                visionTextModelId,
                setVisionTextModelId,
                visionTextTaskType,
                setVisionTextTaskType,
                visionTextDetail,
                setVisionTextDetail,
                visionTextResponseFormat,
                setVisionTextResponseFormat,
                visionTextStreamingEnabled,
                setVisionTextStreamingEnabled,
                visionTextStructuredOutputEnabled,
                setVisionTextStructuredOutputEnabled,
                visionTextMaxOutputTokens,
                setVisionTextMaxOutputTokens,
                visionTextSystemPrompt,
                setVisionTextSystemPrompt,
                visionTextApiCompatibility,
                setVisionTextApiCompatibility,
                imageFiles: editImageFiles,
                sourceImagePreviewUrls: editSourceImagePreviewUrls,
                setImageFiles: setEditImageFiles,
                setSourceImagePreviewUrls: setEditSourceImagePreviewUrls,
                maxImages: editReferenceImageConstraints.maxImages,
                editN,
                setEditN,
                editSize,
                setEditSize,
                scenarioSelectedEditSize,
                setScenarioSelectedEditSize,
                editCustomWidth,
                setEditCustomWidth,
                editCustomHeight,
                setEditCustomHeight,
                editQuality,
                setEditQuality,
                outputFormat,
                setOutputFormat,
                compression,
                setCompression,
                background,
                setBackground,
                moderation,
                setModeration,
                editBrushSize,
                setEditBrushSize,
                editShowMaskEditor,
                setEditShowMaskEditor,
                editGeneratedMaskFile,
                setEditGeneratedMaskFile,
                editIsMaskSaved,
                setEditIsMaskSaved,
                editOriginalImageSize,
                setEditOriginalImageSize,
                editDrawnPoints,
                setEditDrawnPoints,
                editMaskPreviewUrl,
                setEditMaskPreviewUrl,
                enableStreaming,
                setEnableStreaming,
                partialImages,
                setPartialImages,
                promptHistoryLimit: appConfig.promptHistoryLimit,
                customImageModels: appConfig.customImageModels,
                appConfig,
                clientDirectLinkPriority,
                shareApiKey,
                shareApiBaseUrl,
                shareProviderInstanceId,
                shareProviderLabel,
                promoProfileId,
                batchDisabledByShare,
                onOpenBatchPlanner: handleOpenBatchPlanner,
                onOpenVisionTextSettings: handleOpenVisionTextSettings,
                onOpenPromptPolishSettings: handleOpenPromptPolishSettings,
                onPromptSettled: setSettledEditPrompt
            }}
            activeWorkspaceStatus={{
                key: activeCreativeWorkspace.id,
                name: activeWorkspaceDisplayName,
                openLabel: t('creativeWorkspaces.status.open'),
                onOpen: () => handleOpenCreativeWorkspacesSurface('default')
            }}
            showcaseAttribution={
                showcaseAttribution
                    ? {
                          topic: showcaseAttribution.topicTitle,
                          showcaseCase: showcaseAttribution.caseTitle,
                          onOpen: () => {
                              window.location.assign(
                                  `/topics?topic=${encodeURIComponent(showcaseAttribution.topicSlug)}&case=${encodeURIComponent(showcaseAttribution.caseSlug)}`
                              );
                          },
                          onClear: () => setShowcaseAttribution(null)
                      }
                    : null
            }
            outputAnchorRef={imageOutputAnchorRef}
            errorState={{
                error,
                displayedMessage: displayedErrorMessage,
                guidanceTarget: errorGuidanceTarget,
                onConfigureGuidance: openConfigurationGuidanceTarget,
                onDismiss: handleDismissError
            }}
            batchOutput={{
                plan: batchPreviewPlan,
                isLoading: isBatchPlanning,
                error: batchOutputError,
                onPlanChange: handleBatchPlanChange,
                onRegenerate: handleRegenerateBatchPlan,
                onConfirm: handleConfirmBatchPlan,
                onDismiss: handleDismissBatchPlan,
                onConfigureError: handleOpenBatchSettings,
                confirmDisabled: Boolean(batchPreviewCompatibilityError || batchDisabledByShare),
                canRegenerate: batchPreviewSource === 'ai-plan' && !batchDisabledByShare,
                imageEditRuntime: batchImageEditRuntime
            }}
            videoOutput={{
                shouldShow: !displayedBatch && shouldShowVideoOutput,
                task: displayedVideoTask,
                onCancel: (jobId) => void videoManager.cancel(jobId),
                onDismiss: (jobId) => {
                    if (activeVideoTask?.jobId === jobId) {
                        void videoManager.dismiss(jobId);
                        return;
                    }
                    setDisplayedVideoHistoryItem(null);
                },
                onConfigureError: handleOpenVideoSettings
            }}
            textOutput={{
                shouldShow:
                    !displayedBatch &&
                    Boolean(displayedVisionTextHistoryItem || selectedTask?.mode === 'image-to-text'),
                text: outputText,
                structured: outputStructured,
                isLoading: outputIsLoading,
                taskStartedAt: selectedTask?.startedAt,
                sourceLabel: outputSourceLabel,
                createdAt: outputCreatedAt,
                durationMs: outputDurationMs,
                usage: outputUsage,
                isHistoryReplay: Boolean(displayedVisionTextHistoryItem),
                onSendToGenerator: handleSendTextToGenerator,
                onReplacePrompt: handleReplacePromptFromText,
                onAppendPrompt: handleAppendPromptFromText
            }}
            imageOutput={{
                imageBatch: outputBatch,
                viewMode: displayedBatch ? (displayedBatch.length > 1 ? 'grid' : 0) : imageOutputView,
                onViewChange: setImageOutputView,
                altText: 'Generated image output',
                isLoading: outputIsLoading,
                taskStartedAt: selectedTask?.startedAt,
                onSendToEdit: handleSendToEdit,
                currentMode: outputMode === 'edit' ? 'edit' : 'generate',
                baseImagePreviewUrl: editSourceImagePreviewUrls[0] || null,
                streamingPreviewImages: outputStreaming
            }}
            taskTracker={{
                tasks,
                onCancel: handleTaskCancelOrDismiss,
                onRetry: handleTaskRetry,
                onRetryAllFailed: handleRetryAllFailedTasks,
                onClearFailed: handleClearFailedTasks,
                onConfigureError: openConfigurationGuidanceTarget,
                onSelectTask: (id) => {
                    setSelectedTaskId(id);
                    setDisplayedBatch(null);
                    setDisplayedVisionTextHistoryItem(null);
                },
                selectedTaskId: selectedTaskId || undefined,
                maxConcurrent: appConfig.maxConcurrentTasks || 3
            }}
            promoProfileId={promoProfileId}
            showcaseGuide={{
                open: showcaseGuideOpen,
                topic: showcaseGuideTopic,
                showcaseCase: showcaseGuideCase,
                currentPrompt: getWorkbenchPrompt(),
                currentSourceImageCount: editImageFiles.length,
                compatibility: showcaseModelCompatibility,
                modelLabel: editModelDefinition.label,
                recommendedModelLabels: showcaseRecommendedModels,
                history,
                getHistoryImageSrc: getImageSrc,
                onLoadHistoryImage: loadShowcaseHistoryImage,
                onOpenChange: (open) => {
                    setShowcaseGuideOpen(open);
                    if (!open) {
                        setShowcaseGuideTopic(null);
                        setShowcaseGuideCase(null);
                    }
                },
                onOpenModelSettings: () => {
                    setShowcaseGuideOpen(false);
                    openConfigurationGuidanceTarget(
                        getConfigurationGuidanceTarget('image', {
                            intent: 'select-task-model',
                            taskCapability:
                                showcaseGuideCase?.recipe.taskMode === 'image-edit' ? 'image.edit' : 'image.generate'
                        })
                    );
                },
                onConfirm: handleApplyShowcaseGuide
            }}
            historyPanel={{
                history: scopedImageHistory,
                visionTextHistory: scopedVisionTextHistory,
                videoHistory: scopedVideoHistory,
                showWorkspaceBadges: historyWorkspaceScope === ALL_CREATIVE_WORKSPACES_ID,
                getWorkspaceLabel: getHistoryWorkspaceLabel,
                activeHistoryTab,
                onHistoryTabChange: setActiveHistoryTab,
                exampleHistory: showExampleHistory ? visibleExampleHistory : undefined,
                onSelectImage: handleHistorySelect,
                onSelectVisionTextHistory: (item) => void handleVisionTextHistorySelect(item),
                onSelectVideoHistory: handleVideoHistorySelect,
                onDeleteVisionTextHistoryRequest: handleDeleteVisionTextHistoryRequest,
                onDeleteSelectedVisionTextHistory: handleDeleteSelectedVisionTextHistory,
                onMoveSelectedVisionTextHistory: handleMoveSelectedVisionTextHistoryToWorkspace,
                onClearVisionTextHistory: handleClearVisionTextHistory,
                onDeleteVideoHistoryRequest: handleDeleteVideoHistoryRequest,
                onDeleteSelectedVideoHistory: handleDeleteSelectedVideoHistory,
                onMoveSelectedVideoHistory: handleMoveSelectedVideoHistoryToWorkspace,
                onClearVideoHistory: handleClearVideoHistory,
                onCopyVideoPrompt: handleCopyVideoPrompt,
                onCopyVideoTaskId: handleCopyVideoTaskId,
                onRegenerateVideoHistory: handleRegenerateVideoHistory,
                onRestoreVideoHistoryToWorkbench: restoreVideoHistoryToWorkbench,
                onSendVisionTextHistoryToGenerator: handleSendTextToGenerator,
                onReplacePromptFromVisionTextHistory: handleReplacePromptFromText,
                onAppendPromptFromVisionTextHistory: handleAppendPromptFromText,
                onClearHistory: handleOpenClearHistoryDialog,
                getImageSrc,
                getVisionTextSourceImageSrc,
                onSendToEdit: handleSendToEdit,
                onDeleteExampleItem: handleDeleteExampleHistoryItem,
                onDeleteItemRequest: handleRequestDeleteItem,
                itemPendingDeleteConfirmation: itemToDeleteConfirm,
                onConfirmDeletion: handleConfirmDeletion,
                onCancelDeletion: handleCancelDeletion,
                deletePreferenceDialogValue: dialogCheckboxStateSkipConfirm,
                onDeletePreferenceDialogChange: setDialogCheckboxStateSkipConfirm,
                showRemoteDeleteOption,
                deleteRemoteDialogValue: deleteRemoteWithLocal,
                onDeleteRemoteDialogChange: setDeleteRemoteWithLocal,
                selectionMode,
                selectedIds,
                onSelectItem: handleSelectItem,
                onSelectAll: handleSelectAll,
                onReplaceSelectedItems: handleReplaceSelectedItems,
                onToggleSelectionMode: handleToggleSelectionMode,
                onDownloadSingle: handleDownloadSingle,
                onDownloadAllSelected: handleDownloadAllSelected,
                workspaces: creativeWorkspaces.workspaces,
                currentWorkspaceScope: historyWorkspaceScope,
                onCreateWorkspaceForBatchMove: handleCreateCreativeWorkspaceForBatchMove,
                onMoveSelectedHistoryItems: handleMoveSelectedImageHistoryToWorkspace,
                onDeleteSelected: handleDeleteSelected,
                onCancelSelection: handleCancelSelection,
                onSyncUploadMetadata: showCloudSyncFeatures ? handleSyncUploadMetadata : undefined,
                onSyncUploadFull: showCloudSyncFeatures ? handleSyncFullHistoryUpload : undefined,
                onSyncRestoreMetadata: showCloudSyncFeatures ? handleSyncRestoreMetadata : undefined,
                onSyncRestoreImages: showCloudSyncFeatures ? handleRestoreFullHistory : undefined,
                onSyncHistoryItem: showCloudSyncFeatures ? handleSyncHistoryItem : undefined,
                onSyncSelectedHistoryItems: showCloudSyncFeatures ? handleSyncSelectedHistoryItems : undefined,
                onSyncVisionTextHistoryItem: showCloudSyncFeatures ? handleSyncVisionTextHistoryItem : undefined,
                onSyncSelectedVisionTextHistory: showCloudSyncFeatures
                    ? handleSyncSelectedVisionTextHistory
                    : undefined,
                onSyncVisionTextHistoryFull: undefined,
                onRestoreVisionTextHistory: undefined,
                syncAutoSyncEnabled: Boolean(syncConfig?.autoSync.enabled),
                onSyncAutoSyncChange: showCloudSyncFeatures ? handleSyncAutoSyncChange : undefined,
                isSyncing,
                syncStatus
            }}
        />
    );
}
