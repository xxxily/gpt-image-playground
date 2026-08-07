'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { accountQuotaValue, type AccountWallet } from '@/lib/account-client';
import { cn } from '@/lib/utils';
import { CircleAlert, RefreshCw } from 'lucide-react';
import * as React from 'react';

export function AccountPageHeader({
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
                <p className='text-muted-foreground mt-2 max-w-2xl text-sm leading-6'>{description}</p>
            </div>
            {actions ? <div className='flex shrink-0 flex-wrap items-center gap-2'>{actions}</div> : null}
        </header>
    );
}

export function AccountMetricBand({
    items
}: {
    items: Array<{ label: string; value: React.ReactNode; hint?: React.ReactNode }>;
}) {
    return (
        <dl className='border-panel-divider divide-panel-divider mt-6 grid overflow-hidden border-y sm:grid-cols-2 sm:divide-x lg:grid-cols-4'>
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

export function AccountSectionHeader({
    title,
    description,
    action,
    className
}: {
    title: string;
    description?: string;
    action?: React.ReactNode;
    className?: string;
}) {
    return (
        <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between', className)}>
            <div>
                <h2 className='text-base font-semibold'>{title}</h2>
                {description ? <p className='text-muted-foreground mt-1 text-sm leading-6'>{description}</p> : null}
            </div>
            {action ? <div className='shrink-0'>{action}</div> : null}
        </div>
    );
}

export function AccountLoadingState({ rows = 4 }: { rows?: number }) {
    return (
        <div className='space-y-3 py-8' aria-hidden='true'>
            {Array.from({ length: rows }, (_, index) => (
                <Skeleton key={index} className={cn('h-12 w-full', index === rows - 1 && 'w-3/4')} />
            ))}
        </div>
    );
}

export function AccountErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
    const { t } = useAppLanguage();
    return (
        <div className='flex min-h-48 flex-col items-center justify-center px-4 text-center'>
            <CircleAlert className='text-muted-foreground mb-3 size-7' />
            <p className='max-w-md text-sm'>{message}</p>
            <Button variant='outline' className='mt-4' onClick={onRetry}>
                <RefreshCw />
                {t('account.common.retry')}
            </Button>
        </div>
    );
}

export function formatAccountQuota(
    wallet: AccountWallet,
    quota: number,
    formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string
): string {
    const displayType = wallet.quotaDisplayType.toLowerCase();
    const value = accountQuotaValue(quota, wallet);
    if (displayType === 'quota') return formatNumber(value, { maximumFractionDigits: 0 });
    const symbol = wallet.customCurrencySymbol || (displayType === 'cny' ? '¥' : '$');
    return `${symbol}${formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export function useAccountErrorMessage(): (error: unknown) => string {
    const { t } = useAppLanguage();
    return React.useCallback(
        (error: unknown) => {
            const candidate =
                error && typeof error === 'object' ? (error as { messageKey?: string; message?: string }) : {};
            if (!candidate.messageKey) return candidate.message || t('account.errors.upstream_error');
            const translated = t(candidate.messageKey);
            return translated === candidate.messageKey ? candidate.message || translated : translated;
        },
        [t]
    );
}
