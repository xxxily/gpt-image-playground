'use client';

import {
    AccountErrorState,
    AccountLoadingState,
    AccountPageHeader,
    useAccountErrorMessage
} from '@/components/account/account-page-elements';
import { useAccountSession } from '@/components/account/account-session-provider';
import { TurnstileWidget } from '@/components/account/turnstile-widget';
import { useAppLanguage } from '@/components/app-language-provider';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { accountFetch, accountTimestamp, type AccountPage, type AccountToken } from '@/lib/account-client';
import { copyTextToClipboard } from '@/lib/desktop-runtime';
import {
    BadgeCheck,
    CircleAlert,
    Clipboard,
    Eye,
    KeyRound,
    Loader2,
    Pencil,
    Plus,
    RotateCcw,
    Star,
    Trash2
} from 'lucide-react';
import * as React from 'react';

type TokenDraft = {
    name: string;
    active: boolean;
    unlimitedQuota: boolean;
    remainQuota: string;
    noExpiry: boolean;
    expiredTime: string;
    group: string;
    modelLimitsEnabled: boolean;
    modelLimits: string;
    allowIps: string;
    makeDefault: boolean;
};

type StepUpAction = 'reveal' | 'default';

function csvValues(value: string): string[] {
    return value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
}

function dateTimeInputValue(value: number | null): string {
    if (!value || value === -1) return '';
    const timestamp = accountTimestamp(value);
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
}

function tokenDraft(token: AccountToken | null): TokenDraft {
    return {
        name: token?.name || '',
        active: token ? token.status !== 0 && token.status !== -1 : true,
        unlimitedQuota: token?.unlimitedQuota ?? true,
        remainQuota: token ? String(token.remainQuota) : '',
        noExpiry: !token?.expiredTime || token.expiredTime === -1,
        expiredTime: dateTimeInputValue(token?.expiredTime ?? null),
        group: token?.group || 'default',
        modelLimitsEnabled: token?.modelLimitsEnabled ?? false,
        modelLimits: token?.modelLimits.join(', ') || '',
        allowIps: token?.allowIps.join(', ') || '',
        makeDefault: token?.defaultForWorkbench ?? false
    };
}

