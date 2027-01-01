'use client';

import {
    AccountErrorState,
    AccountLoadingState,
    AccountMetricBand,
    AccountPageHeader,
    formatAccountQuota,
    useAccountErrorMessage
} from '@/components/account/account-page-elements';
import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
    accountFetch,
    type AccountPage,
    type AccountUsageLog,
    type AccountUsageStats,
    type AccountWallet
} from '@/lib/account-client';
import { ChevronLeft, ChevronRight, Filter, RefreshCw, Search, X } from 'lucide-react';
import * as React from 'react';

type UsageFilters = {
    model: string;
    type: string;
    requestId: string;
    startTime: string;
    endTime: string;
};

type UsageData = {
    logs: AccountPage<AccountUsageLog>;
    stats: AccountUsageStats;
    wallet: AccountWallet;
};

const EMPTY_FILTERS: UsageFilters = { model: '', type: '', requestId: '', startTime: '', endTime: '' };

function modelName(value: unknown): string {
    if (typeof value === 'string') return value.trim();
    if (!value || typeof value !== 'object') return '';
    const source = value as Record<string, unknown>;
    for (const key of ['id', 'model', 'name', 'model_name']) {
        if (typeof source[key] === 'string' && source[key].trim()) return source[key].trim();
    }
    return '';
}

function queryFor(filters: UsageFilters, page: number): string {
    const query = new URLSearchParams({ p: String(page), page_size: '25' });
    if (filters.model) query.set('model_name', filters.model);
    if (filters.type) query.set('type', filters.type);
    if (filters.requestId.trim()) query.set('request_id', filters.requestId.trim());
    if (filters.startTime)
        query.set('start_timestamp', String(Math.floor(new Date(filters.startTime).getTime() / 1000)));
    if (filters.endTime) query.set('end_timestamp', String(Math.floor(new Date(filters.endTime).getTime() / 1000)));
    return query.toString();
}

function logTypeKey(value: string): string {
    return (
        {
            '1': 'account.usage.type.topup',
            '2': 'account.usage.type.consume',
            '3': 'account.usage.type.manage',
            '4': 'account.usage.type.system',
            '5': 'account.usage.type.error',
            '6': 'account.usage.type.refund',
            '7': 'account.usage.type.login'
        }[value] || 'account.usage.type.unknown'
    );
}

async function fetchAccountUsageBundle(query: string): Promise<{ data: UsageData; models: string[] }> {
    const [logs, statsResult, walletResult, modelResult] = await Promise.all([
        accountFetch<AccountPage<AccountUsageLog>>(`/api/account/usage/logs?${query}`),
        accountFetch<{ stats: AccountUsageStats }>(`/api/account/usage/stats?${query}`),
        accountFetch<{ wallet: AccountWallet }>('/api/account/wallet'),
        accountFetch<{ models: unknown[] }>('/api/account/models')
    ]);
    return {
        data: { logs, stats: statsResult.stats, wallet: walletResult.wallet },
        models: Array.from(new Set(modelResult.models.map(modelName).filter(Boolean))).sort((left, right) =>
            left.localeCompare(right)
        )
    };
}

