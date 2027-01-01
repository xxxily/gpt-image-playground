import type { AppConfig } from '@/lib/config';
import type { AppLanguage } from '@/lib/i18n/language';
import { translateMessage } from '@/lib/i18n/translator';
import {
    DEFAULT_POLISHING_PRESET_ID,
    POLISH_PICKER_TOKEN_DEFAULT,
    POLISH_PICKER_TOKEN_TEMPORARY,
    PROMPT_POLISH_PRESETS,
    getPolishPresetById,
    normalizePolishPickerOrder
} from '@/lib/prompt-polish-core';
import type { PromptTemplateWithSource } from '@/types/prompt-template';

export type SlashCommandState = {
    triggerStart: number;
    query: string;
    activeIndex: number;
};

export type SourceImageDragState = {
    pointerId: number;
    fromIndex: number;
    overIndex: number;
    startX: number;
    startY: number;
    moved: boolean;
    url: string;
    control: HTMLButtonElement;
};

export type PolishPickerItem = {
    token: string;
    type: 'default' | 'custom' | 'preset' | 'temporary';
    label: string;
    description: string;
    id: string;
};

export type TranslateFn = (
    key: string,
    params?: Record<string, string | number | boolean | null | undefined>
) => string;

export const SUBMIT_COOLDOWN_MS = 1000;
export const PROMPT_SIDE_EFFECT_DEBOUNCE_MS = 500;
export const SOURCE_IMAGE_DRAG_ACTIVATION_PX = 4;
export const SOURCE_IMAGE_CLICK_SUPPRESSION_MS = 350;
export const PROVIDER_SIZE_DEFAULT_VALUE = '__model-default__';
export const SLASH_COMMAND_PAGE_SIZE = 8;
export const GEMINI_LEGACY_SIZE_PRESETS: Record<'square' | 'landscape' | 'portrait', string> = {
    square: '1024x1024',
    landscape: '1264x848',
    portrait: '848x1264'
};

export function formatPromptHistoryTime(timestamp: number, language: AppLanguage, now = Date.now()): string {
    const diffMs = Math.max(0, now - timestamp);
    const minuteMs = 60 * 1000;
    const hourMs = 60 * minuteMs;
    const dayMs = 24 * hourMs;
    const formatter = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });

    if (diffMs < minuteMs) return translateMessage(language, 'common.justNow');
    if (diffMs < hourMs) return formatter.format(-Math.floor(diffMs / minuteMs), 'minute');
    if (diffMs < dayMs) return formatter.format(-Math.floor(diffMs / hourMs), 'hour');
    return formatter.format(-Math.floor(diffMs / dayMs), 'day');
}

export function detectSlashCommand(value: string, cursorPosition: number): SlashCommandState | null {
    const beforeCursor = value.slice(0, cursorPosition);
    const tokenStart =
        Math.max(beforeCursor.lastIndexOf(' '), beforeCursor.lastIndexOf('\n'), beforeCursor.lastIndexOf('\t')) + 1;
    const token = beforeCursor.slice(tokenStart);

    if (!token.startsWith('/') || token.includes('\n')) return null;

    return {
        triggerStart: tokenStart,
        query: token.slice(1),
        activeIndex: 0
    };
}

export function clampSlashActiveIndex(activeIndex: number, matchCount: number): number {
    if (matchCount <= 0) return 0;
    if (activeIndex < 0 || activeIndex >= matchCount) return 0;
    return activeIndex;
}

export function filterSlashTemplates(
    templates: readonly PromptTemplateWithSource[],
    query: string,
    categoryNameById: ReadonlyMap<string, string>
): PromptTemplateWithSource[] {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return templates.filter((template) => {
        const categoryName = categoryNameById.get(template.categoryId) || template.categoryId;
        const searchableText =
            `${template.name} ${template.description || ''} ${template.prompt} ${categoryName}`.toLocaleLowerCase();
        return searchableText.includes(normalizedQuery);
    });
}

export function buildPolishPickerItems(options: {
    promptPolish: AppConfig['promptPolish'];
    configuredPolishPresetId: string;
    searchQuery: string;
    t: TranslateFn;
}): PolishPickerItem[] {
    const { promptPolish, configuredPolishPresetId, searchQuery, t } = options;
    const order = normalizePolishPickerOrder(
        promptPolish.pickerOrder,
        new Set(promptPolish.customPrompts.map((prompt) => prompt.id))
    );
    const query = searchQuery.trim().toLocaleLowerCase();
    const matches = (text: string) => (!query ? true : text.toLocaleLowerCase().includes(query));

    const items: PolishPickerItem[] = [];

    for (const token of order) {
        if (token === POLISH_PICKER_TOKEN_DEFAULT) {
            const preset =
                getPolishPresetById(configuredPolishPresetId) ||
                getPolishPresetById(DEFAULT_POLISHING_PRESET_ID) ||
                PROMPT_POLISH_PRESETS[0];
            const text = t('editingForm.useDefaultBuiltInSearchText', {
                label: preset.label,
                description: preset.description
            });
            if (matches(text)) {
                items.push({
                    token,
                    type: 'default',
                    label: t('editingForm.useDefaultBuiltInLabel', { label: preset.label }),
                    description: preset.description,
                    id: token
                });
            }
        } else if (token === POLISH_PICKER_TOKEN_TEMPORARY) {
            if (matches(t('common.temporaryCustom'))) {
                items.push({
                    token,
                    type: 'temporary',
                    label: t('editingForm.temporaryCustomPolishSystemPrompt'),
                    description: t('editingForm.onlyThisPolishRunNoSave'),
                    id: token
                });
            }
        } else {
            const savedPrompt = promptPolish.customPrompts.find((p) => p.id === token);
            const builtInPreset = PROMPT_POLISH_PRESETS.find((p) => p.id === token);
            if (savedPrompt) {
                const text = `${savedPrompt.name} ${savedPrompt.systemPrompt}`;
                if (matches(text)) {
                    items.push({
                        token,
                        type: 'custom',
                        label: savedPrompt.name,
                        description: savedPrompt.systemPrompt.slice(0, 80),
                        id: token
                    });
                }
            } else if (builtInPreset) {
                const text = `${builtInPreset.label} ${builtInPreset.description} ${builtInPreset.category}`;
                if (matches(text)) {
                    items.push({
                        token,
                        type: 'preset',
                        label: builtInPreset.label,
                        description: builtInPreset.description,
                        id: token
                    });
                }
            }
        }
    }

    return items;
}