function TokenFormDialogBody({
    token,
    submitting,
    error,
    onOpenChange,
    onSubmit
}: {
    token: AccountToken | null;
    submitting: boolean;
    error: string;
    onOpenChange: (open: boolean) => void;
    onSubmit: (draft: TokenDraft) => void;
}) {
    const { t } = useAppLanguage();
    const [draft, setDraft] = React.useState<TokenDraft>(() => tokenDraft(token));

    const update = <K extends keyof TokenDraft>(key: K, value: TokenDraft[K]) => {
        setDraft((current) => ({ ...current, [key]: value }));
    };

    const valid = Boolean(
        draft.name.trim() &&
        (draft.unlimitedQuota || Number.isFinite(Number(draft.remainQuota))) &&
        (draft.noExpiry || draft.expiredTime)
    );

    return (
        <DialogContent className='max-w-xl'>
                <DialogHeader>
                    <DialogTitle>{t(token ? 'account.apiKeys.edit' : 'account.apiKeys.createTitle')}</DialogTitle>
                    <DialogDescription>{t('account.apiKeys.createDescription')}</DialogDescription>
                </DialogHeader>
                <div className='grid gap-4 sm:grid-cols-2'>
                    <div className='space-y-2 sm:col-span-2'>
                        <Label htmlFor='account-token-name'>{t('account.apiKeys.name')}</Label>
                        <Input
                            id='account-token-name'
                            value={draft.name}
                            placeholder={t('account.apiKeys.namePlaceholder')}
                            onChange={(event) => update('name', event.target.value)}
                            autoFocus
                        />
                    </div>
                    {token ? (
                        <div className='flex items-center gap-2.5 sm:col-span-2'>
                            <Checkbox
                                id='account-token-active'
                                checked={draft.active}
                                onCheckedChange={(checked) => update('active', checked === true)}
                            />
                            <Label htmlFor='account-token-active' className='font-normal'>
                                {t('account.apiKeys.active')}
                            </Label>
                        </div>
                    ) : null}
                    <div className='flex items-center gap-2.5 sm:col-span-2'>
                        <Checkbox
                            id='account-token-unlimited'
                            checked={draft.unlimitedQuota}
                            onCheckedChange={(checked) => update('unlimitedQuota', checked === true)}
                        />
                        <Label htmlFor='account-token-unlimited' className='font-normal'>
                            {t('account.apiKeys.unlimitedQuota')}
                        </Label>
                    </div>
                    {!draft.unlimitedQuota ? (
                        <div className='space-y-2'>
                            <Label htmlFor='account-token-quota'>{t('account.apiKeys.quota')}</Label>
                            <Input
                                id='account-token-quota'
                                type='number'
                                min='0'
                                inputMode='numeric'
                                value={draft.remainQuota}
                                placeholder={t('account.apiKeys.quotaPlaceholder')}
                                onChange={(event) => update('remainQuota', event.target.value)}
                            />
                        </div>
                    ) : null}
                    <div className='space-y-2'>
                        <Label htmlFor='account-token-group'>{t('account.apiKeys.group')}</Label>
                        <Input
                            id='account-token-group'
                            value={draft.group}
                            placeholder={t('account.apiKeys.groupPlaceholder')}
                            onChange={(event) => update('group', event.target.value)}
                        />
                    </div>
                    <div className='flex items-center gap-2.5 sm:col-span-2'>
                        <Checkbox
                            id='account-token-no-expiry'
                            checked={draft.noExpiry}
                            onCheckedChange={(checked) => update('noExpiry', checked === true)}
                        />
                        <Label htmlFor='account-token-no-expiry' className='font-normal'>
                            {t('account.apiKeys.noExpiry')}
                        </Label>
                    </div>
                    {!draft.noExpiry ? (
                        <div className='space-y-2 sm:col-span-2'>
                            <Label htmlFor='account-token-expiry'>{t('account.apiKeys.expires')}</Label>
                            <Input
                                id='account-token-expiry'
                                type='datetime-local'
                                value={draft.expiredTime}
                                onChange={(event) => update('expiredTime', event.target.value)}
                            />
                        </div>
                    ) : null}
                    <div className='flex items-center gap-2.5 sm:col-span-2'>
                        <Checkbox
                            id='account-token-model-limits-enabled'
                            checked={draft.modelLimitsEnabled}
                            onCheckedChange={(checked) => update('modelLimitsEnabled', checked === true)}
                        />
                        <Label htmlFor='account-token-model-limits-enabled' className='font-normal'>
                            {t('account.apiKeys.modelLimits')}
                        </Label>
                    </div>
                    {draft.modelLimitsEnabled ? (
                        <div className='space-y-2 sm:col-span-2'>
                            <Input
                                aria-label={t('account.apiKeys.modelLimits')}
                                value={draft.modelLimits}
                                placeholder={t('account.apiKeys.modelLimitsPlaceholder')}
                                onChange={(event) => update('modelLimits', event.target.value)}
                            />
                        </div>
                    ) : null}
                    <div className='space-y-2 sm:col-span-2'>
                        <Label htmlFor='account-token-allow-ips'>{t('account.apiKeys.allowIps')}</Label>
                        <Input
                            id='account-token-allow-ips'
                            value={draft.allowIps}
                            placeholder={t('account.apiKeys.allowIpsPlaceholder')}
                            onChange={(event) => update('allowIps', event.target.value)}
                        />
                    </div>
                    {!token ? (
                        <div className='flex items-center gap-2.5 sm:col-span-2'>
                            <Checkbox
                                id='account-token-default'
                                checked={draft.makeDefault}
                                onCheckedChange={(checked) => update('makeDefault', checked === true)}
                            />
                            <Label htmlFor='account-token-default' className='font-normal'>
                                {t('account.apiKeys.makeDefault')}
                            </Label>
                        </div>
                    ) : null}
                </div>
                {error ? (
                    <Alert variant='destructive'>
                        <CircleAlert />
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                ) : null}
                <DialogFooter>
                    <Button type='button' variant='outline' onClick={() => onOpenChange(false)} disabled={submitting}>
                        {t('account.common.cancel')}
                    </Button>
                    <Button type='button' onClick={() => onSubmit(draft)} disabled={!valid || submitting}>
                        {submitting ? <Loader2 className='animate-spin' /> : token ? <Pencil /> : <Plus />}
                        {t(token ? 'account.apiKeys.editAction' : 'account.apiKeys.createAction')}
                    </Button>
                </DialogFooter>
            </DialogContent>
    );
}

