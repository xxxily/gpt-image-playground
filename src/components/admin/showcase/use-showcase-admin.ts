'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import type { ShowcaseAnalyticsSummary } from '@/lib/server/showcase/analytics';
import type { ShowcaseManagedAsset } from '@/lib/server/showcase/media';
import type { ShowcaseAdminTopic, ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import type { ShowcaseCatalog } from '@/lib/showcase';
import * as React from 'react';
import {
    archiveShowcaseTopic,
    deleteShowcaseManagedAsset,
    fetchShowcaseAnalytics,
    fetchShowcaseManagedAssets,
    fetchShowcaseTopicDetail,
    fetchShowcaseTopicPreview,
    fetchShowcaseTopics,
    publishShowcaseTopic,
    rollbackShowcaseTopic,
    saveShowcaseTopic,
    triggerShowcaseAnalyticsExport,
    unpublishShowcaseTopic,
    uploadShowcaseManagedAsset
} from './api';
import {
    assignManagedAssetToDraft,
    buildLocalPreviewCatalog,
    createMediaUploadDraft,
    filterShowcaseTopics,
    formatJson,
    isMediaUploadReady,
    replaceDraftIdentity,
    toDateTimeLocal
} from './helpers';
import type {
    ConfirmAction,
    ShowcaseAdminClientProps,
    ShowcaseEditorTab,
    ShowcaseMediaTarget,
    ShowcaseStatusFilter,
    ShowcaseTopicLocale,
    ShowcaseTopicLocalizedField,
    TopicDetailPayload
} from './types';

export function useShowcaseAdmin({ initialTopics, initialActorRole, defaultDraft }: ShowcaseAdminClientProps) {
    const { t } = useAppLanguage();
    const { addNotice } = useNotice();
    const canWrite = initialActorRole === 'owner' || initialActorRole === 'admin';

    const [topics, setTopics] = React.useState(initialTopics);
    const [selectedId, setSelectedId] = React.useState(initialTopics[0]?.id ?? '');
    const [detail, setDetail] = React.useState<TopicDetailPayload | null>(null);
    const [draftJson, setDraftJson] = React.useState(() =>
        formatJson(initialTopics[0]?.draft ?? replaceDraftIdentity(defaultDraft, 'custom'))
    );
    const [startsAt, setStartsAt] = React.useState(() => toDateTimeLocal(initialTopics[0]?.startsAt ?? null));
    const [endsAt, setEndsAt] = React.useState(() => toDateTimeLocal(initialTopics[0]?.endsAt ?? null));
    const [search, setSearch] = React.useState('');
    const [statusFilter, setStatusFilter] = React.useState<ShowcaseStatusFilter>('all');
    const [isCreating, setIsCreating] = React.useState(initialTopics.length === 0);
    const [actionBusyKey, setActionBusyKey] = React.useState('');
    const [loadingDetailId, setLoadingDetailId] = React.useState<string | null>(() => initialTopics[0]?.id ?? null);
    const [jsonError, setJsonError] = React.useState('');
    const [previewCatalog, setPreviewCatalog] = React.useState<ShowcaseCatalog | null>(null);
    const [confirmAction, setConfirmAction] = React.useState<ConfirmAction | null>(null);
    const [editorTab, setEditorTab] = React.useState<ShowcaseEditorTab>('structured');
    const [managedAssets, setManagedAssets] = React.useState<ShowcaseManagedAsset[]>([]);
    const [mediaDialogOpen, setMediaDialogOpen] = React.useState(false);
    const [customSizeDrafts, setCustomSizeDrafts] = React.useState<Record<string, string>>({});
    const [mediaTarget, setMediaTarget] = React.useState<ShowcaseMediaTarget>({ kind: 'topic-cover' });
    const [mediaUpload, setMediaUpload] = React.useState(createMediaUploadDraft);
    const [analyticsSummary, setAnalyticsSummary] = React.useState<ShowcaseAnalyticsSummary | null>(null);

    const busyKey = actionBusyKey || (loadingDetailId ? 'load' : '');
    const selectedTopic = topics.find((topic) => topic.id === selectedId) ?? null;
    const mediaUploadReady = isMediaUploadReady(mediaUpload);

    const filteredTopics = React.useMemo(
        () => filterShowcaseTopics(topics, search, statusFilter),
        [search, statusFilter, topics]
    );

    const applyTopicDetail = React.useCallback((payload: TopicDetailPayload) => {
        setDetail(payload);
        setDraftJson(formatJson(payload.topic.draft));
        setStartsAt(toDateTimeLocal(payload.topic.startsAt));
        setEndsAt(toDateTimeLocal(payload.topic.endsAt));
    }, []);

    const loadDetail = React.useCallback(
        async (id: string) => {
            const payload = await fetchShowcaseTopicDetail(id);
            applyTopicDetail(payload);
            return payload;
        },
        [applyTopicDetail]
    );

    React.useEffect(() => {
        if (!selectedId || isCreating) return;
        let cancelled = false;
        void fetchShowcaseTopicDetail(selectedId)
            .then((payload) => {
                if (cancelled) return;
                applyTopicDetail(payload);
            })
            .catch((error) => {
                if (cancelled) return;
                addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
            })
            .finally(() => {
                if (!cancelled) {
                    setLoadingDetailId((current) => (current === selectedId ? null : current));
                }
            });
        return () => {
            cancelled = true;
        };
    }, [addNotice, applyTopicDetail, isCreating, selectedId, t]);

    const refreshTopics = React.useCallback(async () => {
        const nextTopics = await fetchShowcaseTopics();
        setTopics(nextTopics);
        return nextTopics;
    }, []);

    const refreshAnalytics = React.useCallback(async () => {
        const summary = await fetchShowcaseAnalytics();
        setAnalyticsSummary(summary);
        return summary;
    }, []);

    React.useEffect(() => {
        let cancelled = false;
        void Promise.allSettled([
            fetchShowcaseManagedAssets().then((assets) => {
                if (!cancelled) setManagedAssets(assets);
            }),
            fetchShowcaseAnalytics().then((summary) => {
                if (!cancelled) setAnalyticsSummary(summary);
            })
        ]);
        return () => {
            cancelled = true;
        };
    }, []);

    const handleRefresh = async () => {
        if (busyKey) return;
        setActionBusyKey('refresh');
        try {
            const next = await refreshTopics();
            if (!isCreating && selectedId && next.some((item) => item.id === selectedId)) {
                await loadDetail(selectedId);
            }
        } catch (error) {
            addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
        } finally {
            setActionBusyKey('');
        }
    };

    const selectTopic = (topic: ShowcaseAdminTopic) => {
        const shouldReload = isCreating || selectedId !== topic.id;
        setIsCreating(false);
        setSelectedId(topic.id);
        if (shouldReload) {
            setLoadingDetailId(topic.id);
        }
        setPreviewCatalog(null);
        setJsonError('');
        setCustomSizeDrafts({});
    };

    const startCreate = () => {
        const suffix = Date.now().toString(36).slice(-6);
        setIsCreating(true);
        setSelectedId('');
        setLoadingDetailId(null);
        setDetail(null);
        setPreviewCatalog(null);
        setJsonError('');
        setDraftJson(formatJson(replaceDraftIdentity(defaultDraft, suffix)));
        setStartsAt('');
        setEndsAt('');
        setCustomSizeDrafts({});
    };

    const startCopy = () => {
        if (!selectedTopic) return;
        const suffix = Date.now().toString(36).slice(-6);
        setIsCreating(true);
        setSelectedId('');
        setLoadingDetailId(null);
        setDetail(null);
        setPreviewCatalog(null);
        setJsonError('');
        setDraftJson(formatJson(replaceDraftIdentity(selectedTopic.draft, suffix)));
        setStartsAt('');
        setEndsAt('');
        setEditorTab('structured');
        setCustomSizeDrafts({});
    };

    const parseDraft = (): ShowcaseTopicDraft | null => {
        try {
            const value = JSON.parse(draftJson) as ShowcaseTopicDraft;
            setJsonError('');
            return value;
        } catch (error) {
            const message = error instanceof Error ? error.message : t('admin.showcases.editor.invalidJson');
            setJsonError(message);
            return null;
        }
    };

    const saveDraft = async () => {
        const draft = parseDraft();
        if (!draft || busyKey || !canWrite) return;
        setActionBusyKey('save');
        try {
            const savedTopic = await saveShowcaseTopic({
                isCreating,
                selectedId,
                draft,
                startsAt: startsAt ? new Date(startsAt).toISOString() : null,
                endsAt: endsAt ? new Date(endsAt).toISOString() : null
            });
            const nextTopics = await refreshTopics();
            setIsCreating(false);
            setSelectedId(savedTopic.id);
            await loadDetail(savedTopic.id);
            if (!nextTopics.some((item) => item.id === savedTopic.id)) {
                setTopics((items) => [savedTopic, ...items]);
            }
            addNotice(t(isCreating ? 'admin.showcases.notice.created' : 'admin.showcases.notice.saved'), 'success');
        } catch (error) {
            addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
        } finally {
            setActionBusyKey('');
        }
    };

    const previewDraft = async () => {
        const draft = parseDraft();
        if (!draft || busyKey) return;
        setActionBusyKey('preview');
        try {
            if (isCreating) {
                setPreviewCatalog(buildLocalPreviewCatalog(draft));
            } else {
                const catalog = await fetchShowcaseTopicPreview(selectedId);
                setPreviewCatalog(catalog);
            }
        } catch (error) {
            addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
        } finally {
            setActionBusyKey('');
        }
    };

    const executeConfirmedAction = async () => {
        if (!confirmAction || busyKey || !canWrite) return;
        const action = confirmAction;
        if (action.kind === 'deleteAsset') {
            setActionBusyKey('delete-asset');
            try {
                await deleteShowcaseManagedAsset(action.asset.id);
                setManagedAssets((items) => items.filter((item) => item.id !== action.asset.id));
                addNotice(t('admin.showcases.media.deleted'), 'success');
                setConfirmAction(null);
                setMediaDialogOpen(true);
            } catch (error) {
                addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
            } finally {
                setActionBusyKey('');
            }
            return;
        }
        const id = action.topic.id;
        setActionBusyKey(action.kind);
        try {
            if (action.kind === 'archive') {
                await archiveShowcaseTopic(id);
            } else if (action.kind === 'rollback') {
                await rollbackShowcaseTopic(id, action.publication.id);
            } else if (action.kind === 'publish') {
                await publishShowcaseTopic(id);
            } else {
                await unpublishShowcaseTopic(id);
            }
            const next = await refreshTopics();
            const refreshed = next.find((item) => item.id === id);
            if (refreshed && action.kind !== 'archive') {
                setSelectedId(id);
                await loadDetail(id);
            } else if (action.kind === 'archive') {
                const fallbackId = next.find((item) => item.status !== 'archived')?.id ?? next[0]?.id ?? '';
                setSelectedId(fallbackId);
                setLoadingDetailId(fallbackId && fallbackId !== id ? fallbackId : null);
            }
            addNotice(t(`admin.showcases.notice.${action.kind}`), 'success');
            setConfirmAction(null);
        } catch (error) {
            addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
        } finally {
            setActionBusyKey('');
        }
    };

    const parsedDraft = React.useMemo(() => {
        try {
            return JSON.parse(draftJson) as ShowcaseTopicDraft;
        } catch {
            return null;
        }
    }, [draftJson]);

    const updateStructuredDraft = (mutate: (draft: ShowcaseTopicDraft) => ShowcaseTopicDraft) => {
        if (!parsedDraft) return;
        setDraftJson(formatJson(mutate(parsedDraft)));
        setJsonError('');
    };

    const updateTopicText = (field: ShowcaseTopicLocalizedField, language: ShowcaseTopicLocale, value: string) => {
        updateStructuredDraft((draft) => ({
            ...draft,
            topic: {
                ...draft.topic,
                [field]: {
                    ...(draft.topic[field] as Record<string, string> | undefined),
                    [language]: value
                }
            }
        }));
    };

    const openMediaDialog = (target: ShowcaseMediaTarget) => {
        setMediaTarget(target);
        setMediaDialogOpen(true);
    };

    const assignManagedAsset = (asset: ShowcaseManagedAsset, target: ShowcaseMediaTarget = mediaTarget) => {
        updateStructuredDraft((sourceDraft) => assignManagedAssetToDraft(sourceDraft, asset, target));
        setMediaDialogOpen(false);
    };

    const uploadManagedAsset = async () => {
        if (!mediaUpload.file || busyKey || !canWrite) return;
        const target = mediaTarget;
        setActionBusyKey('media-upload');
        try {
            const uploadedAsset = await uploadShowcaseManagedAsset(mediaUpload);
            setManagedAssets((items) => [uploadedAsset, ...items.filter((item) => item.id !== uploadedAsset.id)]);
            setMediaUpload(createMediaUploadDraft());
            assignManagedAsset(uploadedAsset, target);
            addNotice(t('admin.showcases.media.uploaded'), 'success');
        } catch (error) {
            addNotice(error instanceof Error ? error.message : t('admin.showcases.notice.failed'), 'error');
        } finally {
            setActionBusyKey('');
        }
    };

    const eventCount = React.useCallback(
        (event: string) => analyticsSummary?.events.find((item) => item.event === event)?.count ?? 0,
        [analyticsSummary]
    );

    const exportAnalytics = () => {
        if (!canWrite) return;
        triggerShowcaseAnalyticsExport();
    };

    return {
        canWrite,
        topics,
        filteredTopics,
        selectedId,
        selectedTopic,
        detail,
        draftJson,
        setDraftJson,
        parsedDraft,
        startsAt,
        setStartsAt,
        endsAt,
        setEndsAt,
        search,
        setSearch,
        statusFilter,
        setStatusFilter,
        isCreating,
        busyKey,
        jsonError,
        previewCatalog,
        setPreviewCatalog,
        confirmAction,
        setConfirmAction,
        editorTab,
        setEditorTab,
        managedAssets,
        mediaDialogOpen,
        setMediaDialogOpen,
        customSizeDrafts,
        setCustomSizeDrafts,
        mediaUpload,
        setMediaUpload,
        mediaUploadReady,
        handleRefresh,
        refreshAnalytics,
        exportAnalytics,
        eventCount,
        selectTopic,
        startCreate,
        startCopy,
        saveDraft,
        previewDraft,
        executeConfirmedAction,
        updateStructuredDraft,
        updateTopicText,
        openMediaDialog,
        assignManagedAsset,
        uploadManagedAsset
    };
}
