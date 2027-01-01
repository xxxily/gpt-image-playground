import type { EditingFormData } from '@/components/editing-form';
import {
    evaluateBatchPreviewCompatibility,
    resolveWorkbenchBatchTaskOverrides
} from '@/features/workbench/state/batch-plan-builders';
import {
    buildWorkbenchSubmitParams,
    deriveWorkbenchOutputModel
} from '@/features/workbench/state/submission-builders';
import type { BatchPlan } from '@/lib/batch-plan-core';
import type { BatchPlanFormSnapshot } from '@/lib/batch-plan-draft';
import { DEFAULT_CONFIG } from '@/lib/config';
import {
    DEFAULT_VISION_TEXT_API_COMPATIBILITY,
    DEFAULT_VISION_TEXT_DETAIL,
    DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
    DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
    DEFAULT_VISION_TEXT_STREAMING_ENABLED,
    DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
    DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
    DEFAULT_VISION_TEXT_TASK_TYPE
} from '@/lib/vision-text-types';
import { describe, expect, it } from 'vitest';

function createBaseFormData(overrides: Partial<EditingFormData> = {}): EditingFormData {
    return {
        taskMode: 'image-generate',
        prompt: 'a clean minimalist studio lamp',
        n: 1,
        size: '1024x1024',
        customWidth: 1024,
        customHeight: 1024,
        quality: 'high',
        output_format: 'png',
        background: 'auto',
        moderation: 'low',
        imageFiles: [],
        maskFile: null,
        model: 'gpt-image-1',
        providerInstanceId: '',
        videoCatalogEntryId: '',
        visionTextProviderInstanceId: '',
        visionTextModelId: '',
        visionTextTaskType: DEFAULT_VISION_TEXT_TASK_TYPE,
        visionTextDetail: DEFAULT_VISION_TEXT_DETAIL,
        visionTextResponseFormat: DEFAULT_VISION_TEXT_RESPONSE_FORMAT,
        visionTextStreamingEnabled: DEFAULT_VISION_TEXT_STREAMING_ENABLED,
        visionTextStructuredOutputEnabled: DEFAULT_VISION_TEXT_STRUCTURED_OUTPUT_ENABLED,
        visionTextMaxOutputTokens: DEFAULT_VISION_TEXT_MAX_OUTPUT_TOKENS,
        visionTextSystemPrompt: DEFAULT_VISION_TEXT_SYSTEM_PROMPT,
        visionTextApiCompatibility: DEFAULT_VISION_TEXT_API_COMPATIBILITY,
        ...overrides
    };
}

