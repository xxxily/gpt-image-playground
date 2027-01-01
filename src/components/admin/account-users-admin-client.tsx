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
    DrawerHeader,
    DrawerTitle
} from '@/components/ui/drawer';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
    type AccountAdminUser,
    type AccountAdminUsersPage,
    type AdminConsoleRole,
    adminAccountErrorMessage,
    requestAdminAccountJson
} from '@/lib/admin-account-client';
import {
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    KeyRound,
    RefreshCw,
    Search,
    ShieldOff,
    SlidersHorizontal,
    UserCheck,
    UserRoundCog,
    Users,
    UserX,
    WalletCards,
    X
} from 'lucide-react';
import * as React from 'react';

type UserFilters = {
    keyword: string;
    group: string;
    role: string;
    status: string;
};

type UserAction = 'enable' | 'disable' | 'adjust-quota' | 'reset-passkey' | 'reset-2fa';

const emptyFilters: UserFilters = { keyword: '', group: '', role: 'all', status: 'all' };

function normalizeTimestamp(value: number | null): number | null {
    if (!value || value < 0) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
}

function userStatusLabel(status: number | null, t: (key: string) => string): string {
    if (status === 1) return t('admin.account.users.status.enabled');
    if (status === 2) return t('admin.account.users.status.disabled');
    return t('admin.account.common.unknown');
}

function userStatusTone(status: number | null): 'positive' | 'negative' | 'neutral' {
    if (status === 1) return 'positive';
    if (status === 2) return 'negative';
    return 'neutral';
}

function userRoleLabel(role: number | null, t: (key: string) => string): string {
    if (role === 1) return t('admin.account.users.role.user');
    if (role === 10) return t('admin.account.users.role.admin');
    if (role === 100) return t('admin.account.users.role.root');
    return t('admin.account.common.unknown');
}

function actionDescriptionKey(action: UserAction): string {
    if (action === 'adjust-quota') return 'admin.account.users.actionDescription.adjustQuota';
    if (action === 'reset-passkey') return 'admin.account.users.actionDescription.resetPasskey';
    if (action === 'reset-2fa') return 'admin.account.users.actionDescription.reset2fa';
    return `admin.account.users.actionDescription.${action}`;
}

function UserList({ users, onOpen }: { users: AccountAdminUser[]; onOpen: (user: AccountAdminUser) => void }) {
    const { formatNumber, t } = useAppLanguage();
    if (users.length === 0) {
        return (
            <div className='border-panel-divider flex min-h-52 flex-col items-center justify-center border-y px-4 text-center'>
                <Users className='text-muted-foreground mb-3 size-7' />
                <p className='text-sm font-medium'>{t('admin.account.users.empty')}</p>
            </div>
        );
    }

    return (
        <div className='border-panel-divider divide-panel-divider divide-y border-y'>
            {users.map((user) => (
                <div
                    key={user.id}
                    className='grid min-w-0 gap-3 py-4 md:grid-cols-[minmax(13rem,1.4fr)_8rem_minmax(9rem,1fr)_7rem_7rem_2.5rem] md:items-center'>
                    <div className='min-w-0'>
                        <div className='flex min-w-0 items-center gap-2'>
                            <p className='truncate text-sm font-semibold' data-i18n-skip>
                                {user.displayName || user.username}
                            </p>
                            <AdminAccountStatusBadge
                                label={userStatusLabel(user.status, t)}
                                tone={userStatusTone(user.status)}
                            />
                        </div>
                        <p className='text-muted-foreground mt-1 truncate text-xs' data-i18n-skip>
                            @{user.username} · {user.emailMasked || '—'}
                        </p>
                    </div>
                    <div className='text-sm'>
                        <span className='text-muted-foreground md:hidden'>{t('admin.account.users.role')}: </span>
                        {userRoleLabel(user.role, t)}
                    </div>
                    <div className='min-w-0 text-sm'>
                        <span className='text-muted-foreground md:hidden'>{t('admin.account.users.group')}: </span>
                        <span className='truncate' data-i18n-skip>
                            {user.group || '—'}
                        </span>
                    </div>
                    <div className='text-sm tabular-nums'>
                        <span className='text-muted-foreground md:hidden'>{t('admin.account.users.quota')}: </span>
                        <span data-i18n-skip>{formatNumber(user.quota)}</span>
                    </div>
                    <div className='text-sm tabular-nums'>
                        <span className='text-muted-foreground md:hidden'>{t('admin.account.users.tasks')}: </span>
                        <span data-i18n-skip>{formatNumber(user.local?.taskCount || 0)}</span>
                    </div>
                    <IconButton
                        aria-label={t('admin.account.users.open')}
                        tooltip={t('admin.account.users.open')}
                        onClick={() => onOpen(user)}>
                        <UserRoundCog />
                    </IconButton>
                </div>
            ))}
        </div>
    );
}

