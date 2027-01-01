'use client';

import type { EditingFormData, WorkbenchTaskMode } from '@/components/editing-form';
import {
    resolveEffectiveAccountProviderAndModel,
    resolveStateAction,
    useWorkbenchFormStore,
    workbenchFormStore
} from '@/features/workbench/state/workbench-form-store';
import type { AccountWorkbenchProvider } from '@/lib/account-workbench';
import type { AppConfig } from '@/lib/config';
import {
    flushImageFormPreferencesSave,
    loadImageFormPreferences,
    scheduleImageFormPreferencesSave
} from '@/lib/form-preferences';
import { getImageReferenceConstraints } from '@/lib/image-reference-limits';
import { DEFAULT_IMAGE_MODEL, getImageModel, type StoredCustomImageModel } from '@/lib/model-registry';
import { getProviderCredentialConfig } from '@/lib/provider-config';
import * as React from 'react';

type UseWorkbenchFormPreferencesParams = {
    appConfig: AppConfig;
    accountWorkbenchProvider: AccountWorkbenchProvider | null;
    customImageModels: StoredCustomImageModel[];
};

export function useWorkbenchFormPreferences({
    appConfig,
    accountWorkbenchProvider,
    customImageModels
}: UseWorkbenchFormPreferencesParams) {
    const temporarySharedModelRef = React.useRef<string | null>(null);
    const [videoCatalogEntryId, setVideoCatalogEntryId] = React.useState('');
    const [taskMode, setTaskMode] = React.useState<WorkbenchTaskMode>('image-generate');

    const formState = useWorkbenchFormStore();
    const effectiveSelection = React.useMemo(
        () => resolveEffectiveAccountProviderAndModel(formState, accountWorkbenchProvider),
        [accountWorkbenchProvider, formState]
    );
    const editModel = effectiveSelection.editModel;
    const providerInstanceId = effectiveSelection.providerInstanceId;
    const currentAccountEndpointId = accountWorkbenchProvider?.endpoint.id ?? null;

    const setEditModel = React.useCallback<React.Dispatch<React.SetStateAction<EditingFormData['model']>>>(
        (action) => {
            workbenchFormStore.setState((prev) => {
                const currentModel = resolveEffectiveAccountProviderAndModel(prev, accountWorkbenchProvider).editModel;
                const nextModel = resolveStateAction(action, currentModel);
                return {
                    ...prev,
                    editModel: nextModel,
                    hasManualModelSelection: true,
                    manualModelForAccountEndpointId: currentAccountEndpointId
                };
            });
        },
        [accountWorkbenchProvider, currentAccountEndpointId]
    );

    const setProviderInstanceId = React.useCallback<React.Dispatch<React.SetStateAction<string>>>(
        (action) => {
            workbenchFormStore.setState((prev) => {
                const currentProvider = resolveEffectiveAccountProviderAndModel(
                    prev,
                    accountWorkbenchProvider
                ).providerInstanceId;
                const nextProvider = resolveStateAction(action, currentProvider);
                return {
                    ...prev,
                    providerInstanceId: nextProvider,
                    hasManualProviderSelection: true,
                    manualProviderForAccountEndpointId: currentAccountEndpointId
                };
            });
        },
        [accountWorkbenchProvider, currentAccountEndpointId]
    );

    const setEditN = React.useCallback<React.Dispatch<React.SetStateAction<number[]>>>((action) => {
        workbenchFormStore.setState((prev) => ({ ...prev, editN: resolveStateAction(action, prev.editN) }));
    }, []);
    const setEditSize = React.useCallback<React.Dispatch<React.SetStateAction<EditingFormData['size']>>>((action) => {
        workbenchFormStore.setState((prev) => ({ ...prev, editSize: resolveStateAction(action, prev.editSize) }));
    }, []);
    const setScenarioSelectedEditSize = React.useCallback<React.Dispatch<React.SetStateAction<string | null>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                scenarioSelectedEditSize: resolveStateAction(action, prev.scenarioSelectedEditSize)
            }));
        },
        []
    );
    const setEditCustomWidth = React.useCallback<React.Dispatch<React.SetStateAction<number>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            editCustomWidth: resolveStateAction(action, prev.editCustomWidth)
        }));
    }, []);
    const setEditCustomHeight = React.useCallback<React.Dispatch<React.SetStateAction<number>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            editCustomHeight: resolveStateAction(action, prev.editCustomHeight)
        }));
    }, []);
    const setEditQuality = React.useCallback<React.Dispatch<React.SetStateAction<EditingFormData['quality']>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                editQuality: resolveStateAction(action, prev.editQuality)
            }));
        },
        []
    );
    const setEditComplexity = React.useCallback<
        React.Dispatch<React.SetStateAction<NonNullable<EditingFormData['complexity']>>>
    >((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            editComplexity: resolveStateAction(action, prev.editComplexity)
        }));
    }, []);
    const setOutputFormat = React.useCallback<React.Dispatch<React.SetStateAction<EditingFormData['output_format']>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                outputFormat: resolveStateAction(action, prev.outputFormat)
            }));
        },
        []
    );
    const setCompression = React.useCallback<React.Dispatch<React.SetStateAction<number[]>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            compression: resolveStateAction(action, prev.compression)
        }));
    }, []);
    const setBackground = React.useCallback<React.Dispatch<React.SetStateAction<EditingFormData['background']>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                background: resolveStateAction(action, prev.background)
            }));
        },
        []
    );
    const setModeration = React.useCallback<React.Dispatch<React.SetStateAction<EditingFormData['moderation']>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                moderation: resolveStateAction(action, prev.moderation)
            }));
        },
        []
    );
    const setEditBrushSize = React.useCallback<React.Dispatch<React.SetStateAction<number[]>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            editBrushSize: resolveStateAction(action, prev.editBrushSize)
        }));
    }, []);
    const setEnableStreaming = React.useCallback<React.Dispatch<React.SetStateAction<boolean>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            enableStreaming: resolveStateAction(action, prev.enableStreaming)
        }));
    }, []);
    const setPartialImages = React.useCallback<React.Dispatch<React.SetStateAction<1 | 2 | 3>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            partialImages: resolveStateAction(action, prev.partialImages)
        }));
    }, []);

    const setVisionTextProviderInstanceId = React.useCallback<React.Dispatch<React.SetStateAction<string>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                visionTextProviderInstanceId: resolveStateAction(action, prev.visionTextProviderInstanceId)
            }));
        },
        []
    );
    const setVisionTextModelId = React.useCallback<React.Dispatch<React.SetStateAction<string>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextModelId: resolveStateAction(action, prev.visionTextModelId)
        }));
    }, []);
    const setVisionTextTaskType = React.useCallback<
        React.Dispatch<React.SetStateAction<typeof formState.visionTextTaskType>>
    >((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextTaskType: resolveStateAction(action, prev.visionTextTaskType)
        }));
    }, []);
    const setVisionTextDetail = React.useCallback<
        React.Dispatch<React.SetStateAction<typeof formState.visionTextDetail>>
    >((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextDetail: resolveStateAction(action, prev.visionTextDetail)
        }));
    }, []);
    const setVisionTextResponseFormat = React.useCallback<
        React.Dispatch<React.SetStateAction<typeof formState.visionTextResponseFormat>>
    >((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextResponseFormat: resolveStateAction(action, prev.visionTextResponseFormat)
        }));
    }, []);
    const setVisionTextStreamingEnabled = React.useCallback<React.Dispatch<React.SetStateAction<boolean>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                visionTextStreamingEnabled: resolveStateAction(action, prev.visionTextStreamingEnabled)
            }));
        },
        []
    );
    const setVisionTextStructuredOutputEnabled = React.useCallback<React.Dispatch<React.SetStateAction<boolean>>>(
        (action) => {
            workbenchFormStore.setState((prev) => ({
                ...prev,
                visionTextStructuredOutputEnabled: resolveStateAction(action, prev.visionTextStructuredOutputEnabled)
            }));
        },
        []
    );
    const setVisionTextMaxOutputTokens = React.useCallback<React.Dispatch<React.SetStateAction<number>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextMaxOutputTokens: resolveStateAction(action, prev.visionTextMaxOutputTokens)
        }));
    }, []);
    const setVisionTextSystemPrompt = React.useCallback<React.Dispatch<React.SetStateAction<string>>>((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextSystemPrompt: resolveStateAction(action, prev.visionTextSystemPrompt)
        }));
    }, []);
    const setVisionTextApiCompatibility = React.useCallback<
        React.Dispatch<React.SetStateAction<typeof formState.visionTextApiCompatibility>>
    >((action) => {
        workbenchFormStore.setState((prev) => ({
            ...prev,
            visionTextApiCompatibility: resolveStateAction(action, prev.visionTextApiCompatibility)
        }));
    }, []);

    React.useEffect(() => {
        if (!formState.hydrated) return;
        const temporarySharedModel = temporarySharedModelRef.current;
        const storedPreferences = temporarySharedModel ? loadImageFormPreferences() : null;

        scheduleImageFormPreferencesSave({
            model: temporarySharedModel === editModel ? storedPreferences?.model || DEFAULT_IMAGE_MODEL : editModel,
            providerInstanceId,
            n: formState.editN[0],
            size: formState.editSize,
            scenarioSelectedSize:
                formState.scenarioSelectedEditSize === formState.editSize ? formState.scenarioSelectedEditSize : null,
            customWidth: formState.editCustomWidth,
            customHeight: formState.editCustomHeight,
            quality: formState.editQuality,
            complexity: formState.editComplexity,
            outputFormat: formState.outputFormat,
            compression: formState.compression[0],
            background: formState.background,
            moderation: formState.moderation,
            brushSize: formState.editBrushSize[0],
            enableStreaming: formState.enableStreaming,
            partialImages: formState.partialImages
        });
    }, [
        editModel,
        formState.background,
        formState.compression,
        formState.editBrushSize,
        formState.editCustomHeight,
        formState.editCustomWidth,
        formState.editN,
        formState.editQuality,
        formState.editComplexity,
        formState.editSize,
        formState.enableStreaming,
        formState.hydrated,
        formState.moderation,
        formState.outputFormat,
        formState.partialImages,
        formState.scenarioSelectedEditSize,
        providerInstanceId
    ]);

    React.useEffect(() => {
        if (!formState.hydrated) return;
        const flushPendingPreferences = () => flushImageFormPreferencesSave();
        window.addEventListener('beforeunload', flushPendingPreferences);
        window.addEventListener('pagehide', flushPendingPreferences);
        return () => {
            window.removeEventListener('beforeunload', flushPendingPreferences);
            window.removeEventListener('pagehide', flushPendingPreferences);
            flushPendingPreferences();
        };
    }, [formState.hydrated]);

    const editModelDefinition = React.useMemo(
        () => getImageModel(editModel, customImageModels),
        [editModel, customImageModels]
    );
    const editReferenceImageConstraints = React.useMemo(
        () => getImageReferenceConstraints(editModel, { customImageModels, outputCount: formState.editN[0] }),
        [customImageModels, editModel, formState.editN]
    );
    const shareProviderConfig = React.useMemo(
        () => getProviderCredentialConfig(appConfig, editModelDefinition.provider, providerInstanceId),
        [appConfig, editModelDefinition.provider, providerInstanceId]
    );

    return {
        formPreferencesLoaded: formState.hydrated,
        temporarySharedModelRef,
        editModel,
        setEditModel,
        providerInstanceId,
        setProviderInstanceId,
        videoCatalogEntryId,
        setVideoCatalogEntryId,
        taskMode,
        setTaskMode,
        editN: formState.editN,
        setEditN,
        editSize: formState.editSize,
        setEditSize,
        scenarioSelectedEditSize: formState.scenarioSelectedEditSize,
        setScenarioSelectedEditSize,
        editCustomWidth: formState.editCustomWidth,
        setEditCustomWidth,
        editCustomHeight: formState.editCustomHeight,
        setEditCustomHeight,
        editQuality: formState.editQuality,
        setEditQuality,
        editComplexity: formState.editComplexity,
        setEditComplexity,
        outputFormat: formState.outputFormat,
        setOutputFormat,
        compression: formState.compression,
        setCompression,
        background: formState.background,
        setBackground,
        moderation: formState.moderation,
        setModeration,
        editBrushSize: formState.editBrushSize,
        setEditBrushSize,
        enableStreaming: formState.enableStreaming,
        setEnableStreaming,
        partialImages: formState.partialImages,
        setPartialImages,
        visionTextProviderInstanceId: formState.visionTextProviderInstanceId,
        setVisionTextProviderInstanceId,
        visionTextModelId: formState.visionTextModelId,
        setVisionTextModelId,
        visionTextTaskType: formState.visionTextTaskType,
        setVisionTextTaskType,
        visionTextDetail: formState.visionTextDetail,
        setVisionTextDetail,
        visionTextResponseFormat: formState.visionTextResponseFormat,
        setVisionTextResponseFormat,
        visionTextStreamingEnabled: formState.visionTextStreamingEnabled,
        setVisionTextStreamingEnabled,
        visionTextStructuredOutputEnabled: formState.visionTextStructuredOutputEnabled,
        setVisionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens: formState.visionTextMaxOutputTokens,
        setVisionTextMaxOutputTokens,
        visionTextSystemPrompt: formState.visionTextSystemPrompt,
        setVisionTextSystemPrompt,
        visionTextApiCompatibility: formState.visionTextApiCompatibility,
        setVisionTextApiCompatibility,
        editModelDefinition,
        editReferenceImageConstraints,
        shareApiKey: shareProviderConfig.apiKey,
        shareApiBaseUrl: shareProviderConfig.apiBaseUrl,
        shareProviderInstanceId: shareProviderConfig.providerInstanceId,
        shareProviderLabel: shareProviderConfig.providerLabel
    };
}
