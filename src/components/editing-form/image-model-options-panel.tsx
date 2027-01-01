'use client';

import { CustomSizeRecommendation } from '@/components/custom-size-recommendation';
import type { EditingFormData } from '@/components/editing-form/editing-form.types';
import { PROVIDER_SIZE_DEFAULT_VALUE } from '@/components/editing-form/helpers';
import { MaskEditorSection, type MaskEditorSectionProps } from '@/components/editing-form/mask-editor-section';
import {
    ProviderModelSelector,
    type ProviderModelSelectorProps
} from '@/components/editing-form/provider-model-selector';
import {
    SeedreamOptionsSection,
    type SeedreamOptionsSectionProps
} from '@/components/editing-form/seedream-options-section';
import {
    OpenAIResolutionSizeControls,
    ProviderResolutionSizeControls,
    SizePillButton
} from '@/components/editing-form/size-controls';
import { LocalizedMessage } from '@/components/localized-message';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { GptImageModel } from '@/lib/cost-utils';
import type { ImageProviderId, StoredCustomImageModel } from '@/lib/model-registry';
import type { GeminiThinkingLevelOption, ImageComplexityOption, ImageQualityOption } from '@/lib/models';
import { SENSENOVA_SIZE_OPTIONS, type ProviderSizeOption } from '@/lib/provider-advanced-options';
import { getPresetTooltip } from '@/lib/size-utils';
import type { ImageComplexity } from '@/types/history';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import * as React from 'react';

const OUTPUT_FORMAT_LABELS: Record<EditingFormData['output_format'], string> = {
    png: 'PNG',
    jpeg: 'JPEG',
    webp: 'WebP'
};

export type ImageModelOptionsPanelProps = ProviderModelSelectorProps & {
    editModel: GptImageModel;
    customImageModels: readonly StoredCustomImageModel[];
    isImageEditMode: boolean;
    selectedProvider: ImageProviderId;
    maskEditorProps: MaskEditorSectionProps;
    showOpenAIResolutionSizeControls: boolean;
    showGeminiResolutionSizeControls: boolean;
    showLegacySizeControls: boolean;
    showCustomSizeInput: boolean;
    showQualityControls: boolean;
    qualityOptions: readonly ImageQualityOption[];
    showComplexityControls: boolean;
    complexityOptions: readonly ImageComplexityOption[];
    showBackgroundControls: boolean;
    showOutputFormatControls: boolean;
    uiOutputFormats: readonly EditingFormData['output_format'][];
    transparentDisallowsJpeg: boolean;
    showCompression: boolean;
    showModerationControls: boolean;
    geminiSizeOptions: readonly ProviderSizeOption[];
    geminiThinkingLevels: readonly GeminiThinkingLevelOption[];
    supportsGeminiGoogleSearch: boolean;
    geminiThinkingLevel: '' | GeminiThinkingLevelOption;
    onGeminiThinkingLevelChange: (value: string) => void;
    geminiGoogleSearch: boolean;
    setGeminiGoogleSearch: React.Dispatch<React.SetStateAction<boolean>>;
    editSize: EditingFormData['size'];
    onEditSizeChange: (value: string) => void;
    scenarioSelectedEditSize: string | null;
    setScenarioSelectedEditSize: React.Dispatch<React.SetStateAction<string | null>>;
    editCustomWidth: number;
    onEditCustomWidthChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    editCustomHeight: number;
    onEditCustomHeightChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onApplyEditCustomSize: (width: number, height: number) => void;
    customSizeValidation: { valid: boolean; reason?: string };
    editQuality: EditingFormData['quality'];
    onEditQualityChange: (value: string) => void;
    editComplexity: ImageComplexity;
    onEditComplexityChange: (value: string) => void;
    background: EditingFormData['background'];
    onBackgroundChange: (value: string) => void;
    outputFormat: EditingFormData['output_format'];
    onOutputFormatChange: (value: string) => void;
    compression: number[];
    onCompressionChange: (value: number[]) => void;
    moderation: EditingFormData['moderation'];
    onModerationChange: (value: string) => void;
    sensenovaSize: string;
    onSensenovaSizeChange: (value: string) => void;
    seedreamProps: SeedreamOptionsSectionProps;
    providerOptionsJson: string;
    setProviderOptionsJson: React.Dispatch<React.SetStateAction<string>>;
    providerOptionsValidation: { valid: true } | { valid: false; error: string };
    editN: number[];
    setEditN: React.Dispatch<React.SetStateAction<number[]>>;
};

