'use client';

import { useAccountSession } from '@/components/account/account-session-provider';
import { TurnstileWidget } from '@/components/account/turnstile-widget';
import { useAppLanguage } from '@/components/app-language-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { AccountClientError, accountFetch } from '@/lib/account-client';
import { copyTextToClipboard } from '@/lib/desktop-runtime';
import {
    ArrowLeft,
    BadgeCheck,
    CircleAlert,
    Copy,
    KeyRound,
    Loader2,
    Mail,
    RefreshCw,
    ShieldCheck
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import * as React from 'react';

type PasswordResetMode = 'request' | 'confirm';

function useCountdown(initial = 0) {
    const [seconds, setSeconds] = React.useState(initial);
    React.useEffect(() => {
        if (seconds <= 0) return;
        const timer = window.setTimeout(() => setSeconds((value) => Math.max(0, value - 1)), 1000);
        return () => window.clearTimeout(timer);
    }, [seconds]);
    return [seconds, setSeconds] as const;
}

export function AccountPasswordResetPage({ mode }: { mode: PasswordResetMode }) {
    const { t } = useAppLanguage();
    const { state, capabilities, refresh } = useAccountSession();
    const [email, setEmail] = React.useState('');
    const [turnstileToken, setTurnstileToken] = React.useState('');
    const [turnstileKey, setTurnstileKey] = React.useState(0);
    const [password, setPassword] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [invalidLink, setInvalidLink] = React.useState(false);
    const [sessionRevocationIncomplete, setSessionRevocationIncomplete] = React.useState(false);
    const [requestCooldown, setRequestCooldown] = useCountdown();
    const [confirmCooldown, setConfirmCooldown] = useCountdown();

    React.useEffect(() => {
        if (mode !== 'confirm' || typeof window === 'undefined') return;
        const stateParam = new URLSearchParams(window.location.search).get('state');
        if (window.location.search) window.history.replaceState(window.history.state, '', window.location.pathname);
        if (stateParam === 'invalid' || stateParam === 'unavailable') {
            const frameId = window.requestAnimationFrame(() => setInvalidLink(true));
            return () => window.cancelAnimationFrame(frameId);
        }
    }, [mode]);

    const turnstileRequired = Boolean(capabilities?.turnstileEnabled && capabilities.turnstileSiteKey);

    const resetTurnstile = () => {
        setTurnstileToken('');
        setTurnstileKey((value) => value + 1);
    };

    const errorMessage = React.useCallback(
        (nextError: unknown) => {
            if (!(nextError instanceof AccountClientError)) return t('account.errors.upstream_error');
            const translated = t(nextError.messageKey);
            return translated === nextError.messageKey ? nextError.message : translated;
        },
        [t]
    );

    const requestReset = async (event: React.FormEvent) => {
        event.preventDefault();
        if (busy || requestCooldown > 0 || !email.trim() || (turnstileRequired && !turnstileToken)) return;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await accountFetch('/api/account/auth/password-reset/request', {
                method: 'POST',
                body: JSON.stringify({ email: email.trim(), turnstileToken: turnstileToken || undefined })
            });
            setNotice(t('account.auth.resetEmailSentDescription'));
            setRequestCooldown(60);
            resetTurnstile();
        } catch (nextError) {
            setError(errorMessage(nextError));
            resetTurnstile();
        } finally {
            setBusy(false);
        }
    };

    const confirmReset = async () => {
        if (busy || confirmCooldown > 0 || invalidLink || password) return;
        setBusy(true);
        setError('');
        try {
            const result = await accountFetch<{
                password: string;
                revokedSessionCount: number | null;
                sessionRevocationIncomplete: boolean;
            }>('/api/account/auth/password-reset/confirm', { method: 'POST' });
            setPassword(result.password);
            setSessionRevocationIncomplete(result.sessionRevocationIncomplete);
            setNotice(t('account.auth.resetSuccessDescription'));
            void refresh();
        } catch (nextError) {
            const code = nextError instanceof AccountClientError ? nextError.code : '';
            if (code === 'invalid_reset_link' || code === 'conflict') setInvalidLink(true);
            setError(errorMessage(nextError));
            setConfirmCooldown(30);
        } finally {
            setBusy(false);
        }
    };

    const copyPassword = async () => {
        if (!password) return;
        const copied = await copyTextToClipboard(password);
        if (copied) setNotice(t('account.auth.passwordCopied'));
    };

    if (state === 'loading') {
        return (
            <main
                id='main-content'
                className='app-theme-scope bg-background flex min-h-dvh items-center justify-center px-4'>
                <Loader2
                    className='text-muted-foreground size-5 animate-spin'
                    aria-label={t('account.common.loading')}
                />
            </main>
        );
    }

    if (state === 'unavailable' || !capabilities?.configured) {
        return (
            <main
                id='main-content'
                className='app-theme-scope bg-background flex min-h-dvh items-center justify-center px-4'>
                <div className='w-full max-w-md text-center'>
                    <CircleAlert className='text-muted-foreground mx-auto mb-4 size-8' />
                    <h1 className='text-xl font-semibold'>{t('account.common.unavailable')}</h1>
                    <p className='text-muted-foreground mt-2 text-sm'>{t('account.auth.gatewayUnavailable')}</p>
                    <div className='mt-6 flex justify-center gap-2'>
                        <Button variant='outline' asChild>
                            <Link href='/account/login'>
                                <ArrowLeft />
                                {t('account.auth.backToLogin')}
                            </Link>
                        </Button>
                        <Button onClick={() => void refresh()}>
                            <RefreshCw />
                            {t('account.common.retry')}
                        </Button>
                    </div>
                </div>
            </main>
        );
    }

    const title = t(
        mode === 'request'
            ? 'account.auth.forgotTitle'
            : password
              ? 'account.auth.resetSuccessTitle'
              : 'account.auth.resetTitle'
    );
    const description = t(
        mode === 'request'
            ? 'account.auth.forgotDescription'
            : password
              ? 'account.auth.resetSuccessDescription'
              : 'account.auth.resetDescription'
    );

    return (
        <div className='app-theme-scope bg-background min-h-dvh'>
            <header className='border-panel-divider border-b'>
                <div className='mx-auto flex h-16 w-full max-w-5xl items-center gap-3 px-4 sm:px-6'>
                    <Link
                        href='/'
                        className='focus-visible:ring-ring/50 flex min-w-0 items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'>
                        <span className='ring-border bg-card flex size-9 shrink-0 items-center justify-center rounded-lg shadow-sm ring-1'>
                            <Image src='/favicon.svg' alt='' aria-hidden='true' width={24} height={24} />
                        </span>
                        <span className='truncate text-sm font-semibold' data-i18n-skip>
                            GPT Image Playground
                        </span>
                    </Link>
                    <div className='ml-auto flex items-center gap-1'>
                        <ThemeToggle />
                        <IconButton
                            asChild
                            aria-label={t('account.auth.backToLogin')}
                            tooltip={t('account.auth.backToLogin')}>
                            <Link href='/account/login'>
                                <ArrowLeft />
                            </Link>
                        </IconButton>
                    </div>
                </div>
            </header>

            <main
                id='main-content'
                className='mx-auto grid min-h-[calc(100dvh-4rem)] w-full max-w-5xl lg:grid-cols-[minmax(0,0.8fr)_minmax(26rem,1fr)]'>
                <section className='border-panel-divider hidden border-r px-8 py-14 lg:flex lg:flex-col lg:justify-between'>
                    <div>
                        <div className='text-muted-foreground flex items-center gap-2 text-xs font-medium'>
                            <span className='size-2 rounded-full bg-emerald-500' aria-hidden='true' />
                            <span data-i18n-skip>{capabilities.systemName}</span>
                        </div>
                        <h1 className='mt-7 max-w-md text-3xl leading-tight font-semibold'>{title}</h1>
                        <p className='text-muted-foreground mt-4 max-w-md text-sm leading-6'>{description}</p>
                    </div>
                    <div className='border-panel-divider border-y py-4'>
                        <div className='flex items-start gap-3'>
                            <ShieldCheck className='text-muted-foreground mt-0.5 size-4 shrink-0' />
                            <p className='text-muted-foreground text-xs leading-5'>
                                {t('account.auth.resetGatewayNotice')}
                            </p>
                        </div>
                    </div>
                </section>

                <section className='flex min-w-0 items-center px-4 py-8 sm:px-8 lg:px-12 lg:py-14'>
                    <div className='mx-auto w-full max-w-md'>
                        <div className='mb-7 lg:hidden'>
                            <p className='text-muted-foreground text-xs font-medium' data-i18n-skip>
                                {capabilities.systemName}
                            </p>
                            <h1 className='mt-2 text-2xl font-semibold'>{title}</h1>
                            <p className='text-muted-foreground mt-2 text-sm leading-6'>{description}</p>
                        </div>

                        {mode === 'request' ? (
                            <form onSubmit={requestReset} className='space-y-5'>
                                <div className='space-y-2'>
                                    <Label htmlFor='account-reset-email'>
                                        <Mail className='size-4' />
                                        {t('account.auth.email')}
                                    </Label>
                                    <Input
                                        id='account-reset-email'
                                        type='email'
                                        autoComplete='email'
                                        value={email}
                                        onChange={(event) => setEmail(event.target.value)}
                                        placeholder={t('account.auth.emailPlaceholder')}
                                    />
                                </div>
                                {turnstileRequired ? (
                                    <TurnstileWidget
                                        key={turnstileKey}
                                        siteKey={capabilities.turnstileSiteKey}
                                        onTokenChange={setTurnstileToken}
                                    />
                                ) : null}
                                {error ? (
                                    <Alert variant='destructive'>
                                        <CircleAlert />
                                        <AlertDescription>{error}</AlertDescription>
                                    </Alert>
                                ) : null}
                                {notice ? (
                                    <Alert>
                                        <BadgeCheck />
                                        <AlertDescription>{notice}</AlertDescription>
                                    </Alert>
                                ) : null}
                                <Button
                                    type='submit'
                                    className='w-full'
                                    disabled={
                                        busy ||
                                        requestCooldown > 0 ||
                                        !email.trim() ||
                                        (turnstileRequired && !turnstileToken)
                                    }>
                                    {busy ? <Loader2 className='animate-spin' /> : <Mail />}
                                    {busy
                                        ? t('account.auth.sendingResetEmail')
                                        : requestCooldown > 0
                                          ? t('account.auth.resetEmailCooldown', { seconds: requestCooldown })
                                          : t('account.auth.sendResetEmail')}
                                </Button>
                                <Button variant='link' className='w-full' asChild>
                                    <Link href='/account/login'>{t('account.auth.backToLogin')}</Link>
                                </Button>
                            </form>
                        ) : invalidLink ? (
                            <div className='space-y-5'>
                                <Alert variant='destructive'>
                                    <CircleAlert />
                                    <AlertDescription>{t('account.auth.invalidResetLink')}</AlertDescription>
                                </Alert>
                                <Button className='w-full' asChild>
                                    <Link href='/account/forgot-password'>
                                        <Mail />
                                        {t('account.auth.requestNewReset')}
                                    </Link>
                                </Button>
                                <Button variant='link' className='w-full' asChild>
                                    <Link href='/account/login'>{t('account.auth.backToLogin')}</Link>
                                </Button>
                            </div>
                        ) : password ? (
                            <div className='space-y-5'>
                                <div className='space-y-2'>
                                    <Label htmlFor='account-generated-password'>
                                        {t('account.auth.generatedPassword')}
                                    </Label>
                                    <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
                                        <PasswordInput
                                            id='account-generated-password'
                                            readOnly
                                            value={password}
                                            className='font-mono'
                                            data-i18n-skip
                                        />
                                        <IconButton
                                            variant='subtle'
                                            aria-label={t('account.auth.copyPassword')}
                                            tooltip={t('account.auth.copyPassword')}
                                            onClick={() => void copyPassword()}>
                                            <Copy />
                                        </IconButton>
                                    </div>
                                </div>
                                <Alert>
                                    <KeyRound />
                                    <AlertDescription>{t('account.auth.generatedPasswordWarning')}</AlertDescription>
                                </Alert>
                                {sessionRevocationIncomplete ? (
                                    <Alert variant='destructive'>
                                        <CircleAlert />
                                        <AlertDescription>
                                            {t('account.auth.sessionRevocationIncomplete')}
                                        </AlertDescription>
                                    </Alert>
                                ) : null}
                                {notice ? (
                                    <Alert>
                                        <BadgeCheck />
                                        <AlertDescription>{notice}</AlertDescription>
                                    </Alert>
                                ) : null}
                                <Button className='w-full' asChild>
                                    <Link href='/account/login'>
                                        <ArrowLeft />
                                        {t('account.auth.backToLogin')}
                                    </Link>
                                </Button>
                            </div>
                        ) : (
                            <div className='space-y-5'>
                                {error ? (
                                    <Alert variant='destructive'>
                                        <CircleAlert />
                                        <AlertDescription>{error}</AlertDescription>
                                    </Alert>
                                ) : null}
                                <Button
                                    className='w-full'
                                    onClick={() => void confirmReset()}
                                    disabled={busy || confirmCooldown > 0}>
                                    {busy ? <Loader2 className='animate-spin' /> : <KeyRound />}
                                    {busy
                                        ? t('account.auth.resetting')
                                        : confirmCooldown > 0
                                          ? t('account.auth.resetEmailCooldown', { seconds: confirmCooldown })
                                          : t('account.auth.resetConfirm')}
                                </Button>
                                <Button variant='link' className='w-full' asChild>
                                    <Link href='/account/login'>{t('account.auth.backToLogin')}</Link>
                                </Button>
                            </div>
                        )}
                    </div>
                </section>
            </main>
        </div>
    );
}
