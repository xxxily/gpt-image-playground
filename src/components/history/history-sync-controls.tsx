'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import {
    formatHistoryDuration,
    type ImageSyncActionOptions,
    type RecentRangeUnit,
    type RecentSyncAction
} from '@/components/history/types';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { SyncStatusDetails } from '@/lib/sync/status-details';
import { cn } from '@/lib/utils';
import {
    AlertTriangle,
    CalendarClock,
    ChevronDown,
    ChevronUp,
    Clock,
    Cloud,
    CloudUpload,
    FolderDown,
    ImageDown
} from 'lucide-react';
import * as React from 'react';

type HistorySyncMenuProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    force: boolean;
    onForceChange: (force: boolean) => void;
    isSyncing?: boolean;
    syncAutoSyncEnabled?: boolean;
    onSyncAutoSyncChange?: (enabled: boolean) => void | Promise<void>;
    onSyncUploadMetadata?: () => void | Promise<void>;
    hasHistoryUploadActions: boolean;
    onRunFullHistoryUpload: (options?: ImageSyncActionOptions) => void | Promise<void>;
    onSyncRestoreMetadata?: () => void | Promise<void>;
    hasHistoryRestoreActions: boolean;
    onRunFullHistoryRestore: (options?: ImageSyncActionOptions) => void | Promise<void>;
    onOpenRecentSyncDialog: (action: RecentSyncAction) => void;
};

export function HistorySyncMenu({
    open,
    onOpenChange,
    force,
    onForceChange,
    isSyncing,
    syncAutoSyncEnabled,
    onSyncAutoSyncChange,
    onSyncUploadMetadata,
    hasHistoryUploadActions,
    onRunFullHistoryUpload,
    onSyncRestoreMetadata,
    hasHistoryRestoreActions,
    onRunFullHistoryRestore,
    onOpenRecentSyncDialog
}: HistorySyncMenuProps) {
    const { t } = useAppLanguage();

    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>
                <Button
                    variant='ghost'
                    size='sm'
                    type='button'
                    disabled={isSyncing}
                    aria-label={t('history.cloudSyncHistoryActions')}
                    className='text-muted-foreground hover:bg-accent hover:text-foreground h-9 w-9 shrink-0 rounded-md p-0 transition-colors'>
                    {isSyncing ? <Spinner size='md' /> : <Cloud size={15} />}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align='end'
                sideOffset={8}
                className='w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-xl p-1 shadow-lg shadow-black/10'>
                {onSyncAutoSyncChange && (
                    <>
                        <label className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors'>
                            <Checkbox
                                checked={Boolean(syncAutoSyncEnabled)}
                                onCheckedChange={(value) => {
                                    void onSyncAutoSyncChange(value === true);
                                }}
                                aria-label={t('sync.menu.autoSync.aria')}
                            />
                            <span className='flex min-w-0 flex-col gap-0.5'>
                                <span className='text-foreground text-sm font-medium'>
                                    {t('sync.menu.autoSync.label')}
                                </span>
                                <span className='text-muted-foreground text-xs leading-4'>
                                    {t('sync.menu.autoSync.description')}
                                </span>
                            </span>
                        </label>
                        <div className='bg-border my-1 h-px' />
                    </>
                )}
                {(onSyncUploadMetadata || hasHistoryUploadActions) && (
                    <div role='group' aria-label={t('history.uploadToCloudStorage')}>
                        <div className='text-muted-foreground px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide uppercase'>
                            {t('sync.menu.upload.title')}
                        </div>
                        {onSyncUploadMetadata && (
                            <button
                                type='button'
                                onClick={() => {
                                    onOpenChange(false);
                                    void onSyncUploadMetadata();
                                }}
                                className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors'>
                                <CloudUpload size={14} className='shrink-0' />
                                {t('sync.menu.scope.config')}
                            </button>
                        )}
                        {hasHistoryUploadActions && (
                            <>
                                <button
                                    type='button'
                                    onClick={() => {
                                        onOpenChange(false);
                                        void onRunFullHistoryUpload({ force });
                                    }}
                                    className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors'>
                                    <CloudUpload size={14} className='shrink-0' />
                                    {t('sync.menu.scope.full')}
                                </button>
                                <button
                                    type='button'
                                    onClick={() => onOpenRecentSyncDialog('upload')}
                                    className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors'>
                                    <CalendarClock size={14} className='shrink-0' />
                                    {t('sync.menu.scope.recentHistory')}
                                </button>
                            </>
                        )}
                    </div>
                )}
                {(onSyncRestoreMetadata || hasHistoryRestoreActions) && <div className='bg-border my-1 h-px' />}
                {(onSyncRestoreMetadata || hasHistoryRestoreActions) && (
                    <div role='group' aria-label={t('history.restoreFromCloudStorage')}>
                        <div className='text-muted-foreground px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide uppercase'>
                            {t('sync.menu.download.title')}
                        </div>
                        {onSyncRestoreMetadata && (
                            <button
                                type='button'
                                onClick={() => {
                                    onOpenChange(false);
                                    void onSyncRestoreMetadata();
                                }}
                                className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors'>
                                <FolderDown size={14} className='shrink-0' />
                                {t('sync.menu.scope.config')}
                            </button>
                        )}
                        {hasHistoryRestoreActions && (
                            <>
                                <button
                                    type='button'
                                    onClick={() => {
                                        onOpenChange(false);
                                        void onRunFullHistoryRestore({ force });
                                    }}
                                    className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors'>
                                    <ImageDown size={14} className='shrink-0' />
                                    {t('sync.menu.scope.full')}
                                </button>
                                <button
                                    type='button'
                                    onClick={() => onOpenRecentSyncDialog('restore')}
                                    className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm whitespace-nowrap transition-colors'>
                                    <CalendarClock size={14} className='shrink-0' />
                                    {t('sync.menu.scope.recentHistory')}
                                </button>
                            </>
                        )}
                    </div>
                )}
                {(hasHistoryUploadActions || hasHistoryRestoreActions) && (
                    <>
                        <div className='bg-border my-1 h-px' />
                        <label className='text-muted-foreground hover:bg-accent hover:text-foreground flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors'>
                            <Checkbox
                                checked={force}
                                onCheckedChange={(value) => onForceChange(value === true)}
                                aria-label={t('history.forceOverwriteIgnoreTimestampsAndConflictChecks')}
                            />
                            <span>{t('sync.menu.force')}</span>
                        </label>
                    </>
                )}
            </PopoverContent>
        </Popover>
    );
}