export const ImageModelOptionsPanel = React.memo(function ImageModelOptionsPanel({
    editModel,
    customImageModels,
    isImageEditMode,
    selectedProvider,
    maskEditorProps,
    showOpenAIResolutionSizeControls,
    showGeminiResolutionSizeControls,
    showLegacySizeControls,
    showCustomSizeInput,
    showQualityControls,
    qualityOptions,
    showComplexityControls,
    complexityOptions,
    showBackgroundControls,
    showOutputFormatControls,
    uiOutputFormats,
    transparentDisallowsJpeg,
    showCompression,
    showModerationControls,
    geminiSizeOptions,
    geminiThinkingLevels,
    supportsGeminiGoogleSearch,
    geminiThinkingLevel,
    onGeminiThinkingLevelChange,
    geminiGoogleSearch,
    setGeminiGoogleSearch,
    editSize,
    onEditSizeChange,
    scenarioSelectedEditSize,
    setScenarioSelectedEditSize,
    editCustomWidth,
    onEditCustomWidthChange,
    editCustomHeight,
    onEditCustomHeightChange,
    onApplyEditCustomSize,
    customSizeValidation,
    editQuality,
    onEditQualityChange,
    editComplexity,
    onEditComplexityChange,
    background,
    onBackgroundChange,
    outputFormat,
    onOutputFormatChange,
    compression,
    onCompressionChange,
    moderation,
    onModerationChange,
    sensenovaSize,
    onSensenovaSizeChange,
    seedreamProps,
    providerOptionsJson,
    setProviderOptionsJson,
    providerOptionsValidation,
    editN,
    setEditN,
    ...selectorProps
}: ImageModelOptionsPanelProps) {
    const { modelDefinition, t } = selectorProps;
    const availableOutputFormats =
        background === 'transparent' && transparentDisallowsJpeg
            ? uiOutputFormats.filter((fmt) => fmt !== 'jpeg')
            : uiOutputFormats;

    return (
        <>
            <ProviderModelSelector {...selectorProps} />

            {isImageEditMode && modelDefinition.supportsMask && <MaskEditorSection {...maskEditorProps} />}

            {showOpenAIResolutionSizeControls && (
                <OpenAIResolutionSizeControls
                    size={editSize}
                    onSizeChange={onEditSizeChange}
                    editModel={editModel}
                    customImageModels={customImageModels}
                    scenarioSelectedSize={scenarioSelectedEditSize}
                    onScenarioSelectedSizeChange={setScenarioSelectedEditSize}
                    customWidth={editCustomWidth}
                    onCustomWidthChange={onEditCustomWidthChange}
                    customHeight={editCustomHeight}
                    onCustomHeightChange={onEditCustomHeightChange}
                    onCustomSizeApply={onApplyEditCustomSize}
                    customSizeValidation={customSizeValidation}
                />
            )}

            {showGeminiResolutionSizeControls && (
                <ProviderResolutionSizeControls
                    size={editSize}
                    onSizeChange={onEditSizeChange}
                    model={editModel}
                    customImageModels={customImageModels}
                    options={geminiSizeOptions}
                    autoValue='auto'
                    autoTitle={t('editingForm.geminiAutoSizeTitle')}
                    note={t('editingForm.geminiSizeNote')}
                />
            )}

            {showLegacySizeControls && (
                <div className='space-y-3'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='zoomViewer.info.dimensions' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton active={editSize === 'auto'} onClick={() => onEditSizeChange('auto')}>
                            <LocalizedMessage id='editingForm.option.auto' />
                        </SizePillButton>
                        <SizePillButton
                            active={editSize === 'portrait'}
                            title={getPresetTooltip('portrait', editModel, customImageModels) || undefined}
                            onClick={() => onEditSizeChange('portrait')}>
                            <LocalizedMessage id='editingForm.portrait' />
                        </SizePillButton>
                        <SizePillButton
                            active={editSize === 'landscape'}
                            title={getPresetTooltip('landscape', editModel, customImageModels) || undefined}
                            onClick={() => onEditSizeChange('landscape')}>
                            <LocalizedMessage id='editingForm.landscape' />
                        </SizePillButton>
                        <SizePillButton
                            active={editSize === 'square'}
                            title={getPresetTooltip('square', editModel, customImageModels) || undefined}
                            onClick={() => onEditSizeChange('square')}>
                            <LocalizedMessage id='editingForm.square' />
                        </SizePillButton>
                        {showCustomSizeInput && (
                            <SizePillButton active={editSize === 'custom'} onClick={() => onEditSizeChange('custom')}>
                                <LocalizedMessage id='scenarioSize.current.custom' />
                            </SizePillButton>
                        )}
                    </div>
                    {showCustomSizeInput && editSize === 'custom' && (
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
                                        value={editCustomWidth > 0 ? editCustomWidth : ''}
                                        onChange={onEditCustomWidthChange}
                                        className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                                    />
                                </div>
                                <span className='text-muted-foreground pt-5'>×</span>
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
                                        value={editCustomHeight > 0 ? editCustomHeight : ''}
                                        onChange={onEditCustomHeightChange}
                                        className='border-border bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/30 rounded-xl transition-[color,box-shadow,border-color] duration-200'
                                    />
                                </div>
                            </div>
                            <p className='text-muted-foreground text-xs'>
                                {editCustomWidth > 0 && editCustomHeight > 0
                                    ? t('editingForm.pixelRatioSummary', {
                                          pixels: (editCustomWidth * editCustomHeight).toLocaleString(),
                                          percent: (((editCustomWidth * editCustomHeight) / 8_294_400) * 100).toFixed(1),
                                          ratio: (
                                              Math.max(editCustomWidth, editCustomHeight) /
                                              Math.min(editCustomWidth, editCustomHeight)
                                          ).toFixed(2)
                                      })
                                    : t('editingForm.customSizeSummaryPlaceholder')}
                            </p>
                            <CustomSizeRecommendation
                                width={editCustomWidth}
                                height={editCustomHeight}
                                onApply={onApplyEditCustomSize}
                            />
                            {!customSizeValidation.valid && (
                                <p className='inline-flex items-start gap-1 text-xs text-red-700 dark:text-red-300'>
                                    <AlertTriangle className='mt-0.5 h-3 w-3 shrink-0' aria-hidden='true' />
                                    <span>{customSizeValidation.reason}</span>
                                </p>
                            )}
                            <p className='text-muted-foreground/80 text-xs'>
                                <LocalizedMessage id='editingForm.limitsMultiplesOf16MaxSide3840pxAspect' />
                            </p>
                        </div>
                    )}
                </div>
            )}

            {showQualityControls && (
                <div className='space-y-3'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='editingForm.quality' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        {qualityOptions.map((q) => (
                            <SizePillButton key={q} active={editQuality === q} onClick={() => onEditQualityChange(q)}>
                                <LocalizedMessage id={`quality.${q}`} />
                            </SizePillButton>
                        ))}
                    </div>
                </div>
            )}

            {showComplexityControls && (
                <div className='space-y-3'>
                    <div className='flex items-center gap-2'>
                        <Label className='text-foreground'>
                            <LocalizedMessage id='complexity.label' />
                        </Label>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <HelpCircle className='text-muted-foreground hover:text-foreground/70 h-4 w-4 cursor-help' />
                            </TooltipTrigger>
                            <TooltipContent className='max-w-[260px]'>
                                <LocalizedMessage id='complexity.hint' />
                            </TooltipContent>
                        </Tooltip>
                    </div>
                    <div className='flex flex-wrap gap-2'>
                        {complexityOptions.map((c) => (
                            <SizePillButton
                                key={c}
                                active={editComplexity === c}
                                onClick={() => onEditComplexityChange(c)}>
                                <LocalizedMessage id={`complexity.${c}`} />
                            </SizePillButton>
                        ))}
                    </div>
                </div>
            )}

            {selectedProvider === 'google' && geminiThinkingLevels.length > 0 && (
                <div className='space-y-3'>
                    <div className='flex items-center gap-2'>
                        <Label className='text-foreground'>
                            <LocalizedMessage id='gemini.thinkingLevel.label' />
                        </Label>
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <HelpCircle className='text-muted-foreground hover:text-foreground/70 h-4 w-4 cursor-help' />
                            </TooltipTrigger>
                            <TooltipContent className='max-w-[260px]'>
                                <LocalizedMessage id='gemini.thinkingLevel.hint' />
                            </TooltipContent>
                        </Tooltip>
                    </div>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton
                            active={geminiThinkingLevel === ''}
                            onClick={() => onGeminiThinkingLevelChange('')}>
                            <LocalizedMessage id='editingForm.option.auto' />
                        </SizePillButton>
                        {geminiThinkingLevels.map((level) => (
                            <SizePillButton
                                key={level}
                                active={geminiThinkingLevel === level}
                                onClick={() => onGeminiThinkingLevelChange(level)}>
                                <LocalizedMessage id={`gemini.thinkingLevel.${level}`} />
                            </SizePillButton>
                        ))}
                    </div>
                </div>
            )}

            {selectedProvider === 'google' && supportsGeminiGoogleSearch && (
                <div className='border-border bg-muted/20 flex items-start gap-2.5 rounded-xl border p-3'>
                    <Checkbox
                        id='gemini-google-search'
                        checked={geminiGoogleSearch}
                        onCheckedChange={(checked) => setGeminiGoogleSearch(checked === true)}
                        className='mt-0.5'
                    />
                    <div className='space-y-0.5'>
                        <Label htmlFor='gemini-google-search' className='text-foreground cursor-pointer text-sm'>
                            <LocalizedMessage id='gemini.googleSearch.label' />
                        </Label>
                        <p className='text-muted-foreground text-xs leading-5'>
                            <LocalizedMessage id='gemini.googleSearch.hint' />
                        </p>
                    </div>
                </div>
            )}

            {showBackgroundControls && (
                <div className='space-y-3'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='common.background' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        {(['auto', 'opaque', 'transparent'] as const).map((bg) => (
                            <SizePillButton key={bg} active={background === bg} onClick={() => onBackgroundChange(bg)}>
                                <LocalizedMessage id={`editingForm.background.${bg}`} />
                            </SizePillButton>
                        ))}
                    </div>
                </div>
            )}

            {showOutputFormatControls && (
                <div className='space-y-3'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='workbench.visionText.options.outputFormat' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        {availableOutputFormats.map((fmt) => (
                            <SizePillButton
                                key={fmt}
                                active={outputFormat === fmt}
                                onClick={() => onOutputFormatChange(fmt)}>
                                {OUTPUT_FORMAT_LABELS[fmt]}
                            </SizePillButton>
                        ))}
                    </div>
                </div>
            )}

            {showCompression && (
                <div className='space-y-2 pt-2 transition-opacity duration-300'>
                    <Label htmlFor='unified-compression-slider' className='text-foreground'>
                        <LocalizedMessage id='editingForm.compression' /> {compression[0]}%
                    </Label>
                    <Slider
                        id='unified-compression-slider'
                        min={0}
                        max={100}
                        step={1}
                        value={compression}
                        onValueChange={onCompressionChange}
                        className='mt-3'
                    />
                </div>
            )}

            {showModerationControls && (
                <div className='space-y-3'>
                    <Label className='text-foreground block'>
                        <LocalizedMessage id='editingForm.moderation' />
                    </Label>
                    <div className='flex flex-wrap gap-2'>
                        <SizePillButton active={moderation === 'auto'} onClick={() => onModerationChange('auto')}>
                            <LocalizedMessage id='editingForm.option.auto' />
                        </SizePillButton>
                        <SizePillButton active={moderation === 'low'} onClick={() => onModerationChange('low')}>
                            <LocalizedMessage id='quality.low' />
                        </SizePillButton>
                    </div>
                </div>
            )}

            {selectedProvider === 'sensenova' && (
                <ProviderResolutionSizeControls
                    size={sensenovaSize}
                    onSizeChange={onSensenovaSizeChange}
                    model={editModel}
                    customImageModels={customImageModels}
                    options={SENSENOVA_SIZE_OPTIONS}
                    autoValue={PROVIDER_SIZE_DEFAULT_VALUE}
                    autoTitle={t('editingForm.modelDefaultWithValue', {
                        value: modelDefinition.defaultSize || '2752x1536'
                    })}
                    note={t('editingForm.sensenovaSizeNote')}
                />
            )}

            {selectedProvider === 'seedream' && <SeedreamOptionsSection {...seedreamProps} />}

            <div className='border-border bg-muted/30 space-y-2 rounded-xl border p-3'>
                <Label htmlFor='provider-options-json' className='text-foreground block'>
                    <LocalizedMessage id='editingForm.customParametersJson' />
                </Label>
                <textarea
                    id='provider-options-json'
                    value={providerOptionsJson}
                    onChange={(event) => setProviderOptionsJson(event.target.value)}
                    spellCheck={false}
                    placeholder={t('editingForm.exampleVendorExperimentalFlagTrueNewParameterFrom')}
                    className='border-border bg-background text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:ring-ring/30 min-h-28 w-full rounded-xl border px-3 py-2 font-mono text-sm transition-[color,box-shadow,border-color] duration-200 focus:ring-2 focus:outline-none'
                />
                <p className='text-muted-foreground text-xs leading-5'>
                    <LocalizedMessage id='editingForm.useOnlyForNewRareOrNotYet' />
                </p>
                {providerOptionsValidation.valid === false && (
                    <p className='inline-flex items-start gap-1 text-xs text-red-700 dark:text-red-300'>
                        <AlertTriangle className='mt-0.5 h-3 w-3 shrink-0' aria-hidden='true' />
                        <span>{providerOptionsValidation.error}</span>
                    </p>
                )}
            </div>

            <div className='space-y-4 py-2'>
                <Label htmlFor='edit-n-slider' className='text-foreground'>
                    <LocalizedMessage id='editingForm.imageCount' /> {editN[0]}
                </Label>
                <Slider
                    id='edit-n-slider'
                    min={1}
                    max={10}
                    step={1}
                    value={editN}
                    onValueChange={setEditN}
                    className='my-3'
                />
            </div>
        </>
    );
});
