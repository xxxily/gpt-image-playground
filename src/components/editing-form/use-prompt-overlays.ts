'use client';

import {
    PROMPT_SIDE_EFFECT_DEBOUNCE_MS,
    SLASH_COMMAND_PAGE_SIZE,
    clampSlashActiveIndex,
    detectSlashCommand,
    filterSlashTemplates,
    type SlashCommandState,
    type TranslateFn
} from '@/components/editing-form/helpers';
import { usePromptPolish } from '@/components/editing-form/use-prompt-polish';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { AppConfig } from '@/lib/config';
import { DEFAULT_PROMPT_TEMPLATE_CATEGORIES, DEFAULT_PROMPT_TEMPLATES } from '@/lib/default-prompt-templates';
import { clearPromptDraft, getMeaningfulPromptDraft, savePromptDraft } from '@/lib/prompt-draft';
import {
    addPromptHistory,
    clearPromptHistory,
    loadPromptHistory,
    normalizePromptHistoryLimit,
    removePromptHistory,
    type PromptHistoryEntry
} from '@/lib/prompt-history';
import { loadUserPromptTemplates } from '@/lib/prompt-template-storage';
import type { PromptTemplateWithSource } from '@/types/prompt-template';
import * as React from 'react';

type UsePromptOverlaysParams = {
    appConfig: AppConfig;
    clientDirectLinkPriority: boolean;
    promptHistoryLimit: number;
    onPromptSettled?: (prompt: string) => void;
    onCloseAdvancedOptions: () => void;
    t: TranslateFn;
};

