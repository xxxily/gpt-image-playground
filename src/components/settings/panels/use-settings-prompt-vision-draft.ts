'use client';

import type { InitialConfig } from '@/components/settings/settings-config-state';
import {
    DEFAULT_POLISHING_PRESET_ID,
    DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT,
    DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT,
    DEFAULT_PROMPT_POLISH_THINKING_ENABLED,
    getDefaultPolishPickerOrder,
    normalizePromptPolishPresetId,
    type PolishPickerToken,
    type PromptPolishThinkingEffortFormat,
    type StoredCustomPolishPrompt
} from '@/lib/prompt-polish-core';
import {
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE,
    type VisionTextDetail,
    type VisionTextResponseFormat,
    type VisionTextTaskType
} from '@/lib/vision-text-types';
import * as React from 'react';

export function useSettingsPromptVisionDraft() {
    const [polishingPrompt, setPolishingPrompt] = React.useState(DEFAULT_PROMPT_POLISH_SYSTEM_PROMPT);
    const [polishingPresetId, setPolishingPresetId] = React.useState(DEFAULT_POLISHING_PRESET_ID);
    const [polishingThinkingEnabled, setPolishingThinkingEnabled] = React.useState(
        DEFAULT_PROMPT_POLISH_THINKING_ENABLED
    );
    const [polishingThinkingEffort, setPolishingThinkingEffort] = React.useState(DEFAULT_PROMPT_POLISH_THINKING_EFFORT);
    const [polishingThinkingEffortFormat, setPolishingThinkingEffortFormat] =
        React.useState<PromptPolishThinkingEffortFormat>(DEFAULT_PROMPT_POLISH_THINKING_EFFORT_FORMAT);
    const [polishingCustomPrompts, setPolishingCustomPrompts] = React.useState<StoredCustomPolishPrompt[]>([]);
    const [polishPickerOrder, setPolishPickerOrder] =
        React.useState<PolishPickerToken[]>(getDefaultPolishPickerOrder());
    const [polishPromptEditIndex, setPolishPromptEditIndex] = React.useState<number | null>(null);
    const [newPolishPromptName, setNewPolishPromptName] = React.useState('');
    const [newPolishPromptSystemPrompt, setNewPolishPromptSystemPrompt] = React.useState('');
    const [hasEnvPolishingPrompt, setHasEnvPolishingPrompt] = React.useState(false);
    const [envPolishingThinkingEffort, setEnvPolishingThinkingEffort] = React.useState('');
    const [visionTextModelSelectionEndpointId, setVisionTextModelSelectionEndpointId] = React.useState('');
    const [visionTextTaskType, setVisionTextTaskType] =
        React.useState<VisionTextTaskType>(DEFAULT_VISION_TEXT_TASK_TYPE);
    const [visionTextDetail, setVisionTextDetail] = React.useState<VisionTextDetail>(DEFAULT_VISION_TEXT_DETAIL);
    const [visionTextResponseFormat, setVisionTextResponseFormat] = React.useState<VisionTextResponseFormat>(
        DEFAULT_VISION_TEXT_RESPONSE_FORMAT
    );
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
    const [visionTextHistoryEnabled, setVisionTextHistoryEnabled] = React.useState(true);

    const hydratePromptVisionDraft = React.useCallback((init: InitialConfig, visionEndpointId: string) => {
        setPolishingPrompt(init.polishingPrompt);
        setPolishingPresetId(normalizePromptPolishPresetId(init.polishingPresetId));
        setPolishingThinkingEnabled(init.polishingThinkingEnabled);
        setPolishingThinkingEffort(init.polishingThinkingEffort);
        setPolishingThinkingEffortFormat(init.polishingThinkingEffortFormat);
        setPolishingCustomPrompts(init.polishingCustomPrompts);
        setPolishPickerOrder(init.polishPickerOrder);
        setPolishPromptEditIndex(null);
        setNewPolishPromptName('');
        setNewPolishPromptSystemPrompt('');
        setVisionTextModelSelectionEndpointId(visionEndpointId);
        setVisionTextTaskType(init.visionTextTaskType);
        setVisionTextDetail(init.visionTextDetail);
        setVisionTextResponseFormat(init.visionTextResponseFormat);
        setVisionTextStreamingEnabled(init.visionTextStreamingEnabled);
        setVisionTextStructuredOutputEnabled(init.visionTextStructuredOutputEnabled);
        setVisionTextMaxOutputTokens(init.visionTextMaxOutputTokens);
        setVisionTextSystemPrompt(init.visionTextSystemPrompt);
        setVisionTextHistoryEnabled(init.visionTextHistoryEnabled);
    }, []);

    return {
        polishingPrompt,
        setPolishingPrompt,
        polishingPresetId,
        setPolishingPresetId,
        polishingThinkingEnabled,
        setPolishingThinkingEnabled,
        polishingThinkingEffort,
        setPolishingThinkingEffort,
        polishingThinkingEffortFormat,
        setPolishingThinkingEffortFormat,
        polishingCustomPrompts,
        setPolishingCustomPrompts,
        polishPickerOrder,
        setPolishPickerOrder,
        polishPromptEditIndex,
        setPolishPromptEditIndex,
        newPolishPromptName,
        setNewPolishPromptName,
        newPolishPromptSystemPrompt,
        setNewPolishPromptSystemPrompt,
        hasEnvPolishingPrompt,
        setHasEnvPolishingPrompt,
        envPolishingThinkingEffort,
        setEnvPolishingThinkingEffort,
        visionTextModelSelectionEndpointId,
        setVisionTextModelSelectionEndpointId,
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
        visionTextHistoryEnabled,
        setVisionTextHistoryEnabled,
        hydratePromptVisionDraft
    };
}
