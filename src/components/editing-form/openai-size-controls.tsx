'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { CustomSizeRecommendation } from '@/components/custom-size-recommendation';
import { SizePillButton } from '@/components/editing-form/size-controls';
import { LocalizedMessage } from '@/components/localized-message';
import { ScenarioSizePickerDialog } from '@/components/scenario-size-picker-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { GptImageModel } from '@/lib/cost-utils';
import type { StoredCustomImageModel } from '@/lib/model-registry';
import {
    getGptImage2ScenarioSizeDescriptor,
    getGptImage2ScenarioSizeVariant,
    getGptImage2ScenarioSizeVariants,
    getScenarioRatioOptionsWithSwap,
    type GptImage2ScenarioSizeVariant
} from '@/lib/scenario-image-sizes';
import {
    OPENAI_IMAGE_ASPECT_RATIOS,
    OPENAI_IMAGE_SIZE_TIERS,
    getGptImage2SizePreset,
    getGptImage2SizePresetByTierAndRatio,
    getGptImage2SizePresetsByTier,
    getPresetDimensions
} from '@/lib/size-utils';
import type { OpenAIImageAspectRatio, OpenAIImageSizePreset, OpenAIImageSizeTier, SizePreset } from '@/lib/size-utils';
import { AlertTriangle } from 'lucide-react';
import * as React from 'react';

type OpenAIResolutionOption = {
    value: string;
    width: number;
    height: number;
    tier: OpenAIImageSizeTier;
    ratioLabel: string;
};

function formatSizeValue(value: string): string {
    return value.replace('x', '×');
}

function formatSizeValueSpaced(value: string): string {
    return value.replace('x', ' × ');
}

function normalizeOpenAIResolutionOption(
    option: GptImage2ScenarioSizeVariant | OpenAIImageSizePreset
): OpenAIResolutionOption {
    return {
        value: option.value,
        width: option.width,
        height: option.height,
        tier: option.tier,
        ratioLabel: 'ratioLabel' in option ? option.ratioLabel : option.ratio
    };
}

function getOpenAIResolutionOptionRatio(option: OpenAIResolutionOption | OpenAIImageSizePreset): string {
    return 'ratioLabel' in option ? option.ratioLabel : option.ratio;
}

function openAIResolutionSummary(descriptor: GptImage2ScenarioSizeVariant | null, size: string): string | null {
    if (!descriptor && (!size || ['auto', 'custom', 'square', 'landscape', 'portrait'].includes(size))) return null;
    if (!descriptor) return formatSizeValueSpaced(size);
    return `${descriptor.tier} · ${descriptor.ratioLabel} · ${formatSizeValueSpaced(descriptor.value)}`;
}

export type OpenAIResolutionSizeControlsProps = {
    size: SizePreset;
    onSizeChange: (value: string) => void;
    editModel: GptImageModel;
    customImageModels: readonly StoredCustomImageModel[];
    scenarioSelectedSize: string | null;
    onScenarioSelectedSizeChange: (value: string | null) => void;
    customWidth: number;
    onCustomWidthChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    customHeight: number;
    onCustomHeightChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onCustomSizeApply: (width: number, height: number) => void;
    customSizeValidation: { valid: boolean; reason?: string };
};