export function usePromptOverlays({
    appConfig,
    clientDirectLinkPriority,
    promptHistoryLimit,
    onPromptSettled,
    onCloseAdvancedOptions,
    t
}: UsePromptOverlaysParams) {
    const [editPromptState, setEditPromptState] = React.useState('');
    const editPromptRef = React.useRef('');
    const setEditPrompt = React.useCallback<React.Dispatch<React.SetStateAction<string>>>((nextValue) => {
        const resolvedValue =
            typeof nextValue === 'function'
                ? (nextValue as (current: string) => string)(editPromptRef.current)
                : nextValue;
        editPromptRef.current = resolvedValue;
        setEditPromptState(resolvedValue);
    }, []);
    const getCurrentPrompt = React.useCallback(() => editPromptRef.current, []);

    const editPrompt = editPromptState;
    const deferredEditPrompt = React.useDeferredValue(editPrompt);
    const debouncedEditPrompt = useDebouncedValue(editPrompt, PROMPT_SIDE_EFFECT_DEBOUNCE_MS);
    const trimmedEditPrompt = React.useMemo(() => editPrompt.trim(), [editPrompt]);

    const [recoverableDraft, setRecoverableDraft] = React.useState<string | null>(null);
    const visibleRecoverableDraft = editPrompt.length === 0 ? recoverableDraft : null;

    const [slashCommand, setSlashCommand] = React.useState<SlashCommandState | null>(null);
    const [slashCommandVisibleCount, setSlashCommandVisibleCount] = React.useState(SLASH_COMMAND_PAGE_SIZE);
    const [historyPickerOpen, setHistoryPickerOpen] = React.useState(false);
    const [historySearchQuery, setHistorySearchQuery] = React.useState('');
    const [promptHistory, setPromptHistory] = React.useState<PromptHistoryEntry[]>([]);
    const [quickUserTemplates, setQuickUserTemplates] = React.useState<PromptTemplateWithSource[]>([]);

    const promptTextareaRef = React.useRef<HTMLTextAreaElement>(null);
    const promptToolbarRef = React.useRef<HTMLDivElement>(null);
    const slashCommandListId = React.useId();
    const promptHistoryListId = React.useId();
    const promptHistoryPickerRef = React.useRef<HTMLDivElement>(null);
    const slashCommandListRef = React.useRef<HTMLDivElement>(null);
    const slashCommandScrollRef = React.useRef<HTMLDivElement>(null);
    const draftSaveReadyRef = React.useRef(false);

    const normalizedPromptHistoryLimit = React.useMemo(
        () => normalizePromptHistoryLimit(promptHistoryLimit),
        [promptHistoryLimit]
    );

    const quickTemplates = React.useMemo<PromptTemplateWithSource[]>(
        () => [
            ...DEFAULT_PROMPT_TEMPLATES.map((template) => ({ ...template, source: 'default' as const })),
            ...quickUserTemplates
        ],
        [quickUserTemplates]
    );
    const templateCategoryNameById = React.useMemo(() => {
        const map = new Map<string, string>();
        DEFAULT_PROMPT_TEMPLATE_CATEGORIES.forEach((category) => map.set(category.id, category.name));
        map.set('custom', t('common.myTemplates'));
        return map;
    }, [t]);

    const slashCommandAllMatches = React.useMemo(
        () => (slashCommand ? filterSlashTemplates(quickTemplates, slashCommand.query, templateCategoryNameById) : []),
        [quickTemplates, slashCommand, templateCategoryNameById]
    );
    const slashCommandMatches = React.useMemo(
        () => slashCommandAllMatches.slice(0, slashCommandVisibleCount),
        [slashCommandAllMatches, slashCommandVisibleCount]
    );
    const slashCommandCanLoadMore = slashCommandMatches.length < slashCommandAllMatches.length;
    const effectiveSlashActiveIndex = clampSlashActiveIndex(
        slashCommand?.activeIndex ?? 0,
        slashCommandMatches.length
    );
    const activeSlashTemplate = slashCommandMatches[effectiveSlashActiveIndex];

    const promptHistoryMatches = React.useMemo(() => {
        const query = historySearchQuery.trim().toLocaleLowerCase();
        const source = query
            ? promptHistory.filter((entry) => entry.prompt.toLocaleLowerCase().includes(query))
            : promptHistory;
        return source.slice(0, normalizedPromptHistoryLimit);
    }, [historySearchQuery, normalizedPromptHistoryLimit, promptHistory]);

    const refreshQuickUserTemplates = React.useCallback(() => {
        setQuickUserTemplates(loadUserPromptTemplates());
    }, []);
    const refreshPromptHistory = React.useCallback(() => {
        setPromptHistory(loadPromptHistory().slice(0, normalizedPromptHistoryLimit));
    }, [normalizedPromptHistoryLimit]);

    const focusPromptAt = React.useCallback((cursorPosition?: number) => {
        const textarea = promptTextareaRef.current;
        if (!textarea) return;
        requestAnimationFrame(() => {
            textarea.focus();
            if (typeof cursorPosition === 'number') {
                textarea.setSelectionRange(cursorPosition, cursorPosition);
            }
        });
    }, []);

    const closeNonPolishOverlays = React.useCallback(() => {
        setHistoryPickerOpen(false);
        setSlashCommand(null);
        onCloseAdvancedOptions();
    }, [onCloseAdvancedOptions]);

    const polish = usePromptPolish({
        appConfig,
        clientDirectLinkPriority,
        trimmedEditPrompt,
        setEditPrompt,
        focusPromptAt,
        promptToolbarRef,
        onCloseOtherOverlays: closeNonPolishOverlays,
        t
    });

    const closePromptOverlays = React.useCallback(() => {
        setSlashCommand(null);
        setHistoryPickerOpen(false);
        polish.closePolishPicker();
    }, [polish]);

    const recordSubmittedPrompt = React.useCallback(
        (trimmedPrompt: string) => {
            clearPromptDraft('edit');
            setRecoverableDraft(null);
            if (trimmedPrompt) {
                setPromptHistory(addPromptHistory(trimmedPrompt, normalizedPromptHistoryLimit));
            }
            setHistoryPickerOpen(false);
        },
        [normalizedPromptHistoryLimit]
    );

    const handleRecoverDraft = React.useCallback(
        (draft: string) => {
            setEditPrompt(draft);
            setRecoverableDraft(null);
        },
        [setEditPrompt]
    );

    const handleDiscardDraft = React.useCallback(() => {
        clearPromptDraft('edit');
        setRecoverableDraft(null);
    }, []);

    const handleOpenPromptHistory = React.useCallback(() => {
        refreshPromptHistory();
        setHistorySearchQuery('');
        setSlashCommand(null);
        polish.closePolishPicker();
        onCloseAdvancedOptions();
        setHistoryPickerOpen((value) => !value);
    }, [onCloseAdvancedOptions, polish, refreshPromptHistory]);

    const handleApplyPromptHistory = React.useCallback(
        (entry: PromptHistoryEntry) => {
            setEditPrompt(entry.prompt);
            setHistoryPickerOpen(false);
            setSlashCommand(null);
            focusPromptAt(entry.prompt.length);
        },
        [focusPromptAt, setEditPrompt]
    );

    const handleRemovePromptHistory = React.useCallback(
        (prompt: string) => {
            setPromptHistory(removePromptHistory(prompt).slice(0, normalizedPromptHistoryLimit));
        },
        [normalizedPromptHistoryLimit]
    );

    const handleClearPromptHistory = React.useCallback(() => {
        clearPromptHistory();
        setPromptHistory([]);
        setHistorySearchQuery('');
    }, []);

    const syncSlashCommand = React.useCallback(
        (textarea: HTMLTextAreaElement) => {
            const nextCommand = detectSlashCommand(textarea.value, textarea.selectionStart);
            if (nextCommand && quickUserTemplates.length === 0) {
                refreshQuickUserTemplates();
            }
            if (
                nextCommand?.triggerStart !== slashCommand?.triggerStart ||
                nextCommand?.query !== slashCommand?.query
            ) {
                setSlashCommandVisibleCount(SLASH_COMMAND_PAGE_SIZE);
            }
            setSlashCommand(nextCommand);
        },
        [quickUserTemplates.length, refreshQuickUserTemplates, slashCommand?.query, slashCommand?.triggerStart]
    );

    const loadMoreSlashCommandMatches = React.useCallback(() => {
        setSlashCommandVisibleCount((current) =>
            Math.min(current + SLASH_COMMAND_PAGE_SIZE, slashCommandAllMatches.length)
        );
    }, [slashCommandAllMatches.length]);

    const insertTextAtPromptCursor = React.useCallback(
        (text: string) => {
            const textarea = promptTextareaRef.current;
            if (!textarea) return;

            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const nextPrompt = `${editPrompt.slice(0, start)}${text}${editPrompt.slice(end)}`;
            const nextCursorPosition = start + text.length;

            setEditPrompt(nextPrompt);
            setSlashCommandVisibleCount(SLASH_COMMAND_PAGE_SIZE);
            setSlashCommand({ triggerStart: start, query: '', activeIndex: 0 });
            refreshQuickUserTemplates();

            requestAnimationFrame(() => {
                textarea.focus();
                textarea.setSelectionRange(nextCursorPosition, nextCursorPosition);
            });
        },
        [editPrompt, refreshQuickUserTemplates, setEditPrompt]
    );

    const handleOpenPromptSearch = React.useCallback(() => {
        setHistoryPickerOpen(false);
        polish.closePolishPicker();
        if (slashCommand) {
            focusPromptAt();
            return;
        }
        insertTextAtPromptCursor('/');
    }, [focusPromptAt, insertTextAtPromptCursor, polish, slashCommand]);

    const applySlashTemplate = React.useCallback(
        (template: PromptTemplateWithSource) => {
            const textarea = promptTextareaRef.current;
            if (!textarea || !slashCommand) return;

            const selectionEnd = textarea.selectionStart;
            const nextPrompt = `${editPrompt.slice(0, slashCommand.triggerStart)}${template.prompt}${editPrompt.slice(selectionEnd)}`;
            const nextCursorPosition = slashCommand.triggerStart + template.prompt.length;

            setEditPrompt(nextPrompt);
            setSlashCommand(null);

            requestAnimationFrame(() => {
                textarea.focus();
                textarea.setSelectionRange(nextCursorPosition, nextCursorPosition);
            });
        },
        [editPrompt, setEditPrompt, slashCommand]
    );

    const handlePromptChange = React.useCallback(
        (event: React.ChangeEvent<HTMLTextAreaElement>) => {
            if (polish.promptPolishError) polish.setPromptPolishError(null);
            syncSlashCommand(event.currentTarget);
        },
        [polish, syncSlashCommand]
    );

    const handlePromptSelect = React.useCallback(
        (event: React.SyntheticEvent<HTMLTextAreaElement>) => {
            setHistoryPickerOpen(false);
            polish.closePolishPicker();
            if (historyPickerOpen || polish.polishPickerOpen) {
                setSlashCommand(null);
                return;
            }
            syncSlashCommand(event.currentTarget);
        },
        [historyPickerOpen, polish, syncSlashCommand]
    );

    const handlePromptKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.nativeEvent.isComposing) return;
            if ((event.ctrlKey || event.metaKey) && event.key === '/') {
                event.preventDefault();
                insertTextAtPromptCursor('/');
                return;
            }

            if (slashCommand) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    setSlashCommand(null);
                    return;
                }
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    if (slashCommandMatches.length > 0) {
                        const nextIndex = effectiveSlashActiveIndex + 1;
                        if (nextIndex >= slashCommandMatches.length && slashCommandCanLoadMore) {
                            setSlashCommandVisibleCount((current) =>
                                Math.min(
                                    Math.max(current + SLASH_COMMAND_PAGE_SIZE, nextIndex + 1),
                                    slashCommandAllMatches.length
                                )
                            );
                            setSlashCommand((current) => (current ? { ...current, activeIndex: nextIndex } : null));
                            return;
                        }
                        setSlashCommand((current) =>
                            current ? { ...current, activeIndex: nextIndex % slashCommandMatches.length } : null
                        );
                    }
                    return;
                }
                if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (slashCommandMatches.length > 0) {
                        setSlashCommand((current) =>
                            current
                                ? {
                                      ...current,
                                      activeIndex:
                                          (effectiveSlashActiveIndex - 1 + slashCommandMatches.length) %
                                          slashCommandMatches.length
                                  }
                                : null
                        );
                    }
                    return;
                }
                if (event.key === 'Enter') {
                    if (activeSlashTemplate) {
                        event.preventDefault();
                        applySlashTemplate(activeSlashTemplate);
                    }
                    return;
                }
            }

            if (event.key !== 'Enter' || (!event.ctrlKey && !event.metaKey)) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
        },
        [
            activeSlashTemplate,
            applySlashTemplate,
            effectiveSlashActiveIndex,
            insertTextAtPromptCursor,
            slashCommand,
            slashCommandAllMatches.length,
            slashCommandCanLoadMore,
            slashCommandMatches.length
        ]
    );

    const handleSlashCommandScroll = React.useCallback(
        (event: React.UIEvent<HTMLDivElement>) => {
            if (!slashCommandCanLoadMore) return;
            const target = event.currentTarget;
            if (target.scrollHeight - target.scrollTop - target.clientHeight <= 48) {
                loadMoreSlashCommandMatches();
            }
        },
        [loadMoreSlashCommandMatches, slashCommandCanLoadMore]
    );

    React.useEffect(() => {
        editPromptRef.current = editPrompt;
    }, [editPrompt]);

    React.useEffect(() => {
        onPromptSettled?.(debouncedEditPrompt);
    }, [debouncedEditPrompt, onPromptSettled]);

    React.useEffect(() => {
        const frame = window.requestAnimationFrame(() => {
            setQuickUserTemplates(loadUserPromptTemplates());
            setPromptHistory(loadPromptHistory().slice(0, normalizedPromptHistoryLimit));
            if (editPromptRef.current === '') {
                setRecoverableDraft(getMeaningfulPromptDraft('edit'));
            }
        });
        return () => window.cancelAnimationFrame(frame);
    }, [normalizedPromptHistoryLimit]);

    React.useEffect(() => {
        if (!draftSaveReadyRef.current) {
            draftSaveReadyRef.current = true;
            return;
        }
        savePromptDraft('edit', debouncedEditPrompt);
    }, [debouncedEditPrompt]);

    React.useEffect(() => {
        if (!historyPickerOpen) return;
        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (promptHistoryPickerRef.current?.contains(target)) return;
            if (promptToolbarRef.current?.contains(target)) return;
            setHistoryPickerOpen(false);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setHistoryPickerOpen(false);
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [historyPickerOpen]);

    React.useEffect(() => {
        if (!slashCommand) return;
        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (slashCommandListRef.current?.contains(target)) return;
            if (promptToolbarRef.current?.contains(target)) return;
            setSlashCommand(null);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setSlashCommand(null);
        };
        document.addEventListener('pointerdown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('pointerdown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [slashCommand]);

    React.useEffect(() => {
        if (!slashCommand) return;
        const activeOption = document.getElementById(`${slashCommandListId}-option-${effectiveSlashActiveIndex}`);
        activeOption?.scrollIntoView({ block: 'nearest' });
    }, [effectiveSlashActiveIndex, slashCommand, slashCommandListId]);

    return {
        ...polish,
        editPrompt,
        getCurrentPrompt,
        setEditPrompt,
        deferredEditPrompt,
        trimmedEditPrompt,
        visibleRecoverableDraft,
        handleRecoverDraft,
        handleDiscardDraft,
        slashCommand,
        effectiveSlashActiveIndex,
        activeSlashTemplate,
        slashCommandMatches,
        slashCommandListId,
        slashCommandListRef,
        slashCommandScrollRef,
        templateCategoryNameById,
        historyPickerOpen,
        promptHistoryListId,
        promptHistoryPickerRef,
        historySearchQuery,
        setHistorySearchQuery,
        promptHistory,
        promptHistoryMatches,
        normalizedPromptHistoryLimit,
        promptTextareaRef,
        promptToolbarRef,
        focusPromptAt,
        closePromptOverlays,
        recordSubmittedPrompt,
        handleOpenPromptHistory,
        handleApplyPromptHistory,
        handleRemovePromptHistory,
        handleClearPromptHistory,
        handleOpenPromptSearch,
        applySlashTemplate,
        handlePromptChange,
        handlePromptSelect,
        handlePromptKeyDown,
        handleSlashCommandScroll
    };
}
