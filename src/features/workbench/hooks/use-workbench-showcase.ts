'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormHandle } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { ShowcaseGuideSubmission } from '@/components/showcase/showcase-guide-dialog';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import {
    effectiveStorageModeClient,
    type ShowcaseAttributionState
} from '@/features/workbench/state/workbench-types';
import { loadHistoryAssetAsFile } from '@/lib/history-assets';
import { getImageReferenceConstraints, validateImageReferenceFiles } from '@/lib/image-reference-limits';
import { getAllImageModels } from '@/lib/model-registry';
import { getProviderCredentialConfig } from '@/lib/provider-config';
import { getScenarioSizeOptions } from '@/lib/scenario-image-sizes';
import {
    isExecutableShowcaseCase,
    type ShowcaseCatalog,
    type ShowcaseExecutableCase,
    type ShowcaseTopic
} from '@/lib/showcase';
import { trackShowcaseAnalyticsEvent } from '@/lib/showcase-analytics-client';
import { getShowcaseCase, getShowcaseTopic, loadShowcaseCatalog } from '@/lib/showcase-client';
import {
    applyShowcasePrompt,
    evaluateShowcaseModelCompatibility,
    resolveShowcaseRecipeWorkbenchValues,
    sortShowcasePreferredModelIds
} from '@/lib/showcase-recipe';
import type { HistoryMetadata } from '@/types/history';
import * as React from 'react';

