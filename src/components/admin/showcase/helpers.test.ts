import { DEFAULT_SHOWCASE_CATALOG } from '@/lib/default-showcases';
import type { ShowcaseManagedAsset } from '@/lib/server/showcase/media';
import type { ShowcaseAdminTopic, ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import { describe, expect, it, vi } from 'vitest';
import {
    SHOWCASE_ANALYTICS_EXPORT_FILENAME,
    SHOWCASE_ANALYTICS_EXPORT_URL,
    triggerShowcaseAnalyticsExport
} from './api';
import {
    assignManagedAssetToDraft,
    buildLocalPreviewCatalog,
    createMediaUploadDraft,
    filterShowcaseTopics,
    isMediaUploadReady,
    parseCommaSeparated,
    parseTagLines,
    replaceDraftIdentity,
    setPreferredModelIds,
    stringifyTagLines,
    toDateTimeLocal,
    updateCaseInDraft,
    updateInputSlotInCase
} from './helpers';

function createSampleDraft(): ShowcaseTopicDraft {
    const topic = DEFAULT_SHOWCASE_CATALOG.topics[0]!;
    const caseIds = new Set(topic.caseIds);
    const cases = DEFAULT_SHOWCASE_CATALOG.cases.filter((item) => caseIds.has(item.id));
    const assetIds = new Set<string>([topic.coverAssetId]);
    cases.forEach((item) => {
        assetIds.add(item.coverAssetId);
        item.inputAssetIds.forEach((id) => assetIds.add(id));
        item.outputAssetIds.forEach((id) => assetIds.add(id));
    });
    return {
        topic,
        cases,
        assets: DEFAULT_SHOWCASE_CATALOG.assets.filter((item) => assetIds.has(item.id))
    };
}

function createSampleManagedAsset(id: string): ShowcaseManagedAsset {
    return {
        id,
        mimeType: 'image/webp',
        width: 1024,
        height: 1024,
        byteSize: 2048,
        thumbnailWidth: 320,
        thumbnailHeight: 320,
        thumbnailByteSize: 512,
        checksum: 'abc123',
        sourceLabel: 'Studio Capture',
        licenseNote: 'Owned studio asset',
        provenanceType: 'licensed-source',
        generationModelId: null,
        generationRecipeVersion: null,
        generatedAt: null,
        candidateCount: null,
        reviewStatus: 'not-required',
        reviewNote: null,
        reviewedByUserId: null,
        reviewedAt: null,
        alt: { 'zh-CN': 'Sample ZH', 'en-US': 'Sample EN' },
        createdAt: 1_700_000_000_000,
        catalogAsset: {
            id,
            kind: 'remote-image',
            alt: { 'zh-CN': 'Sample ZH', 'en-US': 'Sample EN' },
            url: `/api/showcase-media/${id}`,
            managedAssetId: id,
            mimeType: 'image/webp',
            width: 1024,
            height: 1024
        }
    };
}

describe('showcase admin helpers', () => {
    it('replaces topic, case, and asset identities consistently when cloning a draft', () => {
        const draft = createSampleDraft();
        const cloned = replaceDraftIdentity(draft, 'copy01');

        expect(cloned.topic.id).toBe(`${draft.topic.id}-copy01`);
        expect(cloned.topic.slug).toBe(`${draft.topic.slug}-copy01`);
        expect(cloned.topic.coverAssetId).toBe(`${draft.topic.coverAssetId}-copy01`);
        expect(cloned.topic.caseIds).toEqual(draft.topic.caseIds.map((id) => `${id}-copy01`));
        expect(cloned.cases[0]?.topicId).toBe(cloned.topic.id);
        expect(cloned.cases[0]?.id).toBe(`${draft.cases[0]!.id}-copy01`);
        expect(cloned.assets[0]?.id).toBe(`${draft.assets[0]!.id}-copy01`);
    });

    it('parses and stringifies bilingual tag lines and preferred model lists', () => {
        const parsed = parseTagLines('Portrait | Portrait\nPoster\n\n  Design | Design System  ');
        expect(parsed).toEqual([
            { 'zh-CN': 'Portrait', 'en-US': 'Portrait' },
            { 'zh-CN': 'Poster', 'en-US': 'Poster' },
            { 'zh-CN': 'Design', 'en-US': 'Design System' }
        ]);
        expect(stringifyTagLines(parsed)).toBe('Portrait | Portrait\nPoster | Poster\nDesign | Design System');

        expect(parseCommaSeparated(' gpt-image-1, gemini-2.5-flash-image, gpt-image-1 , ')).toEqual([
            'gpt-image-1',
            'gemini-2.5-flash-image'
        ]);

        const sampleCase = createSampleDraft().cases[0]!;
        const withModels = setPreferredModelIds(sampleCase, ['gpt-image-1']);
        expect(withModels.recipe.preferredModelIds).toEqual(['gpt-image-1']);
        expect(setPreferredModelIds(withModels, []).recipe).not.toHaveProperty('preferredModelIds');
    });

    it('updates targeted cases and input slots without mutating siblings', () => {
        const draft = createSampleDraft();
        const firstCase = draft.cases[0]!;
        const firstSlot = firstCase.recipe.inputSlots[0]!;

        const updatedCaseDraft = updateCaseInDraft(draft, firstCase.id, (item) => ({
            ...item,
            title: { ...item.title, 'en-US': 'Updated Case' }
        }));
        expect(updatedCaseDraft.cases[0]?.title['en-US']).toBe('Updated Case');

        const updatedSlotDraft = updateInputSlotInCase(draft, firstCase.id, firstSlot.id, (slot) => ({
            ...slot,
            workbenchOrder: 9
        }));
        expect(updatedSlotDraft.cases[0]?.recipe.inputSlots[0]?.workbenchOrder).toBe(9);
        expect(draft.cases[0]?.recipe.inputSlots[0]?.workbenchOrder).toBe(firstSlot.workbenchOrder);
    });

    it('assigns managed assets to topic cover and case targets with deduplication', () => {
        const draft = createSampleDraft();
        const caseId = draft.cases[0]!.id;
        const asset = createSampleManagedAsset('asset-new-1');

        const withTopicCover = assignManagedAssetToDraft(draft, asset, { kind: 'topic-cover' });
        expect(withTopicCover.topic.coverAssetId).toBe(asset.id);
        expect(withTopicCover.assets.filter((item) => item.id === asset.id)).toHaveLength(1);

        const withCaseCover = assignManagedAssetToDraft(draft, asset, { kind: 'case-cover', caseId });
        expect(withCaseCover.cases[0]?.coverAssetId).toBe(asset.id);

        const withInputOnce = assignManagedAssetToDraft(draft, asset, { kind: 'case-input', caseId });
        const withInputTwice = assignManagedAssetToDraft(withInputOnce, asset, { kind: 'case-input', caseId });
        expect(withInputTwice.cases[0]?.inputAssetIds.filter((id) => id === asset.id)).toHaveLength(1);

        const withOutput = assignManagedAssetToDraft(draft, asset, { kind: 'case-output', caseId });
        expect(withOutput.cases[0]?.outputAssetIds).toContain(asset.id);
    });

    it('validates media upload readiness for licensed and AI-generated provenance', () => {
        const file = new File(['png-bytes'], 'sample.png', { type: 'image/png' });
        const licensed = {
            ...createMediaUploadDraft(),
            file,
            sourceLabel: 'Studio',
            licenseNote: 'Internal license',
            altZhCN: 'Alt ZH',
            altEnUS: 'Alt EN'
        };
        expect(isMediaUploadReady(licensed)).toBe(true);
        expect(isMediaUploadReady({ ...licensed, file: null })).toBe(false);

        const aiIncomplete = {
            ...licensed,
            provenanceType: 'ai-generated' as const
        };
        expect(isMediaUploadReady(aiIncomplete)).toBe(false);

        const aiReady = {
            ...aiIncomplete,
            generationModelId: 'gpt-image-1',
            generationRecipeVersion: '2',
            generatedAt: '2026-01-15T10:30',
            candidateCount: '3',
            reviewApproved: true,
            reviewNote: 'Reviewed and approved'
        };
        expect(isMediaUploadReady(aiReady)).toBe(true);
        expect(isMediaUploadReady({ ...aiReady, reviewApproved: false })).toBe(false);
    });

    it('filters topics by status and search text and builds local preview catalogs', () => {
        const draft = createSampleDraft();
        const publishedTopic: ShowcaseAdminTopic = {
            id: 'topic-alpha',
            slug: 'alpha-slug',
            status: 'published',
            featured: true,
            sortOrder: 1,
            draftRevision: 2,
            publishedPublicationId: 'pub-1',
            publishedAt: 1500,
            archivedAt: null,
            startsAt: null,
            endsAt: null,
            createdAt: 1000,
            updatedAt: 2000,
            draft: {
                ...draft,
                topic: {
                    ...draft.topic,
                    id: 'topic-alpha',
                    slug: 'alpha-slug',
                    title: { 'zh-CN': 'Alpha Title', 'en-US': 'Alpha Studio' }
                }
            }
        };
        const archivedTopic: ShowcaseAdminTopic = {
            ...publishedTopic,
            id: 'topic-beta',
            slug: 'beta-slug',
            status: 'archived',
            draft: {
                ...draft,
                topic: {
                    ...draft.topic,
                    id: 'topic-beta',
                    slug: 'beta-slug',
                    title: { 'zh-CN': 'Beta Title', 'en-US': 'Beta Look' }
                }
            }
        };

        expect(filterShowcaseTopics([publishedTopic, archivedTopic], '', 'published')).toHaveLength(1);
        expect(filterShowcaseTopics([publishedTopic, archivedTopic], 'beta', 'all')[0]?.id).toBe('topic-beta');
        expect(toDateTimeLocal(null)).toBe('');

        const catalog = buildLocalPreviewCatalog(draft);
        expect(catalog.catalogRevision).toBe('admin-local-preview');
        expect(catalog.topics).toEqual([draft.topic]);
        expect(catalog.cases).toEqual(draft.cases);
    });

    it('triggers analytics NDJSON export via anchor download', () => {
        const click = vi.fn();
        const remove = vi.fn();
        const fakeAnchor = {
            href: '',
            download: '',
            rel: '',
            click,
            remove
        };
        const appendChild = vi.fn();
        const createElement = vi.fn().mockReturnValue(fakeAnchor);

        vi.stubGlobal('document', {
            createElement,
            body: { appendChild }
        });

        try {
            triggerShowcaseAnalyticsExport();
            expect(createElement).toHaveBeenCalledWith('a');
            expect(fakeAnchor.href).toBe(SHOWCASE_ANALYTICS_EXPORT_URL);
            expect(fakeAnchor.download).toBe(SHOWCASE_ANALYTICS_EXPORT_FILENAME);
            expect(fakeAnchor.rel).toBe('noopener');
            expect(appendChild).toHaveBeenCalledWith(fakeAnchor);
            expect(click).toHaveBeenCalledTimes(1);
            expect(remove).toHaveBeenCalledTimes(1);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
