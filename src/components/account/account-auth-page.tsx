'use client';

import { useAccountSession } from '@/components/account/account-session-provider';
import { TurnstileWidget } from '@/components/account/turnstile-widget';
import { useAppLanguage } from '@/components/app-language-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
    AccountClientError,
    accountFetch,
    getAccountClientRuntime,
    persistAccountLogin,
    type AccountAuthMethod,
    type AccountLoginPayload,
    type AccountOAuthStartPayload,
    type AccountPasskeyBeginPayload
} from '@/lib/account-client';
import { preparePasskeyRequestOptions, serializePasskeyAssertion } from '@/lib/passkey-client';
import {
    ArrowLeft,
    BadgeCheck,
    CircleAlert,
    Fingerprint,
    Github,
    KeyRound,
    Loader2,
    LockKeyhole,
    Mail,
    MessageCircle,
    RefreshCw,
    ScanLine,
    ShieldCheck,
    UserRound
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as React from 'react';

type AuthMode = 'login' | 'register';
type LegalKind = 'agreement' | 'privacy';
type RegisterPayload = { registered: boolean; authentication: AccountLoginPayload | null };
type OAuthMethod = 'github' | 'discord' | 'linuxdo' | 'oidc' | 'custom-oauth';

let telegramCallbackSequence = 0;

function safeNextPath(): string {
    if (typeof window === 'undefined') return '/account';
    const candidate = new URLSearchParams(window.location.search).get('next') || '';
    return candidate.startsWith('/') && !candidate.startsWith('//') ? candidate : '/account';
}

function legalText(value: unknown): string {
    const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    const raw = typeof source.content === 'string' ? source.content : typeof value === 'string' ? value : '';
    if (!raw || typeof window === 'undefined' || !/[<>]/u.test(raw)) return raw;
    return new DOMParser().parseFromString(raw, 'text/html').body.textContent || '';
}

function methodIcon(method: string) {
    if (method === 'passkey') return Fingerprint;
    if (method === 'github') return Github;
    if (method === 'telegram' || method === 'discord') return MessageCircle;
    if (method === 'wechat') return ScanLine;
    return ShieldCheck;
}

function externalMethodKey(method: AccountAuthMethod, index: number): string {
    return `${method.method}-${method.providerSlug || index}`;
}

function TelegramLoginDialog({
    open,
    botName,
    pending,
    onOpenChange,
    onAuthorization
}: {
    open: boolean;
    botName: string;
    pending: boolean;
    onOpenChange: (open: boolean) => void;
    onAuthorization: (authorization: unknown) => void;
}) {
    const { t } = useAppLanguage();
    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const callbackNameRef = React.useRef(`gptImageTelegramLogin${++telegramCallbackSequence}`);

    React.useEffect(() => {
        if (!open || !botName || !containerRef.current) return;
        const callbackName = callbackNameRef.current;
        const targetWindow = window as typeof window & Record<string, unknown>;
        const container = containerRef.current;
        targetWindow[callbackName] = onAuthorization;
        const script = document.createElement('script');
        script.src = 'https://telegram.org/js/telegram-widget.js?22';
        script.async = true;
        script.dataset.telegramLogin = botName.replace(/^@/u, '');
        script.dataset.size = 'large';
        script.dataset.radius = '8';
        script.dataset.userpic = 'false';
        script.dataset.onauth = `${callbackName}(user)`;
        container.replaceChildren(script);
        return () => {
            delete targetWindow[callbackName];
            container.replaceChildren();
        };
    }, [botName, onAuthorization, open]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='max-w-sm'>
                <DialogHeader>
                    <DialogTitle>{t('account.auth.telegramTitle')}</DialogTitle>
                    <DialogDescription>{t('account.auth.telegramDescription')}</DialogDescription>
                </DialogHeader>
                <div className='bg-panel-subtle flex min-h-24 items-center justify-center rounded-lg p-4'>
                    {pending ? <Loader2 className='text-muted-foreground size-5 animate-spin' /> : null}
                    <div ref={containerRef} className={pending ? 'hidden' : ''} />
                </div>
            </DialogContent>
        </Dialog>
    );
}

function LegalDocumentDialog({
    kind,
    open,
    onOpenChange
}: {
    kind: LegalKind;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const { t } = useAppLanguage();
    const [resultState, setResultState] = React.useState<{
        kind: LegalKind;
        content: string;
        error: string;
    } | null>(null);
    const title = t(kind === 'agreement' ? 'account.auth.userAgreement' : 'account.auth.privacyPolicy');
    const loading = open && resultState?.kind !== kind;
    const content = resultState?.kind === kind ? resultState.content : '';
    const error = resultState?.kind === kind ? resultState.error : '';

    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        const path = kind === 'agreement' ? '/api/account/legal/agreement' : '/api/account/legal/privacy';
        void accountFetch<Record<string, unknown>>(path)
            .then((result) => {
                if (cancelled) return;
                const value = kind === 'agreement' ? result.agreement : result.privacyPolicy;
                setResultState({ kind, content: legalText(value), error: '' });
            })
            .catch((nextError: unknown) => {
                if (cancelled) return;
                setResultState({
                    kind,
                    content: '',
                    error:
                        nextError instanceof AccountClientError
                            ? t(nextError.messageKey)
                            : t('account.errors.upstream_error')
                });
            });
        return () => {
            cancelled = true;
        };
    }, [kind, open, t]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='max-w-2xl'>
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription data-i18n-skip>{error || undefined}</DialogDescription>
                </DialogHeader>
                <div className='border-panel-divider bg-panel-subtle max-h-[60dvh] overflow-y-auto rounded-md border px-4 py-3'>
                    <p className='text-sm leading-7 whitespace-pre-wrap' data-i18n-skip={Boolean(content)}>
                        {loading ? t('account.auth.legalLoading') : content || t('account.auth.legalEmpty')}
                    </p>
                </div>
            </DialogContent>
        </Dialog>
    );
}

