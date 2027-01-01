'use client';

import {
    AccountErrorState,
    AccountLoadingState,
    AccountPageHeader,
    useAccountErrorMessage
} from '@/components/account/account-page-elements';
import { useAppLanguage } from '@/components/app-language-provider';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { accountFetch, type AccountSessionSummary } from '@/lib/account-client';
import { BadgeCheck, Globe2, Loader2, MonitorSmartphone, RefreshCw, ShieldOff, Smartphone } from 'lucide-react';
import * as React from 'react';

function RuntimeIcon({ runtime }: { runtime: AccountSessionSummary['runtime'] }) {
    if (runtime === 'tauri-android') return <Smartphone className='size-5' />;
    if (runtime === 'tauri-desktop') return <MonitorSmartphone className='size-5' />;
    return <Globe2 className='size-5' />;
}

function runtimeLabelKey(runtime: AccountSessionSummary['runtime']): string {
    if (runtime === 'tauri-android') return 'account.security.runtime.android';
    if (runtime === 'tauri-desktop') return 'account.security.runtime.desktop';
    return 'account.security.runtime.web';
}

export function AccountSecurityPage() {
    const { t, formatDateTime } = useAppLanguage();
    const errorMessage = useAccountErrorMessage();
    const [sessions, setSessions] = React.useState<AccountSessionSummary[]>([]);
    const [selected, setSelected] = React.useState<AccountSessionSummary | null>(null);
    const [loading, setLoading] = React.useState(true);
    const [submitting, setSubmitting] = React.useState(false);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [dialogOpen, setDialogOpen] = React.useState(false);

    const load = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const result = await accountFetch<{ sessions: AccountSessionSummary[] }>('/api/account/sessions');
            setSessions(result.sessions);
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setLoading(false);
        }
    }, [errorMessage]);

    React.useEffect(() => {
        let cancelled = false;
        void accountFetch<{ sessions: AccountSessionSummary[] }>('/api/account/sessions')
            .then((result) => {
                if (!cancelled) {
                    setSessions(result.sessions);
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

    const revoke = async () => {
        if (!selected || selected.current) return;
        setSubmitting(true);
        setError('');
        setNotice('');
        try {
            await accountFetch('/api/account/sessions', {
                method: 'DELETE',
                body: JSON.stringify({ sessionId: selected.id })
            });
            setDialogOpen(false);
            setNotice(t('account.security.revoked'));
            await load();
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setSubmitting(false);
        }
    };

    const revokeOthers = async () => {
        setSubmitting(true);
        setError('');
        setNotice('');
        try {
            const result = await accountFetch<{ revokedCount: number }>('/api/account/sessions', {
                method: 'DELETE',
                body: JSON.stringify({ revokeOthers: true })
            });
            setNotice(t('account.security.revokedOthers', { count: result.revokedCount }));
            await load();
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setSubmitting(false);
        }
    };

    if (loading && sessions.length === 0) return <AccountLoadingState rows={6} />;
    if (error && sessions.length === 0) return <AccountErrorState message={error} onRetry={() => void load()} />;

    const otherActiveSessions = sessions.filter((session) => !session.current && session.status === 'active').length;

    return (
        <div className='space-y-6'>
            <AccountPageHeader
                title={t('account.security.title')}
                description={t('account.security.description')}
                actions={
                    <>
                        <Button
                            variant='outline'
                            onClick={() => void revokeOthers()}
                            disabled={submitting || otherActiveSessions === 0}>
                            <ShieldOff />
                            {t('account.security.revokeOthers')}
                        </Button>
                        <Button variant='outline' size='icon' onClick={() => void load()} disabled={loading}>
                            <RefreshCw className={loading ? 'animate-spin' : undefined} />
                            <span className='sr-only'>{t('account.common.refresh')}</span>
                        </Button>
                    </>
                }
            />

            {notice ? (
                <Alert>
                    <BadgeCheck />
                    <AlertDescription>{notice}</AlertDescription>
                </Alert>
            ) : null}

            <div className='divide-panel-divider border-panel-divider divide-y border-y'>
                {sessions.map((session) => (
                    <article
                        key={session.id}
                        className='grid gap-4 py-5 lg:grid-cols-[minmax(14rem,1.2fr)_repeat(3,minmax(9rem,0.7fr))_auto] lg:items-center'>
                        <div className='flex min-w-0 items-start gap-3'>
                            <span className='bg-panel-subtle flex size-10 shrink-0 items-center justify-center rounded-md'>
                                <RuntimeIcon runtime={session.runtime} />
                            </span>
                            <div className='min-w-0'>
                                <div className='flex flex-wrap items-center gap-2'>
                                    <h2 className='text-sm font-semibold'>{t(runtimeLabelKey(session.runtime))}</h2>
                                    {session.current ? (
                                        <span className='bg-foreground text-background rounded px-1.5 py-0.5 text-[10px] font-medium'>
                                            {t('account.security.currentSession')}
                                        </span>
                                    ) : null}
                                </div>
                                <p className='text-muted-foreground mt-1 truncate text-xs' data-i18n-skip>
                                    {session.userAgent || session.ip || session.id}
                                </p>
                            </div>
                        </div>
                        <div>
                            <p className='text-muted-foreground text-xs'>{t('account.security.loginMethod')}</p>
                            <p className='mt-1 truncate text-sm font-medium' data-i18n-skip>
                                {session.loginMethod || '-'}
                            </p>
                        </div>
                        <div>
                            <p className='text-muted-foreground text-xs'>{t('account.security.lastActive')}</p>
                            <p className='mt-1 text-sm'>
                                {formatDateTime(session.lastUsedAt, { dateStyle: 'medium', timeStyle: 'short' })}
                            </p>
                        </div>
                        <div>
                            <p className='text-muted-foreground text-xs'>{t('account.security.expires')}</p>
                            <p className='mt-1 text-sm'>
                                {formatDateTime(session.expiresAt, { dateStyle: 'medium', timeStyle: 'short' })}
                            </p>
                        </div>
                        <div className='flex justify-end'>
                            {!session.current && session.status === 'active' ? (
                                <Button
                                    variant='ghost'
                                    onClick={() => {
                                        setSelected(session);
                                        setDialogOpen(true);
                                    }}>
                                    <ShieldOff />
                                    {t('account.security.revoke')}
                                </Button>
                            ) : null}
                        </div>
                    </article>
                ))}
            </div>

            {!loading && sessions.length === 0 ? (
                <div className='flex min-h-48 items-center justify-center text-sm'>{t('account.security.empty')}</div>
            ) : null}

            {error ? <p className='text-destructive text-sm'>{error}</p> : null}

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('account.security.revokeTitle')}</DialogTitle>
                        <DialogDescription>{t('account.security.revokeDescription')}</DialogDescription>
                    </DialogHeader>
                    <p className='truncate font-mono text-xs' data-i18n-skip>
                        {selected?.userAgent || selected?.ip || selected?.id}
                    </p>
                    <DialogFooter>
                        <Button variant='outline' onClick={() => setDialogOpen(false)} disabled={submitting}>
                            {t('account.common.cancel')}
                        </Button>
                        <Button variant='destructive' onClick={() => void revoke()} disabled={submitting}>
                            {submitting ? <Loader2 className='animate-spin' /> : <ShieldOff />}
                            {t('account.security.revoke')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
