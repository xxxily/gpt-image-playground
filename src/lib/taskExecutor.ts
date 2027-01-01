import { accountFetchResponse, getAccountClientRuntime } from '@/lib/account-client';
import { formatApiError, hasApiErrorPayload } from '@/lib/api-error';
import { loadConfig } from '@/lib/config';
import { calculateApiCost, type GptImageModel } from '@/lib/cost-utils';
import { db } from '@/lib/db';
import { desktopProxyConfigFromAppConfig, type DesktopProxyConfig } from '@/lib/desktop-config';
import { appendDesktopAppGuidance, isLikelyWebDirectAccessError } from '@/lib/desktop-guidance';
import { invokeDesktopCommand, invokeDesktopStreamingCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import { generateId } from '@/lib/id';
import {
    formatImageReferenceValidationIssue,
    getImageReferenceConstraints,
    validateImageReferenceFiles
} from '@/lib/image-reference-limits';
import {
    importAccountManagedTaskResult,
    importManagedTaskResult,
    queryAccountManagedTaskStatuses,
    queryManagedTaskStatusBatched,
    resolveManagedTaskExecutionRequest,
    submitAccountManagedTaskRequest,
    submitManagedTaskRequest
} from '@/lib/managed-task-client';
import {
    createManagedTaskPromptPreview,
    hashManagedTaskText,
    updateManagedTaskClientRecord,
    upsertManagedTaskClientRecord
} from '@/lib/managed-task-records';
import type {
    ManagedGenerationTaskType,
    ManagedTaskBatchMetadata,
    ManagedTaskClientRecord,
    ManagedTaskEndpointDescriptor,
    ManagedTaskHistoryParams,
    ManagedTaskInputAssetDescriptor,
    ManagedTaskModelDescriptor,
    ManagedTaskStatus,
    ManagedTaskStatusResponse
} from '@/lib/managed-task-types';
import { getImageModel, getModelProvider, type StoredCustomImageModel } from '@/lib/model-registry';
import type { ImageComplexityOption, ImageOutputFormatOption, ImageQualityOption } from '@/lib/models';
import {
    executeImageProtocol,
    executeImageProtocolStream,
    getOfficialDefaultBaseUrlForProtocol,
    mapImageProtocolToProviderFamily,
    mapImageProtocolToProviderKind,
    resolveImageExecutionProtocol,
    type ImageExecutionProtocol,
    type ImageProtocolRequest,
    type ResolvedExecutionTarget,
    type SerializedEndpointPayload
} from '@/lib/protocols';
import { getProviderCredentialConfig, getProviderDefaultBaseUrl } from '@/lib/provider-config';
import {
    extractCustomImageModelsFromCatalog,
    findImageEndpoint,
    findModelCatalogEntry,
    getCatalogEntryId,
    type ModelTaskCapability,
    type ProviderEndpointSource,
    type ProviderKind,
    type ProviderProtocol
} from '@/lib/provider-model-catalog';
import { mergeProviderOptions, type ProviderOptions } from '@/lib/provider-options';
import type { ProviderUsage } from '@/lib/provider-types';
import { getOpenAICompatibleProviderDefaults } from '@/lib/providers/openai-compatible-presets';
import type { ShowcaseAttribution } from '@/lib/showcase';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import {
    executeVisionTextDesktopProxyRequest,
    executeVisionTextTask,
    executeVisionTextWebProxyRequest,
    type VisionTextTaskExecutionParams,
    type VisionTextTaskResult
} from '@/lib/vision-text-executor';
import type { WorkspaceTaskScope } from '@/types/creative-workspace';
import type {
    HistoryMetadata,
    ImageBackground,
    ImageModeration,
    ImageOutputFormat,
    ImageQuality,
    ImageStorageMode
} from '@/types/history';

export type TaskExecutionParams = {
    connectionMode: 'proxy' | 'direct';
    clientTaskId?: string;
    target?: ResolvedExecutionTarget;
    providerInstanceId?: string;
    providerEndpointSource?: ProviderEndpointSource;
    providerEndpointName?: string;
    providerEndpointProvider?: ProviderKind;
    providerEndpointProtocol?: ProviderProtocol;
    apiKey?: string;
    apiBaseUrl?: string;
    customImageModels?: StoredCustomImageModel[];
    providerOptions?: ProviderOptions;
    imageStorageMode: 'fs' | 'indexeddb' | 'auto';
    imageStoragePath?: string;

    mode: 'generate' | 'edit';
    model: GptImageModel;
    prompt: string;
    n: number;
    size?: string;
    quality?: ImageQualityOption;
    complexity?: ImageComplexityOption;
    output_format?: ImageOutputFormatOption;
    output_compression?: number;
    background?: 'transparent' | 'opaque' | 'auto';
    moderation?: 'low' | 'auto';

    editImages?: File[];
    editMaskFile?: File | null;
    workspaceScope?: WorkspaceTaskScope;
    showcaseAttribution?: ShowcaseAttribution;
    batchMetadata?: ManagedTaskBatchMetadata;
    managedTaskRecord?: ManagedTaskClientRecord;

    enableStreaming: boolean;
    partialImages: 1 | 2 | 3;

    onProgress?: (progress: TaskProgress) => void;
    signal?: AbortSignal;
};

export type TaskProgress =
    | { type: 'streaming_partial'; index: number; b64_json: string }
    | { type: 'streaming_complete'; imageCount: number; data: CompletedImage[] }
    | {
          type: 'managed_task_status';
          managedTaskId: string;
          taskServiceId: string;
          taskServiceName?: string;
          status: ManagedTaskStatus;
      };

export type CompletedImage = {
    filename: string;
    b64_json?: string;
    path?: string;
    output_format: string;
    size?: number;
};

export type TaskResult = {
    images: { path: string; filename: string; size?: number }[];
    historyEntry: HistoryMetadataEntry;
    durationMs: number;
};

export type HistoryMetadataEntry = HistoryMetadata;

export type TaskError = string;

export type ImageToTextExecutionParams = VisionTextTaskExecutionParams;
export type ImageToTextTaskResult = VisionTextTaskResult;

type ProxyImagesResponse = {
    images: CompletedImage[];
    usage?: ProviderUsage;
};

type DesktopProxyProvider = 'openai' | 'google' | 'sensenova' | 'seedream';

type DesktopProxyImageFile = {
    name: string;
    mimeType: string;
    bytes: number[];
};

type DesktopProxyImagesRequest = {
    mode: 'generate' | 'edit';
    model: string;
    prompt: string;
    n: number;
    size?: string;
    quality?: string;
    complexity?: string;
    outputFormat?: string;
    outputCompression?: number;
    background?: string;
    moderation?: string;
    endpoint: SerializedEndpointPayload;
    protocol: ImageExecutionProtocol;
    provider: DesktopProxyProvider;
    apiKey?: string;
    apiBaseUrl?: string;
    providerOptions: ProviderOptions;
    editImages: DesktopProxyImageFile[];
    editMaskFile?: DesktopProxyImageFile;
    enableStreaming: boolean;
    partialImages: 1 | 2 | 3;
    proxyConfig?: DesktopProxyConfig;
    debugMode?: boolean;
};

type DesktopProxyError = {
    message?: string;
    status?: number;
};

type DesktopLocalImageSaveResult = {
    path: string;
    filename: string;
};

type DesktopStreamingEventPayload = {
    eventType: string;
    data: Record<string, unknown>;
};

type ResolvedImageTaskContext = {
    target: ResolvedExecutionTarget & { protocol: ImageExecutionProtocol };
    family: DesktopProxyProvider;
    customImageModels: StoredCustomImageModel[];
    modelDefinition: ReturnType<typeof getImageModel>;
    endpointName?: string;
};

function isProxyImagesResponse(value: unknown): value is ProxyImagesResponse {
    if (typeof value !== 'object' || value === null) return false;
    const record = value as { images?: unknown };
    return Array.isArray(record.images) && record.images.length > 0;
}

function getMimeTypeFromFormat(format: string): string {
    if (format === 'jpeg') return 'image/jpeg';
    if (format === 'webp') return 'image/webp';
    if (format === 'svg') return 'image/svg+xml';
    if (format === 'gif') return 'image/gif';
    return 'image/png';
}

function normalizeImageOutputFormat(value: string | undefined): ImageOutputFormat {
    if (value === 'jpeg' || value === 'webp' || value === 'png') return value;
    return 'png';
}

function normalizeHistoryImageQuality(value: ImageQualityOption | undefined): ImageQuality {
    return (value ?? 'auto') as ImageQuality;
}

function toSerializedEndpoint(target: ResolvedExecutionTarget): SerializedEndpointPayload {
    return {
        ...(target.endpointId ? { id: target.endpointId, endpointId: target.endpointId } : {}),
        ...(target.source ? { source: target.source } : {}),
        provider: target.provider,
        protocol: target.protocol,
        ...(target.apiBaseUrl ? { apiBaseUrl: target.apiBaseUrl } : {}),
        ...(target.apiKey ? { apiKey: target.apiKey } : {}),
        rawModelId: target.rawModelId,
        capability: target.capability
    };
}

function resolveImageTaskContext(params: TaskExecutionParams): ResolvedImageTaskContext {
    const cfg = loadConfig();
    const customImageModels =
        params.customImageModels ?? extractCustomImageModelsFromCatalog(cfg.providerEndpoints, cfg.modelCatalog);
    const modelDefinition = getImageModel(params.model, customImageModels);
    const capability: ModelTaskCapability = params.mode === 'edit' ? 'image.edit' : 'image.generate';

    const accountManaged =
        params.target?.source === 'account-managed' || params.providerEndpointSource === 'account-managed';

    if (accountManaged) {
        const protocol = resolveImageExecutionProtocol({
            protocol: params.target?.protocol ?? params.providerEndpointProtocol,
            provider: params.target?.provider ?? params.providerEndpointProvider ?? getModelProvider(params.model, customImageModels)
        });
        const family = mapImageProtocolToProviderFamily(protocol);
        return {
            target: {
                endpointId: params.target?.endpointId ?? params.providerInstanceId ?? 'account-managed',
                source: 'account-managed',
                provider: params.target?.provider ?? params.providerEndpointProvider ?? 'openai-compatible',
                protocol,
                apiBaseUrl: '',
                apiKey: '',
                rawModelId: params.target?.rawModelId ?? params.model,
                capability
            },
            family,
            customImageModels,
            modelDefinition,
            endpointName: params.providerEndpointName
        };
    }

    const inferredProvider = getModelProvider(params.model, customImageModels);
    const protocol = resolveImageExecutionProtocol({
        protocol: params.target?.protocol ?? params.providerEndpointProtocol,
        provider: params.target?.provider ?? params.providerEndpointProvider ?? inferredProvider
    });
    const family = mapImageProtocolToProviderFamily(protocol);
    const requestedEndpointId = params.target?.endpointId ?? params.providerInstanceId ?? modelDefinition.instanceId;
    const endpointFromConfig = findImageEndpoint(cfg.providerEndpoints, family, requestedEndpointId || undefined);

    const explicitApiKey =
        params.target?.apiKey?.trim() || (family === 'openai' ? params.apiKey?.trim() : undefined) || undefined;
    const explicitApiBaseUrl =
        params.target?.apiBaseUrl?.trim() || (family === 'openai' ? params.apiBaseUrl?.trim() : undefined) || undefined;
    const providerConfig = getProviderCredentialConfig(
        cfg,
        family,
        endpointFromConfig?.id ?? requestedEndpointId,
        {
            apiKey: explicitApiKey,
            apiBaseUrl: explicitApiBaseUrl
        }
    );

    return {
        target: {
            endpointId: endpointFromConfig?.id || providerConfig.providerInstanceId || requestedEndpointId || undefined,
            source: params.target?.source ?? endpointFromConfig?.source ?? 'external-local',
            provider:
                params.target?.provider ||
                endpointFromConfig?.provider ||
                params.providerEndpointProvider ||
                mapImageProtocolToProviderKind(protocol),
            protocol,
            apiBaseUrl: providerConfig.apiBaseUrl || endpointFromConfig?.apiBaseUrl || '',
            apiKey: providerConfig.apiKey || '',
            rawModelId: params.target?.rawModelId || params.model,
            capability
        },
        family,
        customImageModels,
        modelDefinition,
        endpointName: params.providerEndpointName || endpointFromConfig?.name || providerConfig.providerInstanceName
    };
}

function getManagedTaskAppInstanceId(): string {
    const fallback = 'web';
    if (typeof window === 'undefined') return fallback;
    const key = STORAGE_KEYS.managedTaskAppInstanceId;
    try {
        const existing = window.localStorage.getItem(key);
        if (existing) return existing;
        const next = generateId('app');
        window.localStorage.setItem(key, next);
        return next;
    } catch {
        return fallback;
    }
}

function getManagedTaskClientSource(): 'web' | 'tauri-desktop' | 'tauri-mobile' {
    const runtime = getAccountClientRuntime();
    if (runtime === 'tauri-android') return 'tauri-mobile';
    return runtime;
}

function mapProtocolToManagedProtocol(protocol: ImageExecutionProtocol): string {
    if (protocol === 'ark-images') return 'ark-openai-compatible';
    return protocol;
}

function resolveManagedTaskContext(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext
): {
    endpoint: ManagedTaskEndpointDescriptor;
    model: ManagedTaskModelDescriptor;
    credentialApiKey: string;
    taskType: ManagedGenerationTaskType;
} {
    const taskType: ManagedGenerationTaskType = params.mode === 'edit' ? 'image.edit' : 'image.generate';
    const tasks: ModelTaskCapability[] = ['image.generate'];
    if (resolved.modelDefinition.supportsEditing) tasks.push('image.edit');
    if (resolved.modelDefinition.supportsMask) tasks.push('image.maskEdit');

    const accountManaged = resolved.target.source === 'account-managed';
    if (accountManaged) {
        const providerEndpointId = resolved.target.endpointId || 'account-managed';
        const provider = resolved.target.provider || 'openai-compatible';
        const protocol = params.providerEndpointProtocol || mapProtocolToManagedProtocol(resolved.target.protocol);
        return {
            endpoint: {
                id: providerEndpointId,
                provider,
                protocol,
                ...(resolved.endpointName ? { name: resolved.endpointName } : {})
            },
            model: {
                catalogEntryId: getCatalogEntryId(providerEndpointId, params.model),
                rawModelId: params.model,
                providerEndpointId,
                provider,
                protocol,
                capabilities: { tasks }
            },
            credentialApiKey: '',
            taskType
        };
    }

    const cfg = loadConfig();
    const providerEndpointId = resolved.target.endpointId || `${resolved.family}:default`;
    const catalogEntry =
        findModelCatalogEntry(
            {
                providerEndpoints: cfg.providerEndpoints,
                modelCatalog: cfg.modelCatalog,
                taskDefaults: cfg.taskDefaults
            },
            { providerEndpointId, rawModelId: params.model }
        ) || null;
    const protocol = catalogEntry?.protocol || mapProtocolToManagedProtocol(resolved.target.protocol);

    return {
        endpoint: {
            id: providerEndpointId,
            provider: resolved.target.provider,
            protocol,
            apiBaseUrl: resolved.target.apiBaseUrl || getProviderDefaultBaseUrl(resolved.family),
            name: resolved.endpointName
        },
        model: {
            catalogEntryId: catalogEntry?.id || getCatalogEntryId(providerEndpointId, params.model),
            rawModelId: params.model,
            providerEndpointId,
            provider: catalogEntry?.provider || resolved.target.provider,
            protocol,
            capabilities: { tasks }
        },
        credentialApiKey: resolved.target.apiKey,
        taskType
    };
}

function createStreamingCompletedImage(
    timestamp: number,
    index: number,
    b64Json: string,
    outputFormat: string
): CompletedImage {
    const normalizedOutputFormat = normalizeImageOutputFormat(outputFormat);
    return {
        filename: `${timestamp}-${index}.${normalizedOutputFormat}`,
        b64_json: b64Json,
        output_format: normalizedOutputFormat
    };
}

function getStorageMode(params: TaskExecutionParams): 'fs' | 'indexeddb' {
    if (!isTauriDesktop()) return 'indexeddb';

    const mode = params.imageStorageMode;
    if (mode && mode !== 'auto') return mode as 'fs' | 'indexeddb';

    const explicitMode = process.env.NEXT_PUBLIC_IMAGE_STORAGE_MODE;
    if (explicitMode === 'indexeddb') return 'indexeddb';
    return 'fs';
}

function bytesToNumberArray(bytes: Uint8Array): number[] {
    return Array.from(bytes);
}

async function fileToDesktopProxyImage(file: File): Promise<DesktopProxyImageFile> {
    return {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        bytes: bytesToNumberArray(new Uint8Array(await file.arrayBuffer()))
    };
}

function normalizeDesktopProxyError(error: unknown): string {
    if (typeof error === 'string') return error;
    if (typeof error === 'object' && error !== null) {
        const record = error as DesktopProxyError;
        if (typeof record.message === 'string' && record.message.trim()) return record.message;
    }
    return formatApiError(error, '桌面端 Rust 中转请求失败。');
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function parseProviderUsage(value: unknown): ProviderUsage | undefined {
    const record = asRecord(value);
    if (!record) return undefined;

    const usage: ProviderUsage = {};
    const outputTokens = record.output_tokens;
    if (outputTokens !== undefined) {
        if (typeof outputTokens !== 'number') return undefined;
        usage.output_tokens = outputTokens;
    }

    const detailsRecord = asRecord(record.input_tokens_details);
    if (detailsRecord) {
        const details: NonNullable<ProviderUsage['input_tokens_details']> = {};
        const textTokens = detailsRecord.text_tokens;
        const imageTokens = detailsRecord.image_tokens;

        if (textTokens !== undefined) {
            if (typeof textTokens !== 'number') return undefined;
            details.text_tokens = textTokens;
        }
        if (imageTokens !== undefined) {
            if (typeof imageTokens !== 'number') return undefined;
            details.image_tokens = imageTokens;
        }
        usage.input_tokens_details = details;
    } else if (record.input_tokens_details !== undefined) {
        return undefined;
    }

    return usage;
}

async function buildDesktopProxyImagesRequest(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext
): Promise<DesktopProxyImagesRequest | TaskError> {
    const cfg = loadConfig();
    const openAICompatibleProviderDefaults = getOpenAICompatibleProviderDefaults(resolved.family);
    const defaultProviderOptions = openAICompatibleProviderDefaults
        ? params.mode === 'edit'
            ? openAICompatibleProviderDefaults.defaultEditParams
            : openAICompatibleProviderDefaults.defaultGenerateParams
        : undefined;
    const providerOptions = mergeProviderOptions(
        defaultProviderOptions,
        resolved.modelDefinition.providerOptions,
        params.providerOptions
    );

    if (params.mode === 'edit' && !resolved.modelDefinition.supportsEditing) {
        return `${resolved.modelDefinition.label} does not support image editing.`;
    }
    if (
        params.mode === 'edit' &&
        params.editMaskFile &&
        !resolved.modelDefinition.supportsMask &&
        resolved.target.protocol !== 'openai-images'
    ) {
        return `${resolved.modelDefinition.label} does not support mask editing.`;
    }

    const editImages =
        params.mode === 'edit' ? await Promise.all((params.editImages ?? []).map(fileToDesktopProxyImage)) : [];
    if (params.mode === 'edit' && editImages.length === 0) {
        return '编辑模式至少需要一张图片。';
    }
    const editMaskFile = params.editMaskFile ? await fileToDesktopProxyImage(params.editMaskFile) : undefined;

    const proxyConfig = desktopProxyConfigFromAppConfig(cfg);
    const effectiveBaseUrl =
        resolved.target.apiBaseUrl || getOfficialDefaultBaseUrlForProtocol(resolved.target.protocol);
    const endpoint = toSerializedEndpoint({
        ...resolved.target,
        apiBaseUrl: effectiveBaseUrl
    });

    const request: DesktopProxyImagesRequest = {
        mode: params.mode,
        model: params.model,
        prompt: params.prompt,
        n: params.n,
        size: params.size ?? resolved.modelDefinition.defaultSize ?? (params.mode === 'generate' ? 'auto' : undefined),
        quality: params.quality,
        ...(params.complexity ? { complexity: params.complexity } : {}),
        outputFormat: params.output_format,
        outputCompression: params.output_compression,
        background: params.background,
        moderation: params.moderation,
        endpoint,
        protocol: resolved.target.protocol,
        provider: resolved.family,
        apiKey: resolved.target.apiKey || undefined,
        apiBaseUrl: effectiveBaseUrl,
        providerOptions,
        editImages,
        enableStreaming: params.enableStreaming,
        partialImages: params.partialImages,
        proxyConfig,
        debugMode: cfg.runtime.desktopDebugMode,
        ...(editMaskFile ? { editMaskFile } : {})
    };

    if (cfg.runtime.desktopDebugMode) {
        console.info('[Desktop proxy debug] image request', {
            protocol: resolved.target.protocol,
            provider: resolved.family,
            mode: params.mode,
            model: params.model,
            imageCount: params.n,
            streaming: params.enableStreaming,
            proxyMode: proxyConfig.mode,
            hasApiBaseUrl: Boolean(effectiveBaseUrl),
            hasProviderOptions: Object.keys(providerOptions).length > 0
        });
    }

    return request;
}

async function processImagesForTask(
    inputImages: { filename: string; b64_json?: string; path?: string; output_format?: string; size?: number }[],
    storageMode: 'fs' | 'indexeddb',
    options: { desktopStoragePath?: string } = {}
): Promise<{ results: { path: string; filename: string; size?: number }[]; actualStorageMode: ImageStorageMode }> {
    const results: { path: string; filename: string; size?: number }[] = [];
    let usedFallback = false;
    let usedDesktopFilesystem = false;

    for (const img of inputImages) {
        if (img.path) {
            results.push({
                path: img.path,
                filename: img.filename,
                ...(typeof img.size === 'number' ? { size: img.size } : {})
            });
        } else if (img.b64_json) {
            try {
                const byteChars = atob(img.b64_json);
                const byteNums = new Array(byteChars.length);
                for (let i = 0; i < byteChars.length; i++) byteNums[i] = byteChars.charCodeAt(i);
                const byteArray = new Uint8Array(byteNums);
                const blob = new Blob([byteArray], { type: getMimeTypeFromFormat(img.output_format || 'png') });
                const blobUrl = URL.createObjectURL(blob);

                if (storageMode === 'fs' && isTauriDesktop()) {
                    const saveResult = await invokeDesktopCommand<DesktopLocalImageSaveResult>('save_local_image', {
                        filename: img.filename,
                        bytes: bytesToNumberArray(byteArray),
                        customStoragePath: options.desktopStoragePath?.trim() || undefined
                    });
                    img.filename = saveResult.filename;
                    img.path = saveResult.path;
                    img.size = byteArray.length;
                    delete img.b64_json;
                    usedDesktopFilesystem = true;
                    results.push({ path: blobUrl, filename: saveResult.filename, size: byteArray.length });
                    continue;
                }

                if (!img.path && img.b64_json) {
                    if (storageMode === 'fs') {
                        usedFallback = true;
                    }
                    await db.images.put({
                        filename: img.filename,
                        blob,
                        size: blob.size,
                        mimeType: blob.type || 'application/octet-stream',
                        syncStatus: 'local_only',
                        lastModifiedLocal: Date.now()
                    });
                    img.size = blob.size;
                }

                results.push({
                    path: blobUrl,
                    filename: img.filename,
                    ...(typeof img.size === 'number' ? { size: img.size } : {})
                });
            } catch (e: unknown) {
                console.error(`Failed to process image ${img.filename}`, e);
                const message = e instanceof Error ? e.message : '未知错误';
                throw new Error(`处理图片 ${img.filename} 失败：${message}`);
            }
        }
    }

    const actualStorageMode: ImageStorageMode = usedDesktopFilesystem
        ? 'fs'
        : inputImages.every((img) => Boolean(img.path) && !img.b64_json)
          ? 'url'
          : usedFallback
            ? 'indexeddb'
            : storageMode;

    return { results, actualStorageMode };
}

function buildHistoryEntry(
    images: { filename: string; b64_json?: string; path?: string; output_format?: string; size?: number }[],
    startTime: number,
    durationMs: number,
    size: string | undefined,
    model: GptImageModel,
    mode: 'generate' | 'edit',
    quality: ImageQuality,
    background: ImageBackground,
    moderation: ImageModeration,
    outputFormat: ImageOutputFormat,
    prompt: string,
    storageModeUsed: ImageStorageMode,
    usage: ProviderUsage | undefined
): HistoryMetadataEntry {
    void startTime;
    return {
        timestamp: Date.now(),
        images: images.map((img) => ({
            filename: img.filename,
            path: img.path,
            ...(typeof img.size === 'number' ? { size: img.size } : {}),
            syncStatus: 'local_only'
        })),
        storageModeUsed,
        durationMs,
        ...(size && size.trim() ? { size: size.trim() } : {}),
        quality,
        background,
        moderation,
        output_format: outputFormat,
        prompt,
        mode,
        costDetails: calculateApiCost(usage, model),
        model
    };
}

type ManagedTaskExecutionOutcome = { handled: false } | { handled: true; result: TaskResult | TaskError };

const MANAGED_TASK_POLL_INTERVAL_MS = 1500;

function managedTaskStatusIsTerminal(status: ManagedTaskStatus): boolean {
    return status === 'succeeded' || status === 'failed' || status === 'cancelled' || status === 'expired';
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    return new Promise((resolve, reject) => {
        const timer = globalThis.setTimeout(resolve, ms);
        const abort = () => {
            globalThis.clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
        };
        signal?.addEventListener('abort', abort, { once: true });
    });
}

function getManagedTaskDurationMs(
    status: ManagedTaskStatusResponse | null,
    fallbackStartTime: number,
    fallbackEndTime = Date.now()
): number {
    const started = Date.parse(status?.createdAt || '');
    const completed = Date.parse(status?.completedAt || '');
    if (Number.isFinite(started) && Number.isFinite(completed) && completed >= started) {
        return completed - started;
    }
    return Math.max(0, fallbackEndTime - fallbackStartTime);
}

function managedTaskErrorMessage(status: ManagedTaskStatusResponse | null): string {
    if (!status) return '任务服务未返回任务状态。';
    if (status.error?.message) return status.error.message;
    if (status.status === 'cancelled') return '任务已取消';
    if (status.status === 'expired') return '任务结果已过期，请重新提交。';
    return `任务服务返回状态：${status.status}`;
}

function buildManagedTaskParameters(params: TaskExecutionParams): Record<string, unknown> {
    return {
        mode: params.mode,
        n: params.n,
        ...(params.size ? { size: params.size } : {}),
        ...(params.quality ? { quality: params.quality } : {}),
        ...(params.complexity ? { complexity: params.complexity } : {}),
        ...(params.output_format ? { output_format: params.output_format } : {}),
        ...(params.output_compression !== undefined ? { output_compression: params.output_compression } : {}),
        ...(params.background ? { background: params.background } : {}),
        ...(params.moderation ? { moderation: params.moderation } : {}),
        ...(params.providerOptions && Object.keys(params.providerOptions).length > 0
            ? { providerOptions: params.providerOptions }
            : {})
    };
}

function buildManagedTaskInputAssets(
    params: TaskExecutionParams,
    clientTaskId: string
): ManagedTaskInputAssetDescriptor[] {
    if (params.mode !== 'edit') return [];
    const imageAssets = (params.editImages ?? []).map((file, index) => ({
        kind: 'image' as const,
        uploadRef: `client-file:${clientTaskId}:${index}`,
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size
    }));
    const mask = params.editMaskFile
        ? [
              {
                  kind: 'mask' as const,
                  uploadRef: `client-file:${clientTaskId}:mask`,
                  filename: params.editMaskFile.name,
                  mimeType: params.editMaskFile.type || 'application/octet-stream',
                  size: params.editMaskFile.size
              }
          ]
        : [];
    return [...imageAssets, ...mask];
}

function buildManagedTaskHistoryParams(params: TaskExecutionParams): ManagedTaskHistoryParams {
    return {
        mode: params.mode,
        model: params.model,
        n: params.n,
        ...(params.size ? { size: params.size } : {}),
        ...(params.quality ? { quality: normalizeHistoryImageQuality(params.quality) } : {}),
        ...(params.output_format ? { outputFormat: normalizeImageOutputFormat(params.output_format) } : {}),
        ...(params.output_compression !== undefined ? { outputCompression: params.output_compression } : {}),
        ...(params.background ? { background: params.background } : {}),
        ...(params.moderation ? { moderation: params.moderation } : {}),
        imageStorageMode: params.imageStorageMode,
        ...(params.showcaseAttribution ? { showcaseAttribution: params.showcaseAttribution } : {})
    };
}

function buildManagedTaskClientRecord(input: {
    response: Extract<Awaited<ReturnType<typeof submitManagedTaskRequest>>, { accepted: true }>;
    params: TaskExecutionParams;
    context: ReturnType<typeof resolveManagedTaskContext>;
    clientTaskId: string;
    parameterDigest: string;
}): ManagedTaskClientRecord {
    const now = Date.now();
    const workspace = input.params.workspaceScope;
    return {
        managedTaskId: input.response.managedTaskId,
        clientTaskId: input.clientTaskId,
        taskServiceId: input.response.taskServiceId,
        taskServiceName: input.response.taskServiceName,
        providerEndpointId: input.context.endpoint.id,
        modelCatalogEntryId: input.context.model.catalogEntryId,
        rawModelId: input.context.model.rawModelId,
        ...(workspace?.workspaceId ? { workspaceId: workspace.workspaceId } : {}),
        ...(workspace?.workspaceNameSnapshot ? { workspaceNameSnapshot: workspace.workspaceNameSnapshot } : {}),
        taskType: input.context.taskType,
        promptDigest: hashManagedTaskText(input.params.prompt),
        promptPreview: createManagedTaskPromptPreview(input.params.prompt),
        parameterDigest: input.parameterDigest,
        historyParams: buildManagedTaskHistoryParams(input.params),
        ...(input.params.showcaseAttribution ? { showcaseAttribution: input.params.showcaseAttribution } : {}),
        ...(input.params.batchMetadata ? { batch: input.params.batchMetadata } : {}),
        createdAt: Date.parse(input.response.createdAt) || now,
        updatedAt: now,
        lastSyncedAt: now,
        status: input.response.status,
        importState: 'pending'
    };
}

async function waitForManagedTaskSucceeded(
    record: ManagedTaskClientRecord,
    params: TaskExecutionParams,
    accountManaged: boolean
): Promise<ManagedTaskStatusResponse | TaskError> {
    while (true) {
        if (params.signal?.aborted) return '任务已取消';
        const response = accountManaged
            ? await queryAccountManagedTaskStatuses(
                  {
                      tasks: [
                          {
                              taskServiceId: record.taskServiceId,
                              managedTaskId: record.managedTaskId
                          }
                      ]
                  },
                  params.signal
              )
            : await queryManagedTaskStatusBatched(record.taskServiceId, record.managedTaskId, params.signal);
        const status = response.tasks.find((task) => task.taskId === record.managedTaskId) ?? null;
        if (!status) return '任务服务未返回任务状态。';

        params.onProgress?.({
            type: 'managed_task_status',
            managedTaskId: record.managedTaskId,
            taskServiceId: record.taskServiceId,
            taskServiceName: record.taskServiceName,
            status: status.status
        });
        updateManagedTaskClientRecord(record.managedTaskId, {
            status: status.status,
            lastSyncedAt: Date.now(),
            ...(status.completedAt ? { completedAt: Date.parse(status.completedAt) || Date.now() } : {})
        });

        if (status.status === 'succeeded') return status;
        if (managedTaskStatusIsTerminal(status.status)) return managedTaskErrorMessage(status);
        await sleepWithAbort(MANAGED_TASK_POLL_INTERVAL_MS, params.signal);
    }
}

async function importManagedTaskImages(
    record: ManagedTaskClientRecord,
    params: TaskExecutionParams,
    accountManaged: boolean,
    status: ManagedTaskStatusResponse | null,
    startTime: number
): Promise<TaskResult | TaskError> {
    updateManagedTaskClientRecord(record.managedTaskId, { importState: 'importing' });
    try {
        const importRequest = {
            managedTaskId: record.managedTaskId,
            taskServiceId: record.taskServiceId
        };
        const imported = accountManaged
            ? await importAccountManagedTaskResult(importRequest, params.signal)
            : await importManagedTaskResult(importRequest, params.signal);
        const completionImages: CompletedImage[] = imported.images.map((image) => ({
            filename: image.filename,
            b64_json: image.b64_json,
            output_format: image.output_format,
            size: image.size
        }));
        const storageMode = getStorageMode(params);
        const { results: paths, actualStorageMode } = await processImagesForTask(completionImages, storageMode, {
            desktopStoragePath: params.imageStoragePath
        });
        const durationMs = getManagedTaskDurationMs(status, startTime);
        const historyEntry = buildHistoryEntry(
            completionImages,
            startTime,
            durationMs,
            params.size,
            params.model,
            params.mode,
            normalizeHistoryImageQuality(params.quality),
            params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
            params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
            normalizeImageOutputFormat(params.output_format ?? completionImages[0]?.output_format),
            params.prompt,
            actualStorageMode,
            imported.providerUsage
        );
        updateManagedTaskClientRecord(record.managedTaskId, {
            importState: 'imported',
            resultImportedAt: Date.now(),
            resultImportError: undefined,
            status: 'succeeded'
        });
        return { images: paths, historyEntry, durationMs };
    } catch (error) {
        const message = formatApiError(error, '任务结果导入失败');
        updateManagedTaskClientRecord(record.managedTaskId, {
            importState: 'failed',
            resultImportError: message
        });
        return message;
    }
}

async function executeManagedTaskMode(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext,
    startTime: number
): Promise<ManagedTaskExecutionOutcome> {
    const accountManaged = resolved.target.source === 'account-managed';
    if (isTauriDesktop() && !params.managedTaskRecord && !accountManaged) return { handled: false };

    let record = params.managedTaskRecord;
    if (!record) {
        const context = resolveManagedTaskContext(params, resolved);
        if (!accountManaged) {
            let resolveResponse;
            try {
                resolveResponse = await resolveManagedTaskExecutionRequest(
                    {
                        taskType: context.taskType,
                        endpoint: context.endpoint,
                        model: context.model,
                        defaultMode: params.connectionMode
                    },
                    params.signal
                );
            } catch (error) {
                console.warn('Managed task resolution failed; falling back to current image path.', error);
                return { handled: false };
            }

            if (resolveResponse.mode !== 'managed-task') {
                if (resolveResponse.mode === 'fail-closed' || resolveResponse.mode === 'ask-user') {
                    return { handled: true, result: '任务接管策略阻止了当前提交，请联系管理员检查任务服务状态。' };
                }
                return { handled: false };
            }
        }

        const clientTaskId = params.clientTaskId || generateId('task');
        const parameters = buildManagedTaskParameters(params);
        const parameterDigest = hashManagedTaskText(JSON.stringify(parameters));
        const submitRequest = {
            clientTaskId,
            idempotencyKey: `managed:${clientTaskId}:${parameterDigest}`,
            taskType: context.taskType,
            endpoint: context.endpoint,
            model: context.model,
            defaultMode: params.connectionMode,
            prompt: params.prompt,
            parameters,
            inputAssets: buildManagedTaskInputAssets(params, clientTaskId),
            credential: {
                ...(accountManaged
                    ? { mode: 'account-managed' as const }
                    : { mode: 'user-delegated' as const, apiKey: context.credentialApiKey })
            },
            clientContext: {
                appInstanceId: getManagedTaskAppInstanceId(),
                ...(params.workspaceScope?.workspaceId ? { workspaceId: params.workspaceScope.workspaceId } : {}),
                source: getManagedTaskClientSource(),
                locale: typeof navigator !== 'undefined' ? navigator.language : undefined
            },
                historyInput: {
                ...buildManagedTaskHistoryParams(params),
                outputFormat: params.output_format ? normalizeImageOutputFormat(params.output_format) : undefined,
                outputCompression: params.output_compression,
                imageStorageMode: params.imageStorageMode
            }
        };
        const submitResponse = accountManaged
            ? await submitAccountManagedTaskRequest(submitRequest, params.signal)
            : await submitManagedTaskRequest(submitRequest, params.signal);

        if (!submitResponse.accepted) {
            if (submitResponse.resolution.mode === 'fail-closed' || submitResponse.resolution.mode === 'ask-user') {
                return { handled: true, result: '任务接管策略阻止了当前提交，请联系管理员检查任务服务状态。' };
            }
            return { handled: false };
        }

        record = buildManagedTaskClientRecord({
            response: submitResponse,
            params,
            context,
            clientTaskId,
            parameterDigest
        });
        upsertManagedTaskClientRecord(record);
        params.onProgress?.({
            type: 'managed_task_status',
            managedTaskId: record.managedTaskId,
            taskServiceId: record.taskServiceId,
            taskServiceName: record.taskServiceName,
            status: record.status
        });
    }

    const status = await waitForManagedTaskSucceeded(record, params, accountManaged);
    if (typeof status === 'string') return { handled: true, result: status };
    return { handled: true, result: await importManagedTaskImages(record, params, accountManaged, status, startTime) };
}

export async function executeTask(params: TaskExecutionParams): Promise<TaskResult | TaskError> {
    const startTime = Date.now();
    const startMonotonic = typeof performance !== 'undefined' ? performance.now() : startTime;

    try {
        if (params.signal?.aborted) {
            return '任务已取消';
        }

        const resolved = resolveImageTaskContext(params);

        const managedTaskOutcome = await executeManagedTaskMode(params, resolved, startTime);
        if (managedTaskOutcome.handled) return managedTaskOutcome.result;

        if (resolved.target.source === 'account-managed') {
            return executeProxyMode(params, resolved, startMonotonic, { accountManaged: true });
        }

        if (params.mode === 'edit') {
            const imageReferenceConstraints = getImageReferenceConstraints(params.model, {
                customImageModels: resolved.customImageModels,
                outputCount: params.n
            });
            const imageReferenceValidation = validateImageReferenceFiles(
                params.editImages ?? [],
                imageReferenceConstraints
            );
            if (!imageReferenceValidation.valid) {
                return formatImageReferenceValidationIssue(imageReferenceValidation.issue);
            }
        }

        if (params.connectionMode === 'direct') {
            return executeDirectProtocolMode(params, resolved, startMonotonic);
        }

        return executeProxyMode(params, resolved, startMonotonic);
    } catch (err: unknown) {
        if (params.signal?.aborted) {
            return '任务已取消';
        }
        const msg = formatApiError(err, '未知错误');
        if (params.connectionMode === 'direct' && isLikelyWebDirectAccessError(msg)) {
            return appendDesktopAppGuidance(`直连模式请求失败：目标地址可能不支持 CORS。原始错误: ${msg}`);
        }
        return msg;
    }
}

export async function executeImageToTextTask(
    params: ImageToTextExecutionParams
): Promise<ImageToTextTaskResult | TaskError> {
    try {
        if (params.signal?.aborted) {
            return '任务已取消';
        }

        if (params.connectionMode === 'direct') {
            return executeVisionTextTask(params);
        }

        if (isTauriDesktop()) {
            return executeVisionTextDesktopProxyRequest(params);
        }

        return executeVisionTextWebProxyRequest(params);
    } catch (err: unknown) {
        if (params.signal?.aborted) {
            return '任务已取消';
        }
        const msg = formatApiError(err, '图生文任务执行失败');
        if (params.connectionMode === 'direct' && isLikelyWebDirectAccessError(msg)) {
            return appendDesktopAppGuidance(`直连模式请求失败：目标地址可能不支持 CORS。原始错误: ${msg}`);
        }
        return msg;
    }
}

async function executeDirectProtocolMode(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext,
    startTime: number
): Promise<TaskResult | TaskError> {
    const storageMode =
        isTauriDesktop() && params.imageStorageMode === 'fs' && resolved.target.protocol === 'openai-images'
            ? 'fs'
            : 'indexeddb';
    const providerOptions = {
        ...(resolved.modelDefinition.providerOptions ?? {}),
        ...(params.providerOptions ?? {})
    };
    const defaultOutputFormat: ImageOutputFormatOption =
        params.mode === 'edit' ? (params.output_format ?? 'png') : (params.output_format ?? 'png');

    const protocolRequest: ImageProtocolRequest = {
        target: {
            protocol: resolved.target.protocol,
            provider: resolved.family,
            apiBaseUrl: resolved.target.apiBaseUrl,
            apiKey: resolved.target.apiKey,
            rawModelId: resolved.target.rawModelId,
            modelLabel: resolved.modelDefinition.label,
            supportsEditing: resolved.modelDefinition.supportsEditing,
            supportsMask: resolved.modelDefinition.supportsMask,
            defaultSize: resolved.modelDefinition.defaultSize
        },
        mode: params.mode,
        prompt: params.prompt,
        n: params.n,
        size: params.size ?? resolved.modelDefinition.defaultSize,
        quality: params.quality,
        complexity: params.complexity,
        outputFormat: defaultOutputFormat,
        outputCompression: params.output_compression,
        background: params.background,
        moderation: params.moderation,
        providerOptions,
        editImages: params.editImages,
        maskFile: params.editMaskFile,
        partialImages: params.partialImages,
        signal: params.signal
    };

    if (params.enableStreaming) {
        const stream = await executeImageProtocolStream(protocolRequest, { dangerouslyAllowBrowser: true });
        const completedImages: CompletedImage[] = [];
        let latestPartialImage: CompletedImage | null = null;
        let finalUsage: ProviderUsage | undefined;
        const streamTimestamp = Date.now();

        for await (const event of stream) {
            if (params.signal?.aborted) return '任务已取消';

            if (event.type === 'partial_image' && event.b64_json) {
                const progressIndex =
                    typeof event.partial_image_index === 'number' ? event.partial_image_index : event.index;
                params.onProgress?.({
                    type: 'streaming_partial',
                    index: progressIndex,
                    b64_json: event.b64_json
                });
                latestPartialImage = createStreamingCompletedImage(
                    streamTimestamp,
                    event.index,
                    event.b64_json,
                    event.output_format ?? defaultOutputFormat
                );
            } else if (event.type === 'completed') {
                const resolvedB64 = event.b64_json ?? latestPartialImage?.b64_json;
                if (resolvedB64) {
                    completedImages.push(
                        createStreamingCompletedImage(
                            streamTimestamp,
                            event.index,
                            resolvedB64,
                            event.output_format ?? latestPartialImage?.output_format ?? defaultOutputFormat
                        )
                    );
                }
                if (event.usage) {
                    finalUsage = event.usage;
                }
            }
        }

        const durationMs = Math.round(performance.now() - startTime);
        const finalImages =
            completedImages.length > 0 ? completedImages : latestPartialImage ? [latestPartialImage] : [];
        if (finalImages.length === 0) {
            return '未生成任何图片';
        }

        const { results: paths, actualStorageMode } = await processImagesForTask(finalImages, storageMode, {
            desktopStoragePath: params.imageStoragePath
        });
        const historyEntry = buildHistoryEntry(
            finalImages,
            startTime,
            durationMs,
            params.size,
            params.model,
            params.mode,
            normalizeHistoryImageQuality(params.quality),
            params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
            params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
            normalizeImageOutputFormat(finalImages[0]?.output_format ?? defaultOutputFormat),
            params.prompt,
            actualStorageMode,
            finalUsage
        );

        return { images: paths, historyEntry, durationMs };
    }

    const providerResult = await executeImageProtocol(protocolRequest, { dangerouslyAllowBrowser: true });
    const timestamp = Date.now();
    const completedImages: CompletedImage[] = providerResult.images.map((image, index) => ({
        filename: `${timestamp}-${index}.${image.output_format}`,
        ...(image.b64_json ? { b64_json: image.b64_json } : {}),
        ...(image.path ? { path: image.path } : {}),
        output_format: image.output_format
    }));

    const durationMs = Math.round(performance.now() - startTime);
    const { results: paths, actualStorageMode } = await processImagesForTask(completedImages, storageMode, {
        desktopStoragePath: params.imageStoragePath
    });
    const historyEntry = buildHistoryEntry(
        completedImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        normalizeHistoryImageQuality(params.quality),
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        normalizeImageOutputFormat(providerResult.images[0]?.output_format ?? defaultOutputFormat),
        params.prompt,
        actualStorageMode,
        providerResult.usage
    );

    return { images: paths, historyEntry, durationMs };
}

async function executeProxyMode(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext,
    startTime: number,
    options: { accountManaged?: boolean } = {}
): Promise<TaskResult | TaskError> {
    if (isTauriDesktop() && !options.accountManaged) {
        return executeDesktopRustProxyMode(params, resolved, startTime);
    }

    const { signal, onProgress } = params;

    const apiFormData = new FormData();
    apiFormData.append('mode', params.mode);

    if (params.enableStreaming) {
        apiFormData.append('stream', 'true');
        apiFormData.append('partial_images', params.partialImages.toString());
    }

    const providerInstanceId = resolved.target.endpointId || params.providerInstanceId;
    if (providerInstanceId) {
        apiFormData.append('providerInstanceId', providerInstanceId);
    }

    if (params.mode === 'generate') {
        apiFormData.append('model', params.model);
        apiFormData.append('prompt', params.prompt);
        apiFormData.append('n', params.n.toString());
        apiFormData.append('size', params.size ?? 'auto');
        apiFormData.append('quality', params.quality ?? 'auto');
        if (params.complexity) {
            apiFormData.append('complexity', params.complexity);
        }
        apiFormData.append('output_format', params.output_format ?? 'png');
        if (
            (params.output_format === 'jpeg' || params.output_format === 'webp') &&
            params.output_compression !== undefined
        ) {
            apiFormData.append('output_compression', params.output_compression.toString());
        }
        apiFormData.append('background', params.background ?? 'auto');
        apiFormData.append('moderation', params.moderation ?? 'auto');
    } else {
        apiFormData.append('model', params.model);
        apiFormData.append('prompt', params.prompt);
        apiFormData.append('n', params.n.toString());
        apiFormData.append('size', params.size ?? 'auto');
        apiFormData.append('quality', params.quality ?? 'auto');
        if (params.complexity) {
            apiFormData.append('complexity', params.complexity);
        }
        if (params.output_format) {
            apiFormData.append('output_format', params.output_format);
        }
        if (params.background) {
            apiFormData.append('background', params.background);
        }
        if (params.editImages) {
            params.editImages.forEach((file, index) => {
                apiFormData.append(`image_${index}`, file, file.name);
            });
        }
        if (params.editMaskFile) {
            apiFormData.append('mask', params.editMaskFile, params.editMaskFile.name);
        }
    }

    if (!options.accountManaged) {
        apiFormData.append('endpoint', JSON.stringify(toSerializedEndpoint(resolved.target)));
    }
    if (resolved.customImageModels.length > 0) {
        apiFormData.append('x_config_custom_image_models', JSON.stringify(resolved.customImageModels));
    }
    if (params.providerOptions && Object.keys(params.providerOptions).length > 0) {
        apiFormData.append('provider_options', JSON.stringify(params.providerOptions));
    }

    const response = options.accountManaged
        ? await accountFetchResponse('/api/account/images', { method: 'POST', body: apiFormData, signal })
        : await fetch('/api/images', {
              method: 'POST',
              body: apiFormData,
              signal
          });

    const contentType = response.headers.get('content-type');
    const storageMode = getStorageMode(params);

    if (contentType?.includes('text/event-stream')) {
        if (!response.body) return 'Response body is null';

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (signal?.aborted) {
                reader.releaseLock();
                return '任务已取消';
            }

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                const jsonStr = line.slice(6);
                try {
                    const event = JSON.parse(jsonStr);

                    if (event.type === 'partial_image') {
                        onProgress?.({ type: 'streaming_partial', index: event.index ?? 0, b64_json: event.b64_json });
                    } else if (event.type === 'error') {
                        return formatApiError(event.error, 'Streaming error occurred');
                    } else if (event.type === 'done') {
                        if (event.images) {
                            const completionImages = event.images.map((img: CompletedImage) => ({
                                filename: img.filename,
                                b64_json: img.b64_json,
                                path: img.path,
                                output_format: img.output_format || params.output_format || 'png'
                            }));

                            const { results: paths, actualStorageMode } = await processImagesForTask(
                                completionImages,
                                storageMode,
                                { desktopStoragePath: params.imageStoragePath }
                            );
                            const historyEntry = buildHistoryEntry(
                                completionImages,
                                startTime,
                                event.durationMs ?? Math.round(performance.now() - startTime),
                                params.size,
                                params.model,
                                params.mode,
                                normalizeHistoryImageQuality(params.quality),
                                params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
                                params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
                                normalizeImageOutputFormat(params.output_format ?? completionImages[0]?.output_format),
                                params.prompt,
                                actualStorageMode,
                                event.usage
                            );

                            return {
                                images: paths,
                                historyEntry,
                                durationMs: event.durationMs ?? Math.round(performance.now() - startTime)
                            };
                        }
                    }
                } catch (parseError) {
                    console.error('Error parsing SSE event:', parseError);
                }
            }
        }

        return '流式响应未返回完整数据';
    }

    let result: unknown;
    try {
        result = await response.json();
    } catch (error) {
        return formatApiError(error, `API request failed with status ${response.status}`);
    }

    if (!response.ok) {
        return formatApiError(result, `API request failed with status ${response.status}`);
    }

    if (hasApiErrorPayload(result)) return formatApiError(result);

    if (!isProxyImagesResponse(result)) return 'API 响应中没有有效的图片数据或文件名。';

    const durationMs = Math.round(performance.now() - startTime);
    const completionImages = result.images.map((img: CompletedImage) => ({
        filename: img.filename,
        b64_json: img.b64_json,
        path: img.path,
        output_format: img.output_format || params.output_format || 'png'
    }));

    const { results: paths, actualStorageMode } = await processImagesForTask(completionImages, storageMode, {
        desktopStoragePath: params.imageStoragePath
    });
    const historyEntry = buildHistoryEntry(
        completionImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        normalizeHistoryImageQuality(params.quality),
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        normalizeImageOutputFormat(params.output_format ?? completionImages[0]?.output_format),
        params.prompt,
        actualStorageMode,
        result.usage
    );

    return { images: paths, historyEntry, durationMs };
}

