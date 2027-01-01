'use client';

import {
    AccountErrorState,
    AccountLoadingState,
    AccountMetricBand,
    AccountPageHeader,
    useAccountErrorMessage
} from '@/components/account/account-page-elements';
import { useAppLanguage } from '@/components/app-language-provider';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { accountFetch, type AccountManagedTask } from '@/lib/account-client';
import { BadgeCheck, Ban, CircleAlert, ClipboardList, RefreshCw, RotateCcw } from 'lucide-react';
import * as React from 'react';

const ACTIVE_STATUSES = new Set([
    'submitting',
    'submitted',
    'accepted',
    'queued',
    'running',
    'provider_processing',
    'downloading_result',
    'retry_scheduled',
    'cancelling'
]);

function progressPercent(task: AccountManagedTask): number | null {
    const value = Number(task.progress.percent);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
}

function statusKey(status: string): string {
    const allowed = [
        'submitting',
        'submitted',
        'accepted',
        'queued',
        'running',
        'provider_processing',
        'downloading_result',
        'succeeded',
        'failed',
        'retry_scheduled',
        'cancelling',
        'cancelled',
        'retained',
        'expired'
    ];
    return allowed.includes(status) ? `account.tasks.status.${status}` : 'account.common.unknown';
}

export function AccountTasksPage() {
    const { t, formatDateTime, formatNumber } = useAppLanguage();
    const errorMessage = useAccountErrorMessage();
    const [tasks, setTasks] = React.useState<AccountManagedTask[]>([]);
    const [loading, setLoading] = React.useState(true);
    const [actionTaskId, setActionTaskId] = React.useState('');
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');

    const load = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const result = await accountFetch<{ tasks: AccountManagedTask[] }>('/api/account/tasks');
            setTasks(result.tasks);
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setLoading(false);
        }
    }, [errorMessage]);

    React.useEffect(() => {
        let cancelled = false;
        void accountFetch<{ tasks: AccountManagedTask[] }>('/api/account/tasks')
            .then((result) => {
                if (!cancelled) {
                    setTasks(result.tasks);
                    setError('');
                }
            })
            .catch((nextError) => {
                if (!cancelled) setError(errorMessage(nextError));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [errorMessage]);

    const control = async (task: AccountManagedTask, action: 'cancel' | 'retry') => {
        setActionTaskId(task.id);
        setError('');
        setNotice('');
        try {
            const result = await accountFetch<{ task: AccountManagedTask }>(
                `/api/account/tasks/${encodeURIComponent(task.id)}/${action}`,
                { method: 'POST' }
            );
            setTasks((current) => current.map((item) => (item.id === result.task.id ? result.task : item)));
            setNotice(t(action === 'cancel' ? 'account.tasks.cancelled' : 'account.tasks.retried'));
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setActionTaskId('');
        }
    };

    if (loading && tasks.length === 0) return <AccountLoadingState rows={7} />;
    if (error && tasks.length === 0) return <AccountErrorState message={error} onRetry={() => void load()} />;

    const active = tasks.filter((task) => ACTIVE_STATUSES.has(task.status)).length;
    const succeeded = tasks.filter((task) => task.status === 'succeeded').length;
    const failed = tasks.filter((task) => task.status === 'failed').length;

    return (
        <div className='space-y-6'>
            <AccountPageHeader
                title={t('account.tasks.title')}
                description={t('account.tasks.description')}
                actions={
                    <Button variant='outline' onClick={() => void load()} disabled={loading}>
                        <RefreshCw className={loading ? 'animate-spin' : undefined} />
                        {t('account.common.refresh')}
                    </Button>
                }
            />

            <AccountMetricBand
                items={[
                    { label: t('account.tasks.total'), value: formatNumber(tasks.length) },
                    { label: t('account.tasks.active'), value: formatNumber(active) },
                    { label: t('account.tasks.succeeded'), value: formatNumber(succeeded) },
                    { label: t('account.tasks.failed'), value: formatNumber(failed) }
                ]}
            />

            {notice ? (
                <Alert>
                    <BadgeCheck />
                    <AlertDescription>{notice}</AlertDescription>
                </Alert>
            ) : null}

            {tasks.length > 0 ? (
                <div className='divide-panel-divider border-panel-divider divide-y border-y'>
                    {tasks.map((task) => {
                        const percent = progressPercent(task);
                        const actionPending = actionTaskId === task.id;
                        return (
                            <article
                                key={task.id}
                                className='grid gap-4 py-5 xl:grid-cols-[minmax(15rem,1.3fr)_9rem_10rem_9rem_10rem_auto] xl:items-center'>
                                <div className='min-w-0'>
                                    <div className='flex flex-wrap items-center gap-2'>
                                        <span className='font-medium' data-i18n-skip>
                                            {task.rawModelId}
                                        </span>
                                        <span className='bg-panel-subtle rounded px-1.5 py-0.5 text-[10px] font-medium'>
                                            {t(statusKey(task.status))}
                                        </span>
                                    </div>
                                    <p className='text-muted-foreground mt-1 line-clamp-2 text-xs' data-i18n-skip>
                                        {task.promptPreview || task.clientTaskId}
                                    </p>
                                    {task.error ? (
                                        <p className='text-destructive mt-2 line-clamp-2 text-xs' data-i18n-skip>
                                            {task.error.message}
                                        </p>
                                    ) : null}
                                </div>
                                <div>
                                    <p className='text-muted-foreground text-xs'>{t('account.tasks.taskType')}</p>
                                    <p className='mt-1 text-sm font-medium' data-i18n-skip>
                                        {task.taskType}
                                    </p>
                                </div>
                                <div>
                                    <p className='text-muted-foreground text-xs'>{t('account.tasks.service')}</p>
                                    <p className='mt-1 truncate text-sm font-medium' data-i18n-skip>
                                        {task.taskServiceName || task.taskServiceId || '-'}
                                    </p>
                                </div>
                                <div>
                                    <p className='text-muted-foreground text-xs'>{t('account.tasks.progress')}</p>
                                    <div className='mt-2 flex items-center gap-2'>
                                        <div className='bg-panel-subtle h-1.5 min-w-16 flex-1 overflow-hidden rounded-full'>
                                            <div
                                                className='bg-foreground h-full rounded-full transition-[width]'
                                                style={{
                                                    width: `${percent ?? (ACTIVE_STATUSES.has(task.status) ? 20 : task.status === 'succeeded' ? 100 : 0)}%`
                                                }}
                                            />
                                        </div>
                                        <span className='text-muted-foreground text-xs'>
                                            {percent === null ? '-' : `${formatNumber(percent)}%`}
                                        </span>
                                    </div>
                                </div>
                                <div>
                                    <p className='text-muted-foreground text-xs'>{t('account.tasks.createdAt')}</p>
                                    <p className='mt-1 text-sm'>
                                        {formatDateTime(task.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
                                    </p>
                                    <p className='text-muted-foreground mt-1 text-xs'>
                                        {t('account.tasks.attempt', {
                                            attempt: task.attempt,
                                            maxAttempts: task.maxAttempts
                                        })}
                                    </p>
                                </div>
                                <div className='flex justify-end gap-2'>
                                    {task.cancellable ? (
                                        <Button
                                            variant='outline'
                                            size='sm'
                                            onClick={() => void control(task, 'cancel')}
                                            disabled={actionPending}>
                                            <Ban />
                                            {t('account.tasks.cancel')}
                                        </Button>
                                    ) : null}
                                    {task.retryable ? (
                                        <Button
                                            variant='outline'
                                            size='sm'
                                            onClick={() => void control(task, 'retry')}
                                            disabled={actionPending}>
                                            <RotateCcw className={actionPending ? 'animate-spin' : undefined} />
                                            {t('account.tasks.retry')}
                                        </Button>
                                    ) : null}
                                </div>
                            </article>
                        );
                    })}
                </div>
            ) : (
                <div className='flex min-h-56 flex-col items-center justify-center text-center'>
                    <ClipboardList className='text-muted-foreground mb-3 size-8' />
                    <p className='text-sm font-medium'>{t('account.tasks.empty')}</p>
                </div>
            )}

            {error ? (
                <Alert variant='destructive'>
                    <CircleAlert />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            ) : null}
        </div>
    );
}
