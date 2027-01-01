'use client';

import { PROVIDER_SIZE_DEFAULT_VALUE } from '@/components/editing-form/helpers';
import type { GptImageModel } from '@/lib/cost-utils';
import type { ImageProviderId } from '@/lib/model-registry';
import { resolveModelSpec, type GeminiThinkingLevelOption } from '@/lib/models';
import {
    DEFAULT_SEEDREAM_ADVANCED_OPTIONS,
    buildSeedreamProviderOptions,
    getSeedreamCapabilityFlags,
    getSeedreamSizeOptions,
    type SeedreamBackground,
    type SeedreamOptimizePromptMode,
    type SeedreamOutputFormat,
    type SeedreamResponseFormat,
    type SeedreamSequentialImageGeneration
} from '@/lib/provider-advanced-options';
import { mergeProviderOptions, parseProviderOptionsJson, type ProviderOptions } from '@/lib/provider-options';
import * as React from 'react';

export function useProviderOptionsState(editModel: GptImageModel, selectedProvider: ImageProviderId) {
    const [providerOptionsJson, setProviderOptionsJson] = React.useState('');
    const [seedreamSize, setSeedreamSize] = React.useState<string>('');
    const [sensenovaSize, setSensenovaSize] = React.useState<string>('');
    const [seedreamResponseFormat, setSeedreamResponseFormat] = React.useState<SeedreamResponseFormat>(
        DEFAULT_SEEDREAM_ADVANCED_OPTIONS.responseFormat
    );
    const [seedreamWatermark, setSeedreamWatermark] = React.useState(DEFAULT_SEEDREAM_ADVANCED_OPTIONS.watermark);
    const [seedreamSequentialGeneration, setSeedreamSequentialGeneration] =
        React.useState<SeedreamSequentialImageGeneration>(DEFAULT_SEEDREAM_ADVANCED_OPTIONS.sequentialImageGeneration);
    const [seedreamMaxImages, setSeedreamMaxImages] = React.useState(DEFAULT_SEEDREAM_ADVANCED_OPTIONS.maxImages);
    const [seedreamOutputFormat, setSeedreamOutputFormat] = React.useState<SeedreamOutputFormat>('jpeg');
    const [seedreamBackground, setSeedreamBackground] = React.useState<SeedreamBackground>('auto');
    const [seedreamOptimizePromptMode, setSeedreamOptimizePromptMode] =
        React.useState<SeedreamOptimizePromptMode>('standard');
    const [seedreamWebSearch, setSeedreamWebSearch] = React.useState(false);
    const [geminiThinkingLevel, setGeminiThinkingLevel] = React.useState<'' | GeminiThinkingLevelOption>('');
    const [geminiGoogleSearch, setGeminiGoogleSearch] = React.useState(false);

    const seedreamCapabilities = React.useMemo(() => getSeedreamCapabilityFlags(editModel), [editModel]);
    const seedreamSizeOptions = React.useMemo(() => getSeedreamSizeOptions(editModel), [editModel]);

    const providerOptionsValidation = React.useMemo(
        () => parseProviderOptionsJson(providerOptionsJson),
        [providerOptionsJson]
    );
    const providerOptionsInvalid = providerOptionsValidation.valid === false;

    const effectiveSeedreamOutputFormat: SeedreamOutputFormat =
        seedreamCapabilities.supportsBackground && seedreamBackground === 'transparent' ? 'png' : seedreamOutputFormat;

    const structuredProviderOptions = React.useMemo<ProviderOptions>(() => {
        if (selectedProvider === 'seedream') {
            return buildSeedreamProviderOptions(editModel, {
                size: seedreamSize || null,
                responseFormat: seedreamResponseFormat,
                watermark: seedreamWatermark,
                sequentialImageGeneration: seedreamSequentialGeneration,
                maxImages: seedreamMaxImages,
                outputFormat: effectiveSeedreamOutputFormat,
                optimizePromptMode: seedreamOptimizePromptMode,
                webSearch: seedreamWebSearch,
                background: seedreamCapabilities.supportsBackground ? seedreamBackground : null
            });
        }
        if (selectedProvider === 'google') {
            const spec = resolveModelSpec(String(editModel));
            const ext = spec?.image?.providerExtensions;
            const next: ProviderOptions = {};
            if (
                geminiThinkingLevel &&
                ext?.geminiThinkingLevels &&
                ext.geminiThinkingLevels.includes(geminiThinkingLevel)
            ) {
                next.thinkingLevel = geminiThinkingLevel;
            }
            if (ext?.geminiGoogleSearch === true && geminiGoogleSearch) {
                next.googleSearch = true;
            }
            return next;
        }
        if (selectedProvider === 'sensenova' && sensenovaSize) {
            return { size: sensenovaSize };
        }
        return {};
    }, [
        editModel,
        effectiveSeedreamOutputFormat,
        geminiGoogleSearch,
        geminiThinkingLevel,
        seedreamBackground,
        seedreamCapabilities.supportsBackground,
        seedreamMaxImages,
        seedreamOptimizePromptMode,
        seedreamResponseFormat,
        seedreamSequentialGeneration,
        seedreamSize,
        seedreamWatermark,
        seedreamWebSearch,
        selectedProvider,
        sensenovaSize
    ]);

    const effectiveProviderOptions = React.useMemo<ProviderOptions>(
        () =>
            providerOptionsValidation.valid
                ? mergeProviderOptions(structuredProviderOptions, providerOptionsValidation.value)
                : structuredProviderOptions,
        [providerOptionsValidation, structuredProviderOptions]
    );

    const handleSetSeedreamSize = React.useCallback((value: string) => {
        setSeedreamSize(value === PROVIDER_SIZE_DEFAULT_VALUE ? '' : value);
    }, []);
    const handleSetSensenovaSize = React.useCallback((value: string) => {
        setSensenovaSize(value === PROVIDER_SIZE_DEFAULT_VALUE ? '' : value);
    }, []);
    const handleSetSeedreamResponseFormat = React.useCallback((value: string) => {
        if (value === 'url' || value === 'b64_json') setSeedreamResponseFormat(value);
    }, []);
    const handleSetSeedreamSequentialGeneration = React.useCallback((value: string) => {
        if (value === 'disabled' || value === 'auto') setSeedreamSequentialGeneration(value);
    }, []);
    const handleSetSeedreamOutputFormat = React.useCallback((value: string) => {
        if (value === 'png' || value === 'jpeg') setSeedreamOutputFormat(value);
    }, []);
    const handleSetSeedreamBackground = React.useCallback((value: string) => {
        if (value === 'auto' || value === 'opaque' || value === 'transparent') {
            setSeedreamBackground(value);
            if (value === 'transparent') {
                setSeedreamOutputFormat('png');
            }
        }
    }, []);
    const handleSetSeedreamOptimizePromptMode = React.useCallback((value: string) => {
        if (value === 'standard' || value === 'fast') setSeedreamOptimizePromptMode(value);
    }, []);
    const handleSetGeminiThinkingLevel = React.useCallback((value: string) => {
        if (value === '' || value === 'minimal' || value === 'medium' || value === 'high') {
            setGeminiThinkingLevel(value);
        }
    }, []);

    return {
        providerOptionsJson,
        setProviderOptionsJson,
        providerOptionsValidation,
        providerOptionsInvalid,
        effectiveProviderOptions,
        seedreamCapabilities,
        seedreamSizeOptions,
        seedreamSize,
        sensenovaSize,
        seedreamResponseFormat,
        seedreamWatermark,
        setSeedreamWatermark,
        seedreamSequentialGeneration,
        seedreamMaxImages,
        setSeedreamMaxImages,
        seedreamOutputFormat: effectiveSeedreamOutputFormat,
        seedreamBackground,
        seedreamOptimizePromptMode,
        seedreamWebSearch,
        setSeedreamWebSearch,
        geminiThinkingLevel,
        geminiGoogleSearch,
        setGeminiGoogleSearch,
        handleSetSeedreamSize,
        handleSetSensenovaSize,
        handleSetSeedreamResponseFormat,
        handleSetSeedreamSequentialGeneration,
        handleSetSeedreamOutputFormat,
        handleSetSeedreamBackground,
        handleSetSeedreamOptimizePromptMode,
        handleSetGeminiThinkingLevel
    };
}