type UseWorkbenchShowcaseParams = {
    config: WorkbenchConfigState;
    editImageFiles: File[];
    setEditImageFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setEditSourceImagePreviewUrls: React.Dispatch<React.SetStateAction<string[]>>;
    settledEditPrompt: string;
    getWorkbenchPrompt: () => string;
    setWorkbenchPrompt: (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => void;
    scrollToEditForm: () => void;
    showcaseAttribution: ShowcaseAttributionState | null;
    setShowcaseAttribution: React.Dispatch<React.SetStateAction<ShowcaseAttributionState | null>>;
};

export function useWorkbenchShowcase({
    config,
    editImageFiles,
    setEditImageFiles,
    setEditSourceImagePreviewUrls,
    settledEditPrompt,
    getWorkbenchPrompt,
    setWorkbenchPrompt,
    scrollToEditForm,
    showcaseAttribution,
    setShowcaseAttribution
}: UseWorkbenchShowcaseParams) {
    const { addNotice } = useNotice();
    const { language, t } = useAppLanguage();

    const {
        appConfig,
        customImageModels,
        editModel,
        setTaskMode,
        editN,
        setEditN,
        setEditSize,
        setScenarioSelectedEditSize,
        setEditCustomWidth,
        setEditCustomHeight,
        setEditQuality,
        setOutputFormat,
        setCompression,
        setBackground,
        setModeration,
        editModelDefinition,
        editReferenceImageConstraints,
        getImageReferenceNotice
    } = config;

    const [showcaseCatalog, setShowcaseCatalog] = React.useState<ShowcaseCatalog | null>(null);
    const [showcaseGuideTopic, setShowcaseGuideTopic] = React.useState<ShowcaseTopic | null>(null);
    const [showcaseGuideCase, setShowcaseGuideCase] = React.useState<ShowcaseExecutableCase | null>(null);
    const [showcaseGuideOpen, setShowcaseGuideOpen] = React.useState(false);
    const [showcaseGuidePrompt, setShowcaseGuidePrompt] = React.useState<string | null>(null);

    React.useEffect(() => {
        if (typeof window === 'undefined') return;
        const params = new URLSearchParams(window.location.search);
        const topicSlug = params.get('showcaseTopic')?.trim();
        const caseSlug = params.get('showcaseCase')?.trim();
        if (!topicSlug || !caseSlug) return;

        params.delete('showcaseTopic');
        params.delete('showcaseCase');
        const query = params.toString();
        window.history.replaceState(
            null,
            '',
            `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
        );

        let cancelled = false;
        void (async () => {
            const result = await loadShowcaseCatalog({ appConfig });
            if (cancelled) return;
            const topic = getShowcaseTopic(result.catalog, topicSlug);
            const showcaseCase = topic ? getShowcaseCase(result.catalog, topic, caseSlug) : null;
            if (!topic || !showcaseCase) {
                addNotice(t('showcase.notice.caseUnavailable'), 'warning');
                return;
            }
            if (!isExecutableShowcaseCase(showcaseCase)) {
                addNotice(
                    t('showcase.notice.recipeUnsupported', {
                        version: showcaseCase.unsupportedRecipeVersion ?? '?'
                    }),
                    'warning'
                );
                return;
            }
            trackShowcaseAnalyticsEvent({
                event: 'showcase_recipe_prepare',
                topicId: topic.id,
                caseId: showcaseCase.id,
                catalogRevision: result.catalog.catalogRevision,
                recipeVersion: showcaseCase.recipe.version,
                entryPoint: 'workbench'
            });
            setShowcaseCatalog(result.catalog);
            setShowcaseGuideTopic(topic);
            setShowcaseGuideCase(showcaseCase);
            setShowcaseGuidePrompt(getWorkbenchPrompt());
            setShowcaseGuideOpen(true);
        })();

        return () => {
            cancelled = true;
        };
    }, [addNotice, appConfig, getWorkbenchPrompt, t]);

    const showcaseModelCompatibility = React.useMemo(
        () =>
            showcaseGuideCase
                ? evaluateShowcaseModelCompatibility(showcaseGuideCase.recipe, {
                      id: editModelDefinition.id,
                      label: editModelDefinition.label,
                      supportsEditing: editModelDefinition.supportsEditing,
                      supportsMask: editModelDefinition.supportsMask,
                      supportsCustomSize: editModelDefinition.supportsCustomSize,
                      maxReferenceImages: editReferenceImageConstraints.maxImages
                  })
                : null,
        [editModelDefinition, editReferenceImageConstraints.maxImages, showcaseGuideCase]
    );

    const showcaseRecommendedModels = React.useMemo(() => {
        if (!showcaseGuideCase) return [];
        const compatibleModels = getAllImageModels(customImageModels).filter((model) => {
            const constraints = getImageReferenceConstraints(model.id, {
                customImageModels,
                outputCount: showcaseGuideCase.recipe.output?.n ?? 1
            });
            const compatible = evaluateShowcaseModelCompatibility(showcaseGuideCase.recipe, {
                id: model.id,
                label: model.label,
                supportsEditing: model.supportsEditing,
                supportsMask: model.supportsMask,
                supportsCustomSize: model.supportsCustomSize,
                maxReferenceImages: constraints.maxImages
            }).compatible;
            if (!compatible) return false;
            return Boolean(getProviderCredentialConfig(appConfig, model.provider, model.instanceId).apiKey);
        });
        const modelsById = new Map(compatibleModels.map((model) => [model.id, model]));
        return sortShowcasePreferredModelIds(
            compatibleModels.map((model) => model.id),
            showcaseGuideCase.recipe.preferredModelIds
        )
            .slice(0, 3)
            .flatMap((modelId) => modelsById.get(modelId)?.label ?? []);
    }, [appConfig, customImageModels, showcaseGuideCase]);

    const handleApplyShowcaseGuide = React.useCallback(
        (submission: ShowcaseGuideSubmission) => {
            if (!showcaseGuideTopic || !showcaseGuideCase || showcaseModelCompatibility?.compatible === false) return;
            const currentPrompt = getWorkbenchPrompt();
            const nextPrompt = applyShowcasePrompt(currentPrompt, submission.prompt, submission.promptMode);
            const recipeValues = resolveShowcaseRecipeWorkbenchValues(showcaseGuideCase.recipe, submission.prompt);
            const nextFiles =
                submission.imageMode === 'append' ? [...editImageFiles, ...submission.files] : submission.files;

            const validation = validateImageReferenceFiles(nextFiles, {
                ...getImageReferenceConstraints(editModel, {
                    customImageModels,
                    outputCount: recipeValues.n ?? editN[0]
                })
            });
            if (!validation.valid) {
                addNotice(getImageReferenceNotice(validation.issue), 'warning');
                return;
            }

            setEditImageFiles(nextFiles);
            setEditSourceImagePreviewUrls((currentUrls) => [
                ...(submission.imageMode === 'append' ? currentUrls : []),
                ...submission.files.map((file) => URL.createObjectURL(file))
            ]);
            setWorkbenchPrompt(nextPrompt, { focus: false });
            setTaskMode(recipeValues.taskMode);
            if (recipeValues.n !== undefined) setEditN([recipeValues.n]);
            if (recipeValues.size) {
                setEditSize(recipeValues.size);
                setScenarioSelectedEditSize(null);
            }
            if (recipeValues.customWidth !== undefined && recipeValues.customHeight !== undefined) {
                setEditSize('custom');
                setScenarioSelectedEditSize(null);
                setEditCustomWidth(recipeValues.customWidth);
                setEditCustomHeight(recipeValues.customHeight);
            } else if (recipeValues.scenarioId) {
                const scenarioOption = getScenarioSizeOptions(editModel, customImageModels).find(
                    (option) => option.source.id === recipeValues.scenarioId && option.valid
                );
                if (scenarioOption) {
                    setEditSize(scenarioOption.modelSize);
                    setScenarioSelectedEditSize(scenarioOption.modelSize);
                    if (scenarioOption.modelSize === 'custom') {
                        setEditCustomWidth(scenarioOption.width);
                        setEditCustomHeight(scenarioOption.height);
                    }
                } else {
                    addNotice(t('showcase.notice.scenarioUnavailable'), 'warning');
                }
            }
            if (recipeValues.quality) setEditQuality(recipeValues.quality);
            if (recipeValues.outputFormat) setOutputFormat(recipeValues.outputFormat);
            if (recipeValues.outputCompression !== undefined) setCompression([recipeValues.outputCompression]);
            if (recipeValues.background) setBackground(recipeValues.background);
            if (recipeValues.moderation) setModeration(recipeValues.moderation);
            setShowcaseAttribution({
                metadata: {
                    topicId: showcaseGuideTopic.id,
                    caseId: showcaseGuideCase.id,
                    recipeVersion: showcaseGuideCase.recipe.version,
                    catalogRevision: showcaseCatalog?.catalogRevision ?? 'builtin'
                },
                topicSlug: showcaseGuideTopic.slug,
                caseSlug: showcaseGuideCase.slug,
                topicTitle: showcaseGuideTopic.title[language],
                caseTitle: showcaseGuideCase.title[language]
            });
            trackShowcaseAnalyticsEvent({
                event: 'showcase_recipe_apply',
                topicId: showcaseGuideTopic.id,
                caseId: showcaseGuideCase.id,
                catalogRevision: showcaseCatalog?.catalogRevision ?? 'builtin',
                recipeVersion: showcaseGuideCase.recipe.version,
                entryPoint: 'workbench'
            });

            setShowcaseGuideOpen(false);
            addNotice(
                t('showcase.notice.recipeLoaded', {
                    topic: showcaseGuideTopic.title[language],
                    case: showcaseGuideCase.title[language]
                }),
                'success'
            );
            window.setTimeout(scrollToEditForm, 50);
        },
        [
            addNotice,
            customImageModels,
            editImageFiles,
            editModel,
            editN,
            getImageReferenceNotice,
            getWorkbenchPrompt,
            language,
            scrollToEditForm,
            setBackground,
            setCompression,
            setEditCustomHeight,
            setEditCustomWidth,
            setEditImageFiles,
            setEditN,
            setEditQuality,
            setEditSize,
            setEditSourceImagePreviewUrls,
            setModeration,
            setOutputFormat,
            setScenarioSelectedEditSize,
            setShowcaseAttribution,
            setTaskMode,
            setWorkbenchPrompt,
            showcaseCatalog?.catalogRevision,
            showcaseGuideCase,
            showcaseGuideTopic,
            showcaseModelCompatibility?.compatible,
            t
        ]
    );

    const loadShowcaseHistoryImage = React.useCallback(
        async (entry: HistoryMetadata, imageIndex: number): Promise<File | null> => {
            const image = entry.images[imageIndex];
            if (!image) return null;
            return loadHistoryAssetAsFile(
                {
                    filename: image.filename,
                    path: image.path,
                    storageModeUsed: entry.storageModeUsed ?? effectiveStorageModeClient,
                    size: image.size,
                    source: 'history-image'
                },
                { desktopStoragePath: appConfig.runtime.desktopStoragePath || undefined }
            );
        },
        [appConfig.runtime.desktopStoragePath]
    );

    const handleShowcaseGuideOpenChange = React.useCallback((open: boolean) => {
        setShowcaseGuideOpen(open);
        if (!open) {
            setShowcaseGuideTopic(null);
            setShowcaseGuideCase(null);
            setShowcaseGuidePrompt(null);
        }
    }, []);

    return {
        showcaseAttribution,
        showcaseGuideOpen,
        showcaseGuideTopic,
        showcaseGuideCase,
        showcaseGuideCurrentPrompt: showcaseGuidePrompt ?? settledEditPrompt,
        showcaseModelCompatibility,
        showcaseRecommendedModels,
        handleApplyShowcaseGuide,
        loadShowcaseHistoryImage,
        handleShowcaseGuideOpenChange
    };
}
