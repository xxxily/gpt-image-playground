'use client';

import {
    AdminAccountLoadingState,
    AdminAccountMetricBand,
    AdminAccountNotice,
    AdminAccountPageHeader,
    AdminAccountStatusBadge
} from '@/components/admin/admin-account-page-elements';
import { useAppLanguage } from '@/components/app-language-provider';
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
import {
    Drawer,
    DrawerBody,
    DrawerContent,
    DrawerDescription,
    DrawerFooter,
    DrawerHeader,
    DrawerTitle
} from '@/components/ui/drawer';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
    type AccountIntegrationAdmin,
    type AdminConsoleRole,
    adminAccountErrorMessage,
    requestAdminAccountJson
} from '@/lib/admin-account-client';
import {
    Activity,
    CircleAlert,
    CircleCheck,
    Clock3,
    KeyRound,
    Network,
    Pencil,
    Plus,
    RefreshCw,
    ServerCog,
    ShieldCheck,
    Trash2,
    Users,
    Workflow
} from 'lucide-react';
import * as React from 'react';

type IntegrationDraft = {
    name: string;
    publicBaseUrl: string;
    internalBaseUrl: string;
    enabled: boolean;
    callbackMode: AccountIntegrationAdmin['callbackMode'];
    gatewayOrigin: string;
    adminToken: string;
    clearAdminToken: boolean;
};

type LifecycleAction = 'activate' | 'retire' | 'delete';

const emptyDraft: IntegrationDraft = {
    name: '',
    publicBaseUrl: '',
    internalBaseUrl: '',
    enabled: false,
    callbackMode: 'disabled',
    gatewayOrigin: '',
    adminToken: '',
    clearAdminToken: false
};

function draftFromIntegration(integration: AccountIntegrationAdmin | null): IntegrationDraft {
    if (!integration) return emptyDraft;
    return {
        name: integration.name,
        publicBaseUrl: integration.publicBaseUrl,
        internalBaseUrl: integration.internalBaseUrl || '',
        enabled: integration.enabled,
        callbackMode: integration.callbackMode,
        gatewayOrigin: integration.gatewayOrigin || '',
        adminToken: '',
        clearAdminToken: false
    };
}

function healthTone(status: AccountIntegrationAdmin['healthStatus']): 'positive' | 'warning' | 'negative' | 'neutral' {
    if (status === 'healthy') return 'positive';
    if (status === 'degraded') return 'warning';
    if (status === 'unreachable' || status === 'incompatible') return 'negative';
    return 'neutral';
}

function safeOrigin(value: string | null | undefined): string {
    if (!value) return '';
    try {
        return new URL(value).origin;
    } catch {
        return '';
    }
}

function IntegrationList({
    integrations,
    onOpen
}: {
    integrations: AccountIntegrationAdmin[];
    onOpen: (integration: AccountIntegrationAdmin) => void;
}) {
    const { formatDateTime, t } = useAppLanguage();
    if (integrations.length === 0) {
        return (
            <div className='border-panel-divider flex min-h-52 flex-col items-center justify-center border-y px-4 text-center'>
                <Network className='text-muted-foreground mb-3 size-7' />
                <p className='text-sm font-medium'>{t('admin.account.integrations.empty')}</p>
            </div>
        );
    }

    return (
        <div className='border-panel-divider divide-panel-divider divide-y border-y'>
            {integrations.map((integration) => (
                <div
                    key={integration.id}
                    className='grid min-w-0 gap-3 py-4 md:grid-cols-[minmax(12rem,1.4fr)_minmax(10rem,1fr)_8rem_8rem_2.5rem] md:items-center'>
                    <div className='min-w-0'>
                        <div className='flex min-w-0 items-center gap-2'>
                            <p className='truncate text-sm font-semibold' data-i18n-skip>
                                {integration.name}
                            </p>
                            {integration.active ? (
                                <AdminAccountStatusBadge label={t('admin.account.common.active')} tone='info' />
                            ) : null}
                        </div>
                        <p className='text-muted-foreground mt-1 truncate font-mono text-xs' data-i18n-skip>
                            {integration.publicBaseUrl}
                        </p>
                    </div>
                    <div className='flex flex-wrap items-center gap-2'>
                        <AdminAccountStatusBadge
                            label={t(`admin.account.integrations.health.${integration.healthStatus}`)}
                            tone={healthTone(integration.healthStatus)}
                        />
                        <span className='text-muted-foreground text-xs' data-i18n-skip>
                            {integration.upstreamVersion || integration.adapterProfile}
                        </span>
                    </div>
                    <div className='text-sm'>
                        <span className='text-muted-foreground md:hidden'>
                            {t('admin.account.integrations.sessions')}:{' '}
                        </span>
                        <span data-i18n-skip>{integration.activeSessionCount}</span>
                    </div>
                    <div className='text-sm'>
                        <span className='text-muted-foreground md:hidden'>
                            {t('admin.account.integrations.lastChecked')}:{' '}
                        </span>
                        <span data-i18n-skip>
                            {integration.lastCheckedAt
                                ? formatDateTime(integration.lastCheckedAt, { dateStyle: 'short', timeStyle: 'short' })
                                : t('admin.account.integrations.neverChecked')}
                        </span>
                    </div>
                    <IconButton
                        aria-label={t('admin.account.integrations.open')}
                        tooltip={t('admin.account.integrations.open')}
                        onClick={() => onOpen(integration)}>
                        <Pencil />
                    </IconButton>
                </div>
            ))}
        </div>
    );
}

