import { createInitialSettingsConfig } from '@/components/settings/settings-config-state';
import { SETTINGS_VIEW_META, type SettingsView } from '@/components/settings/settings-view-meta';
import { normalizeUnifiedProviderModelConfig } from '@/lib/provider-model-catalog';
import { describe, expect, it } from 'vitest';
import { computeSettingsUnsavedChanges } from './settings-draft-helpers';
import { SETTINGS_VIEW_REGISTRY } from './view-registry';

function createNormalizedInitialConfig() {
    const base = createInitialSettingsConfig('zh-CN');
    const unified = normalizeUnifiedProviderModelConfig({
        providerEndpoints: base.providerEndpoints,
        modelCatalog: base.modelCatalog,
        taskDefaults: base.taskDefaults
    });
    return {
        ...base,
        providerEndpoints: unified.providerEndpoints,
        modelCatalog: unified.modelCatalog,
        taskDefaults: unified.taskDefaults
    };
}

describe('SETTINGS_VIEW_REGISTRY', () => {
    it('registers a panel component for every SettingsView key in SETTINGS_VIEW_META', () => {
        const metaKeys = Object.keys(SETTINGS_VIEW_META).sort() as SettingsView[];
        const registryKeys = Object.keys(SETTINGS_VIEW_REGISTRY).sort() as SettingsView[];
        expect(registryKeys).toEqual(metaKeys);
        for (const key of metaKeys) {
            expect(typeof SETTINGS_VIEW_REGISTRY[key]).toBe('function');
        }
    });
});

describe('computeSettingsUnsavedChanges', () => {
    it('returns false when draft matches normalized initialConfig and sync snapshot', () => {
        const initialConfig = createNormalizedInitialConfig();
        const result = computeSettingsUnsavedChanges({
            initialConfig,
            appLanguage: initialConfig.appLanguage,
            providerEndpoints: initialConfig.providerEndpoints,
            modelCatalog: initialConfig.modelCatalog,
            modelTaskDefaultCatalogEntryIds: initialConfig.taskDefaults,
            visionTextTaskType: initialConfig.visionTextTaskType,
            visionTextDetail: initialConfig.visionTextDetail,
            visionTextResponseFormat: initialConfig.visionTextResponseFormat,
            visionTextStreamingEnabled: initialConfig.visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled: initialConfig.visionTextStructuredOutputEnabled,
            visionTextMaxOutputTokens: initialConfig.visionTextMaxOutputTokens,
            visionTextSystemPrompt: initialConfig.visionTextSystemPrompt,
            visionTextHistoryEnabled: initialConfig.visionTextHistoryEnabled,
            videoTaskDefaults: initialConfig.videoTaskDefaults,
            videoSyncOptions: initialConfig.videoSyncOptions,
            batchFeature: initialConfig.batchFeature,
            polishingPrompt: initialConfig.polishingPrompt,
            polishingPresetId: initialConfig.polishingPresetId,
            polishingThinkingEnabled: initialConfig.polishingThinkingEnabled,
            polishingThinkingEffort: initialConfig.polishingThinkingEffort,
            polishingThinkingEffortFormat: initialConfig.polishingThinkingEffortFormat,
            polishingCustomPrompts: initialConfig.polishingCustomPrompts,
            polishPickerOrder: initialConfig.polishPickerOrder,
            storageMode: 'auto',
            imageStoragePath: initialConfig.imageStoragePath,
            effectiveConnectionMode: 'proxy',
            directLinkRestriction: null,
            maxConcurrentTasks: initialConfig.maxConcurrentTasks,
            promptHistoryLimit: initialConfig.promptHistoryLimit,
            hiddenPromptToolbarButtons: initialConfig.hiddenPromptToolbarButtons,
            desktopProxyMode: initialConfig.desktopProxyMode,
            desktopProxyUrl: initialConfig.desktopProxyUrl,
            desktopPromoServiceMode: initialConfig.desktopPromoServiceMode,
            desktopPromoServiceUrl: initialConfig.desktopPromoServiceUrl,
            desktopDebugMode: initialConfig.desktopDebugMode,
            currentSyncConfigSnapshot: '{}',
            initialSyncConfigSnapshot: '{}'
        });
        expect(result).toBe(false);
    });

    it('detects changes to runtime storage path and sync snapshot', () => {
        const initialConfig = createNormalizedInitialConfig();
        const result = computeSettingsUnsavedChanges({
            initialConfig,
            appLanguage: initialConfig.appLanguage,
            providerEndpoints: initialConfig.providerEndpoints,
            modelCatalog: initialConfig.modelCatalog,
            modelTaskDefaultCatalogEntryIds: initialConfig.taskDefaults,
            visionTextTaskType: initialConfig.visionTextTaskType,
            visionTextDetail: initialConfig.visionTextDetail,
            visionTextResponseFormat: initialConfig.visionTextResponseFormat,
            visionTextStreamingEnabled: initialConfig.visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled: initialConfig.visionTextStructuredOutputEnabled,
            visionTextMaxOutputTokens: initialConfig.visionTextMaxOutputTokens,
            visionTextSystemPrompt: initialConfig.visionTextSystemPrompt,
            visionTextHistoryEnabled: initialConfig.visionTextHistoryEnabled,
            videoTaskDefaults: initialConfig.videoTaskDefaults,
            videoSyncOptions: initialConfig.videoSyncOptions,
            batchFeature: initialConfig.batchFeature,
            polishingPrompt: initialConfig.polishingPrompt,
            polishingPresetId: initialConfig.polishingPresetId,
            polishingThinkingEnabled: initialConfig.polishingThinkingEnabled,
            polishingThinkingEffort: initialConfig.polishingThinkingEffort,
            polishingThinkingEffortFormat: initialConfig.polishingThinkingEffortFormat,
            polishingCustomPrompts: initialConfig.polishingCustomPrompts,
            polishPickerOrder: initialConfig.polishPickerOrder,
            storageMode: 'auto',
            imageStoragePath: '/authorized/dir',
            effectiveConnectionMode: 'proxy',
            directLinkRestriction: null,
            maxConcurrentTasks: initialConfig.maxConcurrentTasks,
            promptHistoryLimit: initialConfig.promptHistoryLimit,
            hiddenPromptToolbarButtons: initialConfig.hiddenPromptToolbarButtons,
            desktopProxyMode: initialConfig.desktopProxyMode,
            desktopProxyUrl: initialConfig.desktopProxyUrl,
            desktopPromoServiceMode: initialConfig.desktopPromoServiceMode,
            desktopPromoServiceUrl: initialConfig.desktopPromoServiceUrl,
            desktopDebugMode: initialConfig.desktopDebugMode,
            currentSyncConfigSnapshot: '{}',
            initialSyncConfigSnapshot: '{}'
        });
        expect(result).toBe(true);
    });
});
