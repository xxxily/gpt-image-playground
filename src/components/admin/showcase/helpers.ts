import { translateMessage } from '@/lib/i18n/translator';
import type { ShowcaseManagedAsset } from '@/lib/server/showcase/media';
import type { ShowcaseAdminTopic, ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import type { ShowcaseCatalog, ShowcaseExecutableCase, ShowcaseInputSlot } from '@/lib/showcase';
import type { ShowcaseAcceptedMimeType, ShowcaseInputRole } from '@/lib/showcase-recipe';
import type {
    MediaUploadDraft,
    ShowcaseMediaTarget,
    ShowcaseStatusFilter,
    ShowcaseTopicLocale,
    ShowcaseTopicLocalizedField
} from './types';

export const SHOWCASE_ACCEPTED_MIME_TYPES: ShowcaseAcceptedMimeType[] = [
    'image/*',
    'image/jpeg',
    'image/png',
    'image/webp'
];

export const SHOWCASE_INPUT_ROLES: ShowcaseInputRole[] = [
    'target',
    'person',
    'garment',
    'product',
    'style-reference',
    'other'
];

export const SHOWCASE_TOPIC_LOCALES: readonly ShowcaseTopicLocale[] = ['zh-CN', 'en-US'];

export const SHOWCASE_TOPIC_TEXT_FIELDS: readonly ShowcaseTopicLocalizedField[] = [
    'title',
    'summary',
    'preparation',
    'limitations',
    'capabilities',
    'suitableFor',
    'unsuitableFor',
    'recommendedInputQuality'
];

export const SHOWCASE_TOPIC_STATUSES: readonly ShowcaseAdminTopic['status'][] = [
    'draft',
    'scheduled',
    'published',
    'unpublished',
    'archived'
];

export function updateCaseInDraft(
    draft: ShowcaseTopicDraft,
    caseId: string,
    mutate: (showcaseCase: ShowcaseExecutableCase) => ShowcaseExecutableCase
): ShowcaseTopicDraft {
    return {
        ...draft,
        cases: draft.cases.map((showcaseCase) => (showcaseCase.id === caseId ? mutate(showcaseCase) : showcaseCase))
    };
}

export function updateInputSlotInCase(
    draft: ShowcaseTopicDraft,
    caseId: string,
    slotId: string,
    mutateSlot: (slot: ShowcaseInputSlot) => ShowcaseInputSlot
): ShowcaseTopicDraft {
    return updateCaseInDraft(draft, caseId, (candidate) => ({
        ...candidate,
        recipe: {
            ...candidate.recipe,
            inputSlots: candidate.recipe.inputSlots.map((candidateSlot) =>
                candidateSlot.id === slotId ? mutateSlot(candidateSlot) : candidateSlot
            )
        }
    }));
}

export function parseCommaSeparated(value: string): string[] {
    return [
        ...new Set(
            value
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean)
        )
    ];
}

export function addCatalogAsset(
    draft: ShowcaseTopicDraft,
    asset: ShowcaseManagedAsset['catalogAsset']
): ShowcaseTopicDraft {
    return {
        ...draft,
        assets: [...draft.assets.filter((candidate) => candidate.id !== asset.id), asset]
    };
}

export function assignManagedAssetToDraft(
    sourceDraft: ShowcaseTopicDraft,
    asset: ShowcaseManagedAsset,
    target: ShowcaseMediaTarget
): ShowcaseTopicDraft {
    const draft = addCatalogAsset(sourceDraft, asset.catalogAsset);
    if (target.kind === 'topic-cover') {
        return { ...draft, topic: { ...draft.topic, coverAssetId: asset.id } };
    }
    return updateCaseInDraft(draft, target.caseId, (showcaseCase) => {
        if (target.kind === 'case-cover') return { ...showcaseCase, coverAssetId: asset.id };
        if (target.kind === 'case-input') {
            return {
                ...showcaseCase,
                inputAssetIds: [...new Set([...showcaseCase.inputAssetIds, asset.id])]
            };
        }
        return {
            ...showcaseCase,
            outputAssetIds: [...new Set([...showcaseCase.outputAssetIds, asset.id])]
        };
    });
}

export function setPreferredModelIds(showcaseCase: ShowcaseExecutableCase, values: string[]): ShowcaseExecutableCase {
    const recipe = { ...showcaseCase.recipe };
    if (values.length > 0) recipe.preferredModelIds = values;
    else delete recipe.preferredModelIds;
    return { ...showcaseCase, recipe };
}

export function formatJson(value: unknown): string {
    return JSON.stringify(value, null, 2);
}

export function toDateTimeLocal(value: number | null): string {
    if (!value) return '';
    const date = new Date(value);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
}

