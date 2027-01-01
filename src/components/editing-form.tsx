'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { AdvancedOptionsDialog } from '@/components/editing-form/advanced-options-dialog';
import type {
    EditingFormData,
    EditingFormHandle,
    EditingFormProps
} from '@/components/editing-form/editing-form.types';
import { SUBMIT_COOLDOWN_MS } from '@/components/editing-form/helpers';
import { PromptEditorSection } from '@/components/editing-form/prompt-editor-section';
import { SourceImagesSection } from '@/components/editing-form/source-images-section';
import { useModelAndProviderState } from '@/components/editing-form/use-model-and-provider-state';
import { usePromptOverlays } from '@/components/editing-form/use-prompt-overlays';
import { useSourceImagesAndMask } from '@/components/editing-form/use-source-images-and-mask';
import { useNotice } from '@/components/notice-provider';
import { PromoSlot } from '@/components/promo-slot';
import { Button } from '@/components/ui/button';
import { CardContent, CardFooter, CardTitle } from '@/components/ui/card';
import { WorkbenchCard } from '@/components/ui/workbench-card';
import { ZoomViewer } from '@/components/zoom-viewer';
import { CONFIGURATION_REQUIRED_ACTION_KEY, CONFIGURATION_REQUIRED_MESSAGE_KEY } from '@/lib/configuration-guidance';
import { applyShowcasePrompt as applyShowcasePromptText, type ShowcasePromptApplyMode } from '@/lib/showcase-recipe';
import * as React from 'react';

export type {
    EditingFormData,
    EditingFormHandle,
    EditingFormPromptOptions,
    WorkbenchTaskMode
} from '@/components/editing-form/editing-form.types';

