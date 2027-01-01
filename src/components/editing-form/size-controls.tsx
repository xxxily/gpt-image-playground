'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { LocalizedMessage } from '@/components/localized-message';
import { ScenarioSizePickerDialog } from '@/components/scenario-size-picker-dialog';
import { Label } from '@/components/ui/label';
import type { GptImageModel } from '@/lib/cost-utils';
import type { StoredCustomImageModel } from '@/lib/model-registry';
import type { ProviderSizeOption } from '@/lib/provider-advanced-options';
import { cn } from '@/lib/utils';
import * as React from 'react';

type SizePillButtonProps = {
    active: boolean;
    children: React.ReactNode;
    onClick: () => void;
    title?: string;
    className?: string;
};

export const SizePillButton = React.memo(function SizePillButton({
    active,
    children,
    onClick,
    title,
    className
}: SizePillButtonProps) {
    return (
        <button
            type='button'
            aria-pressed={active}
            title={title}
            onClick={onClick}
            className={cn(
                'focus-visible:ring-ring/50 min-h-10 rounded-full border px-4 py-2 text-sm leading-none font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                active
                    ? 'border-foreground bg-foreground text-background shadow-sm'
                    : 'border-border bg-background/90 text-foreground hover:border-foreground/30 hover:bg-muted',
                className
            )}>
            {children}
        </button>
    );
});

function formatSizeValue(value: string): string {
    return value.replace('x', '×');
}

function formatSizeValueSpaced(value: string): string {
    return value.replace('x', ' × ');
}

type ProviderOptionLike = {
    value: string;
    label: string;
    description?: string;
};

export function providerOptionTitle(option: ProviderOptionLike): string {
    return option.description ? `${option.label} · ${option.description}` : option.label;
}

function uniqueSizeMetadata(options: readonly ProviderSizeOption[], key: 'tier' | 'ratio'): string[] {
    const seen = new Set<string>();
    const values: string[] = [];
    options.forEach((option) => {
        const value = option[key];
        if (!value || seen.has(value)) return;
        seen.add(value);
        values.push(value);
    });
    return values;
}

function firstSizeOptionForTierAndRatio(
    options: readonly ProviderSizeOption[],
    tier: string,
    ratio: string
): ProviderSizeOption | undefined {
    return (
        options.find((option) => option.tier === tier && option.ratio === ratio) ||
        options.find((option) => option.tier === tier) ||
        options[0]
    );
}

function providerSizeSummary(size: string, options: readonly ProviderSizeOption[]): string | null {
    const selected = options.find((option) => option.value === size);
    if (!selected) return size ? formatSizeValueSpaced(size) : null;
    return [selected.tier, selected.ratio, formatSizeValueSpaced(selected.value)].filter(Boolean).join(' · ');
}

type ProviderResolutionSizeControlsProps = {
    size: string;
    onSizeChange: (value: string) => void;
    model: GptImageModel;
    customImageModels: readonly StoredCustomImageModel[];
    options: readonly ProviderSizeOption[];
    autoValue?: string;
    autoTitle: string;
    note: string;
};

export const ProviderResolutionSizeControls = React.memo(function ProviderResolutionSizeControls({
    size,
    onSizeChange,
    model,
    customImageModels,
    options,
    autoValue = 'auto',
    autoTitle,
    note
}: ProviderResolutionSizeControlsProps) {
    const { t } = useAppLanguage();
    const selectedPreset = React.useMemo(
        () => options.find((option) => option.value === size) ?? null,
        [options, size]
    );
    const tiers = React.useMemo(() => uniqueSizeMetadata(options, 'tier'), [options]);
    const [manualTier, setManualTier] = React.useState(selectedPreset?.tier ?? tiers[0] ?? '');

    const selectedTier =
        selectedPreset?.tier && tiers.includes(selectedPreset.tier)
            ? selectedPreset.tier
            : tiers.includes(manualTier)
              ? manualTier
              : (tiers[0] ?? '');

    const tierOptions = React.useMemo(
        () => options.filter((option) => option.tier === selectedTier),
        [options, selectedTier]
    );
    const ratios = React.useMemo(() => uniqueSizeMetadata(tierOptions, 'ratio'), [tierOptions]);
    const [manualRatio, setManualRatio] = React.useState(selectedPreset?.ratio ?? ratios[0] ?? '');

    const selectedRatio =
        selectedPreset?.ratio && ratios.includes(selectedPreset.ratio)
            ? selectedPreset.ratio
            : ratios.includes(manualRatio)
              ? manualRatio
              : (ratios[0] ?? '');

    const applyTier = React.useCallback(
        (tier: string) => {
            const nextOption = firstSizeOptionForTierAndRatio(options, tier, selectedRatio);
            if (!nextOption) return;
            setManualTier(tier);
            if (nextOption.ratio) setManualRatio(nextOption.ratio);
            onSizeChange(nextOption.value);
        },
        [onSizeChange, options, selectedRatio]
    );

    const applyRatio = React.useCallback(
        (ratio: string) => {
            const nextOption = firstSizeOptionForTierAndRatio(options, selectedTier, ratio);
            if (!nextOption) return;
            setManualRatio(ratio);
            if (nextOption.tier) setManualTier(nextOption.tier);
            onSizeChange(nextOption.value);
        },
        [onSizeChange, options, selectedTier]
    );

    const selectedSummary = size && size !== autoValue ? providerSizeSummary(size, options) : null;
    const scenarioPicker = (
        <div className='flex flex-wrap items-center gap-2 pt-1'>
            <ScenarioSizePickerDialog
                model={model}
                customImageModels={customImageModels}
                currentSize={size === autoValue ? 'auto' : size}
                onApply={(option) => onSizeChange(option.modelSize)}
            />
            {selectedSummary && (
                <span className='border-border bg-background text-muted-foreground rounded-full border px-3 py-1.5 text-xs'>
                    {selectedSummary}
                </span>
            )}
        </div>
    );

    if (options.length === 0) {
        return (
            <div className='space-y-3'>
                {scenarioPicker}
                <p className='text-muted-foreground/80 text-xs leading-5'>{note}</p>
            </div>
        );
    }

    return (
        <div className='space-y-3'>
            <div className='space-y-2'>
                <Label className='text-foreground block'>
                    <LocalizedMessage id='scenarioSize.tier' />
                </Label>
                <div className='flex flex-wrap gap-2'>
                    {tiers.map((tier) => (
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
                    {ratios.map((ratio) => (
                        <SizePillButton
                            key={`${selectedTier}-${ratio}`}
                            active={selectedPreset?.ratio === ratio && selectedPreset?.tier === selectedTier}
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
                        active={!size || size === autoValue}
                        title={autoTitle}
                        onClick={() => onSizeChange(autoValue)}>
                        {t('editingForm.option.auto')}
                    </SizePillButton>
                    {tierOptions.map((option) => (
                        <SizePillButton
                            key={option.value}
                            active={size === option.value}
                            title={providerOptionTitle(option)}
                            onClick={() => onSizeChange(option.value)}>
                            {formatSizeValue(option.value)}
                        </SizePillButton>
                    ))}
                </div>
            </div>
            {scenarioPicker}
            <p className='text-muted-foreground/80 text-xs leading-5'>{note}</p>
        </div>
    );
});

export { OpenAIResolutionSizeControls } from './openai-size-controls';
