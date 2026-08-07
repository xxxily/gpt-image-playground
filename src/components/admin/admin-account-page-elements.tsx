'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import * as React from 'react';

export function AdminAccountPageHeader({
    title,
    description,
    actions
}: {
    title: string;
    description: string;
    actions?: React.ReactNode;
}) {
    return (
        <header className='border-panel-divider flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between'>
            <div className='min-w-0'>
                <h1 className='text-2xl font-semibold'>{title}</h1>
                <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>{description}</p>
            </div>
            {actions ? <div className='flex shrink-0 flex-wrap gap-2'>{actions}</div> : null}
        </header>
    );
}

export function AdminAccountMetricBand({
    items
}: {
    items: Array<{ label: string; value: React.ReactNode; hint?: React.ReactNode }>;
}) {
    return (
        <dl className='border-panel-divider divide-panel-divider grid overflow-hidden border-y sm:grid-cols-2 sm:divide-x xl:grid-cols-4'>
            {items.map((item) => (
                <div
                    key={item.label}
                    className='border-panel-divider min-w-0 border-b px-1 py-5 last:border-b-0 sm:border-b-0 sm:px-5 first:sm:pl-0 last:sm:pr-0'>
                    <dt className='text-muted-foreground text-xs font-medium'>{item.label}</dt>
                    <dd className='mt-2 truncate text-xl font-semibold'>{item.value}</dd>
                    {item.hint ? <div className='text-muted-foreground mt-1 truncate text-xs'>{item.hint}</div> : null}
                </div>
            ))}
        </dl>
    );
}

export function AdminAccountStatusBadge({
    label,
    tone = 'neutral'
}: {
    label: React.ReactNode;
    tone?: 'positive' | 'warning' | 'negative' | 'neutral' | 'info';
}) {
    const toneClass = {
        positive: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
        warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
        negative: 'bg-destructive/10 text-destructive',
        info: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
        neutral: 'bg-panel-subtle text-muted-foreground'
    }[tone];
    return <span className={cn('inline-flex rounded-md px-2 py-1 text-xs font-medium', toneClass)}>{label}</span>;
}

export function AdminAccountNotice({
    message,
    tone,
    onDismiss
}: {
    message: string;
    tone: 'success' | 'error';
    onDismiss?: () => void;
}) {
    const { t } = useAppLanguage();
    return (
        <Alert
            variant={tone === 'error' ? 'destructive' : 'default'}
            className={tone === 'success' ? 'border-emerald-500/30' : undefined}>
            {tone === 'success' ? <CircleCheck /> : <CircleAlert />}
            <AlertDescription>{message}</AlertDescription>
            {onDismiss ? (
                <Button
                    type='button'
                    variant='ghost'
                    size='icon'
                    className='absolute top-1.5 right-1.5 size-8'
                    onClick={onDismiss}
                    aria-label={t('admin.account.common.dismiss')}>
                    <X />
                </Button>
            ) : null}
        </Alert>
    );
}

export function AdminAccountLoadingState({ rows = 6 }: { rows?: number }) {
    return (
        <div className='space-y-3 py-6' aria-hidden='true'>
            {Array.from({ length: rows }, (_, index) => (
                <Skeleton key={index} className={cn('h-14 w-full', index === rows - 1 && 'w-4/5')} />
            ))}
        </div>
    );
}
