'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import type { ShowcaseAdminTopic, ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import { Archive, Eye, ImagePlus, Loader2, Rocket, Save, StopCircle } from 'lucide-react';
import type * as React from 'react';
import { ShowcaseCaseEditorItem } from './showcase-case-editor-item';
import { ShowcaseStatusBadge } from './showcase-status-badge';
import { ShowcaseTopicMetadataSections } from './showcase-topic-metadata-sections';
import { ShowcaseTopicOperationsSection } from './showcase-topic-operations-section';
import type {
    ConfirmAction,
    ShowcaseEditorTab,
    ShowcaseMediaTarget,
    ShowcaseTopicLocale,
    ShowcaseTopicLocalizedField,
    UpdateStructuredDraft
} from './types';

type ShowcaseEditorCardProps = {
    canWrite: boolean;
    isCreating: boolean;
    selectedId: string;
    selectedTopic: ShowcaseAdminTopic | null;
    topics: ShowcaseAdminTopic[];
    managedAssetCount: number;
    startsAt: string;
    endsAt: string;
    editorTab: ShowcaseEditorTab;
    draftJson: string;
    parsedDraft: ShowcaseTopicDraft | null;
    jsonError: string;
    busyKey: string;
    customSizeDrafts: Record<string, string>;
    setStartsAt: (value: string) => void;
    setEndsAt: (value: string) => void;
    setEditorTab: (tab: ShowcaseEditorTab) => void;
    setDraftJson: (value: string) => void;
    setCustomSizeDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onOpenMediaDialog: (target: ShowcaseMediaTarget) => void;
    onUpdateDraft: UpdateStructuredDraft;
    onUpdateTopicText: (field: ShowcaseTopicLocalizedField, locale: ShowcaseTopicLocale, value: string) => void;
    onSave: () => void;
    onPreview: () => void;
    onConfirmAction: (action: ConfirmAction) => void;
};