export function AccountUsagePage() {
    const { t, formatDateTime, formatNumber } = useAppLanguage();
    const errorMessage = useAccountErrorMessage();
    const [filters, setFilters] = React.useState<UsageFilters>(EMPTY_FILTERS);
    const [appliedFilters, setAppliedFilters] = React.useState<UsageFilters>(EMPTY_FILTERS);
    const [page, setPage] = React.useState(1);
    const [data, setData] = React.useState<UsageData | null>(null);
    const [models, setModels] = React.useState<string[]>([]);
    const [loadedQuery, setLoadedQuery] = React.useState('');
    const [manualLoading, setManualLoading] = React.useState(false);
    const [error, setError] = React.useState('');
    const activeQuery = queryFor(appliedFilters, page);
    const loading = manualLoading || loadedQuery !== activeQuery;

    const load = React.useCallback(async () => {
        setManualLoading(true);
        setError('');
        try {
            const result = await fetchAccountUsageBundle(activeQuery);
            setData(result.data);
            setModels(result.models);
            setError('');
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setLoadedQuery(activeQuery);
            setManualLoading(false);
        }
    }, [activeQuery, errorMessage]);

    React.useEffect(() => {
        let cancelled = false;
        void fetchAccountUsageBundle(activeQuery)
            .then((result) => {
                if (cancelled) return;
                setData(result.data);
                setModels(result.models);
                setError('');
            })
            .catch((nextError) => {
                if (!cancelled) setError(errorMessage(nextError));
            })
            .finally(() => {
                if (!cancelled) {
                    setLoadedQuery(activeQuery);
                    setManualLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [activeQuery, errorMessage]);

    const applyFilters = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setPage(1);
        setAppliedFilters(filters);
    };

    const clearFilters = () => {
        setFilters(EMPTY_FILTERS);
        setAppliedFilters(EMPTY_FILTERS);
        setPage(1);
    };

    if (loading && !data) return <AccountLoadingState rows={8} />;
    if (error && !data) return <AccountErrorState message={error} onRetry={() => void load()} />;
    if (!data) return null;

    const pageCount = Math.max(1, Math.ceil(data.logs.total / data.logs.pageSize));

    return (
        <div className='space-y-6'>
            <AccountPageHeader
                title={t('account.usage.title')}
                description={t('account.usage.description')}
                actions={
                    <Button variant='outline' onClick={() => void load()} disabled={loading}>
                        <RefreshCw className={loading ? 'animate-spin' : undefined} />
                        {t('account.common.refresh')}
                    </Button>
                }
            />

            <AccountMetricBand
                items={[
                    {
                        label: t('account.usage.totalCost'),
                        value: formatAccountQuota(data.wallet, data.stats.quota, formatNumber)
                    },
                    { label: t('account.usage.rpm'), value: formatNumber(data.stats.rpm) },
                    { label: t('account.usage.tpm'), value: formatNumber(data.stats.tpm) },
                    { label: t('account.usage.total'), value: formatNumber(data.logs.total) }
                ]}
            />

            <form
                onSubmit={applyFilters}
                className='border-panel-divider grid gap-3 border-b pb-5 sm:grid-cols-2 xl:grid-cols-5'>
                <div className='space-y-2'>
                    <Label>{t('account.usage.model')}</Label>
                    <Select
                        value={filters.model || '__all__'}
                        onValueChange={(value) =>
                            setFilters((current) => ({ ...current, model: value === '__all__' ? '' : value }))
                        }>
                        <SelectTrigger className='w-full'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='__all__'>{t('account.usage.allModels')}</SelectItem>
                            {models.map((model) => (
                                <SelectItem key={model} value={model} data-i18n-skip>
                                    {model}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className='space-y-2'>
                    <Label>{t('account.usage.type')}</Label>
                    <Select
                        value={filters.type || '__all__'}
                        onValueChange={(value) =>
                            setFilters((current) => ({ ...current, type: value === '__all__' ? '' : value }))
                        }>
                        <SelectTrigger className='w-full'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='__all__'>{t('account.usage.allTypes')}</SelectItem>
                            {['1', '2', '3', '4', '5', '6', '7'].map((type) => (
                                <SelectItem key={type} value={type}>
                                    {t(logTypeKey(type))}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className='space-y-2'>
                    <Label htmlFor='account-usage-request-id'>{t('account.usage.requestId')}</Label>
                    <Input
                        id='account-usage-request-id'
                        value={filters.requestId}
                        placeholder={t('account.usage.requestIdPlaceholder')}
                        onChange={(event) => setFilters((current) => ({ ...current, requestId: event.target.value }))}
                    />
                </div>
                <div className='space-y-2'>
                    <Label htmlFor='account-usage-start'>{t('account.usage.startTime')}</Label>
                    <Input
                        id='account-usage-start'
                        type='datetime-local'
                        value={filters.startTime}
                        onChange={(event) => setFilters((current) => ({ ...current, startTime: event.target.value }))}
                    />
                </div>
                <div className='space-y-2'>
                    <Label htmlFor='account-usage-end'>{t('account.usage.endTime')}</Label>
                    <Input
                        id='account-usage-end'
                        type='datetime-local'
                        value={filters.endTime}
                        onChange={(event) => setFilters((current) => ({ ...current, endTime: event.target.value }))}
                    />
                </div>
                <div className='flex flex-wrap gap-2 sm:col-span-2 xl:col-span-5'>
                    <Button type='submit'>
                        <Search />
                        {t('account.usage.applyFilters')}
                    </Button>
                    <Button type='button' variant='outline' onClick={clearFilters}>
                        <X />
                        {t('account.usage.clearFilters')}
                    </Button>
                </div>
            </form>

            {data.logs.items.length > 0 ? (
                <div className='min-w-0 overflow-x-auto'>
                    <div className='min-w-[940px]'>
                        <div className='text-muted-foreground border-panel-divider grid grid-cols-[10rem_8rem_minmax(11rem,1fr)_7rem_7rem_8rem_7rem_10rem] gap-3 border-b px-2 py-2 text-xs font-medium'>
                            <span>{t('account.usage.time')}</span>
                            <span>{t('account.usage.type')}</span>
                            <span>{t('account.usage.model')}</span>
                            <span>{t('account.usage.input')}</span>
                            <span>{t('account.usage.output')}</span>
                            <span>{t('account.usage.quota')}</span>
                            <span>{t('account.usage.duration')}</span>
                            <span>{t('account.usage.requestId')}</span>
                        </div>
                        <div className='divide-panel-divider divide-y'>
                            {data.logs.items.map((log) => (
                                <div
                                    key={log.id || `${log.createdAt}-${log.requestId}`}
                                    className='grid grid-cols-[10rem_8rem_minmax(11rem,1fr)_7rem_7rem_8rem_7rem_10rem] items-center gap-3 px-2 py-3 text-sm'>
                                    <span className='text-muted-foreground text-xs'>
                                        {log.createdAt
                                            ? formatDateTime(log.createdAt, { dateStyle: 'short', timeStyle: 'medium' })
                                            : '-'}
                                    </span>
                                    <span className='flex items-center gap-2 text-xs'>
                                        <span
                                            className={
                                                log.status === 'failed'
                                                    ? 'size-2 rounded-full bg-red-500'
                                                    : 'size-2 rounded-full bg-emerald-500'
                                            }
                                        />
                                        {t(logTypeKey(log.type))}
                                    </span>
                                    <div className='min-w-0'>
                                        <p className='truncate font-medium' data-i18n-skip>
                                            {log.model || '-'}
                                        </p>
                                        <p className='text-muted-foreground truncate text-xs' data-i18n-skip>
                                            {log.tokenName || log.group || '-'}
                                        </p>
                                    </div>
                                    <span>{formatNumber(log.inputTokens)}</span>
                                    <span>{formatNumber(log.outputTokens)}</span>
                                    <span>{formatAccountQuota(data.wallet, log.quota, formatNumber)}</span>
                                    <span className='text-muted-foreground text-xs'>
                                        {log.durationMs === null
                                            ? '-'
                                            : t('account.usage.seconds', {
                                                  seconds: formatNumber(log.durationMs / 1000, {
                                                      maximumFractionDigits: 2
                                                  })
                                              })}
                                    </span>
                                    <span className='truncate font-mono text-xs' title={log.requestId} data-i18n-skip>
                                        {log.requestId || '-'}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            ) : (
                <div className='flex min-h-52 flex-col items-center justify-center text-center'>
                    <Filter className='text-muted-foreground mb-3 size-8' />
                    <p className='text-sm font-medium'>{t('account.usage.empty')}</p>
                </div>
            )}

            <div className='border-panel-divider flex items-center justify-between border-t pt-4'>
                <p className='text-muted-foreground text-sm'>{t('account.common.page', { page })}</p>
                <div className='flex items-center gap-2'>
                    <Button
                        variant='outline'
                        size='icon'
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                        disabled={page <= 1 || loading}>
                        <ChevronLeft />
                        <span className='sr-only'>{t('account.common.previous')}</span>
                    </Button>
                    <Button
                        variant='outline'
                        size='icon'
                        onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                        disabled={page >= pageCount || loading}>
                        <ChevronRight />
                        <span className='sr-only'>{t('account.common.next')}</span>
                    </Button>
                </div>
            </div>

            {error ? <p className='text-destructive text-sm'>{error}</p> : null}
        </div>
    );
}