function TokenFormDialog({
    open,
    token,
    submitting,
    error,
    onOpenChange,
    onSubmit
}: {
    open: boolean;
    token: AccountToken | null;
    submitting: boolean;
    error: string;
    onOpenChange: (open: boolean) => void;
    onSubmit: (draft: TokenDraft) => void;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {open ? (
                <TokenFormDialogBody
                    key={token?.id ?? 'create'}
                    token={token}
                    submitting={submitting}
                    error={error}
                    onOpenChange={onOpenChange}
                    onSubmit={onSubmit}
                />
            ) : null}
        </Dialog>
    );
}

function StepUpDialogBody({
    action,
    submitting,
    error,
    revealedKey,
    onOpenChange,
    onSubmit
}: {
    action: StepUpAction;
    submitting: boolean;
    error: string;
    revealedKey: string;
    onOpenChange: (open: boolean) => void;
    onSubmit: (input: { password: string; twoFactorCode: string; turnstileToken: string }) => void;
}) {
    const { t } = useAppLanguage();
    const { capabilities } = useAccountSession();
    const [password, setPassword] = React.useState('');
    const [twoFactorCode, setTwoFactorCode] = React.useState('');
    const [turnstileToken, setTurnstileToken] = React.useState('');
    const [copied, setCopied] = React.useState(false);
    const turnstileRequired = Boolean(capabilities?.turnstileEnabled && capabilities.turnstileSiteKey);

    const copyKey = async () => {
        if (!revealedKey) return;
        setCopied(await copyTextToClipboard(revealedKey));
    };

    return (
        <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {t(action === 'reveal' ? 'account.apiKeys.revealTitle' : 'account.apiKeys.setDefault')}
                    </DialogTitle>
                    <DialogDescription>{t('account.apiKeys.revealDescription')}</DialogDescription>
                </DialogHeader>
                {revealedKey ? (
                    <div className='space-y-4'>
                        <Alert>
                            <KeyRound />
                            <AlertDescription>{t('account.apiKeys.revealWarning')}</AlertDescription>
                        </Alert>
                        <div className='border-panel-divider bg-panel-subtle flex items-center gap-2 rounded-md border p-2'>
                            <code className='min-w-0 flex-1 px-2 text-xs break-all' data-i18n-skip>
                                {revealedKey}
                            </code>
                            <Button type='button' variant='outline' size='icon' onClick={() => void copyKey()}>
                                {copied ? <BadgeCheck /> : <Clipboard />}
                                <span className='sr-only'>
                                    {t(copied ? 'account.common.copied' : 'account.common.copy')}
                                </span>
                            </Button>
                        </div>
                        {copied ? (
                            <p className='text-muted-foreground text-xs'>{t('account.apiKeys.revealCopied')}</p>
                        ) : null}
                    </div>
                ) : (
                    <div className='space-y-4'>
                        <div className='space-y-2'>
                            <Label htmlFor='account-step-up-password'>{t('account.auth.password')}</Label>
                            <PasswordInput
                                id='account-step-up-password'
                                autoComplete='current-password'
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                autoFocus
                            />
                        </div>
                        <div className='space-y-2'>
                            <Label htmlFor='account-step-up-2fa'>{t('account.apiKeys.twoFactorOptional')}</Label>
                            <Input
                                id='account-step-up-2fa'
                                inputMode='numeric'
                                autoComplete='one-time-code'
                                value={twoFactorCode}
                                onChange={(event) => setTwoFactorCode(event.target.value)}
                            />
                        </div>
                        {turnstileRequired ? (
                            <TurnstileWidget
                                siteKey={capabilities?.turnstileSiteKey || ''}
                                onTokenChange={setTurnstileToken}
                            />
                        ) : null}
                    </div>
                )}
                {error ? (
                    <Alert variant='destructive'>
                        <CircleAlert />
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                ) : null}
                <DialogFooter>
                    <Button type='button' variant='outline' onClick={() => onOpenChange(false)} disabled={submitting}>
                        {t(revealedKey ? 'account.common.close' : 'account.common.cancel')}
                    </Button>
                    {!revealedKey ? (
                        <Button
                            type='button'
                            onClick={() => onSubmit({ password, twoFactorCode, turnstileToken })}
                            disabled={!password || submitting || (turnstileRequired && !turnstileToken)}>
                            {submitting ? (
                                <Loader2 className='animate-spin' />
                            ) : action === 'reveal' ? (
                                <Eye />
                            ) : (
                                <Star />
                            )}
                            {t(action === 'reveal' ? 'account.apiKeys.revealAction' : 'account.apiKeys.setDefault')}
                        </Button>
                    ) : null}
                </DialogFooter>
            </DialogContent>
    );
}

