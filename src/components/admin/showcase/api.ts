import type { ShowcaseAnalyticsSummary } from '@/lib/server/showcase/analytics';
import type { ShowcaseManagedAsset } from '@/lib/server/showcase/media';
import type { ShowcaseAdminTopic, ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import type { ShowcaseCatalog } from '@/lib/showcase';
import type { MediaUploadDraft, TopicDetailPayload } from './types';

export const SHOWCASE_ANALYTICS_EXPORT_URL = '/api/admin/showcase-metrics?days=30&format=ndjson';
export const SHOWCASE_ANALYTICS_EXPORT_FILENAME = 'showcase-analytics-30d.ndjson';

function extractErrorMessage(payload: unknown): string {
    return payload &&
        typeof payload === 'object' &&
        'error' in payload &&
        typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : 'Operation failed.';
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, {
        ...init,
        headers: {
            ...(init?.body ? { 'content-type': 'application/json' } : {}),
            ...(init?.headers ?? {})
        }
    });
    const payload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
        throw new Error(extractErrorMessage(payload));
    }
    return payload as T;
}

export async function requestFormJson<T>(url: string, formData: FormData): Promise<T> {
    const response = await fetch(url, { method: 'POST', body: formData });
    const payload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
        throw new Error(extractErrorMessage(payload));
    }
    return payload as T;
}

export async function fetchShowcaseTopics(): Promise<ShowcaseAdminTopic[]> {
    const payload = await requestJson<{ topics: ShowcaseAdminTopic[] }>('/api/admin/showcases');
    return payload.topics;
}

export async function fetchShowcaseTopicDetail(id: string): Promise<TopicDetailPayload> {
    return requestJson<TopicDetailPayload>(`/api/admin/showcases/${encodeURIComponent(id)}`);
}

export async function saveShowcaseTopic(params: {
    isCreating: boolean;
    selectedId: string;
    draft: ShowcaseTopicDraft;
    startsAt: string | null;
    endsAt: string | null;
}): Promise<ShowcaseAdminTopic> {
    const url = params.isCreating
        ? '/api/admin/showcases'
        : `/api/admin/showcases/${encodeURIComponent(params.selectedId)}`;
    const response = await requestJson<{ topic: ShowcaseAdminTopic }>(url, {
        method: params.isCreating ? 'POST' : 'PUT',
        body: JSON.stringify({
            draft: params.draft,
            startsAt: params.startsAt,
            endsAt: params.endsAt
        })
    });
    return response.topic;
}

export async function fetchShowcaseTopicPreview(id: string): Promise<ShowcaseCatalog> {
    const payload = await requestJson<{ catalog: ShowcaseCatalog }>(
        `/api/admin/showcases/${encodeURIComponent(id)}/preview`
    );
    return payload.catalog;
}

export async function publishShowcaseTopic(id: string): Promise<void> {
    await requestJson(`/api/admin/showcases/${encodeURIComponent(id)}/publish`, { method: 'POST' });
}

export async function unpublishShowcaseTopic(id: string): Promise<void> {
    await requestJson(`/api/admin/showcases/${encodeURIComponent(id)}/unpublish`, { method: 'POST' });
}

export async function archiveShowcaseTopic(id: string): Promise<void> {
    await requestJson(`/api/admin/showcases/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function rollbackShowcaseTopic(id: string, publicationId: string): Promise<void> {
    await requestJson(`/api/admin/showcases/${encodeURIComponent(id)}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ publicationId })
    });
}

export async function fetchShowcaseManagedAssets(): Promise<ShowcaseManagedAsset[]> {
    const payload = await requestJson<{ assets: ShowcaseManagedAsset[] }>('/api/admin/showcase-assets');
    return payload.assets;
}

export async function uploadShowcaseManagedAsset(upload: MediaUploadDraft): Promise<ShowcaseManagedAsset> {
    if (!upload.file) {
        throw new Error('Operation failed.');
    }
    const formData = new FormData();
    formData.set('file', upload.file);
    formData.set('sourceLabel', upload.sourceLabel);
    formData.set('licenseNote', upload.licenseNote);
    formData.set('provenanceType', upload.provenanceType);
    if (upload.provenanceType === 'ai-generated') {
        formData.set('generationModelId', upload.generationModelId);
        formData.set('generationRecipeVersion', upload.generationRecipeVersion);
        formData.set('generatedAt', String(Date.parse(upload.generatedAt)));
        formData.set('candidateCount', upload.candidateCount);
        formData.set('reviewApproved', String(upload.reviewApproved));
        formData.set('reviewNote', upload.reviewNote);
    }
    formData.set('altZhCN', upload.altZhCN);
    formData.set('altEnUS', upload.altEnUS);
    const payload = await requestFormJson<{ asset: ShowcaseManagedAsset }>('/api/admin/showcase-assets', formData);
    return payload.asset;
}

export async function deleteShowcaseManagedAsset(assetId: string): Promise<void> {
    await requestJson(`/api/admin/showcase-assets/${encodeURIComponent(assetId)}`, {
        method: 'DELETE'
    });
}

export async function fetchShowcaseAnalytics(): Promise<ShowcaseAnalyticsSummary> {
    const payload = await requestJson<{ summary: ShowcaseAnalyticsSummary }>('/api/admin/showcase-metrics?days=30');
    return payload.summary;
}

export function triggerShowcaseAnalyticsExport(): void {
    if (typeof document === 'undefined') return;
    const anchor = document.createElement('a');
    anchor.href = SHOWCASE_ANALYTICS_EXPORT_URL;
    anchor.download = SHOWCASE_ANALYTICS_EXPORT_FILENAME;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
}
