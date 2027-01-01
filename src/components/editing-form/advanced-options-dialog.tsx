'use client';

import type { EditingFormProps } from '@/components/editing-form/editing-form.types';
import type { TranslateFn } from '@/components/editing-form/helpers';
import { ImageModelOptionsPanel } from '@/components/editing-form/image-model-options-panel';
import type { useModelAndProviderState } from '@/components/editing-form/use-model-and-provider-state';
import type { useSourceImagesAndMask } from '@/components/editing-form/use-source-images-and-mask';
import { VideoOptionsPanel } from '@/components/editing-form/video-options-panel';
import { VisionTextOptionsPanel } from '@/components/editing-form/vision-text-options-panel';
import { LocalizedMessage } from '@/components/localized-message';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { StoredCustomImageModel } from '@/lib/model-registry';
import * as React from 'react';

export type AdvancedOptionsDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    formProps: EditingFormProps;
    customImageModels: readonly StoredCustomImageModel[];
    modelState: ReturnType<typeof useModelAndProviderState>;
    mediaState: ReturnType<typeof useSourceImagesAndMask>;
    t: TranslateFn;
};

export const AdvancedOptionsDialog = React.memo(function AdvancedOptionsDialog({
    open,
    onOpenChange,
    formProps,
    customImageModels,
    modelState,
    mediaState,
    t
}: AdvancedOptionsDialogProps) {
    const {
        appConfig,
        editModel,
        setTaskMode,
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
        imageFiles,
        editN,
        setEditN,
        editSize,
        scenarioSelectedEditSize,
        setScenarioSelectedEditSize,
        editCustomWidth,
        editCustomHeight,
        outputFormat,
        compression,
        background,
        moderation,
        editBrushSize,
        setEditBrushSize,
        editShowMaskEditor,
        setEditShowMaskEditor,
        editGeneratedMaskFile,
        editIsMaskSaved,
        editOriginalImageSize,
        editDrawnPoints,
        editMaskPreviewUrl,
        enableStreaming,
        partialImages,
        onOpenVisionTextSettings
    } = formProps;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='border-border bg-background text-foreground top-0 left-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden overscroll-contain rounded-none p-0 shadow-xl sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[min(760px,calc(100vw-2rem))] sm:max-w-[760px] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl'>
                <DialogHeader className='border-border bg-card/70 border-b px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] pr-12 sm:px-6 sm:pt-4'>
                    <DialogTitle className='text-foreground text-left text-xl font-semibold'>
                        <LocalizedMessage id='editingForm.advancedOptions' />
                    </DialogTitle>
                    <DialogDescription className='sr-only'>
                        <LocalizedMessage id='editingForm.configureProviderModelAndImageGenerationParameters' />
                    </DialogDescription>
                </DialogHeader>
                <div
                    id='advanced-image-options'
                    className='min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6'>
                    {modelState.isVisionTextMode ? (
                        <VisionTextOptionsPanel
                            hasVisionTextModelBinding={modelState.hasVisionTextModelBinding}
                            selectedVisionTextEndpointName={modelState.selectedVisionTextEndpointName}
                            selectedVisionTextFamilyLabel={modelState.selectedVisionTextFamilyLabel}
                            selectedVisionTextModelLabel={modelState.selectedVisionTextModelLabel}
                            selectedVisionTextModelId={modelState.selectedVisionTextCatalogSelection.modelId}
                            visionTextTaskType={visionTextTaskType}
                            setVisionTextTaskType={setVisionTextTaskType}
                            visionTextDetail={visionTextDetail}
                            setVisionTextDetail={setVisionTextDetail}
                            visionTextResponseFormat={visionTextResponseFormat}
                            setVisionTextResponseFormat={setVisionTextResponseFormat}
                            visionTextStreamingEnabled={visionTextStreamingEnabled}
                            setVisionTextStreamingEnabled={setVisionTextStreamingEnabled}
                            visionTextStructuredOutputEnabled={visionTextStructuredOutputEnabled}
                            setVisionTextStructuredOutputEnabled={setVisionTextStructuredOutputEnabled}
                            visionTextMaxOutputTokens={visionTextMaxOutputTokens}
                            setVisionTextMaxOutputTokens={setVisionTextMaxOutputTokens}
                            visionTextSystemPrompt={visionTextSystemPrompt}
                            setVisionTextSystemPrompt={setVisionTextSystemPrompt}
                            onOpenVisionTextSettings={onOpenVisionTextSettings}
                            t={t}
                        />
                    ) : modelState.isAnyVideoMode ? (
                        <VideoOptionsPanel
                            appConfig={appConfig}
                            effectiveTaskMode={modelState.effectiveTaskMode}
                            setTaskMode={setTaskMode}
                            hasSourceImages={modelState.hasSourceImages}
                            sourceImageCount={imageFiles.length}
                            videoModelSelectItems={modelState.videoModelSelectItems}
                            selectedVideoCatalogEntry={modelState.selectedVideoCatalogEntry}
                            selectedVideoEndpoint={modelState.selectedVideoEndpoint}
                            onSelectVideoModel={modelState.handleSetVideoModel}
                            t={t}
                        />
                    ) : (
                        <ImageModelOptionsPanel
                            appConfig={appConfig}
                            editModel={editModel}
                            modelDefinition={modelState.modelDefinition}
                            modelTier={modelState.modelTier}
                            modelUiNoteKey={modelState.modelUiNoteKey}
                            customImageModels={customImageModels}
                            isImageEditMode={modelState.isImageEditMode}
                            imageEndpoints={modelState.imageEndpoints}
                            selectedImageEndpoint={modelState.selectedImageEndpoint}
                            selectedProvider={modelState.selectedProvider}
                            getProviderModelSelectItemsForEndpoint={modelState.getProviderModelSelectItemsForEndpoint}
                            providerModelSelectItems={modelState.providerModelSelectItems}
                            selectedEditCatalogEntryId={modelState.selectedEditCatalogEntryId}
                            onSelectProviderInstance={modelState.handleSetProviderInstance}
                            onSelectEditModel={modelState.handleSetEditModel}
                            modeUnsupportedMessage={modelState.modeUnsupportedMessage}
                            maskUnsupportedMessage={modelState.maskUnsupportedMessage}
                            enableStreaming={enableStreaming}
                            onEnableStreamingChange={modelState.handleSetEnableStreaming}
                            streamingDisabled={modelState.streamingDisabled}
                            streamingHint={modelState.streamingHint}
                            partialImages={partialImages}
                            onPartialImagesChange={modelState.handleSetPartialImages}
                            maskEditorProps={{
                                editShowMaskEditor,
                                setEditShowMaskEditor,
                                editGeneratedMaskFile,
                                editIsMaskSaved,
                                editOriginalImageSize,
                                firstImagePreviewUrl: mediaState.firstImagePreviewUrl,
                                editBrushSize,
                                setEditBrushSize,
                                editDrawnPoints,
                                editMaskPreviewUrl,
                                canvasRef: mediaState.canvasRef,
                                maskInputRef: mediaState.maskInputRef,
                                onStartDrawing: mediaState.startDrawing,
                                onDrawLine: mediaState.drawLine,
                                onStopDrawing: mediaState.stopDrawing,
                                onMaskFileChange: mediaState.handleMaskFileChange,
                                onClearMask: mediaState.handleClearMask,
                                onGenerateAndSaveMask: mediaState.generateAndSaveMask,
                                t
                            }}
                            showOpenAIResolutionSizeControls={modelState.showOpenAIResolutionSizeControls}
                            showGeminiResolutionSizeControls={modelState.showGeminiResolutionSizeControls}
                            showLegacySizeControls={modelState.showLegacySizeControls}
                            showCustomSizeInput={modelState.showCustomSizeInput}
                            showQualityControls={modelState.showQualityControls}
                            qualityOptions={modelState.qualityOptions}
                            showComplexityControls={modelState.showComplexityControls}
                            complexityOptions={modelState.complexityOptions}
                            showBackgroundControls={modelState.showBackgroundControls}
                            showOutputFormatControls={modelState.showOutputFormatControls}
                            uiOutputFormats={modelState.uiOutputFormats}
                            transparentDisallowsJpeg={modelState.transparentDisallowsJpeg}
                            showCompression={modelState.showCompression}
                            showModerationControls={modelState.showModerationControls}
                            geminiSizeOptions={modelState.geminiSizeOptions}
                            geminiThinkingLevels={modelState.geminiThinkingLevels}
                            supportsGeminiGoogleSearch={modelState.supportsGeminiGoogleSearch}
                            geminiThinkingLevel={modelState.geminiThinkingLevel}
                            onGeminiThinkingLevelChange={modelState.handleSetGeminiThinkingLevel}
                            geminiGoogleSearch={modelState.geminiGoogleSearch}
                            setGeminiGoogleSearch={modelState.setGeminiGoogleSearch}
                            editSize={editSize}
                            onEditSizeChange={modelState.handleSetEditSize}
                            scenarioSelectedEditSize={scenarioSelectedEditSize}
                            setScenarioSelectedEditSize={setScenarioSelectedEditSize}
                            editCustomWidth={editCustomWidth}
                            onEditCustomWidthChange={modelState.handleSetEditCustomWidth}
                            editCustomHeight={editCustomHeight}
                            onEditCustomHeightChange={modelState.handleSetEditCustomHeight}
                            onApplyEditCustomSize={modelState.handleApplyEditCustomSize}
                            customSizeValidation={modelState.customSizeValidation}
                            editQuality={modelState.effectiveQuality}
                            onEditQualityChange={modelState.handleSetEditQuality}
                            editComplexity={modelState.editComplexity}
                            onEditComplexityChange={modelState.handleSetEditComplexity}
                            background={background}
                            onBackgroundChange={modelState.handleSetBackground}
                            outputFormat={outputFormat}
                            onOutputFormatChange={modelState.handleSetOutputFormat}
                            compression={compression}
                            onCompressionChange={modelState.handleSetCompression}
                            moderation={moderation}
                            onModerationChange={modelState.handleSetModeration}
                            sensenovaSize={modelState.sensenovaSize}
                            onSensenovaSizeChange={modelState.handleSetSensenovaSize}
                            seedreamProps={{
                                editModel,
                                defaultSize: modelState.modelDefinition.defaultSize,
                                customImageModels,
                                sizeOptions: modelState.seedreamSizeOptions,
                                capabilities: modelState.seedreamCapabilities,
                                seedreamSize: modelState.seedreamSize,
                                onSeedreamSizeChange: modelState.handleSetSeedreamSize,
                                seedreamResponseFormat: modelState.seedreamResponseFormat,
                                onSeedreamResponseFormatChange: modelState.handleSetSeedreamResponseFormat,
                                seedreamWatermark: modelState.seedreamWatermark,
                                setSeedreamWatermark: modelState.setSeedreamWatermark,
                                seedreamSequentialGeneration: modelState.seedreamSequentialGeneration,
                                onSeedreamSequentialGenerationChange: modelState.handleSetSeedreamSequentialGeneration,
                                seedreamMaxImages: modelState.seedreamMaxImages,
                                setSeedreamMaxImages: modelState.setSeedreamMaxImages,
                                seedreamOutputFormat: modelState.seedreamOutputFormat,
                                onSeedreamOutputFormatChange: modelState.handleSetSeedreamOutputFormat,
                                seedreamBackground: modelState.seedreamBackground,
                                onSeedreamBackgroundChange: modelState.handleSetSeedreamBackground,
                                seedreamOptimizePromptMode: modelState.seedreamOptimizePromptMode,
                                onSeedreamOptimizePromptModeChange: modelState.handleSetSeedreamOptimizePromptMode,
                                seedreamWebSearch: modelState.seedreamWebSearch,
                                setSeedreamWebSearch: modelState.setSeedreamWebSearch,
                                t
                            }}
                            providerOptionsJson={modelState.providerOptionsJson}
                            setProviderOptionsJson={modelState.setProviderOptionsJson}
                            providerOptionsValidation={modelState.providerOptionsValidation}
                            editN={editN}
                            setEditN={setEditN}
                            t={t}
                        />
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
});