function StepUpDialog({
    open,
    token,
    action,
    submitting,
    error,
    revealedKey,
    onOpenChange,
    onSubmit
}: {
    open: boolean;
    token: AccountToken | null;
    action: StepUpAction;
    submitting: boolean;
    error: string;
    revealedKey: string;
    onOpenChange: (open: boolean) => void;
    onSubmit: (input: { password: string; twoFactorCode: string; turnstileToken: string }) => void;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {open ? (
                <StepUpDialogBody
                    key={`${token?.id ?? 'token'}:${action}`}
                    action={action}
                    submitting={submitting}
                    error={error}
                    revealedKey={revealedKey}
                    onOpenChange={onOpenChange}
                    onSubmit={onSubmit}
                />
            ) : null}
        </Dialog>
    );
}

export function AccountApiKeysPage() {
    const { t, formatDateTime, formatNumber } = useAppLanguage();
    const errorMessage = useAccountErrorMessage();
    const [tokens, setTokens] = React.useState<AccountToken[]>([]);
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [formOpen, setFormOpen] = React.useState(false);
    const [formToken, setFormToken] = React.useState<AccountToken | null>(null);
    const [formError, setFormError] = React.useState('');
    const [stepUpOpen, setStepUpOpen] = React.useState(false);
    const [stepUpAction, setStepUpAction] = React.useState<StepUpAction>('reveal');
    const [selectedToken, setSelectedToken] = React.useState<AccountToken | null>(null);
    const [stepUpError, setStepUpError] = React.useState('');
    const [revealedKey, setRevealedKey] = React.useState('');
    const [deleteOpen, setDeleteOpen] = React.useState(false);
    const [submitting, setSubmitting] = React.useState(false);

    const load = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const result = await accountFetch<AccountPage<AccountToken>>('/api/account/tokens?pageSize=100');
            setTokens(result.items);
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setLoading(false);
        }
    }, [errorMessage]);

    React.useEffect(() => {
        let cancelled = false;
        void accountFetch<AccountPage<AccountToken>>('/api/account/tokens?pageSize=100')
            .then((result) => {
                if (!cancelled) {
                    setTokens(result.items);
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

    const openCreate = () => {
        setFormToken(null);
        setFormError('');
        setFormOpen(true);
    };

    const openEdit = (token: AccountToken) => {
        setFormToken(token);
        setFormError('');
        setFormOpen(true);
    };

    const submitToken = async (draft: TokenDraft) => {
        setSubmitting(true);
        setFormError('');
        setNotice('');
        const payload = {
            name: draft.name.trim(),
            status: draft.active ? 1 : 0,
            expiredTime: draft.noExpiry ? -1 : new Date(draft.expiredTime).getTime(),
            remainQuota: draft.unlimitedQuota ? 0 : Math.max(0, Number(draft.remainQuota)),
            unlimitedQuota: draft.unlimitedQuota,
            group: draft.group.trim() || 'default',
            modelLimitsEnabled: draft.modelLimitsEnabled,
            modelLimits: csvValues(draft.modelLimits),
            allowIps: csvValues(draft.allowIps)
        };
        try {
            if (formToken) {
                await accountFetch('/api/account/tokens', {
                    method: 'PATCH',
                    body: JSON.stringify({ ...payload, tokenId: formToken.id })
                });
                setNotice(t('account.apiKeys.updated'));
            } else {
                await accountFetch('/api/account/tokens', {
                    method: 'POST',
                    body: JSON.stringify({ ...payload, makeDefault: draft.makeDefault })
                });
                setNotice(t('account.apiKeys.created'));
            }
            setFormOpen(false);
            await load();
        } catch (nextError) {
            setFormError(errorMessage(nextError));
        } finally {
            setSubmitting(false);
        }
    };

    const openStepUp = (token: AccountToken, action: StepUpAction) => {
        setSelectedToken(token);
        setStepUpAction(action);
        setStepUpError('');
        setRevealedKey('');
        setStepUpOpen(true);
    };

    const submitStepUp = async (input: { password: string; twoFactorCode: string; turnstileToken: string }) => {
        if (!selectedToken) return;
        setSubmitting(true);
        setStepUpError('');
        setNotice('');
        try {
            if (stepUpAction === 'reveal') {
                const result = await accountFetch<{ apiKey: string }>(
                    `/api/account/tokens/${encodeURIComponent(selectedToken.id)}/reveal`,
                    {
                        method: 'POST',
                        body: JSON.stringify({
                            password: input.password,
                            twoFactorCode: input.twoFactorCode || undefined,
                            turnstileToken: input.turnstileToken || undefined
                        })
                    }
                );
                setRevealedKey(result.apiKey);
            } else {
                await accountFetch(`/api/account/tokens/${encodeURIComponent(selectedToken.id)}/default`, {
                    method: 'POST',
                    body: JSON.stringify({
                        password: input.password,
                        twoFactorCode: input.twoFactorCode || undefined,
                        turnstileToken: input.turnstileToken || undefined
                    })
                });
                setStepUpOpen(false);
                await load();
            }
        } catch (nextError) {
            setStepUpError(errorMessage(nextError));
        } finally {
            setSubmitting(false);
        }
    };

    const deleteToken = async () => {
        if (!selectedToken) return;
        setSubmitting(true);
        setError('');
        setNotice('');
        try {
            await accountFetch('/api/account/tokens', {
                method: 'DELETE',
                body: JSON.stringify({ tokenId: selectedToken.id })
            });
            setDeleteOpen(false);
            setNotice(t('account.apiKeys.deleted'));
            await load();
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setSubmitting(false);
        }
    };

    const reprovision = async () => {
        setSubmitting(true);
        setError('');
        setNotice('');
        try {
            await accountFetch('/api/account/tokens/provision', { method: 'POST' });
            setNotice(t('account.apiKeys.provisioned'));
            await load();
        } catch (nextError) {
            setError(errorMessage(nextError));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className='space-y-6'>
            <AccountPageHeader
                title={t('account.apiKeys.title')}
                description={t('account.apiKeys.description')}
                actions={
                    <>
                        <Button variant='outline' onClick={() => void reprovision()} disabled={submitting}>
                            <RotateCcw />
                            {t('account.apiKeys.reprovision')}
                        </Button>
                        <Button onClick={openCreate}>
                            <Plus />
                            {t('account.apiKeys.new')}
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

            {loading && tokens.length === 0 ? <AccountLoadingState rows={5} /> : null}
            {error && tokens.length === 0 ? <AccountErrorState message={error} onRetry={() => void load()} /> : null}

            {tokens.length > 0 ? (
                <div className='min-w-0 overflow-x-auto'>
                    <div className='min-w-[880px]'>
                        <div className='text-muted-foreground border-panel-divider grid grid-cols-[minmax(13rem,1.5fr)_7rem_9rem_8rem_9rem_9rem_11rem] gap-3 border-b px-2 py-2 text-xs font-medium'>
                            <span>{t('account.apiKeys.name')}</span>
                            <span>{t('account.apiKeys.status')}</span>
                            <span>{t('account.apiKeys.quota')}</span>
                            <span>{t('account.apiKeys.used')}</span>
                            <span>{t('account.apiKeys.lastUsed')}</span>
                            <span>{t('account.apiKeys.expires')}</span>
                            <span className='text-right'>{t('account.apiKeys.actions')}</span>
                        </div>
                        <div className='divide-panel-divider divide-y'>
                            {tokens.map((token) => {
                                const active = token.status !== 0 && token.status !== -1;
                                const lastUsed = accountTimestamp(token.accessedTime);
                                const expires = token.expiredTime === -1 ? null : accountTimestamp(token.expiredTime);
                                return (
                                    <div
                                        key={token.id}
                                        className='grid grid-cols-[minmax(13rem,1.5fr)_7rem_9rem_8rem_9rem_9rem_11rem] items-center gap-3 px-2 py-3 text-sm'>
                                        <div className='min-w-0'>
                                            <div className='flex min-w-0 items-center gap-2'>
                                                <span className='truncate font-medium' data-i18n-skip>
                                                    {token.name}
                                                </span>
                                                {token.defaultForWorkbench ? (
                                                    <span className='bg-foreground text-background shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium'>
                                                        {t('account.apiKeys.default')}
                                                    </span>
                                                ) : null}
                                            </div>
                                            <p
                                                className='text-muted-foreground mt-1 truncate font-mono text-xs'
                                                data-i18n-skip>
                                                sk-{token.keyPrefix || '...'}
                                            </p>
                                        </div>
                                        <span className='flex items-center gap-2 text-xs'>
                                            <span
                                                className={
                                                    active
                                                        ? 'size-2 rounded-full bg-emerald-500'
                                                        : 'size-2 rounded-full bg-zinc-400'
                                                }
                                            />
                                            {t(active ? 'account.apiKeys.active' : 'account.apiKeys.inactive')}
                                        </span>
                                        <span>
                                            {token.unlimitedQuota
                                                ? t('account.common.unlimited')
                                                : formatNumber(token.remainQuota)}
                                        </span>
                                        <span>{formatNumber(token.usedQuota)}</span>
                                        <span className='text-muted-foreground text-xs'>
                                            {lastUsed
                                                ? formatDateTime(lastUsed, { dateStyle: 'medium' })
                                                : t('account.common.never')}
                                        </span>
                                        <span className='text-muted-foreground text-xs'>
                                            {expires
                                                ? formatDateTime(expires, { dateStyle: 'medium' })
                                                : t('account.common.never')}
                                        </span>
                                        <div className='flex justify-end gap-1'>
                                            <IconButton
                                                aria-label={t('account.apiKeys.reveal')}
                                                tooltip={t('account.apiKeys.reveal')}
                                                onClick={() => openStepUp(token, 'reveal')}>
                                                <Eye />
                                            </IconButton>
                                            {!token.defaultForWorkbench ? (
                                                <IconButton
                                                    aria-label={t('account.apiKeys.setDefault')}
                                                    tooltip={t('account.apiKeys.setDefault')}
                                                    onClick={() => openStepUp(token, 'default')}>
                                                    <Star />
                                                </IconButton>
                                            ) : null}
                                            <IconButton
                                                aria-label={t('account.apiKeys.edit')}
                                                tooltip={t('account.apiKeys.edit')}
                                                onClick={() => openEdit(token)}>
                                                <Pencil />
                                            </IconButton>
                                            <IconButton
                                                aria-label={t('account.common.delete')}
                                                tooltip={t('account.common.delete')}
                                                tone='destructive'
                                                onClick={() => {
                                                    setSelectedToken(token);
                                                    setDeleteOpen(true);
                                                }}>
                                                <Trash2 />
                                            </IconButton>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            ) : null}

            {!loading && !error && tokens.length === 0 ? (
                <div className='flex min-h-56 flex-col items-center justify-center text-center'>
                    <KeyRound className='text-muted-foreground mb-3 size-8' />
                    <p className='text-sm font-medium'>{t('account.apiKeys.empty')}</p>
                    <Button className='mt-4' onClick={openCreate}>
                        <Plus />
                        {t('account.apiKeys.new')}
                    </Button>
                </div>
            ) : null}

            {error && tokens.length > 0 ? (
                <Alert variant='destructive'>
                    <CircleAlert />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            ) : null}

            <TokenFormDialog
                open={formOpen}
                token={formToken}
                submitting={submitting}
                error={formError}
                onOpenChange={setFormOpen}
                onSubmit={(draft) => void submitToken(draft)}
            />
            <StepUpDialog
                open={stepUpOpen}
                token={selectedToken}
                action={stepUpAction}
                submitting={submitting}
                error={stepUpError}
                revealedKey={revealedKey}
                onOpenChange={(open) => {
                    setStepUpOpen(open);
                    if (!open) {
                        setRevealedKey('');
                        setStepUpError('');
                    }
                }}
                onSubmit={(input) => void submitStepUp(input)}
            />
            <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t('account.apiKeys.deleteTitle')}</DialogTitle>
                        <DialogDescription>{t('account.apiKeys.deleteDescription')}</DialogDescription>
                    </DialogHeader>
                    <p className='font-mono text-sm' data-i18n-skip>
                        {selectedToken?.name}
                    </p>
                    <DialogFooter>
                        <Button variant='outline' onClick={() => setDeleteOpen(false)} disabled={submitting}>
                            {t('account.common.cancel')}
                        </Button>
                        <Button variant='destructive' onClick={() => void deleteToken()} disabled={submitting}>
                            {submitting ? <Loader2 className='animate-spin' /> : <Trash2 />}
                            {t('account.apiKeys.deleteAction')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
