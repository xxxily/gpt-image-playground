'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ShowcaseAdminTopic } from '@/lib/server/showcase/types';
import { cn } from '@/lib/utils';
import { Search } from 'lucide-react';
import { SHOWCASE_TOPIC_STATUSES } from './helpers';
import { ShowcaseStatusBadge } from './showcase-status-badge';
import type { ShowcaseStatusFilter } from './types';

type ShowcaseTopicListCardProps = {
    totalCount: number;
    topics: ShowcaseAdminTopic[];
    selectedId: string;
    isCreating: boolean;
    search: string;
    statusFilter: ShowcaseStatusFilter;
    onSearchChange: (value: string) => void;
    onStatusFilterChange: (value: ShowcaseStatusFilter) => void;
    onSelectTopic: (topic: ShowcaseAdminTopic) => void;
};

export function ShowcaseTopicListCard({
    totalCount,
    topics,
    selectedId,
    isCreating,
    search,
    statusFilter,
    onSearchChange,
    onStatusFilterChange,
    onSelectTopic
}: ShowcaseTopicListCardProps) {
    const { t, formatDateTime } = useAppLanguage();

    return (
        <Card className='min-w-0 gap-4 py-4'>
            <CardHeader className='px-4'>
                <CardTitle>{t('admin.showcases.list.title')}</CardTitle>
                <CardDescription>{t('admin.showcases.list.description', { count: totalCount })}</CardDescription>
            </CardHeader>
            <CardContent className='space-y-3 px-4'>
                <div className='grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]'>
                    <label className='border-input bg-background flex h-9 items-center gap-2 rounded-md border px-3'>
                        <Search className='text-muted-foreground h-4 w-4 shrink-0' />
                        <input
                            value={search}
                            onChange={(event) => onSearchChange(event.target.value)}
                            placeholder={t('admin.showcases.search')}
                            className='min-w-0 flex-1 bg-transparent text-sm outline-none'
                        />
                    </label>
                    <select
                        value={statusFilter}
                        onChange={(event) => onStatusFilterChange(event.target.value as ShowcaseStatusFilter)}
                        className='border-input bg-background h-9 rounded-md border px-3 text-sm'>
                        <option value='all'>{t('admin.showcases.status.all')}</option>
                        {SHOWCASE_TOPIC_STATUSES.map((status) => (
                            <option key={status} value={status}>
                                {t(`admin.showcases.status.${status}`)}
                            </option>
                        ))}
                    </select>
                </div>
                <div className='grid max-h-[22rem] gap-2 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3'>
                    {topics.map((topic) => (
                        <button
                            key={topic.id}
                            type='button'
                            onClick={() => onSelectTopic(topic)}
                            className={cn(
                                'border-border bg-card hover:bg-muted/50 focus-visible:ring-ring/50 w-full rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
                                !isCreating && selectedId === topic.id && 'border-primary bg-primary/5'
                            )}>
                            <div className='flex items-start justify-between gap-2'>
                                <div className='min-w-0'>
                                    <p className='truncate text-sm font-semibold' data-i18n-skip='true'>
                                        {topic.draft.topic.title['zh-CN']}
                                    </p>
                                    <p className='text-muted-foreground mt-0.5 truncate text-xs' data-i18n-skip='true'>
                                        {topic.slug}
                                    </p>
                                </div>
                                <ShowcaseStatusBadge status={topic.status} />
                            </div>
                            <div className='text-muted-foreground mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs'>
                                <span>{t('admin.showcases.caseCount', { count: topic.draft.cases.length })}</span>
                                <span>{t('admin.showcases.draftRevision', { revision: topic.draftRevision })}</span>
                                <span>{formatDateTime(topic.updatedAt)}</span>
                            </div>
                        </button>
                    ))}
                    {topics.length === 0 ? (
                        <div className='border-border text-muted-foreground rounded-xl border border-dashed px-4 py-10 text-center text-sm sm:col-span-2 xl:col-span-3'>
                            {t('admin.showcases.list.empty')}
                        </div>
                    ) : null}
                </div>
            </CardContent>
        </Card>
    );
}
