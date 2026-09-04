import { formatApiError, hasApiErrorPayload } from '@/lib/api-error';
import { loadConfig } from '@/lib/config';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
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
    importManagedTaskResult,
    queryManagedTaskStatusBatched,
    resolveManagedTaskExecutionRequest,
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
import { getImageModel, getModelProvider, isOpenAIImageModel, type StoredCustomImageModel } from '@/lib/model-registry';
import { getProviderCredentialConfig, getProviderDefaultBaseUrl } from '@/lib/provider-config';
import { getProviderInstance } from '@/lib/provider-instances';
import { findModelCatalogEntry, getCatalogEntryId, type ModelTaskCapability } from '@/lib/provider-model-catalog';
import { mergeProviderOptions, type ProviderOptions } from '@/lib/provider-options';
import type { ProviderUsage } from '@/lib/provider-types';
import { editGeminiImage, generateGeminiImage } from '@/lib/providers/google-gemini';
import {
    editOpenAICompatibleImage,
    generateOpenAICompatibleImage,
    type OpenAICompatibleProviderDefaults
} from '@/lib/providers/openai-compatible';
import { getOpenAICompatibleProviderDefaults } from '@/lib/providers/openai-compatible-presets';
import type { ShowcaseAttribution } from '@/lib/showcase';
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
import OpenAI from 'openai';