export function AccountAuthPage() {
    const { t } = useAppLanguage();
    const { state, capabilities, setAuthenticatedUser, refresh } = useAccountSession();
    const router = useRouter();
    const [mode, setMode] = React.useState<AuthMode>('login');
    const [username, setUsername] = React.useState('');
    const [password, setPassword] = React.useState('');
    const [email, setEmail] = React.useState('');
    const [verificationCode, setVerificationCode] = React.useState('');
    const [affiliateCode, setAffiliateCode] = React.useState('');
    const [agreementAccepted, setAgreementAccepted] = React.useState(false);
    const [privacyAccepted, setPrivacyAccepted] = React.useState(false);
    const [turnstileToken, setTurnstileToken] = React.useState('');
    const [turnstileKey, setTurnstileKey] = React.useState(0);
    const [flowId, setFlowId] = React.useState('');
    const [twoFactorCode, setTwoFactorCode] = React.useState('');
    const [isSubmitting, setIsSubmitting] = React.useState(false);
    const [isSendingCode, setIsSendingCode] = React.useState(false);
    const [cooldown, setCooldown] = React.useState(0);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [legalKind, setLegalKind] = React.useState<LegalKind>('agreement');
    const [legalOpen, setLegalOpen] = React.useState(false);
    const [activeExternalMethod, setActiveExternalMethod] = React.useState('');
    const [wechatOpen, setWechatOpen] = React.useState(false);
    const [wechatCode, setWechatCode] = React.useState('');
    const [telegramOpen, setTelegramOpen] = React.useState(false);
    const runtime = getAccountClientRuntime();

    React.useEffect(() => {
        if (state === 'authenticated') router.replace(safeNextPath());
    }, [router, state]);

    React.useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const authError = params.get('authError');
        if (!authError) return;
        const knownCodes = new Set([
            'integration_unavailable',
            'integration_incompatible',
            'authentication_required',
            'invalid_credentials',
            'upstream_rate_limited',
            'upstream_forbidden',
            'callback_not_configured',
            'invalid_request',
            'conflict',
            'upstream_error'
        ]);
        const message = t(`account.errors.${knownCodes.has(authError) ? authError : 'upstream_error'}`);
        params.delete('authError');
        const search = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}`);
        const frameId = window.requestAnimationFrame(() => setError(message));
        return () => window.cancelAnimationFrame(frameId);
    }, [t]);

    React.useEffect(() => {
        if (cooldown <= 0) return;
        const timer = window.setInterval(() => setCooldown((current) => Math.max(0, current - 1)), 1000);
        return () => window.clearInterval(timer);
    }, [cooldown]);

    const passwordMethod = capabilities?.authMethods.find((method) => method.method === 'password');
    const passwordReady = passwordMethod?.state === 'ready';
    const registrationReady = Boolean(
        capabilities?.registerEnabled && capabilities.passwordRegisterEnabled && passwordReady
    );
    const turnstileRequired = Boolean(capabilities?.turnstileEnabled && capabilities.turnstileSiteKey);
    const emailVerificationRequired = Boolean(capabilities?.emailVerificationEnabled);
    const otherMethods = (capabilities?.authMethods || []).filter(
        (method) => method.method !== 'password' && method.enabledByUpstream
    );
    const legalConsentReady = Boolean(
        (!capabilities?.userAgreementEnabled || agreementAccepted) &&
        (!capabilities?.privacyPolicyEnabled || privacyAccepted)
    );
    const externalRuntimeReady = runtime === 'web';

    const resetTurnstile = React.useCallback(() => {
        setTurnstileToken('');
        setTurnstileKey((current) => current + 1);
    }, []);

    const errorMessage = React.useCallback(
        (nextError: unknown) => {
            if (!(nextError instanceof AccountClientError)) return t('account.errors.upstream_error');
            const translated = t(nextError.messageKey);
            return translated === nextError.messageKey ? nextError.message : translated;
        },
        [t]
    );

    const finishAuthentication = React.useCallback(
        async (payload: AccountLoginPayload) => {
            if (payload.kind === 'pending') {
                setFlowId(payload.flowId);
                setTwoFactorCode('');
                setError('');
                resetTurnstile();
                return;
            }
            await persistAccountLogin(payload);
            setAuthenticatedUser(payload.session.user);
            router.replace(safeNextPath());
        },
        [resetTurnstile, router, setAuthenticatedUser]
    );

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (isSubmitting || !passwordReady) return;
        setIsSubmitting(true);
        setError('');
        setNotice('');
        try {
            if (mode === 'login') {
                const payload = await accountFetch<AccountLoginPayload>('/api/account/auth/login', {
                    method: 'POST',
                    body: JSON.stringify({
                        username: username.trim(),
                        password,
                        turnstileToken: turnstileToken || undefined,
                        runtime: getAccountClientRuntime()
                    })
                });
                await finishAuthentication(payload);
                return;
            }
            const payload = await accountFetch<RegisterPayload>('/api/account/auth/register', {
                method: 'POST',
                body: JSON.stringify({
                    username: username.trim(),
                    password,
                    email: email.trim() || undefined,
                    verificationCode: verificationCode.trim() || undefined,
                    affiliateCode: affiliateCode.trim() || undefined,
                    turnstileToken: turnstileToken || undefined,
                    userAgreementAccepted: agreementAccepted,
                    privacyPolicyAccepted: privacyAccepted,
                    runtime: getAccountClientRuntime()
                })
            });
            if (payload.authentication) {
                await finishAuthentication(payload.authentication);
                return;
            }
            setMode('login');
            setNotice(t('account.auth.registrationSucceeded'));
            resetTurnstile();
        } catch (nextError) {
            setError(errorMessage(nextError));
            resetTurnstile();
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleTwoFactorSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (isSubmitting || !flowId) return;
        setIsSubmitting(true);
        setError('');
        try {
            const payload = await accountFetch<AccountLoginPayload>('/api/account/auth/2fa/verify', {
                method: 'POST',
                body: JSON.stringify({
                    flowId,
                    code: twoFactorCode.trim(),
                    runtime: getAccountClientRuntime()
                })
            });
            await finishAuthentication(payload);
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setIsSubmitting(false);
        }
    };

    const requireExternalLoginReady = React.useCallback(() => {
        if (!externalRuntimeReady) {
            setError(t('account.auth.externalRuntimeUnsupported'));
            return false;
        }
        if (!legalConsentReady) {
            setError(t('account.auth.externalConsentRequired'));
            return false;
        }
        setError('');
        setNotice('');
        return true;
    }, [externalRuntimeReady, legalConsentReady, t]);

    const handlePasskeyLogin = React.useCallback(async () => {
        if (!requireExternalLoginReady()) return;
        if (!window.PublicKeyCredential || !navigator.credentials) {
            setError(t('account.auth.passkeyUnsupported'));
            return;
        }
        setActiveExternalMethod('passkey');
        try {
            const begin = await accountFetch<AccountPasskeyBeginPayload>('/api/account/auth/passkey/begin', {
                method: 'POST',
                body: JSON.stringify({
                    nextPath: safeNextPath(),
                    userAgreementAccepted: agreementAccepted,
                    privacyPolicyAccepted: privacyAccepted,
                    runtime
                })
            });
            const credential = (await navigator.credentials.get({
                publicKey: preparePasskeyRequestOptions(begin.options)
            })) as PublicKeyCredential | null;
            if (!credential) {
                setNotice(t('account.auth.passkeyCancelled'));
                return;
            }
            const payload = await accountFetch<AccountLoginPayload>('/api/account/auth/passkey/finish', {
                method: 'POST',
                body: JSON.stringify({ flowId: begin.flowId, credential: serializePasskeyAssertion(credential) })
            });
            await finishAuthentication(payload);
        } catch (nextError) {
            if (nextError instanceof DOMException && nextError.name === 'NotAllowedError') {
                setNotice(t('account.auth.passkeyCancelled'));
            } else {
                setError(errorMessage(nextError));
            }
        } finally {
            setActiveExternalMethod('');
        }
    }, [
        agreementAccepted,
        errorMessage,
        finishAuthentication,
        privacyAccepted,
        requireExternalLoginReady,
        runtime,
        t
    ]);

    const handleOAuthLogin = React.useCallback(
        async (method: AccountAuthMethod) => {
            if (!requireExternalLoginReady()) return;
            const key = `${method.method}-${method.providerSlug || ''}`;
            setActiveExternalMethod(key);
            try {
                const payload = await accountFetch<AccountOAuthStartPayload>('/api/account/auth/oauth/start', {
                    method: 'POST',
                    body: JSON.stringify({
                        method: method.method as OAuthMethod,
                        providerSlug: method.providerSlug,
                        affiliateCode: affiliateCode.trim() || undefined,
                        nextPath: safeNextPath(),
                        userAgreementAccepted: agreementAccepted,
                        privacyPolicyAccepted: privacyAccepted,
                        runtime
                    })
                });
                window.location.assign(payload.authorizeUrl);
            } catch (nextError) {
                setError(errorMessage(nextError));
                setActiveExternalMethod('');
            }
        },
        [affiliateCode, agreementAccepted, errorMessage, privacyAccepted, requireExternalLoginReady, runtime]
    );

    const handleWechatLogin = async () => {
        if (!wechatCode.trim() || activeExternalMethod) return;
        setActiveExternalMethod('wechat');
        setError('');
        try {
            const payload = await accountFetch<AccountLoginPayload>('/api/account/auth/wechat', {
                method: 'POST',
                body: JSON.stringify({
                    code: wechatCode.trim(),
                    userAgreementAccepted: agreementAccepted,
                    privacyPolicyAccepted: privacyAccepted,
                    runtime
                })
            });
            setWechatOpen(false);
            await finishAuthentication(payload);
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setActiveExternalMethod('');
        }
    };

    const handleTelegramAuthorization = React.useCallback(
        async (authorization: unknown) => {
            setActiveExternalMethod('telegram');
            setError('');
            try {
                const payload = await accountFetch<AccountLoginPayload>('/api/account/auth/telegram', {
                    method: 'POST',
                    body: JSON.stringify({
                        authorization,
                        userAgreementAccepted: agreementAccepted,
                        privacyPolicyAccepted: privacyAccepted,
                        runtime
                    })
                });
                setTelegramOpen(false);
                await finishAuthentication(payload);
            } catch (nextError) {
                setError(errorMessage(nextError));
            } finally {
                setActiveExternalMethod('');
            }
        },
        [agreementAccepted, errorMessage, finishAuthentication, privacyAccepted, runtime]
    );

    const handleExternalMethod = (method: AccountAuthMethod) => {
        if (method.state !== 'ready') {
            setError(
                t(
                    method.state === 'requires_configuration'
                        ? 'account.errors.callback_not_configured'
                        : 'account.auth.methodUnavailable'
                )
            );
            return;
        }
        if (method.method === 'passkey') {
            void handlePasskeyLogin();
            return;
        }
        if (method.method === 'wechat') {
            if (!requireExternalLoginReady()) return;
            setWechatOpen(true);
            return;
        }
        if (method.method === 'telegram') {
            if (!requireExternalLoginReady()) return;
            setTelegramOpen(true);
            return;
        }
        void handleOAuthLogin(method);
    };

    const handleSendVerification = async () => {
        if (isSendingCode || cooldown > 0 || !email.trim()) return;
        setIsSendingCode(true);
        setError('');
        setNotice('');
        try {
            await accountFetch('/api/account/auth/verification', {
                method: 'POST',
                body: JSON.stringify({ email: email.trim(), turnstileToken: turnstileToken || undefined })
            });
            setCooldown(60);
            setNotice(t('account.auth.verificationSent'));
            resetTurnstile();
        } catch (nextError) {
            setError(errorMessage(nextError));
            resetTurnstile();
        } finally {
            setIsSendingCode(false);
        }
    };

    const openLegal = (kind: LegalKind) => {
        setLegalKind(kind);
        setLegalOpen(true);
    };

    const loginValid = Boolean(username.trim() && password && (!turnstileRequired || turnstileToken));
    const registerValid = Boolean(
        registrationReady &&
        username.trim() &&
        password.length >= 8 &&
        (!emailVerificationRequired || (email.trim() && verificationCode.trim())) &&
        (!capabilities?.userAgreementEnabled || agreementAccepted) &&
        (!capabilities?.privacyPolicyEnabled || privacyAccepted) &&
        (!turnstileRequired || turnstileToken)
    );

    if (state === 'loading') {
        return (
            <main className='app-theme-scope bg-background flex min-h-dvh items-center justify-center px-4'>
                <Loader2
                    className='text-muted-foreground size-5 animate-spin'
                    aria-label={t('account.common.loading')}
                />
            </main>
        );
    }

    if (state === 'unavailable' || !capabilities?.configured) {
        return (
            <main className='app-theme-scope bg-background flex min-h-dvh items-center justify-center px-4'>
                <div className='w-full max-w-md text-center'>
                    <CircleAlert className='text-muted-foreground mx-auto mb-4 size-8' />
                    <h1 className='text-xl font-semibold'>{t('account.common.unavailable')}</h1>
                    <p className='text-muted-foreground mt-2 text-sm'>{t('account.auth.gatewayUnavailable')}</p>
                    <div className='mt-6 flex justify-center gap-2'>
                        <Button variant='outline' asChild>
                            <Link href='/'>
                                <ArrowLeft />
                                {t('account.shell.backWorkbench')}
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

    return (
        <div className='app-theme-scope bg-background min-h-dvh'>
            <header className='border-panel-divider border-b'>
                <div className='mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:px-6'>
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
                        <Button variant='ghost' size='icon' asChild title={t('account.shell.backWorkbench')}>
                            <Link href='/' aria-label={t('account.shell.backWorkbench')}>
                                <ArrowLeft />
                            </Link>
                        </Button>
                    </div>
                </div>
            </header>

            <main
                id='main-content'
                className='mx-auto grid min-h-[calc(100dvh-4rem)] w-full max-w-6xl lg:grid-cols-[minmax(0,0.8fr)_minmax(28rem,1fr)]'>
                <section className='border-panel-divider hidden border-r px-8 py-14 lg:flex lg:flex-col lg:justify-between'>
                    <div>
                        <div className='text-muted-foreground flex items-center gap-2 text-xs font-medium'>
                            <span className='size-2 rounded-full bg-emerald-500' aria-hidden='true' />
                            <span data-i18n-skip>{capabilities.systemName}</span>
                        </div>
                        <h1 className='mt-7 max-w-md text-3xl leading-tight font-semibold'>
                            {t('account.auth.title')}
                        </h1>
                        <p className='text-muted-foreground mt-4 max-w-md text-sm leading-6'>
                            {t('account.auth.subtitle')}
                        </p>
                    </div>
                    <dl className='border-panel-divider divide-panel-divider border-y text-sm'>
                        <div className='flex items-center justify-between gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.integration')}</dt>
                            <dd className='truncate font-medium' data-i18n-skip>
                                {capabilities.systemName}
                            </dd>
                        </div>
                        <div className='flex items-center justify-between gap-4 py-3'>
                            <dt className='text-muted-foreground'>{t('account.overview.serviceHealthy')}</dt>
                            <dd className='font-mono text-xs' data-i18n-skip>
                                {capabilities.version || capabilities.healthStatus}
                            </dd>
                        </div>
                    </dl>
                </section>

                <section className='flex min-w-0 items-center px-4 py-8 sm:px-8 lg:px-12 lg:py-14'>
                    <div className='mx-auto w-full max-w-md'>
                        <div className='mb-7 lg:hidden'>
                            <p className='text-muted-foreground text-xs font-medium' data-i18n-skip>
                                {capabilities.systemName}
                            </p>
                            <h1 className='mt-2 text-2xl font-semibold'>{t('account.auth.title')}</h1>
                            <p className='text-muted-foreground mt-2 text-sm leading-6'>{t('account.auth.subtitle')}</p>
                        </div>

                        {flowId ? (
                            <form onSubmit={handleTwoFactorSubmit} className='space-y-5'>
                                <div>
                                    <div className='bg-panel-subtle mb-4 flex size-10 items-center justify-center rounded-md'>
                                        <ShieldCheck className='size-5' />
                                    </div>
                                    <h2 className='text-xl font-semibold'>{t('account.auth.twoFactorTitle')}</h2>
                                    <p className='text-muted-foreground mt-2 text-sm leading-6'>
                                        {t('account.auth.twoFactorDescription')}
                                    </p>
                                </div>
                                <div className='space-y-2'>
                                    <Label htmlFor='account-two-factor-code'>{t('account.auth.twoFactorCode')}</Label>
                                    <Input
                                        id='account-two-factor-code'
                                        inputMode='numeric'
                                        autoComplete='one-time-code'
                                        value={twoFactorCode}
                                        onChange={(event) => setTwoFactorCode(event.target.value)}
                                        autoFocus
                                    />
                                </div>
                                {error ? (
                                    <Alert variant='destructive'>
                                        <CircleAlert />
                                        <AlertDescription>{error}</AlertDescription>
                                    </Alert>
                                ) : null}
                                <Button
                                    type='submit'
                                    className='w-full'
                                    disabled={isSubmitting || twoFactorCode.trim().length < 4}>
                                    {isSubmitting ? <Loader2 className='animate-spin' /> : <BadgeCheck />}
                                    {t(isSubmitting ? 'account.auth.verifying' : 'account.auth.verify')}
                                </Button>
                                <Button
                                    type='button'
                                    variant='ghost'
                                    className='w-full'
                                    onClick={() => {
                                        setFlowId('');
                                        setTwoFactorCode('');
                                        setError('');
                                    }}>
                                    <ArrowLeft />
                                    {t('account.auth.backToLogin')}
                                </Button>
                            </form>
                        ) : (
                            <Tabs
                                value={mode}
                                onValueChange={(value) => {
                                    setMode(value as AuthMode);
                                    setError('');
                                    setNotice('');
                                    resetTurnstile();
                                }}>
                                <TabsList className='mb-6 grid w-full grid-cols-2'>
                                    <TabsTrigger value='login'>{t('account.auth.loginTab')}</TabsTrigger>
                                    <TabsTrigger value='register' disabled={!registrationReady}>
                                        {t('account.auth.registerTab')}
                                    </TabsTrigger>
                                </TabsList>

                                <form onSubmit={handleSubmit} className='space-y-5'>
                                    <TabsContent value='login' className='space-y-5'>
                                        {!passwordReady ? (
                                            <Alert>
                                                <LockKeyhole />
                                                <AlertDescription>{t('account.auth.noPasswordLogin')}</AlertDescription>
                                            </Alert>
                                        ) : null}
                                        <div className='space-y-2'>
                                            <Label htmlFor='account-login-username'>
                                                <UserRound className='size-4' />
                                                {t('account.auth.username')}
                                            </Label>
                                            <Input
                                                id='account-login-username'
                                                autoComplete='username'
                                                placeholder={t('account.auth.usernamePlaceholder')}
                                                value={username}
                                                onChange={(event) => setUsername(event.target.value)}
                                            />
                                        </div>
                                        <div className='space-y-2'>
                                            <Label htmlFor='account-login-password'>
                                                <KeyRound className='size-4' />
                                                {t('account.auth.password')}
                                            </Label>
                                            <PasswordInput
                                                id='account-login-password'
                                                autoComplete='current-password'
                                                placeholder={t('account.auth.passwordPlaceholder')}
                                                value={password}
                                                onChange={(event) => setPassword(event.target.value)}
                                            />
                                            <div className='flex justify-end'>
                                                <Link
                                                    href='/account/forgot-password'
                                                    className='text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 rounded-sm text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none'>
                                                    {t('account.auth.forgotPassword')}
                                                </Link>
                                            </div>
                                        </div>
                                    </TabsContent>

                                    <TabsContent value='register' className='space-y-5'>
                                        {!registrationReady ? (
                                            <Alert>
                                                <CircleAlert />
                                                <AlertDescription>
                                                    {t('account.auth.registrationClosed')}
                                                </AlertDescription>
                                            </Alert>
                                        ) : null}
                                        <div className='space-y-2'>
                                            <Label htmlFor='account-register-username'>
                                                <UserRound className='size-4' />
                                                {t('account.auth.username')}
                                            </Label>
                                            <Input
                                                id='account-register-username'
                                                autoComplete='username'
                                                placeholder={t('account.auth.usernamePlaceholder')}
                                                value={username}
                                                onChange={(event) => setUsername(event.target.value)}
                                            />
                                        </div>
                                        <div className='space-y-2'>
                                            <Label htmlFor='account-register-email'>
                                                <Mail className='size-4' />
                                                {t('account.auth.email')}
                                            </Label>
                                            <Input
                                                id='account-register-email'
                                                type='email'
                                                autoComplete='email'
                                                placeholder={t('account.auth.emailPlaceholder')}
                                                value={email}
                                                onChange={(event) => setEmail(event.target.value)}
                                                required={emailVerificationRequired}
                                            />
                                        </div>
                                        {emailVerificationRequired ? (
                                            <div className='space-y-2'>
                                                <Label htmlFor='account-register-verification'>
                                                    {t('account.auth.verificationCode')}
                                                </Label>
                                                <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-2'>
                                                    <Input
                                                        id='account-register-verification'
                                                        inputMode='numeric'
                                                        autoComplete='one-time-code'
                                                        placeholder={t('account.auth.verificationCodePlaceholder')}
                                                        value={verificationCode}
                                                        onChange={(event) => setVerificationCode(event.target.value)}
                                                    />
                                                    <Button
                                                        type='button'
                                                        variant='outline'
                                                        onClick={() => void handleSendVerification()}
                                                        disabled={
                                                            isSendingCode ||
                                                            cooldown > 0 ||
                                                            !email.trim() ||
                                                            (turnstileRequired && !turnstileToken)
                                                        }>
                                                        {isSendingCode ? (
                                                            <Loader2 className='animate-spin' />
                                                        ) : (
                                                            <Mail />
                                                        )}
                                                        {isSendingCode
                                                            ? t('account.auth.sendingVerificationCode')
                                                            : cooldown > 0
                                                              ? t('account.auth.verificationCooldown', {
                                                                    seconds: cooldown
                                                                })
                                                              : t(
                                                                    cooldown === 0 && verificationCode
                                                                        ? 'account.auth.resendVerificationCode'
                                                                        : 'account.auth.sendVerificationCode'
                                                                )}
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : null}
                                        <div className='space-y-2'>
                                            <Label htmlFor='account-register-password'>
                                                <KeyRound className='size-4' />
                                                {t('account.auth.password')}
                                            </Label>
                                            <PasswordInput
                                                id='account-register-password'
                                                autoComplete='new-password'
                                                placeholder={t('account.auth.passwordPlaceholder')}
                                                value={password}
                                                onChange={(event) => setPassword(event.target.value)}
                                            />
                                            <p className='text-muted-foreground text-xs'>
                                                {t('account.auth.passwordMinimum')}
                                            </p>
                                        </div>
                                        <div className='space-y-2'>
                                            <Label htmlFor='account-register-affiliate'>
                                                {t('account.auth.affiliateCode')}
                                            </Label>
                                            <Input
                                                id='account-register-affiliate'
                                                value={affiliateCode}
                                                onChange={(event) => setAffiliateCode(event.target.value)}
                                            />
                                        </div>
                                        {capabilities.userAgreementEnabled ? (
                                            <div className='flex items-start gap-2.5'>
                                                <Checkbox
                                                    id='account-register-agreement'
                                                    checked={agreementAccepted}
                                                    onCheckedChange={(checked) =>
                                                        setAgreementAccepted(checked === true)
                                                    }
                                                />
                                                <Label
                                                    htmlFor='account-register-agreement'
                                                    className='flex-wrap leading-5 font-normal'>
                                                    {t('account.auth.agreePrefix')}
                                                    <button
                                                        type='button'
                                                        className='font-medium underline underline-offset-4'
                                                        onClick={() => openLegal('agreement')}>
                                                        {t('account.auth.userAgreement')}
                                                    </button>
                                                </Label>
                                            </div>
                                        ) : null}
                                        {capabilities.privacyPolicyEnabled ? (
                                            <div className='flex items-start gap-2.5'>
                                                <Checkbox
                                                    id='account-register-privacy'
                                                    checked={privacyAccepted}
                                                    onCheckedChange={(checked) => setPrivacyAccepted(checked === true)}
                                                />
                                                <Label
                                                    htmlFor='account-register-privacy'
                                                    className='flex-wrap leading-5 font-normal'>
                                                    {t('account.auth.agreePrefix')}
                                                    <button
                                                        type='button'
                                                        className='font-medium underline underline-offset-4'
                                                        onClick={() => openLegal('privacy')}>
                                                        {t('account.auth.privacyPolicy')}
                                                    </button>
                                                </Label>
                                            </div>
                                        ) : null}
                                    </TabsContent>

                                    {turnstileRequired ? (
                                        <TurnstileWidget
                                            key={`${mode}-${turnstileKey}`}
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
                                        disabled={isSubmitting || (mode === 'login' ? !loginValid : !registerValid)}>
                                        {isSubmitting ? (
                                            <Loader2 className='animate-spin' />
                                        ) : mode === 'login' ? (
                                            <KeyRound />
                                        ) : (
                                            <UserRound />
                                        )}
                                        {t(
                                            isSubmitting
                                                ? mode === 'login'
                                                    ? 'account.auth.signingIn'
                                                    : 'account.auth.creatingAccount'
                                                : mode === 'login'
                                                  ? 'account.auth.signIn'
                                                  : 'account.auth.createAccount'
                                        )}
                                    </Button>
                                </form>
                            </Tabs>
                        )}

                        {otherMethods.length > 0 ? (
                            <div className='border-panel-divider mt-8 border-t pt-6'>
                                <div className='mb-4 flex items-center justify-between gap-3'>
                                    <p className='text-muted-foreground text-xs font-medium uppercase'>
                                        {t('account.auth.otherMethods')}
                                    </p>
                                    {!externalRuntimeReady ? (
                                        <span className='text-muted-foreground text-xs'>
                                            {t('account.auth.comingSoon')}
                                        </span>
                                    ) : null}
                                </div>
                                {capabilities.userAgreementEnabled || capabilities.privacyPolicyEnabled ? (
                                    <div className='bg-panel-subtle mb-4 space-y-3 rounded-lg p-3'>
                                        <p className='text-muted-foreground text-xs leading-5'>
                                            {t('account.auth.externalConsentDescription')}
                                        </p>
                                        {capabilities.userAgreementEnabled ? (
                                            <div className='flex items-start gap-2.5'>
                                                <Checkbox
                                                    id='account-external-agreement'
                                                    checked={agreementAccepted}
                                                    onCheckedChange={(checked) => setAgreementAccepted(checked === true)}
                                                />
                                                <Label
                                                    htmlFor='account-external-agreement'
                                                    className='flex-wrap leading-5 font-normal'>
                                                    {t('account.auth.agreePrefix')}
                                                    <button
                                                        type='button'
                                                        className='font-medium underline underline-offset-4'
                                                        onClick={() => openLegal('agreement')}>
                                                        {t('account.auth.userAgreement')}
                                                    </button>
                                                </Label>
                                            </div>
                                        ) : null}
                                        {capabilities.privacyPolicyEnabled ? (
                                            <div className='flex items-start gap-2.5'>
                                                <Checkbox
                                                    id='account-external-privacy'
                                                    checked={privacyAccepted}
                                                    onCheckedChange={(checked) => setPrivacyAccepted(checked === true)}
                                                />
                                                <Label
                                                    htmlFor='account-external-privacy'
                                                    className='flex-wrap leading-5 font-normal'>
                                                    {t('account.auth.agreePrefix')}
                                                    <button
                                                        type='button'
                                                        className='font-medium underline underline-offset-4'
                                                        onClick={() => openLegal('privacy')}>
                                                        {t('account.auth.privacyPolicy')}
                                                    </button>
                                                </Label>
                                            </div>
                                        ) : null}
                                    </div>
                                ) : null}
                                <div className='space-y-2'>
                                    {otherMethods.map((method, index) => {
                                        const Icon = methodIcon(method.method);
                                        const label =
                                            method.method === 'wechat'
                                                ? t('account.auth.methodWechat')
                                                : method.displayName || method.method;
                                        const methodKey = externalMethodKey(method, index);
                                        const pending =
                                            activeExternalMethod === methodKey || activeExternalMethod === method.method;
                                        const statusKey =
                                            method.state === 'ready'
                                                ? 'account.auth.methodReady'
                                                : method.state === 'requires_configuration'
                                                  ? 'account.auth.methodNeedsConfiguration'
                                                  : 'account.auth.methodUnavailable';
                                        return (
                                            <Button
                                                key={`${method.method}-${method.providerSlug || index}`}
                                                type='button'
                                                variant='outline'
                                                className='h-11 w-full justify-start gap-3 px-3'
                                                disabled={
                                                    Boolean(activeExternalMethod) ||
                                                    method.state !== 'ready' ||
                                                    !externalRuntimeReady
                                                }
                                                onClick={() => handleExternalMethod(method)}>
                                                {pending ? (
                                                    <Loader2 className='text-muted-foreground size-4 shrink-0 animate-spin' />
                                                ) : (
                                                    <Icon className='text-muted-foreground size-4 shrink-0' />
                                                )}
                                                <span
                                                    className='min-w-0 flex-1 truncate text-left text-sm font-medium'
                                                    data-i18n-skip>
                                                    {label}
                                                </span>
                                                <span className='text-muted-foreground text-xs'>{t(statusKey)}</span>
                                            </Button>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : null}
                    </div>
                </section>
            </main>

            <LegalDocumentDialog kind={legalKind} open={legalOpen} onOpenChange={setLegalOpen} />
            <Dialog
                open={wechatOpen}
                onOpenChange={(open) => {
                    setWechatOpen(open);
                    if (!open) setWechatCode('');
                }}>
                <DialogContent className='max-w-sm'>
                    <DialogHeader>
                        <DialogTitle>{t('account.auth.wechatTitle')}</DialogTitle>
                        <DialogDescription>{t('account.auth.wechatDescription')}</DialogDescription>
                    </DialogHeader>
                    {capabilities.wechatQrCodeUrl ? (
                        <div className='bg-panel-subtle flex justify-center rounded-lg p-4'>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={capabilities.wechatQrCodeUrl}
                                alt={t('account.auth.wechatQrAlt')}
                                className='max-h-44 max-w-full rounded-md object-contain'
                            />
                        </div>
                    ) : null}
                    <div className='space-y-2'>
                        <Label htmlFor='account-wechat-code'>{t('account.auth.wechatCode')}</Label>
                        <Input
                            id='account-wechat-code'
                            value={wechatCode}
                            onChange={(event) => setWechatCode(event.target.value)}
                            placeholder={t('account.auth.wechatCodePlaceholder')}
                            autoComplete='one-time-code'
                        />
                    </div>
                    <Button
                        type='button'
                        onClick={() => void handleWechatLogin()}
                        disabled={!wechatCode.trim() || activeExternalMethod === 'wechat'}>
                        {activeExternalMethod === 'wechat' ? <Loader2 className='animate-spin' /> : <ScanLine />}
                        {t(
                            activeExternalMethod === 'wechat'
                                ? 'account.auth.externalSigningIn'
                                : 'account.auth.wechatSubmit'
                        )}
                    </Button>
                </DialogContent>
            </Dialog>
            <TelegramLoginDialog
                open={telegramOpen}
                botName={capabilities.telegramBotName}
                pending={activeExternalMethod === 'telegram'}
                onOpenChange={setTelegramOpen}
                onAuthorization={(authorization) => void handleTelegramAuthorization(authorization)}
            />
        </div>
    );
}
