import type { GptImageModel } from '@/lib/cost-utils';
import { DEFAULT_IMAGE_MODEL, IMAGE_MODEL_IDS, isImageModelId } from '@/lib/model-registry';
import {
    IMAGE_COMPLEXITY_OPTIONS,
    IMAGE_QUALITY_OPTIONS,
    type ImageComplexityOption,
    type ImageQualityOption
} from '@/lib/models';
import { isScenarioSizeSupportedValue } from '@/lib/scenario-image-sizes';
import { isSizePresetValue, type SizePreset } from '@/lib/size-utils';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import type { ImageBackground, ImageModeration, ImageOutputFormat, ImageQuality } from '@/types/history';

const FORM_PREFERENCES_STORAGE_KEY = STORAGE_KEYS.formPreferences;
export const FORM_PREFERENCES_CHANGED_EVENT = 'gpt-image-playground-form-preferences-changed';

export const EXTENDED_IMAGE_QUALITY_VALUES: readonly ImageQualityOption[] = IMAGE_QUALITY_OPTIONS;
export const IMAGE_COMPLEXITY_VALUES: readonly ImageComplexityOption[] = IMAGE_COMPLEXITY_OPTIONS;
const OUTPUT_FORMAT_VALUES = ['png', 'jpeg', 'webp'] as const;
const BACKGROUND_VALUES = ['transparent', 'opaque', 'auto'] as const;
const MODERATION_VALUES = ['low', 'auto'] as const;

export type ImageFormPreferences = {
    providerInstanceId: string;
    model: GptImageModel;
    n: number;
    size: SizePreset;
    scenarioSelectedSize: string | null;
    customWidth: number;
    customHeight: number;
    quality: ImageQuality;
    complexity?: ImageComplexityOption;
    outputFormat: ImageOutputFormat;
    compression: number;
    background: ImageBackground;
    moderation: ImageModeration;
    brushSize: number;
    enableStreaming: boolean;
    partialImages: 1 | 2 | 3;
};

export const DEFAULT_IMAGE_FORM_PREFERENCES: ImageFormPreferences = {
    providerInstanceId: '',
    model: DEFAULT_IMAGE_MODEL,
    n: 1,
    size: 'auto',
    scenarioSelectedSize: null,
    customWidth: 1024,
    customHeight: 1024,
    quality: 'auto',
    complexity: 'high',
    outputFormat: 'png',
    compression: 100,
    background: 'auto',
    moderation: 'low',
    brushSize: 20,
    enableStreaming: false,
    partialImages: 2
};

const pendingPreferenceSave = {
    timer: undefined as number | undefined,
    preferences: undefined as ImageFormPreferences | undefined
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
    return typeof value === 'string' && allowed.includes(value as T) ? (value as T) : fallback;
}

function imageModelValue(value: unknown, fallback: GptImageModel): GptImageModel {
    return isImageModelId(value) ? value.trim() : fallback;
}

function sizePresetValue(value: unknown, model: GptImageModel, fallback: SizePreset): SizePreset {
    if (isSizePresetValue(value)) return value;
    if (typeof value !== 'string') return fallback;
    const size = value.trim();
    return isScenarioSizeSupportedValue(model, size) ? size : fallback;
}

function scenarioSelectedSizeValue(value: unknown, model: GptImageModel, size: SizePreset): string | null {
    if (typeof value !== 'string') return null;
    const selectedSize = value.trim();
    if (
        selectedSize === 'auto' ||
        selectedSize === 'custom' ||
        selectedSize === 'square' ||
        selectedSize === 'landscape' ||
        selectedSize === 'portrait'
    ) {
        return null;
    }
    if (!selectedSize || selectedSize !== size) return null;
    return isScenarioSizeSupportedValue(model, selectedSize) ? selectedSize : null;
}

function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

function intInRange(value: unknown, fallback: number, min: number, max: number): number {
    return Math.round(numberInRange(value, fallback, min, max));
}

function partialImagesValue(value: unknown, fallback: 1 | 2 | 3): 1 | 2 | 3 {
    if (value === 1 || value === 2 || value === 3) return value;
    return fallback;
}

