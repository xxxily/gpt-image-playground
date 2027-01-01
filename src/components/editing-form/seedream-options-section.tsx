'use client';

import { PROVIDER_SIZE_DEFAULT_VALUE, type TranslateFn } from '@/components/editing-form/helpers';
import {
    ProviderResolutionSizeControls,
    SizePillButton,
    providerOptionTitle
} from '@/components/editing-form/size-controls';
import { LocalizedMessage } from '@/components/localized-message';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import type { GptImageModel } from '@/lib/cost-utils';
import type { StoredCustomImageModel } from '@/lib/model-registry';
import {
    SEEDREAM_RESPONSE_FORMAT_OPTIONS,
    type ProviderSizeOption,
    type SeedreamBackground,
    type SeedreamCapabilityFlags,
    type SeedreamOptimizePromptMode,
    type SeedreamOutputFormat,
    type SeedreamResponseFormat,
    type SeedreamSequentialImageGeneration
} from '@/lib/provider-advanced-options';
import { Info } from 'lucide-react';
import * as React from 'react';

export type SeedreamOptionsSectionProps = {
    editModel: GptImageModel;
    defaultSize?: string;
    customImageModels: readonly StoredCustomImageModel[];
    sizeOptions: readonly ProviderSizeOption[];
    capabilities: SeedreamCapabilityFlags;
    seedreamSize: string;
    onSeedreamSizeChange: (value: string) => void;
    seedreamResponseFormat: SeedreamResponseFormat;
    onSeedreamResponseFormatChange: (value: string) => void;
    seedreamWatermark: boolean;
    setSeedreamWatermark: React.Dispatch<React.SetStateAction<boolean>>;
    seedreamSequentialGeneration: SeedreamSequentialImageGeneration;
    onSeedreamSequentialGenerationChange: (value: string) => void;
    seedreamMaxImages: number;
    setSeedreamMaxImages: React.Dispatch<React.SetStateAction<number>>;
    seedreamOutputFormat: SeedreamOutputFormat;
    onSeedreamOutputFormatChange: (value: string) => void;
    seedreamBackground: SeedreamBackground;
    onSeedreamBackgroundChange: (value: string) => void;
    seedreamOptimizePromptMode: SeedreamOptimizePromptMode;
    onSeedreamOptimizePromptModeChange: (value: string) => void;
    seedreamWebSearch: boolean;
    setSeedreamWebSearch: React.Dispatch<React.SetStateAction<boolean>>;
    t: TranslateFn;
};