const subscribeOrigin = () => () => {};
const getClientOrigin = () => (typeof window === 'undefined' ? '' : window.location.origin);

function IntegrationDrawer(props: {
    integration: AccountIntegrationAdmin | null;
    actorRole: AdminConsoleRole;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSaved: (integration: AccountIntegrationAdmin, noticeKey: string) => void;
    onDeleted: (integrationId: string) => void;
}) {
    if (!props.open) return null;
    return <IntegrationDrawerBody key={props.integration?.id ?? 'create'} {...props} />;
}

function IntegrationDrawerBody({
    integration,
    actorRole,
    open,
    onOpenChange,
    onSaved,
    onDeleted
}: {
    integration: AccountIntegrationAdmin | null;
    actorRole: AdminConsoleRole;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSaved: (integration: AccountIntegrationAdmin, noticeKey: string) => void;
    onDeleted: (integrationId: string) => void;
}) {
    const { formatDateTime, t } = useAppLanguage();
    const [draft, setDraft] = React.useState<IntegrationDraft>(() => draftFromIntegration(integration));
    const [busy, setBusy] = React.useState('');
    const [error, setError] = React.useState('');
    const [lifecycleAction, setLifecycleAction] = React.useState<LifecycleAction | null>(null);
    const [confirmName, setConfirmName] = React.useState('');
    const [reason, setReason] = React.useState('');
    const runtimeOrigin = React.useSyncExternalStore(subscribeOrigin, getClientOrigin, () => '');
    const isCreate = !integration;
    const canEdit = actorRole !== 'viewer';
    const isOwner = actorRole === 'owner';

    const requestError = (nextError: unknown) => {
        setError(adminAccountErrorMessage(nextError, t));
    };

    const save = async () => {
        if (!canEdit || !draft.name.trim() || !draft.publicBaseUrl.trim()) return;
        setBusy('save');
        setError('');
        try {
            const payload = {
                name: draft.name,
                publicBaseUrl: draft.publicBaseUrl,
                internalBaseUrl: draft.internalBaseUrl.trim() || null,
                enabled: draft.enabled,
                callbackMode: draft.callbackMode,
                gatewayOrigin: draft.gatewayOrigin.trim() || null,
                ...(draft.adminToken.trim() ? { adminToken: draft.adminToken } : {}),
                ...(!isCreate && draft.clearAdminToken ? { clearAdminToken: true } : {})
            };
            const result = await requestAdminAccountJson<{ integration: AccountIntegrationAdmin }>(
                isCreate ? '/api/admin/account-integrations' : `/api/admin/account-integrations/${integration.id}`,
                {
                    method: isCreate ? 'POST' : 'PUT',
                    body: JSON.stringify(payload)
                }
            );
            onSaved(
                result.integration,
                isCreate ? 'admin.account.integrations.notice.created' : 'admin.account.integrations.notice.saved'
            );
        } catch (nextError) {
            requestError(nextError);
        } finally {
            setBusy('');
        }
    };

    const probe = async () => {
        if (!integration || !canEdit) return;
        setBusy('probe');
        setError('');
        try {
            const result = await requestAdminAccountJson<{ integration: AccountIntegrationAdmin }>(
                `/api/admin/account-integrations/${integration.id}/probe`,
                { method: 'POST' }
            );
            onSaved(result.integration, 'admin.account.integrations.notice.probed');
        } catch (nextError) {
            requestError(nextError);
        } finally {
            setBusy('');
        }
    };

    const runLifecycle = async () => {
        if (!integration || !lifecycleAction || !isOwner) return;
        setBusy(lifecycleAction);
        setError('');
        try {
            const endpoint =
                lifecycleAction === 'delete'
                    ? `/api/admin/account-integrations/${integration.id}`
                    : `/api/admin/account-integrations/${integration.id}/${lifecycleAction}`;
            if (lifecycleAction === 'delete') {
                await requestAdminAccountJson<{ ok: boolean }>(endpoint, {
                    method: 'DELETE',
                    body: JSON.stringify({ confirmName, reason })
                });
                onDeleted(integration.id);
            } else {
                const result = await requestAdminAccountJson<{ integration: AccountIntegrationAdmin }>(endpoint, {
                    method: 'POST',
                    body: JSON.stringify({ confirmName, reason })
                });
                onSaved(
                    result.integration,
                    lifecycleAction === 'activate'
                        ? 'admin.account.integrations.notice.activated'
                        : 'admin.account.integrations.notice.retired'
                );
            }
            setLifecycleAction(null);
            setConfirmName('');
            setReason('');
        } catch (nextError) {
            requestError(nextError);
        } finally {
            setBusy('');
        }
    };

    const openLifecycle = (action: LifecycleAction) => {
        setConfirmName('');
        setReason('');
        setError('');
        setLifecycleAction(action);
    };

    const upstreamResetOrigin = safeOrigin(integration?.capabilities?.serverAddress);
    const expectedResetOrigin = safeOrigin(draft.gatewayOrigin) || runtimeOrigin;
    const resetOriginMismatch = Boolean(
        upstreamResetOrigin && expectedResetOrigin && upstreamResetOrigin !== expectedResetOrigin
    );

    return (
        <>
            <Drawer open={open} onOpenChange={onOpenChange} preferredWidth='min(760px,58vw)'>
                <DrawerContent>
                    <DrawerHeader>
                        <DrawerTitle>
                            {t(
                                isCreate
                                    ? 'admin.account.integrations.createTitle'
                                    : 'admin.account.integrations.editTitle'
                            )}
                        </DrawerTitle>
                        <DrawerDescription data-i18n-skip={Boolean(integration)}>
                            {integration?.publicBaseUrl || t('admin.account.integrations.description')}
                        </DrawerDescription>
                    </DrawerHeader>
                    <DrawerBody className='space-y-7'>
                        {!canEdit ? (
                            <AdminAccountNotice message={t('admin.account.common.readOnly')} tone='error' />
                        ) : null}
                        {error ? (
                            <AdminAccountNotice message={error} tone='error' onDismiss={() => setError('')} />
                        ) : null}

                        {integration ? (
                            <dl className='border-panel-divider bg-panel-divider grid grid-cols-2 gap-px overflow-hidden rounded-md border sm:grid-cols-4'>
                                {[
                                    [
                                        t('admin.account.integrations.health'),
                                        t(`admin.account.integrations.health.${integration.healthStatus}`)
                                    ],
                                    [t('admin.account.integrations.version'), integration.upstreamVersion || '—'],
                                    [t('admin.account.integrations.epoch'), String(integration.integrationEpoch)],
                                    [
                                        t('admin.account.integrations.lastChecked'),
                                        integration.lastCheckedAt
                                            ? formatDateTime(integration.lastCheckedAt, {
                                                  dateStyle: 'short',
                                                  timeStyle: 'short'
                                              })
                                            : t('admin.account.integrations.neverChecked')
                                    ]
                                ].map(([label, value]) => (
                                    <div key={label} className='bg-background min-w-0 p-3'>
                                        <dt className='text-muted-foreground text-xs'>{label}</dt>
                                        <dd
                                            className='mt-1 truncate text-sm font-medium'
                                            data-i18n-skip={value === integration.upstreamVersion}>
                                            {value}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        ) : null}

                        <section className='space-y-4'>
                            <div className='grid gap-4 sm:grid-cols-2'>
                                <div className='space-y-2'>
                                    <Label htmlFor='integration-name'>
                                        {t('admin.account.integrations.field.name')}
                                    </Label>
                                    <Input
                                        id='integration-name'
                                        value={draft.name}
                                        onChange={(event) =>
                                            setDraft((value) => ({ ...value, name: event.target.value }))
                                        }
                                        disabled={!canEdit || Boolean(integration?.active)}
                                        data-i18n-skip
                                    />
                                </div>
                                <div className='space-y-2'>
                                    <Label htmlFor='integration-public-url'>
                                        {t('admin.account.integrations.field.publicBaseUrl')}
                                    </Label>
                                    <Input
                                        id='integration-public-url'
                                        type='url'
                                        inputMode='url'
                                        value={draft.publicBaseUrl}
                                        onChange={(event) =>
                                            setDraft((value) => ({ ...value, publicBaseUrl: event.target.value }))
                                        }
                                        disabled={!canEdit || Boolean(integration?.active)}
                                        data-i18n-skip
                                    />
                                </div>
                                <div className='space-y-2'>
                                    <Label htmlFor='integration-internal-url'>
                                        {t('admin.account.integrations.field.internalBaseUrl')}
                                    </Label>
                                    <Input
                                        id='integration-internal-url'
                                        type='url'
                                        inputMode='url'
                                        value={draft.internalBaseUrl}
                                        onChange={(event) =>
                                            setDraft((value) => ({ ...value, internalBaseUrl: event.target.value }))
                                        }
                                        disabled={!canEdit || Boolean(integration?.active)}
                                        data-i18n-skip
                                    />
                                </div>
                                <div className='space-y-2'>
                                    <Label>{t('admin.account.integrations.field.callbackMode')}</Label>
                                    <Select
                                        value={draft.callbackMode}
                                        onValueChange={(callbackMode: IntegrationDraft['callbackMode']) =>
                                            setDraft((value) => ({ ...value, callbackMode }))
                                        }
                                        disabled={!canEdit || Boolean(integration?.active)}>
                                        <SelectTrigger className='w-full'>
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value='disabled'>
                                                {t('admin.account.integrations.callback.disabled')}
                                            </SelectItem>
                                            <SelectItem value='same-origin-gateway'>
                                                {t('admin.account.integrations.callback.sameOrigin')}
                                            </SelectItem>
                                            <SelectItem value='headless-bridge'>
                                                {t('admin.account.integrations.callback.headless')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className='space-y-2'>
                                <Label htmlFor='integration-gateway-origin'>
                                    {t('admin.account.integrations.field.gatewayOrigin')}
                                </Label>
                                <Input
                                    id='integration-gateway-origin'
                                    type='url'
                                    inputMode='url'
                                    value={draft.gatewayOrigin}
                                    onChange={(event) =>
                                        setDraft((value) => ({ ...value, gatewayOrigin: event.target.value }))
                                    }
                                    disabled={!canEdit || Boolean(integration?.active)}
                                    data-i18n-skip
                                />
                                <p className='text-muted-foreground text-xs leading-5'>
                                    {t('admin.account.integrations.field.gatewayOriginHint')}
                                </p>
                            </div>

                            {resetOriginMismatch ? (
                                <div className='flex items-start gap-3 rounded-md border border-amber-500/30 bg-amber-500/8 px-3 py-2.5 text-sm text-amber-800 dark:text-amber-200'>
                                    <CircleAlert className='mt-0.5 size-4 shrink-0' />
                                    <p className='leading-5'>
                                        {t('admin.account.integrations.resetOriginMismatch', {
                                            serverAddress: upstreamResetOrigin,
                                            gatewayOrigin: expectedResetOrigin
                                        })}
                                    </p>
                                </div>
                            ) : null}

                            <div className='border-panel-divider space-y-3 border-y py-4'>
                                <div className='flex items-center justify-between gap-3'>
                                    <div className='min-w-0'>
                                        <Label htmlFor='integration-admin-token'>
                                            {t('admin.account.integrations.field.adminToken')}
                                        </Label>
                                        <p className='text-muted-foreground mt-1 text-xs'>
                                            {t(
                                                integration?.adminTokenConfigured
                                                    ? 'admin.account.integrations.secretConfigured'
                                                    : 'admin.account.integrations.secretMissing'
                                            )}
                                        </p>
                                    </div>
                                    <KeyRound className='text-muted-foreground size-5 shrink-0' />
                                </div>
                                <PasswordInput
                                    id='integration-admin-token'
                                    value={draft.adminToken}
                                    onChange={(event) =>
                                        setDraft((value) => ({ ...value, adminToken: event.target.value }))
                                    }
                                    placeholder={t('admin.account.integrations.placeholder.adminToken')}
                                    disabled={!isOwner}
                                    data-i18n-skip
                                />
                                {integration?.adminTokenConfigured && isOwner ? (
                                    <label className='flex items-center gap-2 text-sm'>
                                        <Checkbox
                                            checked={draft.clearAdminToken}
                                            onCheckedChange={(checked) =>
                                                setDraft((value) => ({ ...value, clearAdminToken: checked === true }))
                                            }
                                        />
                                        {t('admin.account.integrations.clearSecret')}
                                    </label>
                                ) : null}
                            </div>

                            <label className='flex items-start gap-3 text-sm'>
                                <Checkbox
                                    checked={draft.enabled}
                                    onCheckedChange={(checked) =>
                                        setDraft((value) => ({ ...value, enabled: checked === true }))
                                    }
                                    disabled={!canEdit || Boolean(integration?.active)}
                                    className='mt-0.5'
                                />
                                <span>{t('admin.account.integrations.field.enabled')}</span>
                            </label>
                        </section>

                        {integration ? (
                            <section className='border-panel-divider border-t pt-6'>
                                <div className='flex items-center justify-between gap-3'>
                                    <h2 className='text-sm font-semibold'>
                                        {t('admin.account.integrations.authMethods')}
                                    </h2>
                                    <Button
                                        variant='outline'
                                        size='sm'
                                        onClick={probe}
                                        disabled={!canEdit || Boolean(busy)}>
                                        <RefreshCw className={busy === 'probe' ? 'animate-spin' : undefined} />
                                        {t('admin.account.integrations.probe')}
                                    </Button>
                                </div>
                                {integration.authMethods.length ? (
                                    <div className='mt-4 grid gap-2 sm:grid-cols-2'>
                                        {integration.authMethods.map((method) => (
                                            <div
                                                key={`${method.method}:${method.providerSlug || ''}`}
                                                className='bg-panel-subtle flex min-w-0 items-center justify-between gap-3 rounded-md px-3 py-2.5'>
                                                <span className='truncate text-sm font-medium' data-i18n-skip>
                                                    {method.displayName || method.method}
                                                </span>
                                                <AdminAccountStatusBadge
                                                    label={t(`admin.account.integrations.capability.${method.state}`)}
                                                    tone={
                                                        method.state === 'ready'
                                                            ? 'positive'
                                                            : method.state === 'unsupported'
                                                              ? 'neutral'
                                                              : 'warning'
                                                    }
                                                />
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className='text-muted-foreground mt-4 text-sm'>
                                        {t('admin.account.integrations.authMethodsEmpty')}
                                    </p>
                                )}
                                {integration.lastError ? (
                                    <div
                                        className='bg-destructive/5 text-destructive mt-4 rounded-md px-3 py-2 text-xs'
                                        data-i18n-skip>
                                        {integration.lastError}
                                    </div>
                                ) : null}
                            </section>
                        ) : null}

                        {integration && isOwner ? (
                            <section className='border-panel-divider border-t pt-6'>
                                <div className='grid gap-2 sm:grid-cols-3'>
                                    {!integration.active ? (
                                        <Button variant='outline' onClick={() => openLifecycle('activate')}>
                                            <ShieldCheck />
                                            {t('admin.account.integrations.activate')}
                                        </Button>
                                    ) : (
                                        <Button variant='outline' onClick={() => openLifecycle('retire')}>
                                            <ServerCog />
                                            {t('admin.account.integrations.retire')}
                                        </Button>
                                    )}
                                    {!integration.active ? (
                                        <Button variant='destructive' onClick={() => openLifecycle('delete')}>
                                            <Trash2 />
                                            {t('admin.account.common.delete')}
                                        </Button>
                                    ) : null}
                                </div>
                            </section>
                        ) : null}
                    </DrawerBody>
                    <DrawerFooter>
                        <Button variant='outline' onClick={() => onOpenChange(false)}>
                            {t('admin.account.common.close')}
                        </Button>
                        {canEdit ? (
                            <Button
                                onClick={save}
                                disabled={Boolean(busy) || !draft.name.trim() || !draft.publicBaseUrl.trim()}>
                                {busy === 'save' ? <RefreshCw className='animate-spin' /> : <CircleCheck />}
                                {t('admin.account.common.save')}
                            </Button>
                        ) : null}
                    </DrawerFooter>
                </DrawerContent>
            </Drawer>

            <Dialog open={Boolean(lifecycleAction)} onOpenChange={(nextOpen) => !nextOpen && setLifecycleAction(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>
                            {lifecycleAction ? t(`admin.account.integrations.lifecycleTitle.${lifecycleAction}`) : ''}
                        </DialogTitle>
                        <DialogDescription>
                            {lifecycleAction
                                ? t(`admin.account.integrations.lifecycleDescription.${lifecycleAction}`)
                                : ''}
                        </DialogDescription>
                    </DialogHeader>
                    <div className='space-y-4'>
                        <div className='space-y-2'>
                            <Label htmlFor='integration-confirm-name'>{t('admin.account.common.confirmName')}</Label>
                            <Input
                                id='integration-confirm-name'
                                value={confirmName}
                                onChange={(event) => setConfirmName(event.target.value)}
                                data-i18n-skip
                            />
                        </div>
                        <div className='space-y-2'>
                            <Label htmlFor='integration-reason'>{t('admin.account.common.reason')}</Label>
                            <Textarea
                                id='integration-reason'
                                value={reason}
                                onChange={(event) => setReason(event.target.value)}
                                placeholder={t('admin.account.common.reasonPlaceholder')}
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant='outline' onClick={() => setLifecycleAction(null)}>
                            {t('admin.account.common.cancel')}
                        </Button>
                        <Button
                            variant={lifecycleAction === 'delete' ? 'destructive' : 'default'}
                            onClick={runLifecycle}
                            disabled={confirmName !== integration?.name || reason.trim().length < 3 || Boolean(busy)}>
                            {busy === lifecycleAction ? <RefreshCw className='animate-spin' /> : <CircleAlert />}
                            {t('admin.account.common.confirm')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

export function AccountIntegrationsAdminClient() {
    const { formatNumber, t } = useAppLanguage();
    const [integrations, setIntegrations] = React.useState<AccountIntegrationAdmin[]>([]);
    const [actorRole, setActorRole] = React.useState<AdminConsoleRole>('viewer');
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [drawerOpen, setDrawerOpen] = React.useState(false);
    const [selectedId, setSelectedId] = React.useState<string | null>(null);

    const load = React.useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const result = await requestAdminAccountJson<{
                integrations: AccountIntegrationAdmin[];
                actorRole: AdminConsoleRole;
            }>('/api/admin/account-integrations');
            setIntegrations(result.integrations);
            setActorRole(result.actorRole);
        } catch (nextError) {
            setError(adminAccountErrorMessage(nextError, t));
        } finally {
            setLoading(false);
        }
    }, [t]);

    React.useEffect(() => {
        let cancelled = false;
        void requestAdminAccountJson<{
            integrations: AccountIntegrationAdmin[];
            actorRole: AdminConsoleRole;
        }>('/api/admin/account-integrations')
            .then((result) => {
                if (cancelled) return;
                setIntegrations(result.integrations);
                setActorRole(result.actorRole);
                setError('');
            })
            .catch((nextError) => {
                if (!cancelled) setError(adminAccountErrorMessage(nextError, t));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [t]);

    const selected = selectedId ? integrations.find((integration) => integration.id === selectedId) || null : null;
    const metrics = {
        healthy: integrations.filter((integration) => integration.healthStatus === 'healthy').length,
        sessions: integrations.reduce((sum, integration) => sum + integration.activeSessionCount, 0),
        tasks: integrations.reduce((sum, integration) => sum + integration.unfinishedTaskCount, 0)
    };

    const openCreate = () => {
        setSelectedId(null);
        setDrawerOpen(true);
    };

    const openIntegration = (integration: AccountIntegrationAdmin) => {
        setSelectedId(integration.id);
        setDrawerOpen(true);
    };

    const handleSaved = (integration: AccountIntegrationAdmin, noticeKey: string) => {
        setIntegrations((current) => {
            const exists = current.some((item) => item.id === integration.id);
            const next = exists
                ? current.map((item) => (item.id === integration.id ? integration : item))
                : [integration, ...current];
            return next.map((item) =>
                integration.active && item.id !== integration.id ? { ...item, active: false } : item
            );
        });
        setSelectedId(integration.id);
        setNotice(t(noticeKey));
    };

    const handleDeleted = (integrationId: string) => {
        setIntegrations((current) => current.filter((integration) => integration.id !== integrationId));
        setDrawerOpen(false);
        setSelectedId(null);
        setNotice(t('admin.account.integrations.notice.deleted'));
    };

    return (
        <div className='space-y-8'>
            <AdminAccountPageHeader
                title={t('admin.account.integrations.title')}
                description={t('admin.account.integrations.description')}
                actions={
                    <>
                        <Button variant='outline' onClick={() => void load()} disabled={loading}>
                            <RefreshCw className={loading ? 'animate-spin' : undefined} />
                            {t('admin.account.common.refresh')}
                        </Button>
                        {actorRole !== 'viewer' ? (
                            <Button onClick={openCreate}>
                                <Plus />
                                {t('admin.account.integrations.new')}
                            </Button>
                        ) : null}
                    </>
                }
            />

            {notice ? <AdminAccountNotice message={notice} tone='success' onDismiss={() => setNotice('')} /> : null}
            {error ? <AdminAccountNotice message={error} tone='error' onDismiss={() => setError('')} /> : null}

            <AdminAccountMetricBand
                items={[
                    {
                        label: t('admin.account.integrations.total'),
                        value: formatNumber(integrations.length),
                        hint: <Network className='size-4' />
                    },
                    {
                        label: t('admin.account.integrations.healthy'),
                        value: formatNumber(metrics.healthy),
                        hint: <Activity className='size-4' />
                    },
                    {
                        label: t('admin.account.integrations.sessions'),
                        value: formatNumber(metrics.sessions),
                        hint: <Users className='size-4' />
                    },
                    {
                        label: t('admin.account.integrations.tasks'),
                        value: formatNumber(metrics.tasks),
                        hint: <Workflow className='size-4' />
                    }
                ]}
            />

            <section>
                <div className='mb-4 flex items-end justify-between gap-3'>
                    <div>
                        <h2 className='text-base font-semibold'>{t('admin.account.integrations.catalog')}</h2>
                        <p className='text-muted-foreground mt-1 text-sm'>
                            {t('admin.account.integrations.catalogDescription')}
                        </p>
                    </div>
                    <Clock3 className='text-muted-foreground size-5 shrink-0' />
                </div>
                {loading && integrations.length === 0 ? (
                    <AdminAccountLoadingState />
                ) : (
                    <IntegrationList integrations={integrations} onOpen={openIntegration} />
                )}
            </section>

            <IntegrationDrawer
                key={selected?.id || 'new'}
                integration={selected}
                actorRole={actorRole}
                open={drawerOpen}
                onOpenChange={setDrawerOpen}
                onSaved={handleSaved}
                onDeleted={handleDeleted}
            />
        </div>
    );
}