function UserActionDialog(props: {
    action: UserAction | null;
    user: AccountAdminUser | null;
    integrationId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onUpdated: (user: AccountAdminUser, noticeKey: string) => void;
}) {
    if (!props.open || !props.action || !props.user) return null;
    return (
        <UserActionDialogBody
            key={`${props.user.id}:${props.action}`}
            {...props}
            action={props.action}
            user={props.user}
        />
    );
}

function UserActionDialogBody({
    action,
    user,
    integrationId,
    open,
    onOpenChange,
    onUpdated
}: {
    action: UserAction;
    user: AccountAdminUser;
    integrationId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onUpdated: (user: AccountAdminUser, noticeKey: string) => void;
}) {
    const { t } = useAppLanguage();
    const [reason, setReason] = React.useState('');
    const [mode, setMode] = React.useState<'add' | 'subtract' | 'override'>('add');
    const [value, setValue] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            const payload = {
                action,
                reason,
                ...(action === 'adjust-quota' ? { mode, value: Number(value) } : {})
            };
            const result = await requestAdminAccountJson<{ user: AccountAdminUser }>(
                `/api/admin/account-users/${encodeURIComponent(user.id)}/actions?integrationId=${encodeURIComponent(integrationId)}`,
                { method: 'POST', body: JSON.stringify(payload) }
            );
            const noticeKey =
                action === 'adjust-quota'
                    ? 'admin.account.users.notice.quotaUpdated'
                    : action === 'reset-passkey'
                      ? 'admin.account.users.notice.passkeyReset'
                      : action === 'reset-2fa'
                        ? 'admin.account.users.notice.twoFactorReset'
                        : 'admin.account.users.notice.updated';
            onUpdated(result.user, noticeKey);
            onOpenChange(false);
        } catch (nextError) {
            setError(adminAccountErrorMessage(nextError, t));
        } finally {
            setBusy(false);
        }
    };

    const quotaValue = Number(value);
    const validQuota =
        action !== 'adjust-quota' ||
        (Number.isSafeInteger(quotaValue) && quotaValue >= 0 && (mode === 'override' || quotaValue > 0));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>
                        {t(
                            `admin.account.users.${action === 'adjust-quota' ? 'adjustQuota' : action === 'reset-passkey' ? 'resetPasskey' : action === 'reset-2fa' ? 'reset2fa' : action}`
                        )}
                    </DialogTitle>
                    <DialogDescription>{t(actionDescriptionKey(action))}</DialogDescription>
                </DialogHeader>
                <div className='space-y-4'>
                    <div className='bg-panel-subtle rounded-md px-3 py-2'>
                        <p className='truncate text-sm font-medium' data-i18n-skip>
                            {user.displayName || user.username}
                        </p>
                        <p className='text-muted-foreground truncate text-xs' data-i18n-skip>
                            @{user.username} · {user.emailMasked || '—'}
                        </p>
                    </div>
                    {action === 'adjust-quota' ? (
                        <div className='grid gap-4 sm:grid-cols-2'>
                            <div className='space-y-2'>
                                <Label>{t('admin.account.users.quotaMode')}</Label>
                                <Select value={mode} onValueChange={(nextMode: typeof mode) => setMode(nextMode)}>
                                    <SelectTrigger className='w-full'>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value='add'>{t('admin.account.users.quotaMode.add')}</SelectItem>
                                        <SelectItem value='subtract'>
                                            {t('admin.account.users.quotaMode.subtract')}
                                        </SelectItem>
                                        <SelectItem value='override'>
                                            {t('admin.account.users.quotaMode.override')}
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className='space-y-2'>
                                <Label htmlFor='account-user-quota-value'>{t('admin.account.users.quotaValue')}</Label>
                                <Input
                                    id='account-user-quota-value'
                                    type='number'
                                    min={0}
                                    step={1}
                                    value={value}
                                    onChange={(event) => setValue(event.target.value)}
                                    data-i18n-skip
                                />
                            </div>
                        </div>
                    ) : null}
                    <div className='space-y-2'>
                        <Label htmlFor='account-user-action-reason'>{t('admin.account.common.reason')}</Label>
                        <Textarea
                            id='account-user-action-reason'
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            placeholder={t('admin.account.common.reasonPlaceholder')}
                        />
                    </div>
                    {error ? <AdminAccountNotice message={error} tone='error' onDismiss={() => setError('')} /> : null}
                </div>
                <DialogFooter>
                    <Button variant='outline' onClick={() => onOpenChange(false)}>
                        {t('admin.account.common.cancel')}
                    </Button>
                    <Button
                        variant={
                            action === 'disable' || action === 'reset-passkey' || action === 'reset-2fa'
                                ? 'destructive'
                                : 'default'
                        }
                        onClick={submit}
                        disabled={busy || reason.trim().length < 3 || !validQuota}>
                        {busy ? <RefreshCw className='animate-spin' /> : <CircleAlert />}
                        {t('admin.account.common.confirm')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function UserDrawer({
    user,
    integrationId,
    actorRole,
    open,
    onOpenChange,
    onUpdated
}: {
    user: AccountAdminUser | null;
    integrationId: string;
    actorRole: AdminConsoleRole;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onUpdated: (user: AccountAdminUser, noticeKey: string) => void;
}) {
    const { formatDateTime, formatNumber, t } = useAppLanguage();
    const detailKey = open && user ? `${integrationId}:${user.id}` : '';
    const [fetchedState, setFetchedState] = React.useState<{
        key: string;
        user: AccountAdminUser | null;
        error: string;
    } | null>(null);
    const [action, setAction] = React.useState<UserAction | null>(null);

    const detail = fetchedState?.key === detailKey && fetchedState.user ? fetchedState.user : user;
    const loading = Boolean(detailKey && fetchedState?.key !== detailKey);
    const error = fetchedState?.key === detailKey ? fetchedState.error : '';

    React.useEffect(() => {
        if (!open || !user) return;
        const currentKey = `${integrationId}:${user.id}`;
        let cancelled = false;
        void requestAdminAccountJson<{ user: AccountAdminUser }>(
            `/api/admin/account-users/${encodeURIComponent(user.id)}?integrationId=${encodeURIComponent(integrationId)}`
        )
            .then((result) => {
                if (!cancelled) setFetchedState({ key: currentKey, user: result.user, error: '' });
            })
            .catch((nextError) => {
                if (!cancelled) {
                    setFetchedState({ key: currentKey, user: null, error: adminAccountErrorMessage(nextError, t) });
                }
            });
        return () => {
            cancelled = true;
        };
    }, [integrationId, open, t, user]);

    const updated = (nextUser: AccountAdminUser, noticeKey: string) => {
        if (detailKey) setFetchedState({ key: detailKey, user: nextUser, error: '' });
        onUpdated(nextUser, noticeKey);
    };

    const canMutate = actorRole !== 'viewer';
    const canResetSecurity = actorRole === 'owner';

    return (
        <>
            <Drawer open={open} onOpenChange={onOpenChange} preferredWidth='min(720px,56vw)'>
                <DrawerContent>
                    <DrawerHeader>
                        <DrawerTitle>{t('admin.account.users.detail')}</DrawerTitle>
                        <DrawerDescription data-i18n-skip>
                            {detail ? `@${detail.username}` : t('admin.account.common.loading')}
                        </DrawerDescription>
                    </DrawerHeader>
                    <DrawerBody className='space-y-7'>
                        {loading && !detail ? <AdminAccountLoadingState rows={5} /> : null}
                        {error ? (
                            <AdminAccountNotice
                                message={error}
                                tone='error'
                                onDismiss={() =>
                                    setFetchedState((prev) => (prev ? { ...prev, error: '' } : prev))
                                }
                            />
                        ) : null}
                        {!canMutate ? (
                            <AdminAccountNotice message={t('admin.account.common.readOnly')} tone='error' />
                        ) : null}
                        {detail ? (
                            <>
                                <section>
                                    <div className='flex items-start justify-between gap-4'>
                                        <div className='min-w-0'>
                                            <h2 className='truncate text-xl font-semibold' data-i18n-skip>
                                                {detail.displayName || detail.username}
                                            </h2>
                                            <p className='text-muted-foreground mt-1 truncate text-sm' data-i18n-skip>
                                                @{detail.username} · {detail.emailMasked || '—'}
                                            </p>
                                        </div>
                                        <AdminAccountStatusBadge
                                            label={userStatusLabel(detail.status, t)}
                                            tone={userStatusTone(detail.status)}
                                        />
                                    </div>
                                    <dl className='border-panel-divider mt-5 divide-y border-y text-sm'>
                                        {[
                                            [t('admin.account.users.role'), userRoleLabel(detail.role, t), false],
                                            [t('admin.account.users.group'), detail.group || '—', true],
                                            [t('admin.account.users.quota'), formatNumber(detail.quota), true],
                                            [t('admin.account.users.usedQuota'), formatNumber(detail.usedQuota), true],
                                            [
                                                t('admin.account.users.requests'),
                                                formatNumber(detail.requestCount),
                                                true
                                            ],
                                            [t('admin.account.users.remark'), detail.remark || '—', true]
                                        ].map(([label, value, skip]) => (
                                            <div
                                                key={String(label)}
                                                className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                                                <dt className='text-muted-foreground'>{label}</dt>
                                                <dd
                                                    className='min-w-0 truncate font-medium'
                                                    data-i18n-skip={Boolean(skip)}>
                                                    {value}
                                                </dd>
                                            </div>
                                        ))}
                                    </dl>
                                </section>

                                <section>
                                    <h2 className='text-sm font-semibold'>{t('admin.account.users.localState')}</h2>
                                    {detail.local ? (
                                        <dl className='border-panel-divider mt-3 divide-y border-y text-sm'>
                                            {[
                                                [t('admin.account.users.shadowUser'), detail.local.shadowUserId],
                                                [t('admin.account.users.provisionState'), detail.local.provisionState],
                                                [
                                                    t('admin.account.users.defaultToken'),
                                                    detail.local.defaultUpstreamTokenId || '—'
                                                ],
                                                [t('admin.account.users.tasks'), formatNumber(detail.local.taskCount)],
                                                [
                                                    t('admin.account.users.lastSyncedAt'),
                                                    normalizeTimestamp(detail.local.lastSyncedAt)
                                                        ? formatDateTime(
                                                              normalizeTimestamp(detail.local.lastSyncedAt) as number,
                                                              {
                                                                  dateStyle: 'medium',
                                                                  timeStyle: 'short'
                                                              }
                                                          )
                                                        : '—'
                                                ]
                                            ].map(([label, value]) => (
                                                <div
                                                    key={String(label)}
                                                    className='grid grid-cols-[8rem_minmax(0,1fr)] gap-4 py-3'>
                                                    <dt className='text-muted-foreground'>{label}</dt>
                                                    <dd className='min-w-0 truncate font-mono text-xs' data-i18n-skip>
                                                        {value}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    ) : (
                                        <p className='text-muted-foreground mt-3 text-sm'>
                                            {t('admin.account.users.localMissing')}
                                        </p>
                                    )}
                                </section>

                                <section>
                                    <h2 className='text-sm font-semibold'>{t('admin.account.users.createdAt')}</h2>
                                    <div className='border-panel-divider bg-panel-divider mt-3 grid gap-px overflow-hidden rounded-md border sm:grid-cols-3'>
                                        {[
                                            [t('admin.account.users.createdAt'), detail.createdAt],
                                            [t('admin.account.users.updatedAt'), detail.updatedAt],
                                            [t('admin.account.users.lastLoginAt'), detail.lastLoginAt]
                                        ].map(([label, rawValue]) => {
                                            const timestamp = normalizeTimestamp(rawValue as number | null);
                                            return (
                                                <div key={String(label)} className='bg-background min-w-0 p-3'>
                                                    <p className='text-muted-foreground text-xs'>{label}</p>
                                                    <p className='mt-1 truncate text-sm font-medium' data-i18n-skip>
                                                        {timestamp
                                                            ? formatDateTime(timestamp, {
                                                                  dateStyle: 'medium',
                                                                  timeStyle: 'short'
                                                              })
                                                            : '—'}
                                                    </p>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </section>

                                {canMutate ? (
                                    <section className='border-panel-divider border-t pt-6'>
                                        <h2 className='text-sm font-semibold'>{t('admin.account.users.actions')}</h2>
                                        <div className='mt-3 grid gap-2 sm:grid-cols-2'>
                                            <Button
                                                variant='outline'
                                                onClick={() => setAction(detail.status === 2 ? 'enable' : 'disable')}>
                                                {detail.status === 2 ? <UserCheck /> : <UserX />}
                                                {t(
                                                    detail.status === 2
                                                        ? 'admin.account.users.enable'
                                                        : 'admin.account.users.disable'
                                                )}
                                            </Button>
                                            <Button variant='outline' onClick={() => setAction('adjust-quota')}>
                                                <WalletCards />
                                                {t('admin.account.users.adjustQuota')}
                                            </Button>
                                            {canResetSecurity ? (
                                                <>
                                                    <Button
                                                        variant='outline'
                                                        onClick={() => setAction('reset-passkey')}>
                                                        <KeyRound />
                                                        {t('admin.account.users.resetPasskey')}
                                                    </Button>
                                                    <Button variant='outline' onClick={() => setAction('reset-2fa')}>
                                                        <ShieldOff />
                                                        {t('admin.account.users.reset2fa')}
                                                    </Button>
                                                </>
                                            ) : null}
                                        </div>
                                    </section>
                                ) : null}
                            </>
                        ) : null}
                    </DrawerBody>
                </DrawerContent>
            </Drawer>

            <UserActionDialog
                action={action}
                user={detail}
                integrationId={integrationId}
                open={Boolean(action)}
                onOpenChange={(nextOpen) => !nextOpen && setAction(null)}
                onUpdated={updated}
            />
        </>
    );
}

export function AccountUsersAdminClient() {
    const { formatNumber, t } = useAppLanguage();
    const [draftFilters, setDraftFilters] = React.useState<UserFilters>(emptyFilters);
    const [filters, setFilters] = React.useState<UserFilters>(emptyFilters);
    const [page, setPage] = React.useState(1);
    const [data, setData] = React.useState<AccountAdminUsersPage | null>(null);
    const [loadedQuery, setLoadedQuery] = React.useState('');
    const [manualLoading, setManualLoading] = React.useState(false);
    const [error, setError] = React.useState('');
    const [notice, setNotice] = React.useState('');
    const [selectedId, setSelectedId] = React.useState<string | null>(null);
    const [drawerOpen, setDrawerOpen] = React.useState(false);

    const activeQuery = React.useMemo(() => {
        const query = new URLSearchParams({ page: String(page), pageSize: '20' });
        if (filters.keyword.trim()) query.set('keyword', filters.keyword.trim());
        if (filters.group.trim()) query.set('group', filters.group.trim());
        if (filters.role !== 'all') query.set('role', filters.role);
        if (filters.status !== 'all') query.set('status', filters.status);
        return query.toString();
    }, [filters, page]);
    const loading = manualLoading || loadedQuery !== activeQuery;

    const load = React.useCallback(async () => {
        setManualLoading(true);
        setError('');
        try {
            const nextData = await requestAdminAccountJson<AccountAdminUsersPage>(
                `/api/admin/account-users?${activeQuery}`
            );
            setData(nextData);
            setError('');
        } catch (nextError) {
            setError(adminAccountErrorMessage(nextError, t));
        } finally {
            setLoadedQuery(activeQuery);
            setManualLoading(false);
        }
    }, [activeQuery, t]);

    React.useEffect(() => {
        let cancelled = false;
        void requestAdminAccountJson<AccountAdminUsersPage>(`/api/admin/account-users?${activeQuery}`)
            .then((nextData) => {
                if (cancelled) return;
                setData(nextData);
                setError('');
            })
            .catch((nextError) => {
                if (!cancelled) setError(adminAccountErrorMessage(nextError, t));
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
    }, [activeQuery, t]);

    const applyFilters = (event: React.FormEvent) => {
        event.preventDefault();
        setPage(1);
        setFilters(draftFilters);
    };

    const clearFilters = () => {
        setDraftFilters(emptyFilters);
        setPage(1);
        setFilters(emptyFilters);
    };

    const selected = selectedId ? data?.items.find((user) => user.id === selectedId) || null : null;
    const totalPages = Math.max(1, Math.ceil((data?.total || 0) / (data?.pageSize || 20)));

    const openUser = (user: AccountAdminUser) => {
        setSelectedId(user.id);
        setDrawerOpen(true);
    };

    const handleUpdated = (user: AccountAdminUser, noticeKey: string) => {
        setData((current) =>
            current ? { ...current, items: current.items.map((item) => (item.id === user.id ? user : item)) } : current
        );
        setNotice(t(noticeKey));
    };

    return (
        <div className='space-y-8'>
            <AdminAccountPageHeader
                title={t('admin.account.users.title')}
                description={t('admin.account.users.description')}
                actions={
                    <Button variant='outline' onClick={() => void load()} disabled={loading}>
                        <RefreshCw className={loading ? 'animate-spin' : undefined} />
                        {t('admin.account.common.refresh')}
                    </Button>
                }
            />

            {notice ? <AdminAccountNotice message={notice} tone='success' onDismiss={() => setNotice('')} /> : null}
            {error ? <AdminAccountNotice message={error} tone='error' onDismiss={() => setError('')} /> : null}

            <AdminAccountMetricBand
                items={[
                    { label: t('admin.account.users.total'), value: formatNumber(data?.total || 0) },
                    { label: t('admin.account.users.integration'), value: data?.integration.name || '—' },
                    {
                        label: t('admin.account.users.epoch'),
                        value: data ? formatNumber(data.integration.integrationEpoch) : '—'
                    },
                    { label: t('admin.account.users.health'), value: data?.integration.healthStatus || '—' }
                ]}
            />

            <form
                onSubmit={applyFilters}
                className='border-panel-divider grid gap-3 border-y py-4 lg:grid-cols-[minmax(16rem,1fr)_12rem_11rem_11rem_auto] lg:items-end'>
                <div className='space-y-2'>
                    <Label htmlFor='account-user-keyword'>{t('admin.account.users.keyword')}</Label>
                    <div className='relative'>
                        <Search className='text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2' />
                        <Input
                            id='account-user-keyword'
                            value={draftFilters.keyword}
                            onChange={(event) =>
                                setDraftFilters((value) => ({ ...value, keyword: event.target.value }))
                            }
                            className='pl-9'
                            data-i18n-skip
                        />
                    </div>
                </div>
                <div className='space-y-2'>
                    <Label htmlFor='account-user-group'>{t('admin.account.users.group')}</Label>
                    <Input
                        id='account-user-group'
                        value={draftFilters.group}
                        onChange={(event) => setDraftFilters((value) => ({ ...value, group: event.target.value }))}
                        data-i18n-skip
                    />
                </div>
                <div className='space-y-2'>
                    <Label>{t('admin.account.users.role')}</Label>
                    <Select
                        value={draftFilters.role}
                        onValueChange={(role) => setDraftFilters((value) => ({ ...value, role }))}>
                        <SelectTrigger className='w-full'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='all'>{t('admin.account.users.filterAll')}</SelectItem>
                            <SelectItem value='1'>{t('admin.account.users.role.user')}</SelectItem>
                            <SelectItem value='10'>{t('admin.account.users.role.admin')}</SelectItem>
                            <SelectItem value='100'>{t('admin.account.users.role.root')}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className='space-y-2'>
                    <Label>{t('admin.account.users.status')}</Label>
                    <Select
                        value={draftFilters.status}
                        onValueChange={(status) => setDraftFilters((value) => ({ ...value, status }))}>
                        <SelectTrigger className='w-full'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='all'>{t('admin.account.users.filterAll')}</SelectItem>
                            <SelectItem value='1'>{t('admin.account.users.status.enabled')}</SelectItem>
                            <SelectItem value='2'>{t('admin.account.users.status.disabled')}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className='flex gap-2'>
                    <Button type='submit' disabled={loading}>
                        <SlidersHorizontal />
                        {t('admin.account.users.applyFilters')}
                    </Button>
                    <IconButton
                        type='button'
                        variant='subtle'
                        aria-label={t('admin.account.users.clearFilters')}
                        tooltip={t('admin.account.users.clearFilters')}
                        onClick={clearFilters}>
                        <X />
                    </IconButton>
                </div>
            </form>

            <section>
                {loading && !data ? (
                    <AdminAccountLoadingState />
                ) : (
                    <UserList users={data?.items || []} onOpen={openUser} />
                )}
                <div className='mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
                    <p className='text-muted-foreground text-sm'>
                        {t('admin.account.common.page', { page, pages: totalPages })}
                    </p>
                    <div className='flex gap-2'>
                        <Button
                            variant='outline'
                            onClick={() => setPage((value) => Math.max(1, value - 1))}
                            disabled={loading || page <= 1}>
                            <ChevronLeft />
                            {t('admin.account.common.previous')}
                        </Button>
                        <Button
                            variant='outline'
                            onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                            disabled={loading || page >= totalPages}>
                            {t('admin.account.common.next')}
                            <ChevronRight />
                        </Button>
                    </div>
                </div>
            </section>

            <UserDrawer
                key={selected?.id || 'none'}
                user={selected}
                integrationId={data?.integration.id || ''}
                actorRole={data?.actorRole || 'viewer'}
                open={drawerOpen && Boolean(selected && data?.integration.id)}
                onOpenChange={setDrawerOpen}
                onUpdated={handleUpdated}
            />
        </div>
    );
}
