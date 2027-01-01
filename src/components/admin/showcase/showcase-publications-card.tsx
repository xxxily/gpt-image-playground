'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ShowcasePublicationSummary } from '@/lib/server/showcase/types';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import type { TopicDetailPayload } from './types';

type ShowcasePublicationsCardProps = {
    detail: TopicDetailPayload;
    canWrite: boolean;
    busyKey: string;
    onRequestRollback: (publication: ShowcasePublicationSummary) => void;
};

export function ShowcasePublicationsCard({
    detail,
    canWrite,
    busyKey,
    onRequestRollback
}: ShowcasePublicationsCardProps) {
    const { t, formatDateTime } = useAppLanguage();

    return (
        <Card className='gap-4 py-4'>
            <CardHeader className='px-4 sm:px-6'>
                <CardTitle>{t('admin.showcases.publications.title')}</CardTitle>
                <CardDescription>{t('admin.showcases.publications.description')}</CardDescription>
            </CardHeader>
            <CardContent className='space-y-2 px-4 sm:px-6'>
                {detail.publications.map((publication) => (
                    <div
                        key={publication.id}
                        className='border-border bg-panel-ghost flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between'>
                        <div className='min-w-0'>
                            <div className='flex flex-wrap items-center gap-2'>
                                <span className='font-medium'>
                                    {t('admin.showcases.publications.revision', {
                                        revision: publication.revision
                                    })}
                                </span>
                                {publication.active ? (
                                    <span className='inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-1 text-xs text-emerald-700 dark:text-emerald-300'>
                                        <CheckCircle2 className='h-3 w-3' />
                                        {t('admin.showcases.publications.active')}
                                    </span>
                                ) : null}
                            </div>
                            <p
                                className='text-muted-foreground mt-1 truncate font-mono text-xs'
                                data-i18n-skip='true'>
                                {publication.catalogRevision}
                            </p>
                            <p className='text-muted-foreground mt-1 text-xs'>
                                {formatDateTime(publication.publishedAt)}
                            </p>
                        </div>
                        {!publication.active ? (
                            <Button
                                variant='outline'
                                size='sm'
                                disabled={!canWrite || Boolean(busyKey)}
                                onClick={() => onRequestRollback(publication)}>
                                <RotateCcw />
                                {t('admin.showcases.rollback')}
                            </Button>
                        ) : null}
                    </div>
                ))}
                {detail.publications.length === 0 ? (
                    <div className='border-border text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm'>
                        {t('admin.showcases.publications.empty')}
                    </div>
                ) : null}
            </CardContent>
        </Card>
    );
}
