import type { ShowcaseAssetProvenanceType } from '@/lib/server/schema';
import type { ShowcaseManagedAsset } from '@/lib/server/showcase/media';
import type { ShowcaseAdminTopic, ShowcasePublicationSummary, ShowcaseTopicDraft } from '@/lib/server/showcase/types';

export type ShowcaseAdminClientProps = {
    initialTopics: ShowcaseAdminTopic[];
    initialActorRole: string;
    defaultDraft: ShowcaseTopicDraft;
};

export type TopicDetailPayload = {
    topic: ShowcaseAdminTopic;
    publications: ShowcasePublicationSummary[];
};

export type ConfirmAction =
    | { kind: 'publish'; topic: ShowcaseAdminTopic }
    | { kind: 'unpublish'; topic: ShowcaseAdminTopic }
    | { kind: 'archive'; topic: ShowcaseAdminTopic }
    | { kind: 'rollback'; topic: ShowcaseAdminTopic; publication: ShowcasePublicationSummary }
    | { kind: 'deleteAsset'; asset: ShowcaseManagedAsset };

export type ShowcaseMediaTarget =
    | { kind: 'topic-cover' }
    | { kind: 'case-cover'; caseId: string }
    | { kind: 'case-input'; caseId: string }
    | { kind: 'case-output'; caseId: string };

export type MediaUploadDraft = {
    file: File | null;
    sourceLabel: string;
    licenseNote: string;
    provenanceType: ShowcaseAssetProvenanceType;
    generationModelId: string;
    generationRecipeVersion: string;
    generatedAt: string;
    candidateCount: string;
    reviewApproved: boolean;
    reviewNote: string;
    altZhCN: string;
    altEnUS: string;
};

export type ShowcaseEditorTab = 'structured' | 'advanced';

export type ShowcaseStatusFilter = 'all' | ShowcaseAdminTopic['status'];

export type ShowcaseTopicLocale = 'zh-CN' | 'en-US';

export type ShowcaseTopicLocalizedField =
    | 'title'
    | 'summary'
    | 'preparation'
    | 'limitations'
    | 'capabilities'
    | 'suitableFor'
    | 'unsuitableFor'
    | 'recommendedInputQuality';

export type UpdateStructuredDraft = (mutate: (draft: ShowcaseTopicDraft) => ShowcaseTopicDraft) => void;