describe('workbench submission & batch plan builders', () => {
    it('builds generate submit params and attaches workspace scope and showcase attribution', () => {
        const result = buildWorkbenchSubmitParams({
            formData: createBaseFormData(),
            baseConfig: DEFAULT_CONFIG,
            urlConfigOverrides: {},
            accountWorkbenchProvider: null,
            clientDirectLinkPriority: false,
            enableStreaming: true,
            partialImages: 2,
            currentWorkspaceTaskScope: { workspaceId: 'ws-1', workspaceNameSnapshot: 'Studio' },
            showcaseAttribution: {
                topicId: 'topic-1',
                caseId: 'case-1',
                recipeVersion: 1,
                catalogRevision: 'rev-1'
            },
            getImageReferenceNotice: () => 'invalid-ref'
        });

        expect(result.mode).toBe('generate');
        expect(result.workspaceScope).toEqual({ workspaceId: 'ws-1', workspaceNameSnapshot: 'Studio' });
        expect(result.showcaseAttribution?.caseId).toBe('case-1');
    });

    it('throws structured message when image-to-text has no configured endpoint/model', () => {
        expect(() =>
            buildWorkbenchSubmitParams({
                formData: createBaseFormData({ taskMode: 'image-to-text' }),
                baseConfig: { ...DEFAULT_CONFIG, providerEndpoints: [], modelCatalog: [] },
                urlConfigOverrides: {},
                accountWorkbenchProvider: null,
                clientDirectLinkPriority: false,
                enableStreaming: false,
                partialImages: 1,
                currentWorkspaceTaskScope: { workspaceId: 'default', workspaceNameSnapshot: 'Default' },
                showcaseAttribution: null,
                getImageReferenceNotice: () => 'invalid-ref'
            })
        ).toThrow('请先在图生文与多模态设置中选择端点和模型。');
    });

    it('derives output model priority across vision-text replay, image batch, and running tasks', () => {
        const streamingPreviews = new Map([[0, 'blob:preview']]);
        const streamingOutput = deriveWorkbenchOutputModel({
            displayedBatch: null,
            displayedVisionTextHistoryItem: null,
            selectedTask: {
                mode: 'generate',
                status: 'streaming',
                streamingPreviews,
                streamingText: ''
            }
        });
        expect(streamingOutput.outputIsLoading).toBe(true);
        expect(streamingOutput.outputStreaming).toBe(streamingPreviews);

        const batchOutput = deriveWorkbenchOutputModel({
            displayedBatch: [{ path: '/img.png', filename: 'img.png' }],
            displayedVisionTextHistoryItem: null,
            selectedTask: undefined
        });
        expect(batchOutput.outputBatch).toEqual([{ path: '/img.png', filename: 'img.png' }]);
        expect(batchOutput.outputIsLoading).toBe(false);
    });

    it('resolves batch task overrides and flags unsupported fields', () => {
        const formSnapshot: BatchPlanFormSnapshot = {
            taskMode: 'image-generate',
            n: 1,
            size: 'auto',
            customWidth: 1024,
            customHeight: 1024,
            quality: 'auto',
            output_format: 'png',
            background: 'auto',
            moderation: 'low',
            model: 'gpt-image-1',
            providerInstanceId: ''
        };

        const { overrides, ignoredFields } = resolveWorkbenchBatchTaskOverrides({
            task: {
                id: 't1',
                order: 1,
                title: 'Task 1',
                sourceExcerpt: 'A red apple',
                prompt: 'A red apple',
                enabled: true,
                overrides: {
                    n: 99,
                    output_format: 'png',
                    output_compression: 80,
                    providerInstanceId: 'non-existent-endpoint'
                }
            },
            formSnapshot,
            useSourceImages: false,
            customImageModels: [],
            providerEndpoints: []
        });

        expect(overrides.n).toBe(10);
        expect(overrides.output_format).toBe('png');
        expect(overrides.output_compression).toBeUndefined();
        expect(ignoredFields).toContain('output_compression');
        expect(ignoredFields).toContain('providerInstanceId');
    });

    it('evaluates missing source images compatibility for batch previews', () => {
        const plan: BatchPlan = {
            batchId: 'b1',
            sourceText: 'edit',
            sourceImageCount: 1,
            planningMode: 'auto',
            resolvedIntent: 'content-split',
            countMode: 'auto',
            recommendedCount: 1,
            summary: 'Test',
            strategyReason: 'Test reason',
            warnings: [],
            tasks: [{ id: 't1', order: 1, title: 'T1', sourceExcerpt: 'edit', prompt: 'edit', enabled: true }]
        };
        const formSnapshot: BatchPlanFormSnapshot = {
            taskMode: 'image-edit',
            n: 1,
            size: 'auto',
            customWidth: 1024,
            customHeight: 1024,
            quality: 'auto',
            output_format: 'png',
            background: 'auto',
            moderation: 'low',
            model: 'gpt-image-1',
            providerInstanceId: ''
        };

        const error = evaluateBatchPreviewCompatibility({
            batchPreviewPlan: plan,
            batchImageEditRuntime: null,
            batchPreviewFormSnapshot: formSnapshot,
            editImageFiles: [],
            customImageModels: [],
            getImageReferenceNotice: () => 'invalid-ref',
            t: (key) => key
        });
        expect(error).toBe('batch.error.sourceImagesMissing');
    });
});