export function ShowcaseEditorCard({
    canWrite,
    isCreating,
    selectedId,
    selectedTopic,
    topics,
    managedAssetCount,
    startsAt,
    endsAt,
    editorTab,
    draftJson,
    parsedDraft,
    jsonError,
    busyKey,
    customSizeDrafts,
    setStartsAt,
    setEndsAt,
    setEditorTab,
    setDraftJson,
    setCustomSizeDrafts,
    onOpenMediaDialog,
    onUpdateDraft,
    onUpdateTopicText,
    onSave,
    onPreview,
    onConfirmAction
}: ShowcaseEditorCardProps) {
    const { t } = useAppLanguage();
    const sectionKey = isCreating ? 'create' : selectedId;

    return (
        <Card className='min-w-0 gap-4 py-4'>
            <CardHeader className='px-4 sm:px-6'>
                <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
                    <div className='min-w-0'>
                        <CardTitle>
                            {isCreating
                                ? t('admin.showcases.editor.createTitle')
                                : t('admin.showcases.editor.editTitle')}
                        </CardTitle>
                        <CardDescription className='mt-1'>{t('admin.showcases.editor.description')}</CardDescription>
                    </div>
                    {selectedTopic && !isCreating ? <ShowcaseStatusBadge status={selectedTopic.status} /> : null}
                </div>
            </CardHeader>
            <CardContent className='space-y-4 px-4 sm:px-6'>
                <div className='grid gap-3 sm:grid-cols-2'>
                    <label className='space-y-1.5 text-sm'>
                        <span className='font-medium'>{t('admin.showcases.startsAt')}</span>
                        <Input
                            type='datetime-local'
                            value={startsAt}
                            disabled={!canWrite}
                            onChange={(event) => setStartsAt(event.target.value)}
                        />
                    </label>
                    <label className='space-y-1.5 text-sm'>
                        <span className='font-medium'>{t('admin.showcases.endsAt')}</span>
                        <Input
                            type='datetime-local'
                            value={endsAt}
                            disabled={!canWrite}
                            onChange={(event) => setEndsAt(event.target.value)}
                        />
                    </label>
                </div>

                <Tabs
                    value={editorTab}
                    onValueChange={(value) => setEditorTab(value === 'advanced' ? 'advanced' : 'structured')}>
                    <div className='flex flex-wrap items-center justify-between gap-3'>
                        <TabsList className='w-full sm:w-auto'>
                            <TabsTrigger value='structured'>{t('admin.showcases.editor.structured')}</TabsTrigger>
                            <TabsTrigger value='advanced'>{t('admin.showcases.editor.advanced')}</TabsTrigger>
                        </TabsList>
                        <div className='text-muted-foreground flex items-center gap-3 text-xs'>
                            <span>{t('admin.showcases.caseCount', { count: parsedDraft?.cases.length ?? 0 })}</span>
                            <span>{t('admin.showcases.assetCount', { count: parsedDraft?.assets.length ?? 0 })}</span>
                        </div>
                    </div>

                    <div className='app-panel-subtle mt-3 flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between'>
                        <div className='min-w-0'>
                            <p className='text-sm font-medium'>{t('admin.showcases.media.title')}</p>
                            <p className='text-muted-foreground text-xs'>
                                {t('admin.showcases.media.description', { count: managedAssetCount })}
                            </p>
                        </div>
                        <Button variant='outline' size='sm' onClick={() => onOpenMediaDialog({ kind: 'topic-cover' })}>
                            <ImagePlus />
                            {t('admin.showcases.media.chooseTopicCover')}
                        </Button>
                    </div>

                    <TabsContent value='structured' className='mt-3 space-y-4'>
                        {parsedDraft ? (
                            <>
                                <ShowcaseTopicMetadataSections
                                    sectionKey={sectionKey}
                                    parsedDraft={parsedDraft}
                                    canWrite={canWrite}
                                    isCreating={isCreating}
                                    onUpdateDraft={onUpdateDraft}
                                    onUpdateTopicText={onUpdateTopicText}
                                />

                                <ShowcaseTopicOperationsSection
                                    sectionKey={sectionKey}
                                    parsedDraft={parsedDraft}
                                    topics={topics}
                                    canWrite={canWrite}
                                    onUpdateDraft={onUpdateDraft}
                                />

                                <div className='space-y-2'>
                                    <div>
                                        <p className='text-sm font-medium'>{t('admin.showcases.cases.title')}</p>
                                        <p className='text-muted-foreground text-xs'>
                                            {t('admin.showcases.cases.description')}
                                        </p>
                                    </div>
                                    {parsedDraft.cases.map((item, index) => (
                                        <ShowcaseCaseEditorItem
                                            key={item.id}
                                            showcaseCase={item}
                                            index={index}
                                            canWrite={canWrite}
                                            customSizeDrafts={customSizeDrafts}
                                            setCustomSizeDrafts={setCustomSizeDrafts}
                                            onOpenMediaDialog={onOpenMediaDialog}
                                            onUpdateDraft={onUpdateDraft}
                                        />
                                    ))}
                                </div>
                            </>
                        ) : (
                            <div className='border-destructive/40 bg-destructive/5 text-destructive rounded-xl border p-4 text-sm'>
                                {t('admin.showcases.editor.invalidJson')}
                            </div>
                        )}
                    </TabsContent>

                    <TabsContent value='advanced' className='mt-3 space-y-1.5'>
                        <div>
                            <p className='text-sm font-medium'>{t('admin.showcases.editor.jsonTitle')}</p>
                            <p className='text-muted-foreground text-xs'>
                                {t('admin.showcases.editor.jsonDescription')}
                            </p>
                        </div>
                        <Textarea
                            name='showcase-advanced-json'
                            value={draftJson}
                            onChange={(event) => setDraftJson(event.target.value)}
                            disabled={!canWrite}
                            spellCheck={false}
                            data-i18n-skip='true'
                            className='bg-panel-ghost min-h-[34rem] resize-y rounded-xl font-mono text-xs leading-5'
                        />
                        {jsonError ? <p className='text-destructive text-xs'>{jsonError}</p> : null}
                    </TabsContent>
                </Tabs>

                <div className='flex flex-wrap gap-2'>
                    <Button onClick={onSave} disabled={!canWrite || Boolean(busyKey)}>
                        {busyKey === 'save' ? <Loader2 className='animate-spin motion-reduce:animate-none' /> : <Save />}
                        {t('admin.showcases.save')}
                    </Button>
                    <Button variant='outline' onClick={onPreview} disabled={Boolean(busyKey)}>
                        {busyKey === 'preview' ? (
                            <Loader2 className='animate-spin motion-reduce:animate-none' />
                        ) : (
                            <Eye />
                        )}
                        {t('admin.showcases.preview')}
                    </Button>
                    {selectedTopic && !isCreating ? (
                        <>
                            <Button
                                variant='outline'
                                onClick={() => onConfirmAction({ kind: 'publish', topic: selectedTopic })}
                                disabled={!canWrite || Boolean(busyKey)}>
                                <Rocket />
                                {t('admin.showcases.publish')}
                            </Button>
                            {selectedTopic.publishedPublicationId ? (
                                <Button
                                    variant='outline'
                                    onClick={() => onConfirmAction({ kind: 'unpublish', topic: selectedTopic })}
                                    disabled={!canWrite || Boolean(busyKey)}>
                                    <StopCircle />
                                    {t('admin.showcases.unpublish')}
                                </Button>
                            ) : null}
                            <Button
                                variant='outline'
                                onClick={() => onConfirmAction({ kind: 'archive', topic: selectedTopic })}
                                disabled={!canWrite || Boolean(busyKey)}>
                                <Archive />
                                {t('admin.showcases.archive')}
                            </Button>
                        </>
                    ) : null}
                </div>
            </CardContent>
        </Card>
    );
}