function EditingFormBase(props: EditingFormProps, ref: React.ForwardedRef<EditingFormHandle>) {
    const {
        onSubmit,
        workspaceStatusSlot,
        editModel,
        taskMode,
        visionTextTaskType,
        visionTextDetail,
        visionTextResponseFormat,
        visionTextStreamingEnabled,
        visionTextStructuredOutputEnabled,
        visionTextMaxOutputTokens,
        visionTextSystemPrompt,
        imageFiles,
        sourceImagePreviewUrls,
        setImageFiles,
        setSourceImagePreviewUrls,
        maxImages,
        editSize,
        editCustomWidth,
        editCustomHeight,
        outputFormat,
        compression,
        background,
        moderation,
        editBrushSize,
        setEditShowMaskEditor,
        editGeneratedMaskFile,
        setEditGeneratedMaskFile,
        editIsMaskSaved,
        setEditIsMaskSaved,
        editOriginalImageSize,
        setEditOriginalImageSize,
        editDrawnPoints,
        setEditDrawnPoints,
        setEditMaskPreviewUrl,
        promptHistoryLimit,
        customImageModels = [],
        appConfig,
        clientDirectLinkPriority,
        shareApiKey,
        shareApiBaseUrl,
        shareProviderInstanceId,
        shareProviderLabel,
        promoProfileId,
        batchDisabledByShare = false,
        onOpenBatchPlanner,
        onOpenVisionTextSettings,
        onOpenPromptPolishSettings,
        onPromptSettled
    } = props;

    const { language, t } = useAppLanguage();
    const { addNotice } = useNotice();
    const [advancedOptionsOpen, setAdvancedOptionsOpen] = React.useState(false);
    const [isSubmitCoolingDown, setIsSubmitCoolingDown] = React.useState(false);
    const submitCooldownRef = React.useRef(false);
    const submitCooldownTimerRef = React.useRef<number | null>(null);

    const closeAdvancedOptions = React.useCallback(() => setAdvancedOptionsOpen(false), []);

    const modelState = useModelAndProviderState({ ...props, customImageModels, t });
    const promptState = usePromptOverlays({
        appConfig,
        clientDirectLinkPriority,
        promptHistoryLimit,
        onPromptSettled,
        onCloseAdvancedOptions: closeAdvancedOptions,
        t
    });
    const mediaState = useSourceImagesAndMask({
        imageFiles,
        sourceImagePreviewUrls,
        setImageFiles,
        setSourceImagePreviewUrls,
        referenceImageConstraints: modelState.referenceImageConstraints,
        editBrushSize,
        setEditShowMaskEditor,
        setEditGeneratedMaskFile,
        setEditIsMaskSaved,
        editOriginalImageSize,
        setEditOriginalImageSize,
        editDrawnPoints,
        setEditDrawnPoints,
        setEditMaskPreviewUrl,
        addNotice,
        t
    });

    const { buildBatchFormSnapshot } = modelState;
    const { getCurrentPrompt, setEditPrompt, closePromptOverlays, focusPromptAt, setPromptPolishError } = promptState;
    const { clearSourceImageSelection } = mediaState;

    const startSubmitCooldown = React.useCallback(() => {
        submitCooldownRef.current = true;
        setIsSubmitCoolingDown(true);
        if (submitCooldownTimerRef.current !== null) {
            window.clearTimeout(submitCooldownTimerRef.current);
        }
        submitCooldownTimerRef.current = window.setTimeout(() => {
            submitCooldownRef.current = false;
            setIsSubmitCoolingDown(false);
            submitCooldownTimerRef.current = null;
        }, SUBMIT_COOLDOWN_MS);
    }, []);

    const stopSubmitCooldown = React.useCallback(() => {
        submitCooldownRef.current = false;
        setIsSubmitCoolingDown(false);
        if (submitCooldownTimerRef.current !== null) {
            window.clearTimeout(submitCooldownTimerRef.current);
            submitCooldownTimerRef.current = null;
        }
    }, []);

    React.useEffect(() => {
        return () => {
            if (submitCooldownTimerRef.current !== null) {
                window.clearTimeout(submitCooldownTimerRef.current);
            }
        };
    }, []);

    React.useImperativeHandle(
        ref,
        () => ({
            appendPrompt: (prompt, options = {}) => {
                const currentPrompt = getCurrentPrompt().trim();
                const nextPrompt = currentPrompt ? `${currentPrompt}\n\n${prompt}` : prompt;
                setEditPrompt(nextPrompt);
                closePromptOverlays();
                if (options.focus !== false) {
                    focusPromptAt(options.cursorPosition ?? nextPrompt.length);
                }
            },
            getBatchFormSnapshot: buildBatchFormSnapshot,
            getPrompt: () => getCurrentPrompt(),
            applyShowcasePrompt: (prompt: string, mode: ShowcasePromptApplyMode, options = {}) => {
                const nextPrompt = applyShowcasePromptText(getCurrentPrompt(), prompt, mode);
                setEditPrompt(nextPrompt);
                closePromptOverlays();
                if (options.focus !== false) {
                    focusPromptAt(options.cursorPosition ?? nextPrompt.length);
                }
            },
            setPrompt: (prompt, options = {}) => {
                setEditPrompt(prompt);
                closePromptOverlays();
                if (options.focus !== false) {
                    focusPromptAt(options.cursorPosition ?? prompt.length);
                }
            }
        }),
        [buildBatchFormSnapshot, closePromptOverlays, focusPromptAt, getCurrentPrompt, setEditPrompt]
    );

    const canClearPromptAndSourceImages =
        promptState.trimmedEditPrompt.length > 0 || imageFiles.length > 0 || sourceImagePreviewUrls.length > 0;

    const handleClearPrompt = React.useCallback(() => {
        if (!canClearPromptAndSourceImages) return;
        setEditPrompt('');
        clearSourceImageSelection();
        closePromptOverlays();
        setPromptPolishError(null);
        focusPromptAt(0);
    }, [
        canClearPromptAndSourceImages,
        clearSourceImageSelection,
        closePromptOverlays,
        focusPromptAt,
        setEditPrompt,
        setPromptPolishError
    ]);

    const handleOpenAdvancedOptions = React.useCallback(() => {
        closePromptOverlays();
        setAdvancedOptionsOpen(true);
    }, [closePromptOverlays]);

    const handleOpenBatchPlannerClick = React.useCallback(() => {
        onOpenBatchPlanner(buildBatchFormSnapshot(), getCurrentPrompt());
    }, [buildBatchFormSnapshot, getCurrentPrompt, onOpenBatchPlanner]);

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (submitCooldownRef.current) return;
        const trimmedPrompt = promptState.trimmedEditPrompt;
        if (!trimmedPrompt && !modelState.isVisionTextMode) return;
        if (modelState.isVisionTextMode && !modelState.hasSourceImages) return;
        if (modelState.isVisionTextMode && !modelState.hasVisionTextModelBinding) {
            addNotice(t(CONFIGURATION_REQUIRED_MESSAGE_KEY), {
                tone: 'warning',
                durationMs: 8000,
                action: onOpenVisionTextSettings
                    ? { label: t(CONFIGURATION_REQUIRED_ACTION_KEY), onClick: onOpenVisionTextSettings }
                    : undefined
            });
            return;
        }
        if (modelState.modeUnsupportedMessage) return;
        if (
            modelState.isImageEditMode &&
            modelState.modelDefinition.supportsMask &&
            editDrawnPoints.length > 0 &&
            !editGeneratedMaskFile &&
            !editIsMaskSaved
        ) {
            addNotice(t('editingForm.saveDrawnMaskBeforeSubmit'), 'warning');
            return;
        }
        if (!modelState.isVisionTextMode && (modelState.customSizeInvalid || modelState.providerOptionsInvalid)) return;

        startSubmitCooldown();

        const formData: EditingFormData = {
            taskMode: modelState.effectiveTaskMode,
            prompt: trimmedPrompt,
            n: modelState.editImageCount,
            size: editSize,
            customWidth: editCustomWidth,
            customHeight: editCustomHeight,
            quality: modelState.effectiveQuality,
            ...(modelState.showComplexityControls ? { complexity: modelState.editComplexity } : {}),
            output_format: outputFormat,
            background,
            moderation,
            imageFiles:
                modelState.isImageEditMode || modelState.isVisionTextMode || modelState.isAnyVideoMode
                    ? imageFiles
                    : [],
            maskFile:
                modelState.isImageEditMode && modelState.modelDefinition.supportsMask ? editGeneratedMaskFile : null,
            model: editModel,
            providerInstanceId: modelState.selectedImageEndpoint.id,
            providerOptions:
                Object.keys(modelState.effectiveProviderOptions).length > 0
                    ? modelState.effectiveProviderOptions
                    : undefined,
            videoCatalogEntryId: modelState.selectedVideoCatalogEntry?.id ?? '',
            visionTextProviderInstanceId: modelState.selectedVisionTextEndpoint?.id ?? '',
            visionTextModelId: modelState.selectedVisionTextCatalogSelection.modelId,
            visionTextTaskType,
            visionTextDetail,
            visionTextResponseFormat,
            visionTextStreamingEnabled,
            visionTextStructuredOutputEnabled,
            visionTextMaxOutputTokens,
            visionTextSystemPrompt,
            visionTextApiCompatibility: modelState.selectedVisionTextCatalogSelection.apiCompatibility,
            ...(modelState.showCompression ? { output_compression: compression[0] } : {})
        };

        try {
            onSubmit(formData);
            promptState.recordSubmittedPrompt(trimmedPrompt);
        } catch (error) {
            stopSubmitCooldown();
            throw error;
        }
    };

    const title = modelState.isVisionTextMode
        ? t('editingForm.imageToText')
        : modelState.isAnyVideoMode
          ? t('editingForm.generateVideo')
          : modelState.isImageEditMode
            ? t('editingForm.editImage')
            : t('editingForm.generateImage');
    const submitLabel = modelState.isVisionTextMode
        ? t('editingForm.generateText')
        : modelState.isAnyVideoMode
          ? t('editingForm.generateVideo')
          : modelState.isImageEditMode
            ? t('editingForm.startEditing')
            : t('editingForm.generate');

    return (
        <WorkbenchCard>
            <div className='border-panel-divider flex h-14 shrink-0 flex-row items-stretch justify-between gap-0 border-b sm:h-[72px]'>
                <div className='flex h-full min-w-max shrink-0 items-center px-4 sm:px-5'>
                    <div className='flex h-full items-center'>
                        <CardTitle className='text-foreground text-lg leading-none font-medium whitespace-nowrap'>
                            {title}
                        </CardTitle>
                    </div>
                </div>
                <div className='ml-auto flex h-full min-w-0 flex-1 justify-end self-stretch'>
                    <PromoSlot
                        slotKey='generation_form_header'
                        surface='workbench'
                        className='!h-full !min-h-0 !w-auto !max-w-[min(288px,48vw)] !rounded-none sm:!max-w-[224px] md:!max-w-[240px] lg:!max-w-[224px] xl:!max-w-[248px]'
                        promoProfileId={promoProfileId}
                    />
                </div>
            </div>
            <form onSubmit={handleSubmit} className='flex min-h-0 flex-1 flex-col lg:h-full lg:overflow-hidden'>
                <CardContent className='space-y-2 p-3 sm:space-y-5 sm:p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto'>
                    <PromptEditorSection
                        appConfig={appConfig}
                        taskMode={taskMode}
                        effectiveTaskMode={modelState.effectiveTaskMode}
                        isVisionTextMode={modelState.isVisionTextMode}
                        isImageEditMode={modelState.isImageEditMode}
                        isTextToVideoMode={modelState.isTextToVideoMode}
                        isImageToVideoMode={modelState.isImageToVideoMode}
                        isAnyVideoMode={modelState.isAnyVideoMode}
                        editModel={editModel}
                        selectedVideoCatalogEntry={modelState.selectedVideoCatalogEntry}
                        editPrompt={promptState.editPrompt}
                        deferredEditPrompt={promptState.deferredEditPrompt}
                        trimmedEditPrompt={promptState.trimmedEditPrompt}
                        setEditPrompt={promptState.setEditPrompt}
                        visibleRecoverableDraft={promptState.visibleRecoverableDraft}
                        onRecoverDraft={promptState.handleRecoverDraft}
                        onDiscardDraft={promptState.handleDiscardDraft}
                        promptTextareaRef={promptState.promptTextareaRef}
                        promptToolbarRef={promptState.promptToolbarRef}
                        slashCommand={promptState.slashCommand}
                        effectiveSlashActiveIndex={promptState.effectiveSlashActiveIndex}
                        activeSlashTemplate={promptState.activeSlashTemplate}
                        slashCommandListId={promptState.slashCommandListId}
                        onPromptChange={promptState.handlePromptChange}
                        onPromptSelect={promptState.handlePromptSelect}
                        onPromptKeyDown={promptState.handlePromptKeyDown}
                        canClearPromptAndSourceImages={canClearPromptAndSourceImages}
                        onClearPrompt={handleClearPrompt}
                        isPolishingPrompt={promptState.isPolishingPrompt}
                        promptPolishError={promptState.promptPolishError}
                        onOpenPolishPicker={promptState.handleOpenPolishPicker}
                        batchDisabledByShare={batchDisabledByShare}
                        onOpenBatchPlannerClick={handleOpenBatchPlannerClick}
                        onToggleVisionTextMode={modelState.handleToggleVisionTextMode}
                        onToggleVideoMode={modelState.handleToggleVideoMode}
                        shareApiKey={shareApiKey}
                        shareApiBaseUrl={shareApiBaseUrl}
                        shareProviderInstanceId={shareProviderInstanceId}
                        shareProviderLabel={shareProviderLabel}
                        promoProfileId={promoProfileId}
                        onOpenPromptSearch={promptState.handleOpenPromptSearch}
                        onOpenPromptHistory={promptState.handleOpenPromptHistory}
                        historyPickerOpen={promptState.historyPickerOpen}
                        promptHistoryListId={promptState.promptHistoryListId}
                        promptHistoryCount={promptState.promptHistory.length}
                        advancedOptionsOpen={advancedOptionsOpen}
                        onOpenAdvancedOptions={handleOpenAdvancedOptions}
                        configSummaryText={modelState.configSummaryText}
                        configSummaryFullText={modelState.configSummaryFullText}
                        configSummaryNeedsAttention={modelState.configSummaryNeedsAttention}
                        onOpenPromptPolishSettings={onOpenPromptPolishSettings}
                        overlayProps={{
                            language,
                            t,
                            historyPickerOpen: promptState.historyPickerOpen,
                            promptHistoryPickerRef: promptState.promptHistoryPickerRef,
                            promptHistoryListId: promptState.promptHistoryListId,
                            historySearchQuery: promptState.historySearchQuery,
                            setHistorySearchQuery: promptState.setHistorySearchQuery,
                            promptHistory: promptState.promptHistory,
                            promptHistoryMatches: promptState.promptHistoryMatches,
                            normalizedPromptHistoryLimit: promptState.normalizedPromptHistoryLimit,
                            onApplyPromptHistory: promptState.handleApplyPromptHistory,
                            onRemovePromptHistory: promptState.handleRemovePromptHistory,
                            onClearPromptHistory: promptState.handleClearPromptHistory,
                            slashCommand: promptState.slashCommand,
                            effectiveSlashActiveIndex: promptState.effectiveSlashActiveIndex,
                            slashCommandListRef: promptState.slashCommandListRef,
                            slashCommandScrollRef: promptState.slashCommandScrollRef,
                            slashCommandListId: promptState.slashCommandListId,
                            slashCommandMatches: promptState.slashCommandMatches,
                            templateCategoryNameById: promptState.templateCategoryNameById,
                            onSlashCommandScroll: promptState.handleSlashCommandScroll,
                            onApplySlashTemplate: promptState.applySlashTemplate,
                            polishPickerOpen: promptState.polishPickerOpen,
                            polishPickerRef: promptState.polishPickerRef,
                            polishSearchQuery: promptState.polishSearchQuery,
                            setPolishSearchQuery: promptState.setPolishSearchQuery,
                            polishCustomMode: promptState.polishCustomMode,
                            setPolishCustomMode: promptState.setPolishCustomMode,
                            polishCustomPrompt: promptState.polishCustomPrompt,
                            setPolishCustomPrompt: promptState.setPolishCustomPrompt,
                            polishPickerItems: promptState.polishPickerItems,
                            onUsePolishDefault: promptState.handleUsePolishDefault,
                            onSelectSavedCustomPolishPrompt: promptState.handleSelectSavedCustomPolishPrompt,
                            onSelectPolishPreset: promptState.handleSelectPolishPreset,
                            onEnterPolishCustomMode: promptState.handleEnterPolishCustomMode,
                            onApplyPolishCustom: promptState.handleApplyPolishCustom
                        }}
                        t={t}
                    />

                    {workspaceStatusSlot && <div className='sm:-mt-3'>{workspaceStatusSlot}</div>}

                    <SourceImagesSection
                        imageFiles={imageFiles}
                        sourceImagePreviewUrls={sourceImagePreviewUrls}
                        maxImages={maxImages}
                        referenceImageAccept={modelState.referenceImageAccept}
                        referenceImageTypesLabel={modelState.referenceImageTypesLabel}
                        canReorderSourceImages={mediaState.canReorderSourceImages}
                        sourceImageDraggingIndex={mediaState.sourceImageDraggingIndex}
                        sourceImageDragOverIndex={mediaState.sourceImageDragOverIndex}
                        imageFilesInputRef={mediaState.imageFilesInputRef}
                        onImageFileChange={mediaState.handleImageFileChange}
                        onRemoveImage={mediaState.handleRemoveImage}
                        onPointerDown={mediaState.handleSourceImageDragPointerDown}
                        onPointerMove={mediaState.handleSourceImageDragPointerMove}
                        onPointerUp={mediaState.handleSourceImageDragPointerEnd}
                        onPointerCancel={mediaState.handleSourceImageDragPointerCancel}
                        onOrderKeyDown={mediaState.handleSourceImageOrderKeyDown}
                        onPreviewClick={mediaState.handleSourceImagePreviewClick}
                        t={t}
                    />

                    <AdvancedOptionsDialog
                        open={advancedOptionsOpen}
                        onOpenChange={setAdvancedOptionsOpen}
                        formProps={props}
                        customImageModels={customImageModels}
                        modelState={modelState}
                        mediaState={mediaState}
                        t={t}
                    />
                </CardContent>
                <CardFooter className='border-panel-divider border-t p-4'>
                    <Button
                        type='submit'
                        disabled={
                            (!promptState.trimmedEditPrompt && !modelState.isVisionTextMode) ||
                            (modelState.isVisionTextMode && !modelState.hasSourceImages) ||
                            (modelState.isVisionTextMode && !modelState.hasVisionTextModelBinding) ||
                            (!modelState.isVisionTextMode && modelState.customSizeInvalid) ||
                            (!modelState.isVisionTextMode && modelState.providerOptionsInvalid) ||
                            Boolean(modelState.modeUnsupportedMessage) ||
                            isSubmitCoolingDown
                        }
                        aria-busy={isSubmitCoolingDown}
                        className='group dark:disabled:text-on-panel-faint relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 font-medium text-violet-50 shadow-lg shadow-violet-600/20 transition-[box-shadow,filter,background-image,color] duration-200 hover:shadow-violet-600/40 hover:brightness-110 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none dark:disabled:from-muted dark:disabled:to-muted'>
                        {isSubmitCoolingDown ? t('editingForm.pleaseWait') : submitLabel}
                    </Button>
                </CardFooter>
            </form>

            <ZoomViewer
                src={mediaState.zoomSrc}
                open={mediaState.zoomOpen}
                onClose={mediaState.closeZoom}
                images={mediaState.zoomImageList}
                currentIndex={mediaState.zoomIndex}
                onNavigate={mediaState.handleZoomNavigate}
            />
        </WorkbenchCard>
    );
}

export const EditingForm = React.memo(React.forwardRef<EditingFormHandle, EditingFormProps>(EditingFormBase));