type HistorySyncStatusBannerProps = {
    syncStatus?: SyncStatusDetails | null;
    syncStatusLabel?: string;
    statusDetailOpen: boolean;
    onToggleStatusDetail: () => void;
};

export function HistorySyncStatusBanner({
    syncStatus,
    syncStatusLabel,
    statusDetailOpen,
    onToggleStatusDetail
}: HistorySyncStatusBannerProps) {
    const { t, formatDateTime } = useAppLanguage();
    const s =
        syncStatus ??
        (syncStatusLabel
            ? { operation: '', operationLabel: syncStatusLabel, inProgress: false, done: false }
            : null);

    if (!s && !syncStatusLabel) return null;

    const active = s && (s.inProgress || !s.done);
    const legacyLabel = !s && syncStatusLabel;

    return (
        <div className='border-panel-divider mt-0 border-b bg-violet-500/5'>
            <div className='flex items-center gap-2 px-3 py-1.5'>
                {active ? (
                    <Spinner size='xs' className='shrink-0 text-violet-400' />
                ) : s?.done ? (
                    <Cloud size={12} className={cn('shrink-0', s.success ? 'text-emerald-400' : 'text-amber-400')} />
                ) : legacyLabel ? (
                    <Cloud size={12} className='shrink-0 text-violet-400' />
                ) : (
                    <Cloud size={12} className='shrink-0 text-violet-400' />
                )}
                <span className='truncate text-[11px] text-violet-300/80'>
                    {legacyLabel ? syncStatusLabel : (s?.operationLabel ?? s?.operation ?? t('history.syncing'))}
                </span>
                {s && s.inProgress && s.progress !== undefined && (
                    <span className='ml-auto shrink-0 text-[11px] text-violet-400 tabular-nums'>{s.progress}%</span>
                )}
                {s && s.done && (
                    <button
                        type='button'
                        onClick={onToggleStatusDetail}
                        className='ml-auto flex min-h-8 shrink-0 items-center gap-0.5 rounded px-2 py-1 text-[11px] text-violet-400/70 hover:text-violet-300'
                        aria-expanded={statusDetailOpen}
                        aria-label={statusDetailOpen ? t('history.collapseDetails') : t('history.expandDetails')}>
                        {statusDetailOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                )}
            </div>

            {s && (statusDetailOpen || s.inProgress) && (
                <div className='text-muted-foreground border-panel-divider border-t px-3 py-2 text-[11px]'>
                    {s.total != null && s.total > 0 && (
                        <div className='mb-2'>
                            <div className='mb-1 flex items-center justify-between'>
                                <span>
                                    {s.completed ?? 0} / {s.total}
                                </span>
                                <span className='tabular-nums'>
                                    {s.failed != null && s.failed > 0 && (
                                        <span className='text-red-400'>
                                            {s.failed} <LocalizedMessage id='tasks.error' />
                                        </span>
                                    )}
                                    {s.failed != null && s.failed > 0 && s.skipped != null && s.skipped > 0 && ' · '}
                                    {s.skipped != null && s.skipped > 0 && (
                                        <span className='text-amber-400'>
                                            {s.skipped} <LocalizedMessage id='history.skipped' />
                                        </span>
                                    )}
                                </span>
                            </div>
                            <div className='h-1 overflow-hidden rounded-full bg-violet-500/15'>
                                <div
                                    className='h-full rounded-full bg-violet-400 transition-[width]'
                                    style={{
                                        width: `${Math.min(100, Math.round(((s.completed ?? 0) / s.total) * 100))}%`
                                    }}
                                />
                            </div>
                        </div>
                    )}

                    <div className='text-muted-foreground/80 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]'>
                        {s.target && (
                            <span className='truncate' title={s.target}>
                                <LocalizedMessage id='history.target' /> {s.target}
                            </span>
                        )}
                        {s.bucket && (
                            <span>
                                <LocalizedMessage id='common.bucket' />: {s.bucket}
                            </span>
                        )}
                        {s.basePrefix && (
                            <span className='truncate' title={s.basePrefix}>
                                <LocalizedMessage id='history.prefix' /> {s.basePrefix}
                            </span>
                        )}
                        {s.snapshotId && (
                            <span>
                                <LocalizedMessage id='history.snapshot' /> {s.snapshotId}
                            </span>
                        )}
                        {s.manifestCreatedAt && (
                            <span>
                                <LocalizedMessage id='history.snapshotTime' />{' '}
                                {formatDateTime(s.manifestCreatedAt, {
                                    dateStyle: 'medium',
                                    timeStyle: 'short'
                                })}
                            </span>
                        )}
                        {s.startedAt && (
                            <span className='flex items-center gap-0.5'>
                                <Clock size={10} className='shrink-0' />
                                {formatDateTime(s.startedAt, {
                                    dateStyle: 'medium',
                                    timeStyle: 'short'
                                })}
                            </span>
                        )}
                        {(s.elapsedMs != null || (s.startedAt && s.completedAt)) && (
                            <span className='tabular-nums'>
                                {formatHistoryDuration(s.elapsedMs ?? s.completedAt! - s.startedAt!)}
                            </span>
                        )}
                        {s.success === true && (
                            <span className='text-emerald-400'>
                                <LocalizedMessage id='history.succeeded' />
                            </span>
                        )}
                        {s.success === false && (
                            <span className='text-red-400'>
                                <LocalizedMessage id='tasks.error' />
                            </span>
                        )}
                    </div>

                    {s.errors && s.errors.length > 0 && (
                        <div className='mt-2 space-y-1'>
                            {s.errors.map((err, i) => (
                                <div key={i} className='flex items-start gap-1.5 text-red-400/90'>
                                    <AlertTriangle size={10} className='mt-0.5 shrink-0' />
                                    <span className='break-all'>{err.message}</span>
                                    {err.details && (
                                        <span className='text-muted-foreground/60 ml-1 text-[10px]'>{err.details}</span>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {s.debug && s.debug.length > 0 && (
                        <div className='border-panel-divider bg-panel-soft mt-2 rounded-lg border p-2'>
                            <div className='mb-1 text-[10px] font-medium tracking-wide text-violet-300/70 uppercase'>
                                <LocalizedMessage id='history.sync.detailsTitle' />
                            </div>
                            <div className='text-muted-foreground/80 space-y-1 font-mono text-[10px] leading-4'>
                                {s.debug.slice(-6).map((entry, i) => (
                                    <div key={`${entry.at}-${i}`} className='break-all'>
                                        <span className='text-violet-300/70'>{entry.step}</span>
                                        {entry.filename && (
                                            <span className='text-muted-foreground/60'> {entry.filename}</span>
                                        )}
                                        <span> · {entry.message}</span>
                                        {entry.elapsedMs !== undefined && (
                                            <span className='text-muted-foreground/60'>
                                                {' '}
                                                +{formatHistoryDuration(entry.elapsedMs)}
                                            </span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

type HistoryRecentSyncDialogProps = {
    action: RecentSyncAction | null;
    historyNoun: string;
    rangeUnit: RecentRangeUnit;
    rangeAmount: string;
    rangeIsValid: boolean;
    onClose: () => void;
    onRangeUnitChange: (unit: RecentRangeUnit) => void;
    onRangeAmountChange: (amount: string) => void;
    onConfirm: () => void;
};

export function HistoryRecentSyncDialog({
    action,
    historyNoun,
    rangeUnit,
    rangeAmount,
    rangeIsValid,
    onClose,
    onRangeUnitChange,
    onRangeAmountChange,
    onConfirm
}: HistoryRecentSyncDialogProps) {
    const { t } = useAppLanguage();

    return (
        <Dialog
            open={!!action}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}>
            <DialogContent className='border-border bg-background text-foreground sm:max-w-md'>
                <DialogHeader>
                    <DialogTitle>
                        {action === 'restore'
                            ? t('history.restoreRecentHistoryTitle', { noun: historyNoun })
                            : t('history.syncRecentHistoryTitle', { noun: historyNoun })}
                    </DialogTitle>
                    <DialogDescription>
                        <LocalizedMessage id='history.chooseTheRecentTimeRangeToProcess' />
                    </DialogDescription>
                </DialogHeader>
                <div className='space-y-4 py-1'>
                    <div className='space-y-2'>
                        <Label>
                            <LocalizedMessage id='history.timeUnit' />
                        </Label>
                        <ToggleGroup
                            type='single'
                            value={rangeUnit}
                            onValueChange={(value) => {
                                if (value === 'hours' || value === 'days') onRangeUnitChange(value);
                            }}
                            className='border-border grid w-full grid-cols-2 rounded-lg border p-1'
                            variant='outline'
                            size='sm'>
                            <ToggleGroupItem value='days' className='rounded-md text-sm'>
                                <LocalizedMessage id='history.byDays' />
                            </ToggleGroupItem>
                            <ToggleGroupItem value='hours' className='rounded-md text-sm'>
                                <LocalizedMessage id='history.byHours' />
                            </ToggleGroupItem>
                        </ToggleGroup>
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='recent-sync-range'>
                            {rangeUnit === 'hours' ? t('history.recentHoursCount') : t('history.recentDaysCount')}
                        </Label>
                        <Input
                            id='recent-sync-range'
                            type='number'
                            inputMode='numeric'
                            min={1}
                            step={1}
                            value={rangeAmount}
                            onChange={(event) => onRangeAmountChange(event.target.value)}
                            aria-invalid={!rangeIsValid}
                        />
                        {!rangeIsValid && (
                            <p className='text-xs text-red-400'>
                                <LocalizedMessage id='history.enterAnIntegerGreaterThan0' />
                            </p>
                        )}
                    </div>
                </div>
                <DialogFooter className='gap-2 sm:justify-end'>
                    <DialogClose asChild>
                        <Button type='button' variant='outline'>
                            <LocalizedMessage id='tasks.cancel' />
                        </Button>
                    </DialogClose>
                    <Button type='button' disabled={!rangeIsValid} onClick={onConfirm}>
                        {action === 'restore' ? t('history.continueRestore') : t('history.continueSync')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