export function createMediaUploadDraft(): MediaUploadDraft {
    return {
        file: null,
        sourceLabel: '',
        licenseNote: '',
        provenanceType: 'licensed-source',
        generationModelId: '',
        generationRecipeVersion: '1',
        generatedAt: toDateTimeLocal(Date.now()),
        candidateCount: '1',
        reviewApproved: false,
        reviewNote: '',
        altZhCN: '',
        altEnUS: ''
    };
}

export function isMediaUploadReady(mediaUpload: MediaUploadDraft): boolean {
    const aiGenerationMetadataReady =
        mediaUpload.provenanceType !== 'ai-generated' ||
        (Boolean(mediaUpload.generationModelId.trim()) &&
            Number.isInteger(Number(mediaUpload.generationRecipeVersion)) &&
            Number(mediaUpload.generationRecipeVersion) > 0 &&
            Number.isFinite(Date.parse(mediaUpload.generatedAt)) &&
            Number.isInteger(Number(mediaUpload.candidateCount)) &&
            Number(mediaUpload.candidateCount) > 0 &&
            mediaUpload.reviewApproved &&
            Boolean(mediaUpload.reviewNote.trim()));

    return Boolean(
        mediaUpload.file &&
        mediaUpload.sourceLabel.trim() &&
        mediaUpload.licenseNote.trim() &&
        mediaUpload.altZhCN.trim() &&
        mediaUpload.altEnUS.trim() &&
        aiGenerationMetadataReady
    );
}

export function replaceDraftIdentity(draft: ShowcaseTopicDraft, suffix: string): ShowcaseTopicDraft {
    const oldTopicId = draft.topic.id;
    const topicId = `${oldTopicId}-${suffix}`;
    const caseIdMap = new Map(draft.cases.map((item) => [item.id, `${item.id}-${suffix}`]));
    const assetIdMap = new Map(draft.assets.map((item) => [item.id, `${item.id}-${suffix}`]));
    return {
        topic: {
            ...draft.topic,
            id: topicId,
            slug: `${draft.topic.slug}-${suffix}`,
            coverAssetId: assetIdMap.get(draft.topic.coverAssetId) ?? draft.topic.coverAssetId,
            caseIds: draft.topic.caseIds.map((id) => caseIdMap.get(id) ?? id)
        },
        cases: draft.cases.map((item) => ({
            ...item,
            id: caseIdMap.get(item.id) ?? item.id,
            topicId,
            coverAssetId: assetIdMap.get(item.coverAssetId) ?? item.coverAssetId,
            inputAssetIds: item.inputAssetIds.map((id) => assetIdMap.get(id) ?? id),
            outputAssetIds: item.outputAssetIds.map((id) => assetIdMap.get(id) ?? id)
        })),
        assets: draft.assets.map((item) => ({ ...item, id: assetIdMap.get(item.id) ?? item.id }))
    };
}

export function parseTagLines(value: string): ShowcaseTopicDraft['topic']['tags'] {
    return value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const [zhCN = '', enUS = zhCN] = line.split('|').map((part) => part.trim());
            return { 'zh-CN': zhCN, 'en-US': enUS || zhCN };
        });
}

export function stringifyTagLines(tags: ShowcaseTopicDraft['topic']['tags']): string {
    return tags.map((tag) => `${tag['zh-CN']} | ${tag['en-US']}`).join('\n');
}

export function filterShowcaseTopics(
    topics: ShowcaseAdminTopic[],
    search: string,
    statusFilter: ShowcaseStatusFilter
): ShowcaseAdminTopic[] {
    const query = search.trim().toLocaleLowerCase();
    return topics.filter((topic) => {
        if (statusFilter !== 'all' && topic.status !== statusFilter) return false;
        if (!query) return true;
        const searchable = [
            topic.id,
            topic.slug,
            topic.draft.topic.title['zh-CN'],
            topic.draft.topic.title['en-US'],
            ...topic.draft.topic.tags.flatMap((tag) => [tag['zh-CN'], tag['en-US']])
        ]
            .join(' ')
            .toLocaleLowerCase();
        return searchable.includes(query);
    });
}

export function buildLocalPreviewCatalog(draft: ShowcaseTopicDraft): ShowcaseCatalog {
    return {
        schemaVersion: 1,
        catalogRevision: 'admin-local-preview',
        generatedAt: Date.now(),
        contentNotice: {
            'zh-CN': translateMessage('zh-CN', 'admin.showcases.localPreviewNotice'),
            'en-US': translateMessage('en-US', 'admin.showcases.localPreviewNotice')
        },
        topics: [draft.topic],
        cases: draft.cases,
        assets: draft.assets
    };
}
