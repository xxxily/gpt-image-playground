'use client';

import { LocalizedMessage } from '@/components/localized-message';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { normalizePromptHistoryLimit } from '@/lib/prompt-history';
import { AlertTriangle, Cpu, Database, FolderOpen, History, Radio, Settings, Wifi } from 'lucide-react';
import { MainVideoDefaultsSubsection } from './main-video-defaults-subsection';
import type { SettingsPanelProps } from './types';

export function MainRuntimeStorageSection({ controller }: SettingsPanelProps) {
    const { t, draft } = controller;

    return (
        <ProviderSection
            title={t('settings.runtime.runtimeAndStorage')}
            description={t('settings.runtime.configureApiConnectionsConcurrentTaskCountAndImage')}
            icon={<Settings className='h-4 w-4' />}>
            <div className='space-y-3'>
                <div className='flex flex-wrap items-center gap-2'>
                    <Label className='flex items-center gap-2'>
                        <Radio className='text-muted-foreground h-4 w-4' />
                        <LocalizedMessage id='settings.runtime.apiConnectionMode' />
                    </Label>
                    {statusBadge(
                        draft.effectiveConnectionMode === 'proxy'
                            ? t('settings.general.serverProxy')
                            : t('settings.general.clientDirect'),
                        draft.effectiveConnectionMode === 'proxy' ? 'green' : 'amber'
                    )}
                </div>
                <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                    <button
                        type='button'
                        onClick={() => {
                            if (!draft.directLinkRestriction) draft.setConnectionMode('proxy');
                        }}
                        disabled={!!draft.directLinkRestriction}
                        aria-pressed={draft.effectiveConnectionMode === 'proxy'}
                        className={`focus-visible:ring-ring/50 flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${draft.effectiveConnectionMode === 'proxy' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                        <Wifi className='h-4 w-4' />
                        <LocalizedMessage id='settings.general.serverProxy' />
                    </button>
                    <button
                        type='button'
                        onClick={() => draft.setConnectionMode('direct')}
                        aria-pressed={draft.effectiveConnectionMode === 'direct'}
                        className={`focus-visible:ring-ring/50 flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none ${draft.effectiveConnectionMode === 'direct' ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                        <Wifi className='h-4 w-4 rotate-45' />
                        <LocalizedMessage id='settings.general.clientDirect' />
                    </button>
                </div>
                {draft.directLinkRestriction && (
                    <div className='rounded-xl border border-sky-500/25 bg-sky-500/10 p-3'>
                        <div className='flex gap-2'>
                            <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300' />
                            <div className='space-y-1 text-xs text-sky-800 dark:text-sky-200/90'>
                                <p className='font-medium'>
                                    <LocalizedMessage id='settings.runtime.lockedToClientDirect' />
                                </p>
                                <p>{draft.directLinkRestrictionMessage}</p>
                            </div>
                        </div>
                    </div>
                )}
                {draft.effectiveConnectionMode === 'direct' ? (
                    <div className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3'>
                        <div className='flex gap-2'>
                            <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300' />
                            <div className='space-y-1 text-xs text-amber-800 dark:text-amber-200/90'>
                                <p className='font-medium'>
                                    <LocalizedMessage id='settings.runtime.clientDirectNotes' />
                                </p>
                                <ul className='list-inside list-disc space-y-0.5 text-amber-800/80 dark:text-amber-200/75'>
                                    <li>
                                        <LocalizedMessage id='settings.runtime.theBrowserDirectlyAccessesTheProviderOrRelay' />
                                    </li>
                                    <li>
                                        <LocalizedMessage id='settings.runtime.openaiCompatibleEndpointsUsuallyRequireCorsSupportGoogle' />
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </div>
                ) : (
                    <p className='text-muted-foreground text-xs'>
                        <LocalizedMessage id='settings.runtime.requestsAreProxiedThroughTheServerSoApi' />
                    </p>
                )}
            </div>

            <div className='space-y-3'>
                <div className='flex items-center gap-2'>
                    <Label htmlFor='max-concurrent-tasks' className='flex items-center gap-2'>
                        <Cpu className='text-muted-foreground h-4 w-4' />
                        <LocalizedMessage id='settings.runtime.concurrentTasks' />
                    </Label>
                    <span className='inline-flex items-center rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-medium text-violet-700 dark:text-violet-300'>
                        {draft.maxConcurrentTasks}
                    </span>
                </div>
                <div className='flex items-center gap-4'>
                    <input
                        id='max-concurrent-tasks'
                        type='range'
                        min='1'
                        max='10'
                        value={draft.maxConcurrentTasks}
                        onChange={(event) => draft.setMaxConcurrentTasks(parseInt(event.target.value, 10))}
                        className='bg-muted h-2 flex-1 appearance-none rounded-full accent-violet-600'
                    />
                    <span className='text-muted-foreground w-8 text-right font-mono text-sm tabular-nums'>
                        {draft.maxConcurrentTasks}
                    </span>
                </div>
                <p className='text-muted-foreground text-xs'>
                    <LocalizedMessage id='settings.runtime.numberOfApiRequestsToRunConcurrentlyHigher' />
                </p>
            </div>

            <div className='space-y-3'>
                <div className='flex items-center gap-2'>
                    <Label htmlFor='prompt-history-limit' className='flex items-center gap-2'>
                        <History className='text-muted-foreground h-4 w-4' />
                        <LocalizedMessage id='settings.runtime.promptHistoryLimit' />
                    </Label>
                    <span className='inline-flex items-center rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-medium text-violet-700 dark:text-violet-300'>
                        {draft.promptHistoryLimit}
                    </span>
                </div>
                <div className='flex items-center gap-4'>
                    <input
                        id='prompt-history-limit'
                        type='range'
                        min='1'
                        max='100'
                        value={draft.promptHistoryLimit}
                        onChange={(event) =>
                            draft.setPromptHistoryLimit(normalizePromptHistoryLimit(event.target.value))
                        }
                        className='bg-muted h-2 flex-1 appearance-none rounded-full accent-violet-600'
                    />
                    <span className='text-muted-foreground w-10 text-right font-mono text-sm tabular-nums'>
                        {draft.promptHistoryLimit}
                    </span>
                </div>
                <p className='text-muted-foreground text-xs'>
                    <LocalizedMessage id='settings.runtime.recordsRecentlyUsedPromptsDefaultsTo20Items' />
                </p>
            </div>

            <MainVideoDefaultsSubsection controller={controller} />

            <div className='space-y-3'>
                <div className='flex flex-wrap items-center gap-2'>
                    <Label className='flex items-center gap-2'>
                        <Database className='text-muted-foreground h-4 w-4' />
                        <LocalizedMessage id='settings.runtime.imageStorageMode' />
                    </Label>
                    {statusBadge(
                        draft.storageMode !== 'auto' ? 'UI' : 'AUTO',
                        draft.storageMode !== 'auto' ? 'green' : 'blue'
                    )}
                </div>
                <Select
                    onValueChange={(value) => draft.setStorageMode(value as typeof draft.storageMode)}
                    value={draft.storageMode}>
                    <SelectTrigger className='bg-background text-foreground h-10 w-full rounded-xl'>
                        <SelectValue placeholder={t('settings.runtime.chooseStorageMode')} />
                    </SelectTrigger>
                    <SelectContent>
                        {draft.storageOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <div className='text-muted-foreground space-y-1 text-xs'>
                    <p>
                        <strong>
                            <LocalizedMessage id='settings.runtime.autoDetect' />
                        </strong>{' '}
                        <LocalizedMessage id='settings.runtime.vercelIndexeddbLocalRunFileSystem' />
                    </p>
                    <p>
                        <strong>
                            <LocalizedMessage id='settings.runtime.fileSystem' />
                        </strong>{' '}
                        <LocalizedMessage id='settings.runtime.webSavesTo' />{' '}
                        <code className='text-foreground'>./generated-images</code>
                        <LocalizedMessage id='settings.runtime.desktopSavesToTheAppDataDirectoryOr' />
                    </p>
                    <p>
                        <strong>IndexedDB:</strong>{' '}
                        <LocalizedMessage id='settings.runtime.imagesAreSavedInBrowserLocalStorageSuitable' />
                    </p>
                </div>
                {draft.isDesktopRuntime && draft.storageMode === 'fs' && (
                    <div className='rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3'>
                        <div className='space-y-2'>
                            <div className='flex items-center justify-between gap-2'>
                                <Label
                                    htmlFor='desktop-image-storage-path'
                                    className='flex items-center gap-2 text-sm font-medium'>
                                    <FolderOpen className='h-4 w-4 text-emerald-600 dark:text-emerald-300' />
                                    <LocalizedMessage id='settings.runtime.desktopFolder' />
                                </Label>
                                {draft.imageStoragePath
                                    ? statusBadge(t('settings.runtime.customPath'), 'green')
                                    : statusBadge(t('settings.runtime.defaultPath'), 'blue')}
                            </div>
                            <Input
                                id='desktop-image-storage-path'
                                value={draft.imageStoragePath}
                                onChange={(event) => {
                                    draft.setImageStoragePath(event.target.value);
                                    draft.setImageStoragePathError('');
                                }}
                                placeholder={
                                    draft.defaultImageStoragePath || t('settings.runtime.defaultAppDataDirectoryPlaceholder')
                                }
                                className='bg-background text-foreground h-10 rounded-xl font-mono text-xs'
                                aria-label={t('settings.general.desktopImageStoragePath')}
                            />
                            <div className='flex flex-wrap gap-2'>
                                {draft.imageStoragePath && (
                                    <Button
                                        type='button'
                                        variant='ghost'
                                        onClick={() => {
                                            draft.setImageStoragePath('');
                                            draft.setImageStoragePathError('');
                                        }}
                                        className='text-muted-foreground hover:text-foreground min-h-[44px] rounded-xl'>
                                        <LocalizedMessage id='settings.runtime.useDefaultPath' />
                                    </Button>
                                )}
                            </div>
                            <p className='text-xs leading-5 text-emerald-800 dark:text-emerald-100/90'>
                                <LocalizedMessage id='settings.runtime.whenEmptySavesByDefaultUnderTheApp' />{' '}
                                <code className='text-foreground'>generated-images</code>
                                <LocalizedMessage id='settings.runtime.toUseACustomDirectoryEnterTheAbsolute' />
                            </p>
                            {draft.imageStoragePathError && (
                                <p className='text-xs text-red-600 dark:text-red-300' role='alert'>
                                    {draft.imageStoragePathError}
                                </p>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </ProviderSection>
    );
}