async function executeDesktopRustProxyMode(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext,
    startTime: number
): Promise<TaskResult | TaskError> {
    if (params.signal?.aborted) return '任务已取消';

    const request = await buildDesktopProxyImagesRequest(params, resolved);
    if (typeof request === 'string') return request;

    if (params.enableStreaming) {
        return executeDesktopStreamingProxyMode(params, resolved, request, startTime);
    }

    let result: ProxyImagesResponse;
    try {
        result = await invokeDesktopCommand<ProxyImagesResponse>('proxy_images', { request });
    } catch (error) {
        if (params.signal?.aborted) return '任务已取消';
        return normalizeDesktopProxyError(error);
    }

    if (params.signal?.aborted) return '任务已取消';
    if (hasApiErrorPayload(result)) return formatApiError(result);
    if (!isProxyImagesResponse(result)) return 'API 响应中没有有效的图片数据或文件名。';

    const durationMs = Math.round(performance.now() - startTime);
    const completionImages = result.images.map((img: CompletedImage) => ({
        filename: img.filename,
        b64_json: img.b64_json,
        path: img.path,
        output_format: img.output_format || params.output_format || 'png'
    }));
    const storageMode = getStorageMode(params);
    const { results: paths, actualStorageMode } = await processImagesForTask(completionImages, storageMode, {
        desktopStoragePath: params.imageStoragePath
    });
    const historyEntry = buildHistoryEntry(
        completionImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        normalizeHistoryImageQuality(params.quality),
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        normalizeImageOutputFormat(params.output_format ?? completionImages[0]?.output_format),
        params.prompt,
        actualStorageMode,
        result.usage
    );

    return { images: paths, historyEntry, durationMs };
}

