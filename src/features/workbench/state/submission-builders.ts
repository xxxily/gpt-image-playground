import type { EditingFormData } from '@/components/editing-form';
import { VISION_TEXT_PROVIDER_LABELS } from '@/features/workbench/state/workbench-types';
import type { SubmitParams } from '@/hooks/useTaskManager';
import type { AccountWorkbenchProvider } from '@/lib/account-workbench';
import { withAccountWorkbenchProvider } from '@/lib/account-workbench';
import { mergeConfigPatch, type AppConfig, type AppConfigPartialUpdate } from '@/lib/config';
import { getClientDirectLinkRestriction } from '@/lib/connection-policy';
import { translateMessage } from '@/lib/i18n/translator';
import {
    getImageReferenceConstraints,
    getImageReferenceValidationIssueMessageDescriptor,
    validateImageReferenceFiles
} from '@/lib/image-reference-limits';
import { getImageModel } from '@/lib/model-registry';
import { getProviderCredentialConfig, getProviderDefaultBaseUrl } from '@/lib/provider-config';
import {
    extractCustomImageModelsFromCatalog,
    getProviderEndpointSource,
    resolveVisionTextCatalogSelection
} from '@/lib/provider-model-catalog';
import { mergeProviderOptions } from '@/lib/provider-options';
import { getOpenAICompatibleProviderDefaults } from '@/lib/providers/openai-compatible-presets';
import { resolveClientDirectLinkConnectionMode } from '@/lib/shared-config';
import type { ShowcaseAttribution } from '@/lib/showcase';
import { resolveImageRequestSize } from '@/lib/size-utils';
import { createImageTaskRunDetails, createVisionTextTaskRunDetails } from '@/lib/task-run-details';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import type {
    ImageToTextStructuredResult,
    VisionTextApiCompatibility,
    VisionTextDetail,
    VisionTextResponseFormat,
    VisionTextTaskType
} from '@/lib/vision-text-types';
import type { ProviderUsage } from '@/lib/provider-types';
import type { TaskStatus } from '@/lib/tasks';
import type { DisplayedBatchImage } from '@/features/workbench/state/workbench-types';
import type { WorkspaceTaskScope } from '@/types/creative-workspace';
import type { VisionTextHistoryMetadata } from '@/types/history';

export type ImageReferenceNoticeFormatter = (
    issue: Parameters<typeof getImageReferenceValidationIssueMessageDescriptor>[0]
) => string;

export type VisionTextFormFields = {
    visionTextProviderInstanceId: string;
    visionTextModelId: string;
    visionTextTaskType: VisionTextTaskType;
    visionTextDetail: VisionTextDetail;
    visionTextResponseFormat: VisionTextResponseFormat;
    visionTextStreamingEnabled: boolean;
    visionTextStructuredOutputEnabled: boolean;
    visionTextMaxOutputTokens: number;
    visionTextSystemPrompt: string;
    visionTextApiCompatibility: VisionTextApiCompatibility;
};

