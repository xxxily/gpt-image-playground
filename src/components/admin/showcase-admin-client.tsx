'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { cn } from '@/lib/utils';
import { Copy, Plus, RefreshCw } from 'lucide-react';
import { ShowcaseAnalyticsCard } from './showcase/showcase-analytics-card';
import { ShowcaseConfirmDialog, ShowcasePreviewDialog } from './showcase/showcase-dialogs';
import { ShowcaseEditorCard } from './showcase/showcase-editor-card';
import { ShowcaseMediaDialog } from './showcase/showcase-media-dialog';
import { ShowcasePublicationsCard } from './showcase/showcase-publications-card';
import { ShowcaseTopicListCard } from './showcase/showcase-topic-list-card';
import type { ShowcaseAdminClientProps } from './showcase/types';
import { useShowcaseAdmin } from './showcase/use-showcase-admin';

export function ShowcaseAdminClient(props: ShowcaseAdminClientProps) {
    const { t } = useAppLanguage();
    const admin = useShowcaseAdmin(props);

    const handleCancelConfirm = () => {
        const returnToMedia = admin.confirmAction?.kind === 'deleteAsset';
        admin.setConfirmAction(null);
        if (returnToMedia) admin.setMediaDialogOpen(true);
    };

    return (
        <section className='space-y-6'>
            <div className='flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between'>
                <div>
                    <Heading level={1} size='section'>
                        {t('admin.showcases.title')}
                    </Heading>
                    <p className='text-muted-foreground mt-1 max-w-3xl text-sm'>{t('admin.showcases.description')}</p>
                </div>
                <div className='flex flex-wrap gap-2'>
                    <Button
                        variant='outline'
                        size='sm'
                        onClick={() => void admin.handleRefresh()}
                        disabled={Boolean(admin.busyKey)}>
                        <RefreshCw
                            className={cn(
                                'h-4 w-4 motion-reduce:animate-none',
                                admin.busyKey === 'refresh' && 'animate-spin'
                            )}
                        />
                        {t('admin.showcases.refresh')}
                    </Button>
                    <Button
                        size='sm'
                        onClick={admin.startCreate}
                        disabled={!admin.canWrite || Boolean(admin.busyKey)}>
                        <Plus className='h-4 w-4' />
                        {t('admin.showcases.new')}
                    </Button>
                    <Button
                        variant='outline'
                        size='sm'
                        onClick={admin.startCopy}
                        disabled={
                            !admin.canWrite || !admin.selectedTopic || admin.isCreating || Boolean(admin.busyKey)
                        }>
                        <Copy className='h-4 w-4' />
                        {t('admin.showcases.copy')}
                    </Button>
                </div>
            </div>

            {!admin.canWrite ? (
                <div className='rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-700 dark:text-sky-300'>
                    {t('admin.showcases.viewerNotice')}
                </div>
            ) : null}

            <ShowcaseAnalyticsCard
                canWrite={admin.canWrite}
                busyKey={admin.busyKey}
                eventCount={admin.eventCount}
                onRefresh={() => void admin.refreshAnalytics()}
                onExport={admin.exportAnalytics}
            />

            <div className='min-w-0 space-y-5'>
                <div className='min-w-0 space-y-5'>
                    <ShowcaseTopicListCard
                        totalCount={admin.topics.length}
                        topics={admin.filteredTopics}
                        selectedId={admin.selectedId}
                        isCreating={admin.isCreating}
                        search={admin.search}
                        statusFilter={admin.statusFilter}
                        onSearchChange={admin.setSearch}
                        onStatusFilterChange={admin.setStatusFilter}
                        onSelectTopic={admin.selectTopic}
                    />

                    <ShowcaseEditorCard
                        canWrite={admin.canWrite}
                        isCreating={admin.isCreating}
                        selectedId={admin.selectedId}
                        selectedTopic={admin.selectedTopic}
                        topics={admin.topics}
                        managedAssetCount={admin.managedAssets.length}
                        startsAt={admin.startsAt}
                        endsAt={admin.endsAt}
                        editorTab={admin.editorTab}
                        draftJson={admin.draftJson}
                        parsedDraft={admin.parsedDraft}
                        jsonError={admin.jsonError}
                        busyKey={admin.busyKey}
                        customSizeDrafts={admin.customSizeDrafts}
                        setStartsAt={admin.setStartsAt}
                        setEndsAt={admin.setEndsAt}
                        setEditorTab={admin.setEditorTab}
                        setDraftJson={admin.setDraftJson}
                        setCustomSizeDrafts={admin.setCustomSizeDrafts}
                        onOpenMediaDialog={admin.openMediaDialog}
                        onUpdateDraft={admin.updateStructuredDraft}
                        onUpdateTopicText={admin.updateTopicText}
                        onSave={() => void admin.saveDraft()}
                        onPreview={() => void admin.previewDraft()}
                        onConfirmAction={admin.setConfirmAction}
                    />

                    {admin.detail && !admin.isCreating ? (
                        <ShowcasePublicationsCard
                            detail={admin.detail}
                            canWrite={admin.canWrite}
                            busyKey={admin.busyKey}
                            onRequestRollback={(publication) =>
                                admin.setConfirmAction({
                                    kind: 'rollback',
                                    topic: admin.detail!.topic,
                                    publication
                                })
                            }
                        />
                    ) : null}
                </div>
            </div>

            <ShowcasePreviewDialog
                previewCatalog={admin.previewCatalog}
                onClose={() => admin.setPreviewCatalog(null)}
            />

            <ShowcaseMediaDialog
                open={admin.mediaDialogOpen}
                onOpenChange={admin.setMediaDialogOpen}
                canWrite={admin.canWrite}
                busyKey={admin.busyKey}
                managedAssets={admin.managedAssets}
                mediaUpload={admin.mediaUpload}
                setMediaUpload={admin.setMediaUpload}
                mediaUploadReady={admin.mediaUploadReady}
                onUploadAsset={() => void admin.uploadManagedAsset()}
                onAssignAsset={(asset) => admin.assignManagedAsset(asset)}
                onRequestDeleteAsset={(asset) => {
                    admin.setMediaDialogOpen(false);
                    admin.setConfirmAction({ kind: 'deleteAsset', asset });
                }}
            />

            <ShowcaseConfirmDialog
                confirmAction={admin.confirmAction}
                busyKey={admin.busyKey}
                onCancel={handleCancelConfirm}
                onConfirm={() => void admin.executeConfirmedAction()}
            />
        </section>
    );
}