async function executeDesktopStreamingProxyMode(
    params: TaskExecutionParams,
    resolved: ResolvedImageTaskContext,
    request: DesktopProxyImagesRequest,
    startTime: number
): Promise<TaskResult | TaskError> {
    if (resolved.target.protocol !== 'openai-images') {
        return `${resolved.modelDefinition.label} does not support streaming preview.`;
    }

    let streamingError: string | null = null;
    const completedImages: CompletedImage[] = [];
    let latestPartialImage: CompletedImage | null = null;
    let imageIndex = 0;
    let finalUsage: ProviderUsage | undefined;
    const streamTimestamp = Date.now();
    if (params.signal?.aborted) return '任务已取消';

    try {
        await invokeDesktopStreamingCommand<DesktopStreamingEventPayload>(
            'proxy_images_streaming',
            { request },
            (event) => {
                if (params.signal?.aborted) return;

                if (
                    event.eventType === 'image_generation.partial_image' ||
                    event.eventType === 'image_edit.partial_image'
                ) {
                    const b64Value = event.data.b64_json;
                    const indexValue = event.data.index ?? event.data.partial_image_index;
                    const outputFormatValue = event.data.output_format;
                    const b64 = typeof b64Value === 'string' ? b64Value : undefined;
                    const idx = typeof indexValue === 'number' ? indexValue : imageIndex;
                    if (b64) {
                        params.onProgress?.({ type: 'streaming_partial', index: idx, b64_json: b64 });
                        latestPartialImage = createStreamingCompletedImage(
                            streamTimestamp,
                            imageIndex,
                            b64,
                            typeof outputFormatValue === 'string'
                                ? outputFormatValue
                                : params.mode === 'edit'
                                  ? 'png'
                                  : (params.output_format ?? 'png')
                        );
                    }
                } else if (
                    event.eventType === 'image_generation.completed' ||
                    event.eventType === 'image_edit.completed'
                ) {
                    const b64Value = event.data.b64_json;
                    const indexValue = event.data.index;
                    const outputFormatValue = event.data.output_format;
                    const b64 = typeof b64Value === 'string' ? b64Value : undefined;
                    const idx = typeof indexValue === 'number' ? indexValue : imageIndex;
                    const outputFormat =
                        typeof outputFormatValue === 'string'
                            ? normalizeImageOutputFormat(outputFormatValue)
                            : normalizeImageOutputFormat(
                                  params.mode === 'edit' ? 'png' : (params.output_format ?? 'png')
                              );
                    const resolvedB64 = b64 ?? latestPartialImage?.b64_json;
                    if (resolvedB64) {
                        completedImages.push(
                            createStreamingCompletedImage(
                                streamTimestamp,
                                idx,
                                resolvedB64,
                                latestPartialImage?.output_format ?? outputFormat
                            )
                        );
                        imageIndex = idx + 1;
                    }
                    const parsedUsage = parseProviderUsage(event.data.usage);
                    if (parsedUsage) {
                        finalUsage = parsedUsage;
                    }
                } else if (event.eventType === 'error') {
                    const errorValue = event.data.error;
                    const errorMessage =
                        typeof errorValue === 'string'
                            ? errorValue
                            : typeof errorValue === 'object' &&
                                errorValue !== null &&
                                'message' in errorValue &&
                                typeof errorValue.message === 'string'
                              ? errorValue.message
                              : undefined;
                    const messageValue = event.data.message;
                    const errMsg =
                        errorMessage ||
                        (typeof messageValue === 'string' ? messageValue : undefined) ||
                        'Streaming error';
                    streamingError = errMsg;
                }
            }
        );
    } catch (error) {
        if (params.signal?.aborted) return '任务已取消';
        return normalizeDesktopProxyError(error);
    }

    if (params.signal?.aborted) return '任务已取消';
    if (streamingError) return streamingError;

    const finalImages = completedImages.length > 0 ? completedImages : latestPartialImage ? [latestPartialImage] : [];
    if (finalImages.length === 0) {
        return '流式响应未生成任何图片';
    }

    const durationMs = Math.round(performance.now() - startTime);
    const completionImages: { filename: string; b64_json?: string; path?: string; output_format?: string }[] =
        finalImages.map((img) => ({
            filename: img.filename,
            b64_json: img.b64_json,
            output_format: img.output_format
        }));

    const storageMode = getStorageMode(params);
    const { results: paths, actualStorageMode } = await processImagesForTask(completionImages, storageMode, {
        desktopStoragePath: params.imageStoragePath
    });
    const historyEntry = buildHistoryEntry(
        completionImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        normalizeHistoryImageQuality(params.quality),
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        normalizeImageOutputFormat(params.output_format ?? completionImages[0]?.output_format),
        params.prompt,
        actualStorageMode,
        finalUsage
    );

    return { images: paths, historyEntry, durationMs };
}
