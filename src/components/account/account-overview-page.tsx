'use client';

import {
    AccountErrorState,
    AccountLoadingState,
    AccountMetricBand,
    AccountPageHeader,
    AccountSectionHeader,
    formatAccountQuota,
    useAccountErrorMessage
} from '@/components/account/account-page-elements';
import { useAccountSession } from '@/components/account/account-session-provider';
import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import {
    accountFetch,
    type AccountMePayload,
    type AccountPage,
    type AccountToken,
    type AccountWallet
} from '@/lib/account-client';
import { ArrowRight, CircleCheck, KeyRound, RefreshCw, WalletCards } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';

type OverviewData = {
    me: AccountMePayload;
    wallet: AccountWallet;
    tokens: AccountPage<AccountToken>;
};

export function AccountOverviewPage() {
    const { t, formatNumber } = useAppLanguage();
    const { setAuthenticatedUser } = useAccountSession();
    const errorMessage = useAccountErrorMessage();
    const [data, setData] = React.useState<OverviewData | null>(null);
    const [error, setError] = React.useState('');
    const [loading, setLoading] = React.useState(true);

    const load = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [me, walletResult, tokens] = await Promise.all([
                accountFetch<AccountMePayload>('/api/account/me'),
                accountFetch<{ wallet: AccountWallet }>('/api/account/wallet'),
                accountFetch<AccountPage<AccountToken>>('/api/account/tokens?pageSize=20')
            ]);
            setAuthenticatedUser(me.user);
            setData({ me, wallet: walletResult.wallet, tokens });
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setLoading(false);
        }
    }, [errorMessage, setAuthenticatedUser]);

    React.useEffect(() => {
        let cancelled = false;
        void Promise.all([
            accountFetch<AccountMePayload>('/api/account/me'),
            accountFetch<{ wallet: AccountWallet }>('/api/account/wallet'),
            accountFetch<AccountPage<AccountToken>>('/api/account/tokens?pageSize=20')
        ])
            .then(([me, walletResult, tokens]) => {
                if (cancelled) return;
                setAuthenticatedUser(me.user);
                setData({ me, wallet: walletResult.wallet, tokens });
                setError('');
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
    }, [errorMessage, setAuthenticatedUser]);

    if (loading && !data) return <AccountLoadingState rows={7} />;
    if (error && !data) return <AccountErrorState message={error} onRetry={() => void load()} />;
    if (!data) return null;

    const { me, wallet, tokens } = data;
    const defaultToken = tokens.items.find((token) => token.defaultForWorkbench);
    const healthy = me.integration.healthStatus === 'healthy';

    return (
        <div className='space-y-8'>
            <AccountPageHeader
                title={t('account.overview.title')}
                description={t('account.overview.description')}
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
                        label: t('account.overview.availableQuota'),
                        value: formatAccountQuota(wallet, wallet.quota, formatNumber)
                    },
                    {
                        label: t('account.overview.usedQuota'),
                        value: formatAccountQuota(wallet, wallet.usedQuota, formatNumber)
                    },
                    {
                        label: t('account.overview.requestCount'),
                        value: formatNumber(wallet.requestCount)
                    },
                    {
                        label: t('account.overview.group'),
                        value: me.user.group || '—'
                    }
                ]}
            />

            <section className='border-panel-divider border-b pb-8'>
                <AccountSectionHeader
                    title={t('account.overview.defaultKey')}
                    action={
                        <Button variant='ghost' asChild>
                            <Link href='/account/api-keys'>
                                {t('account.overview.openKeys')}
                                <ArrowRight />
                            </Link>
                        </Button>
                    }
                />
                <div className='mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
                    <div className='flex min-w-0 items-center gap-3'>
                        <span className='bg-panel-subtle flex size-10 shrink-0 items-center justify-center rounded-md'>
                            <KeyRound className='size-5' />
                        </span>
                        <div className='min-w-0'>
                            <p className='truncate text-sm font-medium' data-i18n-skip={Boolean(defaultToken)}>
                                {defaultToken?.name || t('account.overview.defaultKeyMissing')}
                            </p>
                            <p
                                className='text-muted-foreground truncate text-xs'
                                data-i18n-skip={Boolean(defaultToken)}>
                                {defaultToken
                                    ? t('account.overview.keyPrefix', { prefix: defaultToken.keyPrefix || '—' })
                                    : me.user.provisionState}
                            </p>
                        </div>
                    </div>
                    <span className='flex items-center gap-2 text-sm font-medium'>
                        <CircleCheck
                            className={defaultToken ? 'size-4 text-emerald-500' : 'text-muted-foreground size-4'}
                        />
                        {t(defaultToken ? 'account.overview.defaultKeyReady' : 'account.overview.defaultKeyMissing')}
                    </span>
                </div>
            </section>

            <section className='grid gap-8 lg:grid-cols-2'>
                <div>
                    <AccountSectionHeader title={t('account.overview.profile')} />
                    <dl className='border-panel-divider mt-4 divide-y border-y text-sm'>
                        <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.username')}</dt>
                            <dd className='truncate font-medium' data-i18n-skip>
                                {me.user.username}
                            </dd>
                        </div>
                        <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.email')}</dt>
                            <dd className='truncate font-medium' data-i18n-skip>
                                {me.user.email || '—'}
                            </dd>
                        </div>
                        <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.group')}</dt>
                            <dd className='truncate font-medium' data-i18n-skip>
                                {me.user.group || '—'}
                            </dd>
                        </div>
                    </dl>
                </div>

                <div>
                    <AccountSectionHeader
                        title={t('account.overview.integration')}
                        action={
                            <Button variant='ghost' asChild>
                                <Link href='/account/wallet'>
                                    <WalletCards />
                                    {t('account.overview.openWallet')}
                                </Link>
                            </Button>
                        }
                    />
                    <dl className='border-panel-divider mt-4 divide-y border-y text-sm'>
                        <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.integration')}</dt>
                            <dd className='truncate font-medium' data-i18n-skip>
                                {me.integration.name}
                            </dd>
                        </div>
                        <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.providerUrl')}</dt>
                            <dd className='truncate font-mono text-xs' data-i18n-skip>
                                {me.integration.publicBaseUrl}
                            </dd>
                        </div>
                        <div className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                            <dt className='text-muted-foreground'>
                                {t('account.overview.epoch', { epoch: me.integration.integrationEpoch })}
                            </dt>
                            <dd className='flex items-center gap-2 font-medium'>
                                <span
                                    className={
                                        healthy
                                            ? 'size-2 rounded-full bg-emerald-500'
                                            : 'size-2 rounded-full bg-amber-500'
                                    }
                                />
                                {t(healthy ? 'account.overview.serviceHealthy' : 'account.overview.serviceDegraded')}
                            </dd>
                        </div>
                    </dl>
                </div>
            </section>

            {error ? <p className='text-destructive text-sm'>{error}</p> : null}
        </div>
    );
}
