'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { ShowcaseAdminTopic } from '@/lib/server/showcase/types';
import { cn } from '@/lib/utils';

type ShowcaseStatusBadgeProps = {
    status: ShowcaseAdminTopic['status'];
};

export function ShowcaseStatusBadge({ status }: ShowcaseStatusBadgeProps) {
    const { t } = useAppLanguage();
    const tone =
        status === 'published'
            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : status === 'scheduled'
              ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
              : status === 'archived'
                ? 'bg-muted text-muted-foreground'
                : status === 'unpublished'
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'bg-violet-500/10 text-violet-700 dark:text-violet-300';

    return (
        <span className={cn('inline-flex items-center rounded-md px-2 py-1 text-xs font-medium', tone)}>
            {t(`admin.showcases.status.${status}`)}
        </span>
    );
}
