'use client';

import { buildPolishPickerItems, type TranslateFn } from '@/components/editing-form/helpers';
import type { AppConfig } from '@/lib/config';
import { getPromptPolishErrorMessage, polishPrompt } from '@/lib/prompt-polish';
import { getPolishPresetById, normalizePromptPolishPresetId } from '@/lib/prompt-polish-core';
import * as React from 'react';

type UsePromptPolishParams = {
    appConfig: AppConfig;
    clientDirectLinkPriority: boolean;
    trimmedEditPrompt: string;
    setEditPrompt: React.Dispatch<React.SetStateAction<string>>;
    focusPromptAt: (cursorPosition?: number) => void;
    promptToolbarRef: React.RefObject<HTMLDivElement | null>;
    onCloseOtherOverlays: () => void;
    t: TranslateFn;
};

export function usePromptPolish({
    appConfig,
    clientDirectLinkPriority,
    trimmedEditPrompt,
    setEditPrompt,
    focusPromptAt,
    promptToolbarRef,
    onCloseOtherOverlays,
    t
}: UsePromptPolishParams) {
    const [isPolishingPrompt, setIsPolishingPrompt] = React.useState(false);
    const [promptPolishError, setPromptPolishError] = React.useState<string | null>(null);
    const [polishPickerOpen, setPolishPickerOpen] = React.useState(false);
    const [polishSearchQuery, setPolishSearchQuery] = React.useState('');
    const [polishCustomMode, setPolishCustomMode] = React.useState(false);
    const [polishCustomPrompt, setPolishCustomPrompt] = React.useState('');

    const promptPolishAbortRef = React.useRef<AbortController | null>(null);
    const polishPickerRef = React.useRef<HTMLDivElement>(null);

    const configuredPolishPresetId = React.useMemo(
        () => normalizePromptPolishPresetId(appConfig.promptPolish.presetId),
        [appConfig.promptPolish.presetId]
    );
    const configuredPolishPreset = React.useMemo(
        () => getPolishPresetById(configuredPolishPresetId),
        [configuredPolishPresetId]
    );
    const polishPickerItems = React.useMemo(
        () =>
            buildPolishPickerItems({
                promptPolish: appConfig.promptPolish,
                configuredPolishPresetId,
                searchQuery: polishSearchQuery,
                t
            }),
        [appConfig.promptPolish, configuredPolishPresetId, polishSearchQuery, t]
    );

    const closePolishPicker = React.useCallback(() => {
        setPolishPickerOpen(false);
        setPolishCustomMode(false);
    }, []);

    const handlePolishPrompt = React.useCallback(
        async (systemPrompt?: string) => {
            if (!trimmedEditPrompt || isPolishingPrompt) return;

            promptPolishAbortRef.current?.abort();
            const abortController = new AbortController();
            promptPolishAbortRef.current = abortController;

            setIsPolishingPrompt(true);
            setPromptPolishError(null);
            setPolishPickerOpen(false);
            onCloseOtherOverlays();

            try {
                const result = await polishPrompt({
                    prompt: trimmedEditPrompt,
                    systemPrompt,
                    config: appConfig,
                    clientDirectLinkPriority,
                    signal: abortController.signal
                });
                setEditPrompt(result.polishedPrompt);
                focusPromptAt(result.polishedPrompt.length);
            } catch (error) {
                if (abortController.signal.aborted) return;
                setPromptPolishError(getPromptPolishErrorMessage(error));
            } finally {
                if (promptPolishAbortRef.current === abortController) {
                    promptPolishAbortRef.current = null;
                }
                if (!abortController.signal.aborted) {
                    setIsPolishingPrompt(false);
                }
            }
        },
        [
            appConfig,
            clientDirectLinkPriority,
            focusPromptAt,
            isPolishingPrompt,
            onCloseOtherOverlays,
            setEditPrompt,
            trimmedEditPrompt
        ]
    );

    const handleOpenPolishPicker = React.useCallback(() => {
        setPolishSearchQuery('');
        setPolishCustomMode(false);
        setPolishCustomPrompt('');
        onCloseOtherOverlays();
        setPolishPickerOpen((v) => !v);
    }, [onCloseOtherOverlays]);

    const handleUsePolishDefault = React.useCallback(() => {
        setPolishPickerOpen(false);
        if (configuredPolishPreset) {
            void handlePolishPrompt(configuredPolishPreset.systemPrompt);
            return;
        }
        void handlePolishPrompt();
    }, [configuredPolishPreset, handlePolishPrompt]);

    const handleSelectSavedCustomPolishPrompt = React.useCallback(
        (token: string) => {
            const savedPrompt = appConfig.promptPolish.customPrompts.find((p) => p.id === token);
            if (!savedPrompt) return;
            setPolishPickerOpen(false);
            void handlePolishPrompt(savedPrompt.systemPrompt);
        },
        [appConfig.promptPolish.customPrompts, handlePolishPrompt]
    );

    const handleSelectPolishPreset = React.useCallback(
        (presetId: string) => {
            const preset = getPolishPresetById(presetId);
            if (!preset) return;
            setPolishPickerOpen(false);
            void handlePolishPrompt(preset.systemPrompt);
        },
        [handlePolishPrompt]
    );

    const handleEnterPolishCustomMode = React.useCallback(() => {
        setPolishCustomMode(true);
        setPolishCustomPrompt('');
    }, []);

    const handleApplyPolishCustom = React.useCallback(() => {
        if (!polishCustomPrompt.trim()) {
            setPolishCustomMode(false);
            return;
        }
        const systemPrompt = polishCustomPrompt.trim();
        setPolishPickerOpen(false);
        void handlePolishPrompt(systemPrompt);
    }, [polishCustomPrompt, handlePolishPrompt]);

    React.useEffect(() => {
        return () => {
            promptPolishAbortRef.current?.abort();
        };
    }, []);

    React.useEffect(() => {
        if (!polishPickerOpen) return;
        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (polishPickerRef.current?.contains(target)) return;
            if (promptToolbarRef.current?.contains(target)) return;
            setPolishPickerOpen(false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setPolishPickerOpen(false);
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [polishPickerOpen, promptToolbarRef]);

    return {
        isPolishingPrompt,
        promptPolishError,
        setPromptPolishError,
        polishPickerOpen,
        polishPickerRef,
        polishSearchQuery,
        setPolishSearchQuery,
        polishCustomMode,
        setPolishCustomMode,
        polishCustomPrompt,
        setPolishCustomPrompt,
        polishPickerItems,
        closePolishPicker,
        handleOpenPolishPicker,
        handleUsePolishDefault,
        handleSelectSavedCustomPolishPrompt,
        handleSelectPolishPreset,
        handleEnterPolishCustomMode,
        handleApplyPolishCustom
    };
}