export type TaskExecutionParams = {
    connectionMode: 'proxy' | 'direct';
    clientTaskId?: string;
    providerInstanceId?: string;
    apiKey?: string;
    apiBaseUrl?: string;
    geminiApiKey?: string;
    geminiApiBaseUrl?: string;
    sensenovaApiKey?: string;
    sensenovaApiBaseUrl?: string;
    seedreamApiKey?: string;
    seedreamApiBaseUrl?: string;
    customImageModels?: StoredCustomImageModel[];
    providerOptions?: ProviderOptions;
    passwordHash?: string;
    imageStorageMode: 'fs' | 'indexeddb' | 'auto';
    imageStoragePath?: string;

    mode: 'generate' | 'edit';
    model: GptImageModel;
    prompt: string;
    n: number;
    size?: string;
    quality?: 'low' | 'medium' | 'high' | 'auto';
    output_format?: 'png' | 'jpeg' | 'webp';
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

type OpenAIImageData = {
    b64_json?: string | null;
    url?: string | null;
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
    outputFormat?: string;
    outputCompression?: number;
    background?: string;
    moderation?: string;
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

type DesktopRemoteImageResponse = {
    bytes: number[];
    contentType: string;
};

type DesktopStreamingEventPayload = {
    eventType: string;
    data: Record<string, unknown>;
};

function isProxyImagesResponse(value: unknown): value is ProxyImagesResponse {
    if (typeof value !== 'object' || value === null) return false;

    const record = value as { images?: unknown };
    return Array.isArray(record.images) && record.images.length > 0;
}

function getMimeTypeFromFormat(format: string): string {
    if (format === 'jpeg') return 'image/jpeg';
    if (format === 'webp') return 'image/webp';
    return 'image/png';
}

function normalizeImageOutputFormat(value: string | undefined): ImageOutputFormat {
    if (value === 'jpeg' || value === 'webp' || value === 'png') return value;
    return 'png';
}

function imageProviderToManagedProvider(provider: ReturnType<typeof getModelProvider>): string {
    if (provider === 'google') return 'google-gemini';
    if (provider === 'seedream') return 'volcengine-ark';
    if (provider === 'sensenova') return 'sensenova';
    return 'openai-compatible';
}

function imageProviderToManagedProtocol(provider: ReturnType<typeof getModelProvider>): string {
    if (provider === 'google') return 'gemini-generate-content';
    if (provider === 'seedream') return 'ark-openai-compatible';
    return 'openai-images';
}

function getManagedTaskAppInstanceId(): string {
    const fallback = 'web';
    if (typeof window === 'undefined') return fallback;
    const key = 'gpt-image-playground-managed-task-app-instance-id';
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

function resolveManagedTaskContext(params: TaskExecutionParams): {
    endpoint: ManagedTaskEndpointDescriptor;
    model: ManagedTaskModelDescriptor;
    credentialApiKey: string;
    taskType: ManagedGenerationTaskType;
} {
    const cfg = loadConfig();
    const provider = getModelProvider(params.model, params.customImageModels);
    const modelDefinition = getImageModel(params.model, params.customImageModels);
    const providerInstance = getProviderInstance(
        cfg.providerInstances,
        provider,
        params.providerInstanceId || modelDefinition.instanceId || cfg.selectedProviderInstanceId || undefined
    );
    const mergedConfig = {
        ...cfg,
        ...(params.apiKey !== undefined ? { openaiApiKey: params.apiKey } : {}),
        ...(params.apiBaseUrl !== undefined ? { openaiApiBaseUrl: params.apiBaseUrl } : {}),
        ...(params.geminiApiKey !== undefined ? { geminiApiKey: params.geminiApiKey } : {}),
        ...(params.geminiApiBaseUrl !== undefined ? { geminiApiBaseUrl: params.geminiApiBaseUrl } : {}),
        ...(params.sensenovaApiKey !== undefined ? { sensenovaApiKey: params.sensenovaApiKey } : {}),
        ...(params.sensenovaApiBaseUrl !== undefined ? { sensenovaApiBaseUrl: params.sensenovaApiBaseUrl } : {}),
        ...(params.seedreamApiKey !== undefined ? { seedreamApiKey: params.seedreamApiKey } : {}),
        ...(params.seedreamApiBaseUrl !== undefined ? { seedreamApiBaseUrl: params.seedreamApiBaseUrl } : {})
    };
    const providerConfig = getProviderCredentialConfig(
        mergedConfig,
        provider,
        providerInstance.id,
        isDesktopProxyProvider(provider) ? getProviderCredentialOverrides(params, provider) : {}
    );
    const endpointFromConfig = cfg.providerEndpoints.find(
        (endpoint) => endpoint.id === providerConfig.providerInstanceId
    );
    const providerEndpointId = endpointFromConfig?.id || providerConfig.providerInstanceId || providerInstance.id;
    const catalogEntry =
        findModelCatalogEntry(
            {
                providerEndpoints: cfg.providerEndpoints,
                modelCatalog: cfg.modelCatalog,
                modelTaskDefaultCatalogEntryIds: cfg.modelTaskDefaultCatalogEntryIds
            },
            { providerEndpointId, rawModelId: params.model }
        ) || null;
    const taskType: ManagedGenerationTaskType = params.mode === 'edit' ? 'image.edit' : 'image.generate';
    const tasks: ModelTaskCapability[] = ['image.generate'];
    if (modelDefinition.supportsEditing) tasks.push('image.edit');
    if (modelDefinition.supportsMask) tasks.push('image.maskEdit');

    return {
        endpoint: {
            id: providerEndpointId,
            provider: endpointFromConfig?.provider || imageProviderToManagedProvider(provider),
            protocol: endpointFromConfig?.protocol || imageProviderToManagedProtocol(provider),
            apiBaseUrl:
                providerConfig.apiBaseUrl || endpointFromConfig?.apiBaseUrl || getProviderDefaultBaseUrl(provider),
            name: endpointFromConfig?.name || providerConfig.providerInstanceName
        },
        model: {
            catalogEntryId: catalogEntry?.id || getCatalogEntryId(providerEndpointId, params.model),
            rawModelId: params.model,
            providerEndpointId,
            provider:
                catalogEntry?.provider || endpointFromConfig?.provider || imageProviderToManagedProvider(provider),
            protocol:
                catalogEntry?.protocol || endpointFromConfig?.protocol || imageProviderToManagedProtocol(provider),
            capabilities: { tasks }
        },
        credentialApiKey: providerConfig.apiKey,
        taskType
    };
}

function getStreamingImageB64(event: { b64_json?: unknown }): string | null {
    return typeof event.b64_json === 'string' && event.b64_json.length > 0 ? event.b64_json : null;
}

function getStreamingProgressIndex(
    event: { partial_image_index?: unknown; index?: unknown },
    fallback: number
): number {
    if (typeof event.partial_image_index === 'number') return event.partial_image_index;
    if (typeof event.index === 'number') return event.index;
    return fallback;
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
    const mode = params.imageStorageMode;
    if (mode && mode !== 'auto') return mode as 'fs' | 'indexeddb';

    const explicitMode = process.env.NEXT_PUBLIC_IMAGE_STORAGE_MODE;
    const vercelEnv = process.env.NEXT_PUBLIC_VERCEL_ENV;
    const isOnVercel = vercelEnv === 'production' || vercelEnv === 'preview';

    if (explicitMode === 'fs') return 'fs';
    if (explicitMode === 'indexeddb') return 'indexeddb';
    return isOnVercel ? 'indexeddb' : 'fs';
}

function isDesktopProxyProvider(value: string): value is DesktopProxyProvider {
    return value === 'openai' || value === 'google' || value === 'sensenova' || value === 'seedream';
}

function bytesToNumberArray(bytes: Uint8Array): number[] {
    return Array.from(bytes);
}

function isRemoteHttpUrl(pathOrUrl: string | undefined): boolean {
    if (!pathOrUrl || pathOrUrl.startsWith('/api/')) return false;

    try {
        if (typeof window === 'undefined') {
            const url = new URL(pathOrUrl);
            return url.protocol === 'http:' || url.protocol === 'https:';
        }

        const url = new URL(pathOrUrl, window.location.href);
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== window.location.origin;
    } catch {
        return false;
    }
}

async function fileToDesktopProxyImage(file: File): Promise<DesktopProxyImageFile> {
    return {
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        bytes: bytesToNumberArray(new Uint8Array(await file.arrayBuffer()))
    };
}

async function fetchRemoteImageAsBlob(
    img: { path?: string; output_format?: string },
    passwordHash?: string
): Promise<Blob> {
    const remoteUrl = img.path;
    if (!remoteUrl) throw new Error('远程图片 URL 不存在。');
    const fallbackMimeType = getMimeTypeFromFormat(img.output_format || 'png');

    if (isTauriDesktop()) {
        const remoteImage = await invokeDesktopCommand<DesktopRemoteImageResponse>('proxy_remote_image_with_type', {
            url: remoteUrl,
            proxyConfig: desktopProxyConfigFromAppConfig(loadConfig())
        });
        const blob = new Blob([new Uint8Array(remoteImage.bytes)], {
            type: remoteImage.contentType || fallbackMimeType
        });
        if (blob.size === 0) throw new Error('远程图片返回内容为空。');
        return blob;
    }

    const proxyParams = new URLSearchParams({ url: remoteUrl });
    if (passwordHash) proxyParams.set('passwordHash', passwordHash);
    const response = await fetch(`/api/image-proxy?${proxyParams.toString()}`);
    if (!response.ok) {
        throw new Error(`远程图片下载失败：HTTP ${response.status}`);
    }
    const blob = await response.blob();
    if (blob.size === 0) throw new Error('远程图片返回内容为空。');
    return new Blob([blob], { type: blob.type || fallbackMimeType });
}

async function persistTaskImageBlob(
    img: { filename: string },
    blob: Blob,
    storageMode: 'fs' | 'indexeddb',
    options: { desktopStoragePath?: string } = {}
): Promise<{
    path: string;
    filePath?: string;
    filename: string;
    size?: number;
    usedDesktopFilesystem: boolean;
    usedFallback: boolean;
}> {
    const byteArray = new Uint8Array(await blob.arrayBuffer());

    if (storageMode === 'fs' && isTauriDesktop()) {
        const saveResult = await invokeDesktopCommand<DesktopLocalImageSaveResult>('save_local_image', {
            filename: img.filename,
            bytes: bytesToNumberArray(byteArray),
            customStoragePath: options.desktopStoragePath?.trim() || undefined
        });
        return {
            path: URL.createObjectURL(blob),
            filePath: saveResult.path,
            filename: saveResult.filename,
            size: byteArray.length,
            usedDesktopFilesystem: true,
            usedFallback: false
        };
    }

    await db.images.put({
        filename: img.filename,
        blob,
        size: blob.size,
        mimeType: blob.type || 'application/octet-stream',
        syncStatus: 'local_only',
        lastModifiedLocal: Date.now()
    });
    return {
        path: URL.createObjectURL(blob),
        filename: img.filename,
        size: blob.size,
        usedDesktopFilesystem: false,
        usedFallback: storageMode !== 'indexeddb'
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

function getProviderCredentialOverrides(
    params: TaskExecutionParams,
    provider: DesktopProxyProvider
): { apiKey?: string; apiBaseUrl?: string } {
    if (provider === 'google') {
        return { apiKey: params.geminiApiKey, apiBaseUrl: params.geminiApiBaseUrl };
    }
    if (provider === 'sensenova') {
        return { apiKey: params.sensenovaApiKey, apiBaseUrl: params.sensenovaApiBaseUrl };
    }
    if (provider === 'seedream') {
        return { apiKey: params.seedreamApiKey, apiBaseUrl: params.seedreamApiBaseUrl };
    }
    return { apiKey: params.apiKey, apiBaseUrl: params.apiBaseUrl };
}

async function buildDesktopProxyImagesRequest(
    params: TaskExecutionParams
): Promise<DesktopProxyImagesRequest | TaskError> {
    const provider = getModelProvider(params.model, params.customImageModels);
    if (!isDesktopProxyProvider(provider)) {
        return `${provider} 暂未接入桌面端 Rust 中转，请切换到客户端直连或等待支持。`;
    }

    const cfg = loadConfig();
    const mergedConfig = {
        ...cfg,
        ...(params.apiKey !== undefined ? { openaiApiKey: params.apiKey } : {}),
        ...(params.apiBaseUrl !== undefined ? { openaiApiBaseUrl: params.apiBaseUrl } : {}),
        ...(params.geminiApiKey !== undefined ? { geminiApiKey: params.geminiApiKey } : {}),
        ...(params.geminiApiBaseUrl !== undefined ? { geminiApiBaseUrl: params.geminiApiBaseUrl } : {}),
        ...(params.sensenovaApiKey !== undefined ? { sensenovaApiKey: params.sensenovaApiKey } : {}),
        ...(params.sensenovaApiBaseUrl !== undefined ? { sensenovaApiBaseUrl: params.sensenovaApiBaseUrl } : {}),
        ...(params.seedreamApiKey !== undefined ? { seedreamApiKey: params.seedreamApiKey } : {}),
        ...(params.seedreamApiBaseUrl !== undefined ? { seedreamApiBaseUrl: params.seedreamApiBaseUrl } : {})
    };
    const providerConfig = getProviderCredentialConfig(
        mergedConfig,
        provider,
        params.providerInstanceId,
        getProviderCredentialOverrides(params, provider)
    );
    const modelDefinition = getImageModel(params.model, params.customImageModels);
    const openAICompatibleProviderDefaults = getOpenAICompatibleProviderDefaults(provider);
    const defaultProviderOptions = openAICompatibleProviderDefaults
        ? params.mode === 'edit'
            ? openAICompatibleProviderDefaults.defaultEditParams
            : openAICompatibleProviderDefaults.defaultGenerateParams
        : undefined;
    const providerOptions = mergeProviderOptions(
        defaultProviderOptions,
        modelDefinition.providerOptions,
        params.providerOptions
    );

    if (params.mode === 'edit' && !modelDefinition.supportsEditing) {
        return `${modelDefinition.label} 暂不支持图像编辑。`;
    }
    if (params.mode === 'edit' && params.editMaskFile && !modelDefinition.supportsMask && provider !== 'openai') {
        return `${modelDefinition.label} 暂不支持蒙版编辑，请移除蒙版后重试。`;
    }

    const editImages =
        params.mode === 'edit' ? await Promise.all((params.editImages ?? []).map(fileToDesktopProxyImage)) : [];
    if (params.mode === 'edit' && editImages.length === 0) {
        return '编辑模式至少需要一张图片。';
    }
    const editMaskFile = params.editMaskFile ? await fileToDesktopProxyImage(params.editMaskFile) : undefined;

    const proxyConfig = desktopProxyConfigFromAppConfig(cfg);

    const request = {
        mode: params.mode,
        model: params.model,
        prompt: params.prompt,
        n: params.n,
        size: params.size ?? modelDefinition.defaultSize ?? (params.mode === 'generate' ? 'auto' : undefined),
        quality: params.quality,
        outputFormat: params.output_format,
        outputCompression: params.output_compression,
        background: params.background,
        moderation: params.moderation,
        provider,
        apiKey: providerConfig.apiKey || undefined,
        apiBaseUrl: providerConfig.apiBaseUrl || getProviderDefaultBaseUrl(provider),
        providerOptions,
        editImages,
        enableStreaming: params.enableStreaming,
        partialImages: params.partialImages,
        proxyConfig,
        debugMode: cfg.desktopDebugMode,
        ...(editMaskFile ? { editMaskFile } : {})
    };

    if (cfg.desktopDebugMode) {
        console.info('[Desktop proxy debug] image request', {
            provider,
            mode: params.mode,
            model: params.model,
            imageCount: params.n,
            streaming: params.enableStreaming,
            proxyMode: proxyConfig.mode,
            hasApiBaseUrl: Boolean(providerConfig.apiBaseUrl),
            hasProviderOptions: Object.keys(providerOptions).length > 0
        });
    }

    return request;
}

async function processImagesForTask(
    inputImages: { filename: string; b64_json?: string; path?: string; output_format?: string; size?: number }[],
    storageMode: 'fs' | 'indexeddb',
    options: { desktopStoragePath?: string; passwordHash?: string } = {}
): Promise<{ results: { path: string; filename: string; size?: number }[]; actualStorageMode: ImageStorageMode }> {
    console.log(
        `[TaskExecutor] processImagesForTask: Input ${inputImages.length} images, requested storageMode: ${storageMode}`
    );
    inputImages.forEach((img, idx) => {
        console.log(`  [${idx}] ${img.filename}: hasPath=${!!img.path}, hasB64=${!!img.b64_json}`);
    });

    const results: { path: string; filename: string; size?: number }[] = [];
    let usedFallback = false;
    let usedDesktopFilesystem = false;

    for (const img of inputImages) {
        if (img.path) {
            if (isRemoteHttpUrl(img.path)) {
                console.log(`  → Downloading remote result before storing locally: ${img.filename}`);
                try {
                    const remoteBlob = await fetchRemoteImageAsBlob(img, options.passwordHash);
                    const persisted = await persistTaskImageBlob(img, remoteBlob, storageMode, options);
                    img.filename = persisted.filename;
                    img.size = persisted.size;

                    if (persisted.usedDesktopFilesystem) {
                        img.path = persisted.filePath || persisted.filename;
                        usedDesktopFilesystem = true;
                    } else {
                        delete img.path;
                        usedFallback = usedFallback || persisted.usedFallback;
                    }

                    results.push({
                        path: persisted.path,
                        filename: persisted.filename,
                        size: persisted.size
                    });
                    continue;
                } catch (error) {
                    throw new Error(`云端图片已生成，但本地保存失败：${img.filename}`, { cause: error });
                }
            }

            console.log(`  ✓ Using existing path for ${img.filename}: ${img.path}`);
            results.push({
                path: img.path,
                filename: img.filename,
                ...(typeof img.size === 'number' ? { size: img.size } : {})
            });
        } else if (img.b64_json) {
            console.log(`  → Processing base64 data for ${img.filename}`);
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
                    console.log(`  ✓ Saved ${saveResult.filename} to desktop filesystem: ${saveResult.path}`);
                    results.push({ path: blobUrl, filename: saveResult.filename, size: byteArray.length });
                    continue;
                }

                // Direct Mode Fallback: Always save to IndexedDB if no path exists
                // (browser cannot write to server filesystem)
                if (!img.path && img.b64_json) {
                    if (storageMode === 'fs') {
                        console.warn(
                            `⚠️ [TaskExecutor] Storage mode conflict: Fallback to IndexedDB for ${img.filename} because base64 data received without file path (Direct Mode).`
                        );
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
                    console.log(`  ✓ Saved ${img.filename} to IndexedDB`);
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

    // Determine actual storage mode used
    const actualStorageMode: ImageStorageMode = usedDesktopFilesystem
        ? 'fs'
        : inputImages.every((img) => Boolean(img.path) && !img.b64_json)
          ? 'url'
          : usedFallback
            ? 'indexeddb'
            : storageMode;
    console.log(`[TaskExecutor] processImagesForTask: Completed, actualStorageMode: ${actualStorageMode}`);

    return { results, actualStorageMode };
}

function normalizeOpenAIImages(
    data: OpenAIImageData[],
    outputFormat: string,
    timestamp: number = Date.now()
): CompletedImage[] {
    return data
        .map((img, index): CompletedImage | null => {
            if (img.b64_json) {
                return {
                    filename: `${timestamp}-${index}.${outputFormat}`,
                    b64_json: img.b64_json,
                    output_format: outputFormat
                };
            }

            if (img.url) {
                return {
                    filename: `${timestamp}-${index}.${outputFormat}`,
                    path: img.url,
                    output_format: outputFormat
                };
            }

            return null;
        })
        .filter((image): image is CompletedImage => image !== null);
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
        ...(params.quality ? { quality: params.quality } : {}),
        ...(params.output_format ? { outputFormat: params.output_format } : {}),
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
    params: TaskExecutionParams
): Promise<ManagedTaskStatusResponse | TaskError> {
    while (true) {
        if (params.signal?.aborted) return '任务已取消';
        const response = await queryManagedTaskStatusBatched(
            record.taskServiceId,
            record.managedTaskId,
            params.signal,
            params.passwordHash
        );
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
    status: ManagedTaskStatusResponse | null,
    startTime: number
): Promise<TaskResult | TaskError> {
    updateManagedTaskClientRecord(record.managedTaskId, { importState: 'importing' });
    try {
        const imported = await importManagedTaskResult(
            {
                managedTaskId: record.managedTaskId,
                taskServiceId: record.taskServiceId,
                passwordHash: params.passwordHash
            },
            params.signal
        );
        const completionImages: CompletedImage[] = imported.images.map((image) => ({
            filename: image.filename,
            b64_json: image.b64_json,
            output_format: image.output_format,
            size: image.size
        }));
        const storageMode = getStorageMode(params);
        const { results: paths, actualStorageMode } = await processImagesForTask(completionImages, storageMode, {
            desktopStoragePath: params.imageStoragePath,
            passwordHash: params.passwordHash
        });
        const durationMs = getManagedTaskDurationMs(status, startTime);
        const historyEntry = buildHistoryEntry(
            completionImages,
            startTime,
            durationMs,
            params.size,
            params.model,
            params.mode,
            params.quality ?? 'auto',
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
    startTime: number
): Promise<ManagedTaskExecutionOutcome> {
    if (isTauriDesktop() && !params.managedTaskRecord) return { handled: false };

    let record = params.managedTaskRecord;
    if (!record) {
        const context = resolveManagedTaskContext(params);
        let resolveResponse;
        try {
            resolveResponse = await resolveManagedTaskExecutionRequest(
                {
                    taskType: context.taskType,
                    endpoint: context.endpoint,
                    model: context.model,
                    defaultMode: params.connectionMode,
                    passwordHash: params.passwordHash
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

        const clientTaskId = params.clientTaskId || generateId('task');
        const parameters = buildManagedTaskParameters(params);
        const parameterDigest = hashManagedTaskText(JSON.stringify(parameters));
        const submitResponse = await submitManagedTaskRequest(
            {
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
                    mode: 'user-delegated',
                    apiKey: context.credentialApiKey
                },
                clientContext: {
                    appInstanceId: getManagedTaskAppInstanceId(),
                    ...(params.workspaceScope?.workspaceId ? { workspaceId: params.workspaceScope.workspaceId } : {}),
                    source: 'web',
                    locale: typeof navigator !== 'undefined' ? navigator.language : undefined
                },
                historyInput: {
                    ...buildManagedTaskHistoryParams(params),
                    outputFormat: params.output_format,
                    outputCompression: params.output_compression,
                    imageStorageMode: params.imageStorageMode
                },
                passwordHash: params.passwordHash
            },
            params.signal
        );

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

    const status = await waitForManagedTaskSucceeded(record, params);
    if (typeof status === 'string') return { handled: true, result: status };
    return { handled: true, result: await importManagedTaskImages(record, params, status, startTime) };
}

export async function executeTask(params: TaskExecutionParams): Promise<TaskResult | TaskError> {
    const startTime = Date.now();
    const startMonotonic = typeof performance !== 'undefined' ? performance.now() : startTime;

    try {
        if (params.signal?.aborted) {
            return '任务已取消';
        }

        const managedTaskOutcome = await executeManagedTaskMode(params, startTime);
        if (managedTaskOutcome.handled) return managedTaskOutcome.result;

        const provider = getModelProvider(params.model, params.customImageModels);
        const openAICompatibleProviderDefaults = getOpenAICompatibleProviderDefaults(provider);

        if (params.mode === 'edit') {
            const imageReferenceConstraints = getImageReferenceConstraints(params.model, {
                customImageModels: params.customImageModels,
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

        if (openAICompatibleProviderDefaults) {
            if (params.enableStreaming) {
                return `${openAICompatibleProviderDefaults.providerLabel} 暂不支持流式预览，请关闭流式预览后重试。`;
            }

            return params.connectionMode === 'direct'
                ? executeOpenAICompatibleProviderMode(params, startMonotonic, openAICompatibleProviderDefaults)
                : executeProxyMode(params, startMonotonic);
        }

        if (provider === 'google') {
            if (params.enableStreaming) {
                return 'Gemini Nano Banana 2 暂不支持流式预览，请关闭流式预览后重试。';
            }
            return params.connectionMode === 'direct'
                ? executeGeminiMode(params, startMonotonic)
                : executeProxyMode(params, startMonotonic);
        }

        if (params.connectionMode === 'direct') {
            return executeDirectMode(params, startMonotonic);
        } else {
            return executeProxyMode(params, startMonotonic);
        }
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

async function executeGeminiMode(params: TaskExecutionParams, startTime: number): Promise<TaskResult | TaskError> {
    const cfg = loadConfig();
    const providerConfig = {
        apiKey: params.geminiApiKey || cfg.geminiApiKey || undefined,
        baseUrl: params.geminiApiBaseUrl || cfg.geminiApiBaseUrl || undefined
    };
    const storageMode = params.imageStorageMode === 'fs' && params.connectionMode === 'proxy' ? 'fs' : 'indexeddb';
    const providerResult =
        params.mode === 'generate'
            ? await generateGeminiImage(
                  {
                      model: params.model,
                      prompt: params.prompt,
                      n: Math.max(1, Math.min(params.n, 10)),
                      size: params.size,
                      quality: params.quality,
                      output_format: params.output_format,
                      output_compression: params.output_compression,
                      background: params.background,
                      moderation: params.moderation,
                      signal: params.signal
                  },
                  providerConfig
              )
            : await editGeminiImage(
                  {
                      model: params.model,
                      prompt: params.prompt,
                      imageFiles: params.editImages ?? [],
                      maskFile: params.editMaskFile,
                      n: Math.max(1, Math.min(params.n, 10)),
                      size: params.size,
                      quality: params.quality,
                      signal: params.signal
                  },
                  providerConfig
              );

    const completedImages: CompletedImage[] = providerResult.images.map((image, index) => ({
        filename: `${Date.now()}-${index}.${image.output_format}`,
        b64_json: image.b64_json,
        output_format: image.output_format
    }));

    const durationMs = Math.round(performance.now() - startTime);
    const { results: paths, actualStorageMode } = await processImagesForTask(completedImages, storageMode, {
        desktopStoragePath: params.imageStoragePath,
        passwordHash: params.passwordHash
    });
    const historyEntry = buildHistoryEntry(
        completedImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        params.quality ?? 'auto',
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        providerResult.images[0]?.output_format ?? params.output_format ?? 'png',
        params.prompt,
        actualStorageMode,
        providerResult.usage
    );

    return { images: paths, historyEntry, durationMs };
}

async function executeOpenAICompatibleProviderMode(
    params: TaskExecutionParams,
    startTime: number,
    providerDefaults: OpenAICompatibleProviderDefaults
): Promise<TaskResult | TaskError> {
    const cfg = loadConfig();
    const provider = getModelProvider(params.model, params.customImageModels);
    const providerConfig = getProviderCredentialConfig(
        {
            ...cfg,
            ...(provider === 'sensenova' && params.sensenovaApiKey !== undefined
                ? { sensenovaApiKey: params.sensenovaApiKey }
                : {}),
            ...(provider === 'sensenova' && params.sensenovaApiBaseUrl !== undefined
                ? { sensenovaApiBaseUrl: params.sensenovaApiBaseUrl }
                : {}),
            ...(provider === 'seedream' && params.seedreamApiKey !== undefined
                ? { seedreamApiKey: params.seedreamApiKey }
                : {}),
            ...(provider === 'seedream' && params.seedreamApiBaseUrl !== undefined
                ? { seedreamApiBaseUrl: params.seedreamApiBaseUrl }
                : {})
        },
        provider,
        params.providerInstanceId,
        getProviderCredentialOverrides(params, provider)
    );
    const modelDefinition = getImageModel(params.model, params.customImageModels);
    const providerOptions = { ...(modelDefinition.providerOptions ?? {}), ...(params.providerOptions ?? {}) };
    const storageMode = params.imageStorageMode === 'fs' && params.connectionMode === 'proxy' ? 'fs' : 'indexeddb';
    const providerResult =
        params.mode === 'generate'
            ? await generateOpenAICompatibleImage(
                  {
                      model: params.model,
                      prompt: params.prompt,
                      n: params.n,
                      size: params.size ?? modelDefinition.defaultSize,
                      quality: params.quality,
                      output_format: params.output_format,
                      output_compression: params.output_compression,
                      background: params.background,
                      moderation: params.moderation,
                      providerOptions,
                      signal: params.signal
                  },
                  { apiKey: providerConfig.apiKey || undefined, baseUrl: providerConfig.apiBaseUrl || undefined },
                  providerDefaults
              )
            : await editOpenAICompatibleImage(
                  {
                      model: params.model,
                      prompt: params.prompt,
                      imageFiles: params.editImages ?? [],
                      maskFile: params.editMaskFile,
                      n: params.n,
                      size: params.size ?? modelDefinition.defaultSize,
                      quality: params.quality,
                      providerOptions,
                      signal: params.signal
                  },
                  { apiKey: providerConfig.apiKey || undefined, baseUrl: providerConfig.apiBaseUrl || undefined },
                  providerDefaults
              );

    const completedImages: CompletedImage[] = providerResult.images.map((image, index) => ({
        filename: `${Date.now()}-${index}.${image.output_format}`,
        ...(image.b64_json ? { b64_json: image.b64_json } : {}),
        ...(image.path ? { path: image.path } : {}),
        output_format: image.output_format
    }));

    const durationMs = Math.round(performance.now() - startTime);
    const { results: paths, actualStorageMode } = await processImagesForTask(completedImages, storageMode, {
        desktopStoragePath: params.imageStoragePath,
        passwordHash: params.passwordHash
    });
    const historyEntry = buildHistoryEntry(
        completedImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        params.quality ?? 'auto',
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        providerResult.images[0]?.output_format ?? params.output_format ?? 'png',
        params.prompt,
        actualStorageMode,
        providerResult.usage
    );

    return { images: paths, historyEntry, durationMs };
}

async function executeDirectMode(params: TaskExecutionParams, startTime: number): Promise<TaskResult | TaskError> {
    const { apiKey, apiBaseUrl, signal, onProgress } = params;

    if (!apiKey) {
        return CONFIGURATION_REQUIRED_MESSAGE;
    }

    if (!isOpenAIImageModel(params.model, params.customImageModels)) {
        return `OpenAI 执行器不支持模型 ${params.model}`;
    }

    const directClient = new OpenAI({
        apiKey,
        ...(apiBaseUrl && { baseURL: apiBaseUrl }),
        dangerouslyAllowBrowser: true
    });

    const storageMode = params.imageStorageMode === 'fs' ? 'fs' : 'indexeddb';

    if (params.mode === 'generate') {
        const modelDefinition = getImageModel(params.model, params.customImageModels);
        const providerOptions = { ...(modelDefinition.providerOptions ?? {}), ...(params.providerOptions ?? {}) };
        const outputFormat = normalizeImageOutputFormat(params.output_format ?? 'png');
        const baseParams: Record<string, unknown> = {
            model: params.model,
            prompt: params.prompt,
            n: Math.max(1, Math.min(params.n, 10)),
            size: (params.size ?? 'auto') as OpenAI.Images.ImageGenerateParams['size'],
            quality: params.quality,
            output_format: params.output_format,
            background: params.background,
            moderation: params.moderation,
            ...providerOptions
        };

        if (
            (params.output_format === 'jpeg' || params.output_format === 'webp') &&
            params.output_compression !== undefined
        ) {
            baseParams.output_compression = params.output_compression;
        }

        if (params.enableStreaming) {
            const actualPartial = Math.max(1, Math.min(params.partialImages, 3)) as 1 | 2 | 3;
            const streamParams = {
                ...baseParams,
                stream: true as const,
                partial_images: actualPartial
            } as unknown as OpenAI.Images.ImageGenerateParamsStreaming;
            const stream = await directClient.images.generate(streamParams);

            let imageIndex = 0;
            const completedImages: CompletedImage[] = [];
            let latestPartialImage: CompletedImage | null = null;
            let finalUsage: OpenAI.Images.ImagesResponse['usage'] | undefined;
            const streamTimestamp = Date.now();

            for await (const event of stream) {
                if (signal?.aborted) return '任务已取消';

                if (event.type === 'image_generation.partial_image') {
                    const b64 = getStreamingImageB64(event);
                    if (b64) {
                        onProgress?.({
                            type: 'streaming_partial',
                            index: getStreamingProgressIndex(event, imageIndex),
                            b64_json: b64
                        });
                        latestPartialImage = createStreamingCompletedImage(
                            streamTimestamp,
                            imageIndex,
                            b64,
                            event.output_format ?? outputFormat
                        );
                    }
                } else if (event.type === 'image_generation.completed') {
                    const b64 = getStreamingImageB64(event) ?? latestPartialImage?.b64_json;
                    if (b64) {
                        completedImages.push(
                            createStreamingCompletedImage(
                                streamTimestamp,
                                imageIndex,
                                b64,
                                event.output_format ?? latestPartialImage?.output_format ?? outputFormat
                            )
                        );
                    }
                    if ('usage' in event && event.usage) {
                        finalUsage = event.usage as OpenAI.Images.ImagesResponse['usage'];
                    }
                    imageIndex++;
                }
            }

            const durationMs = Math.round(performance.now() - startTime);
            const finalImages =
                completedImages.length > 0 ? completedImages : latestPartialImage ? [latestPartialImage] : [];
            if (finalImages.length === 0) {
                return '未生成任何图片';
            }

            const { results: paths, actualStorageMode } = await processImagesForTask(finalImages, storageMode, {
                desktopStoragePath: params.imageStoragePath,
                passwordHash: params.passwordHash
            });
            const historyEntry = buildHistoryEntry(
                finalImages,
                startTime,
                durationMs,
                params.size,
                params.model,
                'generate',
                params.quality ?? 'auto',
                params.background ?? 'auto',
                params.moderation ?? 'auto',
                outputFormat,
                params.prompt,
                actualStorageMode,
                finalUsage
            );

            return { images: paths, historyEntry, durationMs };
        }

        const result = await directClient.images.generate(
            baseParams as unknown as OpenAI.Images.ImageGenerateParamsNonStreaming
        );
        if (hasApiErrorPayload(result)) return formatApiError(result);
        if (!result.data?.length) return 'API 响应中没有有效的图片数据。';

        const durationMs = Math.round(performance.now() - startTime);
        const completedImages = normalizeOpenAIImages(result.data, outputFormat);
        if (completedImages.length === 0) return 'API 响应中没有有效的图片数据。';

        const { results: paths, actualStorageMode } = await processImagesForTask(completedImages, storageMode, {
            desktopStoragePath: params.imageStoragePath,
            passwordHash: params.passwordHash
        });
        const historyEntry = buildHistoryEntry(
            completedImages,
            startTime,
            durationMs,
            params.size,
            params.model,
            'generate',
            params.quality ?? 'auto',
            params.background ?? 'auto',
            params.moderation ?? 'auto',
            outputFormat,
            params.prompt,
            actualStorageMode,
            result.usage
        );

        return { images: paths, historyEntry, durationMs };
    } else {
        const editImages = params.editImages ?? [];
        if (editImages.length === 0) return '编辑模式至少需要一张图片。';

        const modelDefinition = getImageModel(params.model, params.customImageModels);
        const providerOptions = { ...(modelDefinition.providerOptions ?? {}), ...(params.providerOptions ?? {}) };
        const editParams: Record<string, unknown> = {
            model: params.model,
            prompt: params.prompt,
            image: editImages,
            n: Math.max(1, Math.min(params.n, 10)),
            size: params.size === 'auto' ? undefined : (params.size as OpenAI.Images.ImageEditParams['size']),
            quality: params.quality === 'auto' ? undefined : params.quality,
            ...providerOptions,
            ...(params.editMaskFile ? { mask: params.editMaskFile } : {})
        };

        if (params.enableStreaming) {
            const actualPartial = Math.max(1, Math.min(params.partialImages, 3)) as 1 | 2 | 3;
            const streamEditParams = {
                ...editParams,
                stream: true as const,
                partial_images: actualPartial
            } as unknown as OpenAI.Images.ImageEditParamsStreaming;
            const stream = await directClient.images.edit(streamEditParams);

            let imageIndex = 0;
            const completedImages: CompletedImage[] = [];
            let latestPartialImage: CompletedImage | null = null;
            let finalUsage: OpenAI.Images.ImagesResponse['usage'] | undefined;
            const streamTimestamp = Date.now();

            for await (const event of stream) {
                if (signal?.aborted) return '任务已取消';

                if (event.type === 'image_edit.partial_image') {
                    const b64 = getStreamingImageB64(event);
                    if (b64) {
                        onProgress?.({
                            type: 'streaming_partial',
                            index: getStreamingProgressIndex(event, imageIndex),
                            b64_json: b64
                        });
                        latestPartialImage = createStreamingCompletedImage(
                            streamTimestamp,
                            imageIndex,
                            b64,
                            event.output_format ?? 'png'
                        );
                    }
                } else if (event.type === 'image_edit.completed') {
                    const b64 = getStreamingImageB64(event) ?? latestPartialImage?.b64_json;
                    if (b64) {
                        completedImages.push(
                            createStreamingCompletedImage(
                                streamTimestamp,
                                imageIndex,
                                b64,
                                event.output_format ?? latestPartialImage?.output_format ?? 'png'
                            )
                        );
                    }
                    if ('usage' in event && event.usage) {
                        finalUsage = event.usage as OpenAI.Images.ImagesResponse['usage'];
                    }
                    imageIndex++;
                }
            }

            const durationMs = Math.round(performance.now() - startTime);
            const finalImages =
                completedImages.length > 0 ? completedImages : latestPartialImage ? [latestPartialImage] : [];
            if (finalImages.length === 0) return '未生成任何图片';

            const { results: paths, actualStorageMode } = await processImagesForTask(finalImages, storageMode, {
                desktopStoragePath: params.imageStoragePath,
                passwordHash: params.passwordHash
            });
            const historyEntry = buildHistoryEntry(
                finalImages,
                startTime,
                durationMs,
                params.size,
                params.model,
                'edit',
                params.quality ?? 'auto',
                'auto',
                'auto',
                'png',
                params.prompt,
                actualStorageMode,
                finalUsage
            );

            return { images: paths, historyEntry, durationMs };
        }

        const result = await directClient.images.edit(
            editParams as unknown as OpenAI.Images.ImageEditParamsNonStreaming
        );
        if (hasApiErrorPayload(result)) return formatApiError(result);
        if (!result.data?.length) return 'API 响应中没有有效的图片数据。';

        const durationMs = Math.round(performance.now() - startTime);
        const completedImages = normalizeOpenAIImages(result.data, 'png');
        if (completedImages.length === 0) return 'API 响应中没有有效的图片数据。';

        const { results: paths, actualStorageMode } = await processImagesForTask(completedImages, storageMode, {
            desktopStoragePath: params.imageStoragePath,
            passwordHash: params.passwordHash
        });
        const historyEntry = buildHistoryEntry(
            completedImages,
            startTime,
            durationMs,
            params.size,
            params.model,
            'edit',
            params.quality ?? 'auto',
            'auto',
            'auto',
            'png',
            params.prompt,
            actualStorageMode,
            result.usage
        );

        return { images: paths, historyEntry, durationMs };
    }
}

async function executeProxyMode(params: TaskExecutionParams, startTime: number): Promise<TaskResult | TaskError> {
    if (isTauriDesktop()) {
        return executeDesktopRustProxyMode(params, startTime);
    }

    const { signal, passwordHash, onProgress } = params;

    const apiFormData = new FormData();
    if (params.passwordHash) apiFormData.append('passwordHash', params.passwordHash);
    apiFormData.append('mode', params.mode);

    if (params.enableStreaming) {
        apiFormData.append('stream', 'true');
        apiFormData.append('partial_images', params.partialImages.toString());
    }

    if (params.providerInstanceId) {
        apiFormData.append('providerInstanceId', params.providerInstanceId);
    }

    if (params.mode === 'generate') {
        apiFormData.append('model', params.model);
        apiFormData.append('prompt', params.prompt);
        apiFormData.append('n', params.n.toString());
        apiFormData.append('size', params.size ?? 'auto');
        apiFormData.append('quality', params.quality ?? 'auto');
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
        if (params.editImages) {
            params.editImages.forEach((file, index) => {
                apiFormData.append(`image_${index}`, file, file.name);
            });
        }
        if (params.editMaskFile) {
            apiFormData.append('mask', params.editMaskFile, params.editMaskFile.name);
        }
    }

    const cfg = loadConfig();
    const proxyCustomImageModels = params.customImageModels ?? cfg.customImageModels;
    const provider = getModelProvider(params.model, proxyCustomImageModels);
    const providerConfig = getProviderCredentialConfig(
        {
            ...cfg,
            ...(params.apiKey !== undefined ? { openaiApiKey: params.apiKey } : {}),
            ...(params.apiBaseUrl !== undefined ? { openaiApiBaseUrl: params.apiBaseUrl } : {}),
            ...(params.geminiApiKey !== undefined ? { geminiApiKey: params.geminiApiKey } : {}),
            ...(params.geminiApiBaseUrl !== undefined ? { geminiApiBaseUrl: params.geminiApiBaseUrl } : {}),
            ...(params.sensenovaApiKey !== undefined ? { sensenovaApiKey: params.sensenovaApiKey } : {}),
            ...(params.sensenovaApiBaseUrl !== undefined ? { sensenovaApiBaseUrl: params.sensenovaApiBaseUrl } : {}),
            ...(params.seedreamApiKey !== undefined ? { seedreamApiKey: params.seedreamApiKey } : {}),
            ...(params.seedreamApiBaseUrl !== undefined ? { seedreamApiBaseUrl: params.seedreamApiBaseUrl } : {})
        },
        provider,
        params.providerInstanceId,
        isDesktopProxyProvider(provider) ? getProviderCredentialOverrides(params, provider) : {}
    );
    const proxyApiKey = provider === 'openai' ? providerConfig.apiKey : params.apiKey || cfg.openaiApiKey;
    const proxyApiBaseUrl =
        provider === 'openai' ? providerConfig.apiBaseUrl : params.apiBaseUrl || cfg.openaiApiBaseUrl;
    const proxyGeminiApiKey = provider === 'google' ? providerConfig.apiKey : params.geminiApiKey || cfg.geminiApiKey;
    const proxyGeminiApiBaseUrl =
        provider === 'google' ? providerConfig.apiBaseUrl : params.geminiApiBaseUrl || cfg.geminiApiBaseUrl;
    const proxySensenovaApiKey =
        provider === 'sensenova' ? providerConfig.apiKey : params.sensenovaApiKey || cfg.sensenovaApiKey;
    const proxySensenovaApiBaseUrl =
        provider === 'sensenova' ? providerConfig.apiBaseUrl : params.sensenovaApiBaseUrl || cfg.sensenovaApiBaseUrl;
    const proxySeedreamApiKey =
        provider === 'seedream' ? providerConfig.apiKey : params.seedreamApiKey || cfg.seedreamApiKey;
    const proxySeedreamApiBaseUrl =
        provider === 'seedream' ? providerConfig.apiBaseUrl : params.seedreamApiBaseUrl || cfg.seedreamApiBaseUrl;
    const proxyStorageMode = params.imageStorageMode !== 'auto' ? params.imageStorageMode : cfg.imageStorageMode;

    if (proxyApiKey) apiFormData.append('x_config_api_key', proxyApiKey);
    if (proxyApiBaseUrl) apiFormData.append('x_config_api_base_url', proxyApiBaseUrl);
    if (proxyGeminiApiKey) apiFormData.append('x_config_gemini_api_key', proxyGeminiApiKey);
    if (proxyGeminiApiBaseUrl) apiFormData.append('x_config_gemini_api_base_url', proxyGeminiApiBaseUrl);
    if (proxySensenovaApiKey) apiFormData.append('x_config_sensenova_api_key', proxySensenovaApiKey);
    if (proxySensenovaApiBaseUrl) apiFormData.append('x_config_sensenova_api_base_url', proxySensenovaApiBaseUrl);
    if (proxySeedreamApiKey) apiFormData.append('x_config_seedream_api_key', proxySeedreamApiKey);
    if (proxySeedreamApiBaseUrl) apiFormData.append('x_config_seedream_api_base_url', proxySeedreamApiBaseUrl);
    if (proxyCustomImageModels.length > 0)
        apiFormData.append('x_config_custom_image_models', JSON.stringify(proxyCustomImageModels));
    if (params.providerOptions && Object.keys(params.providerOptions).length > 0) {
        apiFormData.append('provider_options', JSON.stringify(params.providerOptions));
    }
    if (proxyStorageMode && proxyStorageMode !== 'auto') apiFormData.append('x_config_storage_mode', proxyStorageMode);

    const headers: HeadersInit = {};
    if (passwordHash) headers['x-app-password'] = passwordHash;

    const response = await fetch('/api/images', {
        method: 'POST',
        body: apiFormData,
        headers,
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
                                { desktopStoragePath: params.imageStoragePath, passwordHash: params.passwordHash }
                            );
                            const historyEntry = buildHistoryEntry(
                                completionImages,
                                startTime,
                                event.durationMs ?? Math.round(performance.now() - startTime),
                                params.size,
                                params.model,
                                params.mode,
                                params.quality ?? 'auto',
                                params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
                                params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
                                params.output_format ?? 'png',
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
        if (response.status === 401 && params.passwordHash) {
            return '密码错误。请重新输入。';
        }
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
        desktopStoragePath: params.imageStoragePath,
        passwordHash: params.passwordHash
    });
    const historyEntry = buildHistoryEntry(
        completionImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        params.quality ?? 'auto',
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        params.output_format ?? 'png',
        params.prompt,
        actualStorageMode,
        result.usage
    );

    return { images: paths, historyEntry, durationMs };
}

async function executeDesktopRustProxyMode(
    params: TaskExecutionParams,
    startTime: number
): Promise<TaskResult | TaskError> {
    if (params.signal?.aborted) return '任务已取消';

    const request = await buildDesktopProxyImagesRequest(params);
    if (typeof request === 'string') return request;

    if (params.enableStreaming) {
        return executeDesktopStreamingProxyMode(params, request, startTime);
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
        desktopStoragePath: params.imageStoragePath,
        passwordHash: params.passwordHash
    });
    const historyEntry = buildHistoryEntry(
        completionImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        params.quality ?? 'auto',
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
    request: DesktopProxyImagesRequest,
    startTime: number
): Promise<TaskResult | TaskError> {
    const provider = getModelProvider(params.model, params.customImageModels);
    if (provider !== 'openai') {
        return `${provider} 暂不支持桌面端流式预览，请关闭流式预览后重试。`;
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
        desktopStoragePath: params.imageStoragePath,
        passwordHash: params.passwordHash
    });
    const historyEntry = buildHistoryEntry(
        completionImages,
        startTime,
        durationMs,
        params.size,
        params.model,
        params.mode,
        params.quality ?? 'auto',
        params.mode === 'generate' ? (params.background ?? 'auto') : 'auto',
        params.mode === 'generate' ? (params.moderation ?? 'auto') : 'auto',
        normalizeImageOutputFormat(params.output_format ?? completionImages[0]?.output_format),
        params.prompt,
        actualStorageMode,
        finalUsage
    );

    return { images: paths, historyEntry, durationMs };
}
