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
import { useAppLanguage } from '@/components/app-language-provider';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { accountFetch, type AccountWallet } from '@/lib/account-client';
import { copyTextToClipboard } from '@/lib/desktop-runtime';
import { BadgeCheck, Clipboard, Loader2, RefreshCw, TicketCheck, UsersRound, WalletCards } from 'lucide-react';
import * as React from 'react';

export function AccountWalletPage() {
    const { t, formatNumber } = useAppLanguage();
    const errorMessage = useAccountErrorMessage();
    const [wallet, setWallet] = React.useState<AccountWallet | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [redeeming, setRedeeming] = React.useState(false);
    const [code, setCode] = React.useState('');
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [copied, setCopied] = React.useState(false);

    const load = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const result = await accountFetch<{ wallet: AccountWallet }>('/api/account/wallet');
            setWallet(result.wallet);
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setLoading(false);
        }
    }, [errorMessage]);

    React.useEffect(() => {
        let cancelled = false;
        void accountFetch<{ wallet: AccountWallet }>('/api/account/wallet')
            .then((result) => {
                if (!cancelled) {
                    setWallet(result.wallet);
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

    const redeem = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!wallet || !code.trim() || redeeming) return;
        setRedeeming(true);
        setError('');
        setNotice('');
        try {
            const result = await accountFetch<{ addedQuota: number }>('/api/account/wallet/redeem', {
                method: 'POST',
                body: JSON.stringify({ code: code.trim() })
            });
            setNotice(
                t('account.wallet.redeemed', { amount: formatAccountQuota(wallet, result.addedQuota, formatNumber) })
            );
            setCode('');
            await load();
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setRedeeming(false);
        }
    };

    const copyAffiliateCode = async () => {
        if (!wallet?.affiliateCode) return;
        setCopied(await copyTextToClipboard(wallet.affiliateCode));
    };

    if (loading && !wallet) return <AccountLoadingState rows={7} />;
    if (error && !wallet) return <AccountErrorState message={error} onRetry={() => void load()} />;
    if (!wallet) return null;

    return (
        <div className='space-y-8'>
            <AccountPageHeader
                title={t('account.wallet.title')}
                description={t('account.wallet.description')}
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
                        label: t('account.wallet.balance'),
                        value: formatAccountQuota(wallet, wallet.quota, formatNumber)
                    },
                    {
                        label: t('account.wallet.totalUsed'),
                        value: formatAccountQuota(wallet, wallet.usedQuota, formatNumber)
                    },
                    { label: t('account.wallet.requests'), value: formatNumber(wallet.requestCount) },
                    {
                        label: t('account.wallet.affiliateQuota'),
                        value: formatAccountQuota(wallet, wallet.affiliateQuota, formatNumber)
                    }
                ]}
            />

            <section className='grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]'>
                <div>
                    <AccountSectionHeader
                        title={t('account.wallet.redeemTitle')}
                        description={t('account.wallet.redeemDescription')}
                    />
                    <form onSubmit={redeem} className='border-panel-divider mt-5 border-y py-5'>
                        <Label htmlFor='account-wallet-redeem'>{t('account.wallet.redeemCode')}</Label>
                        <div className='mt-2 flex flex-col gap-2 sm:flex-row'>
                            <Input
                                id='account-wallet-redeem'
                                value={code}
                                placeholder={t('account.wallet.redeemPlaceholder')}
                                onChange={(event) => setCode(event.target.value)}
                                className='flex-1'
                            />
                            <Button type='submit' disabled={!code.trim() || redeeming}>
                                {redeeming ? <Loader2 className='animate-spin' /> : <TicketCheck />}
                                {t(redeeming ? 'account.wallet.redeeming' : 'account.wallet.redeemAction')}
                            </Button>
                        </div>
                    </form>
                    {notice ? (
                        <Alert className='mt-4'>
                            <BadgeCheck />
                            <AlertDescription>{notice}</AlertDescription>
                        </Alert>
                    ) : null}
                    {error ? <p className='text-destructive mt-4 text-sm'>{error}</p> : null}
                </div>

                <div>
                    <AccountSectionHeader title={t('account.wallet.affiliateCode')} />
                    <div className='border-panel-divider mt-5 border-y py-5'>
                        {wallet.affiliateCode ? (
                            <div className='flex items-center gap-2'>
                                <div className='bg-panel-subtle flex size-10 shrink-0 items-center justify-center rounded-md'>
                                    <WalletCards className='size-5' />
                                </div>
                                <code className='min-w-0 flex-1 truncate font-mono text-sm' data-i18n-skip>
                                    {wallet.affiliateCode}
                                </code>
                                <Button
                                    type='button'
                                    variant='outline'
                                    size='icon'
                                    onClick={() => void copyAffiliateCode()}>
                                    {copied ? <BadgeCheck /> : <Clipboard />}
                                    <span className='sr-only'>
                                        {t(copied ? 'account.common.copied' : 'account.common.copy')}
                                    </span>
                                </Button>
                            </div>
                        ) : (
                            <p className='text-muted-foreground text-sm'>{t('account.wallet.noAffiliateCode')}</p>
                        )}
                        <div className='text-muted-foreground mt-5 flex items-center gap-2 text-sm'>
                            <UsersRound className='size-4' />
                            <span>{t('account.wallet.affiliateCount')}</span>
                            <span className='text-foreground ml-auto font-semibold'>
                                {formatNumber(wallet.affiliateCount)}
                            </span>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