export function normalizeImageFormPreferences(value: unknown): ImageFormPreferences {
    if (!isRecord(value)) return DEFAULT_IMAGE_FORM_PREFERENCES;

    const model = imageModelValue(value.model, DEFAULT_IMAGE_FORM_PREFERENCES.model);
    const size = sizePresetValue(value.size, model, DEFAULT_IMAGE_FORM_PREFERENCES.size);

    return {
        providerInstanceId:
            typeof value.providerInstanceId === 'string'
                ? value.providerInstanceId.trim()
                : DEFAULT_IMAGE_FORM_PREFERENCES.providerInstanceId,
        model,
        n: intInRange(value.n, DEFAULT_IMAGE_FORM_PREFERENCES.n, 1, 10),
        size,
        scenarioSelectedSize: scenarioSelectedSizeValue(value.scenarioSelectedSize, model, size),
        customWidth: intInRange(value.customWidth, DEFAULT_IMAGE_FORM_PREFERENCES.customWidth, 16, 3840),
        customHeight: intInRange(value.customHeight, DEFAULT_IMAGE_FORM_PREFERENCES.customHeight, 16, 3840),
        quality: oneOf(value.quality, EXTENDED_IMAGE_QUALITY_VALUES, DEFAULT_IMAGE_FORM_PREFERENCES.quality),
        complexity: oneOf(value.complexity, IMAGE_COMPLEXITY_VALUES, DEFAULT_IMAGE_FORM_PREFERENCES.complexity ?? 'high'),
        outputFormat: oneOf(value.outputFormat, OUTPUT_FORMAT_VALUES, DEFAULT_IMAGE_FORM_PREFERENCES.outputFormat),
        compression: intInRange(value.compression, DEFAULT_IMAGE_FORM_PREFERENCES.compression, 0, 100),
        background: oneOf(value.background, BACKGROUND_VALUES, DEFAULT_IMAGE_FORM_PREFERENCES.background),
        moderation: oneOf(value.moderation, MODERATION_VALUES, DEFAULT_IMAGE_FORM_PREFERENCES.moderation),
        brushSize: intInRange(value.brushSize, DEFAULT_IMAGE_FORM_PREFERENCES.brushSize, 5, 100),
        enableStreaming:
            typeof value.enableStreaming === 'boolean'
                ? value.enableStreaming
                : DEFAULT_IMAGE_FORM_PREFERENCES.enableStreaming,
        partialImages: partialImagesValue(value.partialImages, DEFAULT_IMAGE_FORM_PREFERENCES.partialImages)
    };
}

export function loadImageFormPreferences(): ImageFormPreferences {
    if (typeof window === 'undefined') return DEFAULT_IMAGE_FORM_PREFERENCES;

    try {
        const stored = window.localStorage.getItem(FORM_PREFERENCES_STORAGE_KEY);
        if (!stored) return DEFAULT_IMAGE_FORM_PREFERENCES;
        return normalizeImageFormPreferences(JSON.parse(stored));
    } catch (error) {
        console.warn('Failed to load image form preferences:', error);
        return DEFAULT_IMAGE_FORM_PREFERENCES;
    }
}

export function saveImageFormPreferences(preferences: ImageFormPreferences): void {
    if (typeof window === 'undefined') return;

    try {
        window.localStorage.setItem(FORM_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
        window.dispatchEvent(new CustomEvent(FORM_PREFERENCES_CHANGED_EVENT));
    } catch (error) {
        console.warn('Failed to save image form preferences:', error);
    }
}

export function scheduleImageFormPreferencesSave(preferences: ImageFormPreferences, delayMs = 500): void {
    if (typeof window === 'undefined') return;

    pendingPreferenceSave.preferences = preferences;
    if (pendingPreferenceSave.timer) {
        window.clearTimeout(pendingPreferenceSave.timer);
    }

    pendingPreferenceSave.timer = window.setTimeout(() => {
        if (pendingPreferenceSave.preferences) {
            saveImageFormPreferences(pendingPreferenceSave.preferences);
            pendingPreferenceSave.preferences = undefined;
        }
        pendingPreferenceSave.timer = undefined;
    }, delayMs);
}

export function flushImageFormPreferencesSave(): void {
    if (typeof window === 'undefined') return;

    if (pendingPreferenceSave.timer) {
        window.clearTimeout(pendingPreferenceSave.timer);
        pendingPreferenceSave.timer = undefined;
    }

    if (pendingPreferenceSave.preferences) {
        saveImageFormPreferences(pendingPreferenceSave.preferences);
        pendingPreferenceSave.preferences = undefined;
    }
}

export const FORM_MODEL_VALUES = IMAGE_MODEL_IDS;