export const OpenAIResolutionSizeControls = React.memo(function OpenAIResolutionSizeControls({
    size,
    onSizeChange,
    editModel,
    customImageModels,
    scenarioSelectedSize,
    onScenarioSelectedSizeChange,
    customWidth,
    onCustomWidthChange,
    customHeight,
    onCustomHeightChange,
    onCustomSizeApply,
    customSizeValidation
}: OpenAIResolutionSizeControlsProps) {
    const { t } = useAppLanguage();
    const selectedPreset = getGptImage2SizePreset(size);
    const scenarioDescriptor = React.useMemo(() => getGptImage2ScenarioSizeDescriptor(size), [size]);
    const showScenarioRefinement = scenarioSelectedSize === size && Boolean(scenarioDescriptor);
    const scenarioSummary = showScenarioRefinement ? openAIResolutionSummary(scenarioDescriptor, size) : null;
    const [manualTier, setManualTier] = React.useState<OpenAIImageSizeTier>(selectedPreset?.tier ?? '1K');
    const [manualRatio, setManualRatio] = React.useState<OpenAIImageAspectRatio>(selectedPreset?.ratio ?? '1:1');
    const [manualScenarioTier, setManualScenarioTier] = React.useState<OpenAIImageSizeTier>(
        scenarioDescriptor?.tier ?? '2K'
    );
    const [manualScenarioRatio, setManualScenarioRatio] = React.useState<string>(
        scenarioDescriptor?.ratioLabel ?? '1:1'
    );
    const [scenarioRatioAnchor, setScenarioRatioAnchor] = React.useState<string>(
        scenarioDescriptor?.ratioLabel ?? '1:1'
    );

    const selectedTier = selectedPreset?.tier ?? manualTier;
    const selectedRatio = selectedPreset?.ratio ?? manualRatio;
    const scenarioTier = showScenarioRefinement && scenarioDescriptor ? scenarioDescriptor.tier : manualScenarioTier;
    const scenarioRatio =
        showScenarioRefinement && scenarioDescriptor ? scenarioDescriptor.ratioLabel : manualScenarioRatio;

    const resolutionOptions = React.useMemo(() => getGptImage2SizePresetsByTier(selectedTier), [selectedTier]);
    const scenarioRatioOptions = React.useMemo(() => {
        const anchoredOptions = getScenarioRatioOptionsWithSwap(scenarioRatioAnchor);
        if (anchoredOptions.includes(scenarioRatio)) return anchoredOptions;
        return getScenarioRatioOptionsWithSwap(scenarioRatio);
    }, [scenarioRatio, scenarioRatioAnchor]);
    const scenarioResolutionOptions = React.useMemo(
        () => getGptImage2ScenarioSizeVariants(scenarioRatio).map(normalizeOpenAIResolutionOption),
        [scenarioRatio]
    );

    React.useEffect(() => {
        if (!scenarioSelectedSize || scenarioDescriptor) return;
        onScenarioSelectedSizeChange(null);
    }, [onScenarioSelectedSizeChange, scenarioDescriptor, scenarioSelectedSize]);

    const applyTier = React.useCallback(
        (tier: OpenAIImageSizeTier) => {
            onScenarioSelectedSizeChange(null);
            setManualTier(tier);
            onSizeChange(getGptImage2SizePresetByTierAndRatio(tier, selectedRatio).value);
        },
        [onScenarioSelectedSizeChange, onSizeChange, selectedRatio]
    );

    const applyRatio = React.useCallback(
        (ratio: OpenAIImageAspectRatio) => {
            onScenarioSelectedSizeChange(null);
            setManualRatio(ratio);
            onSizeChange(getGptImage2SizePresetByTierAndRatio(selectedTier, ratio).value);
        },
        [onScenarioSelectedSizeChange, onSizeChange, selectedTier]
    );

    const applyScenarioTier = React.useCallback(
        (tier: OpenAIImageSizeTier) => {
            const nextOption = getGptImage2ScenarioSizeVariant(scenarioRatio, tier);
            if (!nextOption) return;
            onScenarioSelectedSizeChange(nextOption.value);
            setManualScenarioTier(tier);
            onSizeChange(nextOption.value);
        },
        [onScenarioSelectedSizeChange, onSizeChange, scenarioRatio]
    );

    const applyScenarioRatio = React.useCallback(
        (ratio: string) => {
            const nextOption = getGptImage2ScenarioSizeVariant(ratio, scenarioTier);
            if (!nextOption) return;
            onScenarioSelectedSizeChange(nextOption.value);
            setManualScenarioRatio(ratio);
            onSizeChange(nextOption.value);
        },
        [onScenarioSelectedSizeChange, onSizeChange, scenarioTier]
    );

    return (
        <div className='space-y-3'>
            <div className='space-y-2'>
                <Label className='text-foreground block'>
                    <LocalizedMessage id='scenarioSize.tier' />
                </Label>
                <div className='flex flex-wrap gap-2'>
                    {OPENAI_IMAGE_SIZE_TIERS.map((tier) => (
                        <SizePillButton
                            key={tier}
                            active={selectedPreset?.tier === tier}
                            onClick={() => applyTier(tier)}>
                            {tier}
                        </SizePillButton>
                    ))}
                </div>
            </div>
            <div className='space-y-2'>
                <Label className='text-foreground block'>
                    <LocalizedMessage id='promo.aspectRatio.column' />
                </Label>
                <div className='flex flex-wrap gap-2'>
                    {OPENAI_IMAGE_ASPECT_RATIOS.map((ratio) => (
                        <SizePillButton
                            key={ratio}
                            active={selectedPreset?.ratio === ratio}
                            onClick={() => applyRatio(ratio)}>
                            {ratio}
                        </SizePillButton>
                    ))}
                </div>
            </div>
            <div className='space-y-2'>
                <Label className='text-foreground block'>
                    <LocalizedMessage id='video.params.size.label' />
                </Label>
                <div className='flex flex-wrap gap-2'>
                    <SizePillButton
                        active={size === 'auto'}
                        onClick={() => {
                            onScenarioSelectedSizeChange(null);
                            onSizeChange('auto');
                        }}>
                        <LocalizedMessage id='editingForm.option.auto' />
                    </SizePillButton>
                    {resolutionOptions.map((option) => (
                        <SizePillButton
                            key={option.value}
                            active={size === option.value}
                            title={`${option.tier} · ${getOpenAIResolutionOptionRatio(option)}`}
                            onClick={() => {
                                onScenarioSelectedSizeChange(null);
                                onSizeChange(option.value);
                            }}>
                            {formatSizeValue(option.value)}
                        </SizePillButton>
                    ))}
                    <SizePillButton
                        active={size === 'custom'}
                        onClick={() => {
                            onScenarioSelectedSizeChange(null);
                            onSizeChange('custom');
                        }}>
                        <LocalizedMessage id='scenarioSize.current.custom' />
                    </SizePillButton>
                </div>
            </div>
            <div className='border-border/70 space-y-3 border-t pt-3'>
                <div className='flex flex-wrap items-center gap-2'>
                    <ScenarioSizePickerDialog
                        model={editModel}
                        customImageModels={customImageModels}
                        currentSize={size}
                        onApply={(option) => {
                            setScenarioRatioAnchor(option.ratioLabel);
                            onScenarioSelectedSizeChange(option.modelSize);
                            onSizeChange(option.modelSize);
                            if (option.adapterKind === 'customPixels') {
                                onCustomSizeApply(option.width, option.height);
                            }
                        }}
                    />
                    {scenarioSummary && (
                        <span className='border-border bg-background text-muted-foreground rounded-full border px-3 py-1.5 text-xs'>
                            {scenarioSummary}
                        </span>
                    )}
                </div>
                {showScenarioRefinement && scenarioDescriptor && (
                    <div className='border-border bg-muted/20 space-y-3 rounded-xl border p-3'>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground block text-xs'>{t('scenarioSize.tier')}</Label>
                            <div className='flex flex-wrap gap-2'>
                                {OPENAI_IMAGE_SIZE_TIERS.map((tier) => (
                                    <SizePillButton
                                        key={`scenario-tier-${tier}`}
                                        active={scenarioDescriptor.tier === tier}
                                        onClick={() => applyScenarioTier(tier)}>
                                        {tier}
                                    </SizePillButton>
                                ))}
                            </div>
                        </div>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground block text-xs'>{t('scenarioSize.ratio')}</Label>
                            <div className='flex flex-wrap gap-2'>
                                {scenarioRatioOptions.map((ratio) => (
                                    <SizePillButton
                                        key={`scenario-ratio-${ratio}`}
                                        active={scenarioDescriptor.ratioLabel === ratio}
                                        onClick={() => applyScenarioRatio(ratio)}>
                                        {ratio}
                                    </SizePillButton>
                                ))}
                            </div>
                        </div>
                        <div className='space-y-2'>
                            <Label className='text-muted-foreground block text-xs'>
                                {t('scenarioSize.resolution')}
                            </Label>
                            <div className='flex flex-wrap gap-2'>
                                {scenarioResolutionOptions.map((option) => (
                                    <SizePillButton
                                        key={`scenario-resolution-${option.value}`}
                                        active={size === option.value}
                                        title={`${option.tier} · ${option.ratioLabel}`}
                                        onClick={() => {
                                            onScenarioSelectedSizeChange(option.value);
                                            setManualScenarioTier(option.tier);
                                            setManualScenarioRatio(option.ratioLabel);
                                            onSizeChange(option.value);
                                        }}>
                                        {formatSizeValue(option.value)}
                                    </SizePillButton>
                                ))}
                            </div>
                        </div>
                    </div>
                )}
            </div>
            {size === 'custom' && (
                <div className='border-border bg-muted/30 space-y-2 rounded-xl border p-3'>
                    <div className='flex items-center gap-3'>
                        <div className='flex-1 space-y-1'>
                            <Label htmlFor='edit-custom-width' className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='editingForm.widthPx' />
                            </Label>
                            <Input
                                id='edit-custom-width'
                                type='number'
                                min={16}
                                max={3840}
                                step={16}
                                value={customWidth > 0 ? customWidth : ''}
                                onChange={onCustomWidthChange}
                                className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                            />
                        </div>
                        <span className='text-muted-foreground pt-5'>x</span>
                        <div className='flex-1 space-y-1'>
                            <Label htmlFor='edit-custom-height' className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='editingForm.heightPx' />
                            </Label>
                            <Input
                                id='edit-custom-height'
                                type='number'
                                min={16}
                                max={3840}
                                step={16}
                                value={customHeight > 0 ? customHeight : ''}
                                onChange={onCustomHeightChange}
                                className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                            />
                        </div>
                    </div>
                    <p className='text-muted-foreground text-xs'>
                        {customWidth > 0 && customHeight > 0
                            ? t('editingForm.pixelRatioSummary', {
                                  pixels: (customWidth * customHeight).toLocaleString(),
                                  percent: (((customWidth * customHeight) / 8_294_400) * 100).toFixed(1),
                                  ratio: (
                                      Math.max(customWidth, customHeight) / Math.min(customWidth, customHeight)
                                  ).toFixed(2)
                              })
                            : t('editingForm.customSizeSummaryPlaceholder')}
                    </p>
                    <CustomSizeRecommendation width={customWidth} height={customHeight} onApply={onCustomSizeApply} />
                    {!customSizeValidation.valid && (
                        <p className='inline-flex items-start gap-1 text-xs text-red-700 dark:text-red-300'>
                            <AlertTriangle className='mt-0.5 h-3 w-3 shrink-0' aria-hidden='true' />
                            <span>{customSizeValidation.reason}</span>
                        </p>
                    )}
                </div>
            )}
            <p className='text-muted-foreground/80 text-xs leading-5'>
                <LocalizedMessage id='editingForm.openaiCustomSizesMustBeMultiplesOf16' />
            </p>
            {(size === 'square' || size === 'landscape' || size === 'portrait') && (
                <p className='text-muted-foreground/80 text-xs'>
                    <LocalizedMessage id='editingForm.theCurrentLegacyRatioResolvesTo' />{' '}
                    {getPresetDimensions(size, editModel, customImageModels) || t('editingForm.option.auto')}.
                </p>
            )}
        </div>
    );
});