export const SeedreamOptionsSection = React.memo(function SeedreamOptionsSection({
    editModel,
    defaultSize,
    customImageModels,
    sizeOptions,
    capabilities,
    seedreamSize,
    onSeedreamSizeChange,
    seedreamResponseFormat,
    onSeedreamResponseFormatChange,
    seedreamWatermark,
    setSeedreamWatermark,
    seedreamSequentialGeneration,
    onSeedreamSequentialGenerationChange,
    seedreamMaxImages,
    setSeedreamMaxImages,
    seedreamOutputFormat,
    onSeedreamOutputFormatChange,
    seedreamBackground,
    onSeedreamBackgroundChange,
    seedreamOptimizePromptMode,
    onSeedreamOptimizePromptModeChange,
    seedreamWebSearch,
    setSeedreamWebSearch,
    t
}: SeedreamOptionsSectionProps) {
    const isTransparent = capabilities.supportsBackground && seedreamBackground === 'transparent';

    return (
        <div className='space-y-4'>
            <ProviderResolutionSizeControls
                size={seedreamSize}
                onSizeChange={onSeedreamSizeChange}
                model={editModel}
                customImageModels={customImageModels}
                options={sizeOptions}
                autoValue={PROVIDER_SIZE_DEFAULT_VALUE}
                autoTitle={t('editingForm.modelDefaultWithValue', { value: defaultSize || '2K' })}
                note={t('editingForm.seedreamSizeNote')}
            />
            {capabilities.supportsBackground && (
                <div className='space-y-2'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='common.background' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        {(['auto', 'opaque', 'transparent'] as const).map((bg) => (
                            <SizePillButton
                                key={bg}
                                active={seedreamBackground === bg}
                                onClick={() => onSeedreamBackgroundChange(bg)}>
                                <LocalizedMessage id={`editingForm.background.${bg}`} />
                            </SizePillButton>
                        ))}
                    </div>
                    {isTransparent && (
                        <p className='bg-muted/50 border-border text-muted-foreground flex items-start gap-1.5 rounded-xl border px-3 py-2 text-xs leading-5'>
                            <Info className='mt-0.5 h-3.5 w-3.5 shrink-0' aria-hidden='true' />
                            <span>
                                <LocalizedMessage id='seedream.transparentPngNotice' />
                            </span>
                        </p>
                    )}
                </div>
            )}
            <div className='space-y-2'>
                <Label className='text-foreground block'>
                    <LocalizedMessage id='editingForm.responseFormat' />
                </Label>
                <div className='flex flex-wrap gap-2'>
                    {SEEDREAM_RESPONSE_FORMAT_OPTIONS.map((option) => (
                        <SizePillButton
                            key={option.value}
                            active={seedreamResponseFormat === option.value}
                            title={providerOptionTitle(option)}
                            onClick={() => onSeedreamResponseFormatChange(option.value)}>
                            {option.value === 'b64_json' ? 'Base64' : 'URL'}
                        </SizePillButton>
                    ))}
                </div>
            </div>
            <div className='space-y-2'>
                <Label className='text-foreground block'>
                    <LocalizedMessage id='video.params.watermark.label' />
                </Label>
                <div className='flex flex-wrap gap-2'>
                    <SizePillButton active={!seedreamWatermark} onClick={() => setSeedreamWatermark(false)}>
                        <LocalizedMessage id='tasks.dismiss' />
                    </SizePillButton>
                    <SizePillButton active={seedreamWatermark} onClick={() => setSeedreamWatermark(true)}>
                        <LocalizedMessage id='common.on' />
                    </SizePillButton>
                </div>
            </div>
            {capabilities.supportsSequentialGeneration && (
                <div className='space-y-2'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='editingForm.sequentialGeneration' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton
                            active={seedreamSequentialGeneration === 'disabled'}
                            onClick={() => onSeedreamSequentialGenerationChange('disabled')}>
                            <LocalizedMessage id='tasks.dismiss' />
                        </SizePillButton>
                        <SizePillButton
                            active={seedreamSequentialGeneration === 'auto'}
                            onClick={() => onSeedreamSequentialGenerationChange('auto')}>
                            <LocalizedMessage id='editingForm.autoImageSet' />
                        </SizePillButton>
                    </div>
                    {seedreamSequentialGeneration === 'auto' && (
                        <div className='space-y-1 pt-1'>
                            <Label className='text-muted-foreground text-xs'>
                                <LocalizedMessage id='editingForm.maxImages' /> {seedreamMaxImages}
                            </Label>
                            <Slider
                                value={[seedreamMaxImages]}
                                onValueChange={(v) => setSeedreamMaxImages(v[0])}
                                min={1}
                                max={15}
                                step={1}
                                className='mt-2'
                            />
                        </div>
                    )}
                </div>
            )}
            {capabilities.supportsOutputFormat && (
                <div className='space-y-2'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='workbench.visionText.options.outputFormat' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton
                            active={seedreamOutputFormat === 'png'}
                            onClick={() => onSeedreamOutputFormatChange('png')}>
                            PNG
                        </SizePillButton>
                        {!isTransparent && (
                            <SizePillButton
                                active={seedreamOutputFormat === 'jpeg'}
                                onClick={() => onSeedreamOutputFormatChange('jpeg')}>
                                JPEG
                            </SizePillButton>
                        )}
                    </div>
                </div>
            )}
            {capabilities.supportsOptimizePrompt && (
                <div className='space-y-2'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='editingForm.promptOptimization' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton
                            active={seedreamOptimizePromptMode === 'standard'}
                            onClick={() => onSeedreamOptimizePromptModeChange('standard')}>
                            <LocalizedMessage id='settings.batch.parameterPolish.standard' />
                        </SizePillButton>
                        <SizePillButton
                            active={seedreamOptimizePromptMode === 'fast'}
                            onClick={() => onSeedreamOptimizePromptModeChange('fast')}>
                            <LocalizedMessage id='editingForm.fast' />
                        </SizePillButton>
                    </div>
                </div>
            )}
            {capabilities.supportsWebSearch && (
                <div className='space-y-2'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='editingForm.webSearch' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton active={!seedreamWebSearch} onClick={() => setSeedreamWebSearch(false)}>
                            <LocalizedMessage id='tasks.dismiss' />
                        </SizePillButton>
                        <SizePillButton active={seedreamWebSearch} onClick={() => setSeedreamWebSearch(true)}>
                            <LocalizedMessage id='common.on' />
                        </SizePillButton>
                    </div>
                </div>
            )}
        </div>
    );
});
