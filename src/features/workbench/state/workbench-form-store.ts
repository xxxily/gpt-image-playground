'use client';

import type { EditingFormData } from '@/components/editing-form';
import { createClientStore, useClientStore } from '@/features/workbench/state/client-stores';
import { ACCOUNT_MANAGED_ENDPOINT_PREFIX, type AccountWorkbenchProvider } from '@/lib/account-workbench';
import { loadConfig } from '@/lib/config';
import { loadImageFormPreferences } from '@/lib/form-preferences';
import { DEFAULT_IMAGE_MODEL } from '@/lib/model-registry';
import { resolveVisionTextCatalogSelection } from '@/lib/provider-model-catalog';
import {
    DEFAULT_VISION_TEXT_API_COMPATIBILITY,
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE,
    type VisionTextApiCompatibility,
    type VisionTextDetail,
    type VisionTextResponseFormat,
    type VisionTextTaskType
} from '@/lib/vision-text-types';
import type * as React from 'react';

export type WorkbenchFormStoreState = {
    hydrated: boolean;
    initialProviderPreference: string;
    editModel: EditingFormData['model'];
    providerInstanceId: string;
    manualProviderForAccountEndpointId: string | null;
    manualModelForAccountEndpointId: string | null;
    hasManualProviderSelection: boolean;
    hasManualModelSelection: boolean;
    editN: number[];
    editSize: EditingFormData['size'];
    scenarioSelectedEditSize: string | null;
    editCustomWidth: number;
    editCustomHeight: number;
    editQuality: EditingFormData['quality'];
    editComplexity: NonNullable<EditingFormData['complexity']>;
    outputFormat: EditingFormData['output_format'];
    compression: number[];
    background: EditingFormData['background'];
    moderation: EditingFormData['moderation'];
    editBrushSize: number[];
    enableStreaming: boolean;
    partialImages: 1 | 2 | 3;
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

const SERVER_FORM_STATE: WorkbenchFormStoreState = {
    hydrated: false,
    initialProviderPreference: '',
    editModel: DEFAULT_IMAGE_MODEL,
    providerInstanceId: '',
    manualProviderForAccountEndpointId: null,
    manualModelForAccountEndpointId: null,
    hasManualProviderSelection: false,
    hasManualModelSelection: false,
    editN: [1],
    editSize: 'auto',
    scenarioSelectedEditSize: null,
    editCustomWidth: 1024,
    editCustomHeight: 1024,
    editQuality: 'auto',
    editComplexity: 'high',
    outputFormat: 'png',
    compression: [100],
    background: 'auto',
    moderation: 'low',
    editBrushSize: [20],
    enableStreaming: false,
    partialImages: 2,
    visionTextProviderInstanceId: '',
    visionTextModelId: '',
    visionTextTaskType: DEFAULT_VISION_TEXT_TASK_TYPE,
    visionTextDetail: DEFAULT_VISION_TEXT_DETAIL,
    visionTextResponseFormat: DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    visionTextStreamingEnabled: DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    visionTextStructuredOutputEnabled: DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    visionTextMaxOutputTokens: DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    visionTextSystemPrompt: DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    visionTextApiCompatibility: DEFAULT_VISION_TEXT_API_COMPATIBILITY
};

function loadClientFormState(): WorkbenchFormStoreState {
    const config = loadConfig();
    const visionSelection = resolveVisionTextCatalogSelection(config);
    const preferences = loadImageFormPreferences();
    return {
        hydrated: true,
        initialProviderPreference: preferences.providerInstanceId,
        editModel: preferences.model,
        providerInstanceId: preferences.providerInstanceId,
        manualProviderForAccountEndpointId: null,
        manualModelForAccountEndpointId: null,
        hasManualProviderSelection: false,
        hasManualModelSelection: false,
        editN: [preferences.n],
        editSize: preferences.size,
        scenarioSelectedEditSize: preferences.scenarioSelectedSize,
        editCustomWidth: preferences.customWidth,
        editCustomHeight: preferences.customHeight,
        editQuality: preferences.quality,
        editComplexity: preferences.complexity ?? 'high',
        outputFormat: preferences.outputFormat,
        compression: [preferences.compression],
        background: preferences.background,
        moderation: preferences.moderation,
        editBrushSize: [preferences.brushSize],
        enableStreaming: preferences.enableStreaming,
        partialImages: preferences.partialImages,
        visionTextProviderInstanceId: visionSelection.endpoint?.id || '',
        visionTextModelId: visionSelection.modelId || '',
        visionTextTaskType: config.visionText.taskType || DEFAULT_VISION_TEXT_TASK_TYPE,
        visionTextDetail: config.visionText.detail || DEFAULT_VISION_TEXT_DETAIL,
        visionTextResponseFormat: config.visionText.responseFormat || DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
        visionTextStreamingEnabled: config.visionText.streamingEnabled,
        visionTextStructuredOutputEnabled: config.visionText.structuredOutputEnabled,
        visionTextMaxOutputTokens: config.visionText.maxOutputTokens || DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
        visionTextSystemPrompt: config.visionText.systemPrompt || DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
        visionTextApiCompatibility: visionSelection.apiCompatibility || DEFAULT_VISION_TEXT_API_COMPATIBILITY
    };
}

export const workbenchFormStore = createClientStore<WorkbenchFormStoreState>({
    serverSnapshot: SERVER_FORM_STATE,
    loadClientSnapshot: loadClientFormState
});

export function useWorkbenchFormStore(): WorkbenchFormStoreState {
    return useClientStore(workbenchFormStore);
}

export function resolveEffectiveAccountProviderAndModel(
    state: WorkbenchFormStoreState,
    accountWorkbenchProvider: AccountWorkbenchProvider | null
): {
    providerInstanceId: string;
    editModel: EditingFormData['model'];
} {
    if (!state.hydrated || !accountWorkbenchProvider) {
        return {
            providerInstanceId: state.providerInstanceId,
            editModel: state.editModel
        };
    }

    const endpointId = accountWorkbenchProvider.endpoint.id;
    const initialPref = state.initialProviderPreference || '';
    const eligibleForAccountDefault = !initialPref || initialPref.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX);

    if (!eligibleForAccountDefault) {
        return {
            providerInstanceId: state.providerInstanceId,
            editModel: state.editModel
        };
    }

    const useAccountProvider =
        !state.hasManualProviderSelection ||
        (state.manualProviderForAccountEndpointId !== endpointId &&
            (!state.providerInstanceId || state.providerInstanceId.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)));

    const firstModel = accountWorkbenchProvider.modelCatalog[0]?.rawModelId as EditingFormData['model'] | undefined;
    const useAccountModel =
        Boolean(firstModel) &&
        (!state.hasManualModelSelection ||
            (state.manualModelForAccountEndpointId !== endpointId &&
                (!state.providerInstanceId || state.providerInstanceId.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX))));

    return {
        providerInstanceId: useAccountProvider ? endpointId : state.providerInstanceId,
        editModel: useAccountModel && firstModel ? firstModel : state.editModel
    };
}

export function resolveStateAction<T>(action: React.SetStateAction<T>, current: T): T {
    return typeof action === 'function' ? (action as (prev: T) => T)(current) : action;
}

export function resetWorkbenchFormStoreForTests(): void {
    workbenchFormStore.resetForTests();
}