export function buildWorkbenchSubmitParams(args: {
    formData: EditingFormData;
    baseConfig: AppConfig;
    urlConfigOverrides: AppConfigPartialUpdate;
    accountWorkbenchProvider: AccountWorkbenchProvider | null;
    clientDirectLinkPriority: boolean;
    enableStreaming: boolean;
    partialImages: 1 | 2 | 3;
    currentWorkspaceTaskScope: WorkspaceTaskScope;
    showcaseAttribution: ShowcaseAttribution | null;
    getImageReferenceNotice: ImageReferenceNoticeFormatter;
}): SubmitParams {
    const {
        formData,
        baseConfig,
        urlConfigOverrides,
        accountWorkbenchProvider,
        clientDirectLinkPriority,
        enableStreaming,
        partialImages,
        currentWorkspaceTaskScope,
        showcaseAttribution,
        getImageReferenceNotice
    } = args;

    const cfg = withAccountWorkbenchProvider(
        mergeConfigPatch(baseConfig, urlConfigOverrides),
        accountWorkbenchProvider
    );

    if (formData.taskMode === 'image-to-text') {
        const visionSelection = resolveVisionTextCatalogSelection(cfg, {
            providerEndpointId: formData.visionTextProviderInstanceId || undefined
        });
        const selectedEndpoint = visionSelection.endpoint;
        if (!selectedEndpoint || !visionSelection.catalogEntry || !visionSelection.modelId) {
            throw new Error(translateMessage(cfg.appLanguage, 'workbench.visionText.model.requiredNotice'));
        }
        const usesAnthropicMessages =
            selectedEndpoint.protocol === 'anthropic-messages' ||
            selectedEndpoint.protocol === 'anthropic-compatible-messages' ||
            visionSelection.providerKind === 'anthropic' ||
            visionSelection.providerKind === 'anthropic-compatible';
        const usesGeminiNative =
            selectedEndpoint.protocol === 'gemini-generate-content' ||
            selectedEndpoint.provider === 'google-gemini' ||
            visionSelection.providerKind === 'google-gemini';
        const directLinkRestriction = getClientDirectLinkRestriction({
            enabled: clientDirectLinkPriority,
            providers: usesGeminiNative ? ['google'] : usesAnthropicMessages ? ['anthropic'] : ['openai'],
            providerEndpoints: [selectedEndpoint],
            openaiApiBaseUrl: !usesAnthropicMessages && !usesGeminiNative ? visionSelection.apiBaseUrl : undefined,
            additionalOpenaiCompatibleBaseUrl:
                !usesAnthropicMessages && !usesGeminiNative && selectedEndpoint.provider === 'openai-compatible'
                    ? visionSelection.apiBaseUrl
                    : undefined,
            anthropicApiBaseUrl: usesAnthropicMessages ? visionSelection.apiBaseUrl : undefined,
            geminiApiBaseUrl: usesGeminiNative ? visionSelection.apiBaseUrl : undefined
        });
        const connectionMode = directLinkRestriction ? 'direct' : cfg.runtime.connectionMode;

        return {
            mode: 'image-to-text' as const,
            model: visionSelection.modelId,
            prompt: formData.prompt,
            imageFiles: formData.imageFiles,
            connectionMode,
            providerKind: visionSelection.providerKind,
            providerProtocol: selectedEndpoint.protocol,
            providerEndpoints: cfg.providerEndpoints,
            providerEndpointId: selectedEndpoint.id,
            taskType: formData.visionTextTaskType,
            detail: formData.visionTextDetail,
            responseFormat: formData.visionTextResponseFormat,
            streamingEnabled: formData.visionTextStreamingEnabled,
            structuredOutputEnabled: formData.visionTextStructuredOutputEnabled,
            maxOutputTokens: formData.visionTextMaxOutputTokens,
            systemPrompt: formData.visionTextSystemPrompt,
            apiCompatibility: visionSelection.apiCompatibility,
            apiKey: visionSelection.apiKey || undefined,
            apiBaseUrl: visionSelection.apiBaseUrl || undefined,
            imageStorageMode: cfg.runtime.desktopStorageMode,
            imageStoragePath: cfg.runtime.desktopStoragePath || undefined,
            workspaceScope: currentWorkspaceTaskScope,
            runDetails: createVisionTextTaskRunDetails({
                providerKind: visionSelection.providerKind,
                providerLabel: VISION_TEXT_PROVIDER_LABELS[visionSelection.providerKind],
                providerProtocol: selectedEndpoint.protocol,
                providerInstanceName: selectedEndpoint.name,
                providerInstanceId: selectedEndpoint.id,
                endpointName: selectedEndpoint.name,
                endpointId: selectedEndpoint.id,
                apiBaseUrl: visionSelection.apiBaseUrl || selectedEndpoint.apiBaseUrl,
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
                apiCompatibility: visionSelection.apiCompatibility
            })
        };
    }

    const cfgCustomImageModels = extractCustomImageModelsFromCatalog(cfg.providerEndpoints, cfg.modelCatalog);
    const imageModelDefinition = getImageModel(formData.model, cfgCustomImageModels);
    const provider = imageModelDefinition.provider;
    const providerConfig = getProviderCredentialConfig(cfg, provider, formData.providerInstanceId);
    const openaiCreds = getProviderCredentialConfig(
        cfg,
        'openai',
        provider === 'openai' ? formData.providerInstanceId : undefined
    );
    const googleCreds = getProviderCredentialConfig(
        cfg,
        'google',
        provider === 'google' ? formData.providerInstanceId : undefined
    );
    const sensenovaCreds = getProviderCredentialConfig(
        cfg,
        'sensenova',
        provider === 'sensenova' ? formData.providerInstanceId : undefined
    );
    const seedreamCreds = getProviderCredentialConfig(
        cfg,
        'seedream',
        provider === 'seedream' ? formData.providerInstanceId : undefined
    );
    const providerEndpoint = cfg.providerEndpoints.find(
        (endpoint) => endpoint.id === providerConfig.providerInstanceId
    );
    const providerEndpointSource = providerEndpoint
        ? getProviderEndpointSource(providerEndpoint)
        : 'external-local';
    const accountManaged = providerEndpointSource === 'account-managed';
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
        cfgCustomImageModels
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

    const sharedImageFields = {
        model: formData.model,
        prompt: formData.prompt,
        n: formData.n,
        enableStreaming: requestStreamingEnabled,
        partialImages,
        connectionMode,
        providerInstanceId: formData.providerInstanceId,
        providerEndpointSource,
        providerEndpointName: providerEndpoint?.name,
        providerEndpointProvider: providerEndpoint?.provider,
        providerEndpointProtocol: providerEndpoint?.protocol,
        apiKey: accountManaged ? undefined : openaiCreds.apiKey || undefined,
        apiBaseUrl: accountManaged ? undefined : openaiCreds.apiBaseUrl || undefined,
        geminiApiKey: googleCreds.apiKey || undefined,
        geminiApiBaseUrl: googleCreds.apiBaseUrl || undefined,
        sensenovaApiKey: sensenovaCreds.apiKey || undefined,
        sensenovaApiBaseUrl: sensenovaCreds.apiBaseUrl || undefined,
        seedreamApiKey: seedreamCreds.apiKey || undefined,
        seedreamApiBaseUrl: seedreamCreds.apiBaseUrl || undefined,
        customImageModels: cfgCustomImageModels,
        providerOptions: formData.providerOptions,
        imageStorageMode: cfg.runtime.desktopStorageMode,
        imageStoragePath: cfg.runtime.desktopStoragePath || undefined,
        workspaceScope: currentWorkspaceTaskScope,
        ...(showcaseAttribution ? { showcaseAttribution } : {})
    };

    if (!hasSourceImages) {
        return {
            ...sharedImageFields,
            mode: 'generate' as const,
            size: sizeToSend,
            quality: formData.quality,
            ...(formData.complexity ? { complexity: formData.complexity } : {}),
            output_format: formData.output_format,
            output_compression: formData.output_compression,
            background: formData.background,
            moderation: formData.moderation,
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
    }

    const imageReferenceConstraints = getImageReferenceConstraints(formData.model, {
        customImageModels: cfgCustomImageModels,
        outputCount: formData.n
    });
    const imageReferenceValidation = validateImageReferenceFiles(formData.imageFiles, imageReferenceConstraints);
    if (!imageReferenceValidation.valid) {
        throw new Error(getImageReferenceNotice(imageReferenceValidation.issue));
    }

    return {
        ...sharedImageFields,
        mode: 'edit' as const,
        size: sizeToSend === 'auto' ? undefined : sizeToSend,
        quality: formData.quality === 'auto' ? undefined : formData.quality,
        ...(formData.complexity ? { complexity: formData.complexity } : {}),
        output_format: formData.output_format,
        background: formData.background,
        imageFiles: formData.imageFiles,
        maskFile: formData.maskFile,
        runDetails: createImageTaskRunDetails({
            ...commonImageRunDetails,
            mode: 'edit',
            size: sizeToSend === 'auto' ? undefined : sizeToSend,
            quality: formData.quality === 'auto' ? undefined : formData.quality,
            outputFormat: formData.output_format,
            outputCompression: formData.output_format === 'png' ? undefined : formData.output_compression,
            background: formData.background,
            imageCount: formData.imageFiles.length,
            hasMask: Boolean(formData.maskFile),
            enableStreaming: requestStreamingEnabled,
            partialImages
        })
    };
}

export function buildDisplayedVideoTaskFromHistory(item: VideoHistoryMetadata) {
    return {
        jobId: item.id,
        providerJobId: item.job.providerJobId,
        providerRequestId: item.job.providerRequestId,
        status: item.job.status,
        taskMode: item.type,
        prompt: item.prompt,
        catalogEntryId: item.catalogEntryId ?? '',
        rawModelId: item.rawModelId,
        providerEndpointId: item.providerEndpointId,
        parameters: item.parameters,
        sourceAssetRefs: item.sourceAssets,
        progress: item.job.progress,
        createdAt: item.job.createdAt,
        updatedAt: item.job.updatedAt,
        startedAt: item.job.startedAt,
        completedAt: item.job.completedAt,
        resultRemoteUrl: item.job.resultRemoteUrl,
        resultRemoteUrlExpiresAt: item.job.resultRemoteUrlExpiresAt,
        thumbnailRemoteUrl: item.job.thumbnailRemoteUrl,
        resultAssetRefs: item.resultAssets,
        errorCode: item.job.errorCode,
        errorMessage: item.job.errorMessage,
        historyEntry: item
    };
}

type OutputTaskLike = {
    mode: string;
    status: TaskStatus;
    streamingPreviews: Map<number, string>;
    streamingText: string;
    result?: { images: DisplayedBatchImage[] };
    textResult?: {
        text: string;
        structured: ImageToTextStructuredResult | null;
        durationMs: number;
        usage?: ProviderUsage;
    };
};

export function deriveWorkbenchOutputModel(args: {
    displayedBatch: DisplayedBatchImage[] | null;
    displayedVisionTextHistoryItem: VisionTextHistoryMetadata | null;
    selectedTask: OutputTaskLike | undefined;
}) {
    const { displayedBatch, displayedVisionTextHistoryItem, selectedTask } = args;
    const emptyBase = {
        outputBatch: null as DisplayedBatchImage[] | null,
        outputText: '',
        outputStructured: null as ImageToTextStructuredResult | null,
        outputIsLoading: false,
        outputStreaming: undefined as Map<number, string> | undefined,
        outputMode: (selectedTask?.mode === 'edit' ? 'edit' : 'generate') as string,
        outputSourceLabel: undefined as string | undefined,
        outputCreatedAt: undefined as number | undefined,
        outputDurationMs: undefined as number | undefined,
        outputUsage: undefined as ProviderUsage | undefined
    };

    if (displayedVisionTextHistoryItem && !displayedBatch) {
        return {
            ...emptyBase,
            outputText: displayedVisionTextHistoryItem.resultText,
            outputStructured: displayedVisionTextHistoryItem.structuredResult ?? null,
            outputMode: 'image-to-text' as const,
            outputCreatedAt: displayedVisionTextHistoryItem.timestamp,
            outputDurationMs: displayedVisionTextHistoryItem.durationMs,
            outputUsage: displayedVisionTextHistoryItem.usage
        };
    }

    if (displayedBatch || !selectedTask) {
        return { ...emptyBase, outputBatch: displayedBatch };
    }

    if (selectedTask.mode === 'image-to-text') {
        return {
            ...emptyBase,
            outputText: selectedTask.textResult?.text ?? selectedTask.streamingText,
            outputStructured: selectedTask.textResult?.structured ?? null,
            outputIsLoading:
                selectedTask.status === 'queued' ||
                selectedTask.status === 'running' ||
                selectedTask.status === 'streaming',
            outputMode: selectedTask.mode,
            outputDurationMs: selectedTask.textResult?.durationMs,
            outputUsage: selectedTask.textResult?.usage
        };
    }

    if (selectedTask.status === 'running' || selectedTask.status === 'streaming') {
        return {
            ...emptyBase,
            outputIsLoading: true,
            outputStreaming: selectedTask.streamingPreviews,
            outputMode: selectedTask.mode
        };
    }

    if (selectedTask.status === 'done' && selectedTask.result) {
        return {
            ...emptyBase,
            outputBatch: selectedTask.result.images,
            outputMode: selectedTask.mode
        };
    }

    return {
        ...emptyBase,
        outputIsLoading: selectedTask.status === 'queued',
        outputMode: selectedTask.mode
    };
}
