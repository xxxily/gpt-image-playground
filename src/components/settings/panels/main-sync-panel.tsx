'use client';

import { LocalizedMessage } from '@/components/localized-message';
import { SecretInput } from '@/components/settings/secret-input';
import { AUTO_SYNC_SCOPE_OPTIONS } from '@/components/settings/settings-options';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { DEFAULT_SYNC_CONFIG } from '@/lib/sync';
import { Cloud } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function MainSyncPanel({ controller }: SettingsPanelProps) {
    const { t, draft, persistence } = controller;

    return (
        <ProviderSection
            title={t('settings.sync.cloudStorageSync')}
            description={t('settings.sync.configureS3CompatibleObjectStorageForThisDevice')}
            icon={<Cloud className='h-4 w-4' />}>
            <div className='space-y-4'>
                <div className='rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-100'>
                    <LocalizedMessage id='settings.sync.thisIsSingleUserSelfHostedModeEach' />
                </div>

                <div className='flex flex-wrap items-center gap-2'>
                    <Cloud className='text-muted-foreground h-4 w-4' />
                    <span className='text-foreground text-sm font-medium'>
                        <LocalizedMessage id='settings.sync.s3CompatibleObjectStorage' />
                    </span>
                    {draft.isS3Configured
                        ? statusBadge(t('settings.sync.localConfigured'), 'green')
                        : statusBadge(t('common.notConfigured'), 'amber')}
                </div>

                <div
                    className={`border-border bg-background/60 rounded-xl border p-3 ${draft.isS3Configured ? 'opacity-60' : ''}`}>
                    <div className='flex items-start gap-3'>
                        <Checkbox
                            id='sync-hide-when-unconfigured'
                            checked={draft.syncHideWhenUnconfiguredChecked}
                            disabled={draft.isS3Configured}
                            onCheckedChange={(checked) => {
                                if (draft.isS3Configured) return;
                                draft.setSyncHideWhenUnconfigured(checked === true);
                            }}
                            className='mt-0.5'
                        />
                        <div className='min-w-0 space-y-1'>
                            <Label
                                htmlFor='sync-hide-when-unconfigured'
                                className={`text-foreground text-sm font-medium ${draft.isS3Configured ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                                {t('settings.sync.visibility.hideWhenUnconfigured.label')}
                            </Label>
                            <p className='text-muted-foreground text-xs leading-5'>
                                {t(
                                    draft.isS3Configured
                                        ? 'settings.sync.visibility.hideWhenUnconfigured.disabledDescription'
                                        : 'settings.sync.visibility.hideWhenUnconfigured.description'
                                )}
                            </p>
                        </div>
                    </div>
                </div>

                <div className='grid gap-3 sm:grid-cols-2'>
                    <div className='space-y-2'>
                        <Label htmlFor='s3-endpoint' className='text-muted-foreground text-xs'>
                            <LocalizedMessage id='common.endpoint' />
                        </Label>
                        <Input
                            id='s3-endpoint'
                            type='url'
                            value={draft.s3Endpoint}
                            onChange={(event) => draft.setS3Endpoint(event.target.value)}
                            placeholder='https://s3.example.com'
                            autoComplete='off'
                            className='bg-background text-foreground h-10 rounded-xl font-mono'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='s3-bucket' className='text-muted-foreground text-xs'>
                            <LocalizedMessage id='common.bucket' />
                        </Label>
                        <Input
                            id='s3-bucket'
                            value={draft.s3Bucket}
                            onChange={(event) => draft.setS3Bucket(event.target.value)}
                            placeholder='gpt-image-playground'
                            autoComplete='off'
                            className='bg-background text-foreground h-10 rounded-xl font-mono'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='s3-region' className='text-muted-foreground text-xs'>
                            Region
                        </Label>
                        <Input
                            id='s3-region'
                            value={draft.s3Region}
                            onChange={(event) => draft.setS3Region(event.target.value)}
                            placeholder='us-east-1'
                            autoComplete='off'
                            className='bg-background text-foreground h-10 rounded-xl font-mono'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='s3-access-key-id' className='text-muted-foreground text-xs'>
                            Access Key ID
                        </Label>
                        <Input
                            id='s3-access-key-id'
                            value={draft.s3AccessKeyId}
                            onChange={(event) => draft.setS3AccessKeyId(event.target.value)}
                            placeholder='your_access_key'
                            autoComplete='off'
                            spellCheck={false}
                            className='bg-background text-foreground h-10 rounded-xl font-mono'
                        />
                    </div>
                    <div className='space-y-2 sm:col-span-2'>
                        <Label htmlFor='s3-secret-access-key' className='text-muted-foreground text-xs'>
                            Secret Access Key
                        </Label>
                        <SecretInput
                            id='s3-secret-access-key'
                            value={draft.s3SecretAccessKey}
                            onChange={draft.setS3SecretAccessKey}
                            visible={draft.showS3SecretAccessKey}
                            onVisibleChange={() => draft.setShowS3SecretAccessKey((value) => !value)}
                            placeholder='your_secret_key'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='s3-prefix' className='text-muted-foreground text-xs'>
                            <LocalizedMessage id='settings.sync.remoteRootPrefix' />
                        </Label>
                        <Input
                            id='s3-prefix'
                            value={draft.s3Prefix}
                            onChange={(event) => draft.setS3Prefix(event.target.value)}
                            placeholder={DEFAULT_SYNC_CONFIG.s3.prefix}
                            autoComplete='off'
                            className='bg-background text-foreground h-10 rounded-xl font-mono'
                        />
                    </div>
                    <div className='space-y-2'>
                        <Label htmlFor='s3-profile-id' className='text-muted-foreground text-xs'>
                            <LocalizedMessage id='settings.sync.profileDeviceNamespace' />
                        </Label>
                        <Input
                            id='s3-profile-id'
                            value={draft.s3ProfileId}
                            onChange={(event) => draft.setS3ProfileId(event.target.value)}
                            placeholder='default'
                            autoComplete='off'
                            className='bg-background text-foreground h-10 rounded-xl font-mono'
                        />
                    </div>
                </div>

                <div className='flex items-center space-x-2'>
                    <Checkbox
                        id='s3-force-path-style'
                        checked={draft.s3ForcePathStyle}
                        onCheckedChange={(checked) => draft.setS3ForcePathStyle(!!checked)}
                    />
                    <Label htmlFor='s3-force-path-style' className='text-muted-foreground cursor-pointer text-sm'>
                        <LocalizedMessage id='settings.sync.usePathStyleAccessUsuallyRequiredForRustfs' />
                    </Label>
                </div>

                <div className='border-border bg-background/60 rounded-xl border p-3'>
                    <div className='flex items-start gap-3'>
                        <Checkbox
                            id='s3-allow-remote-deletion'
                            checked={draft.s3AllowRemoteDeletion}
                            onCheckedChange={(checked) => draft.setS3AllowRemoteDeletion(!!checked)}
                            className='mt-0.5'
                        />
                        <div className='min-w-0 space-y-1'>
                            <Label
                                htmlFor='s3-allow-remote-deletion'
                                className='text-foreground cursor-pointer text-sm font-medium'>
                                <LocalizedMessage id='settings.sync.allowSyncingRemoteImageDeletion' />
                            </Label>
                            <p className='text-muted-foreground text-xs leading-5'>
                                <LocalizedMessage id='settings.sync.offByDefaultNormalSyncOnlyNeedsRead' />
                            </p>
                        </div>
                    </div>
                </div>

                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>
                        <LocalizedMessage id='settings.sync.cloudStorageRequestMode' />
                    </Label>
                    <div className='grid gap-2 sm:grid-cols-2'>
                        <button
                            type='button'
                            onClick={() => draft.setS3RequestMode('direct')}
                            aria-pressed={draft.effectiveS3RequestMode === 'direct'}
                            className={`focus-visible:ring-ring/50 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:outline-none ${draft.effectiveS3RequestMode === 'direct' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                            <span className='block font-medium'>
                                {draft.isDesktopRuntime ? t('settings.sync.desktopRustProxy') : t('settings.general.clientDirect')}
                            </span>
                            <span className='mt-1 block text-xs opacity-75'>
                                {draft.isDesktopRuntime
                                    ? t('settings.sync.useLocalTauriNetworkLayer')
                                    : t('settings.sync.defaultRequiresStorageCors')}
                            </span>
                        </button>
                        <button
                            type='button'
                            onClick={() => draft.setS3RequestMode('server')}
                            disabled={draft.isDesktopRuntime || draft.clientDirectLinkPriority}
                            aria-pressed={draft.effectiveS3RequestMode === 'server'}
                            className={`focus-visible:ring-ring/50 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-[3px] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${draft.effectiveS3RequestMode === 'server' ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                            <span className='block font-medium'>
                                <LocalizedMessage id='settings.general.serverProxy' />
                            </span>
                            <span className='mt-1 block text-xs opacity-75'>
                                <LocalizedMessage id='settings.sync.useOnlyWhenDirectCorsFailsAndThe' />
                            </span>
                        </button>
                    </div>
                    {draft.clientDirectLinkPriority && !draft.isDesktopRuntime && (
                        <p className='text-xs text-amber-700 dark:text-amber-300'>
                            <LocalizedMessage id='settings.sync.clientDirectLinkPriorityIsEnabledForThis' />
                        </p>
                    )}
                </div>

                <div className='border-border bg-background/60 space-y-3 rounded-xl border p-3'>
                    <div className='flex items-start gap-3'>
                        <Checkbox
                            id='sync-auto-sync-enabled'
                            checked={draft.syncAutoSyncEnabled}
                            onCheckedChange={(checked) => draft.setSyncAutoSyncEnabled(!!checked)}
                            className='mt-0.5'
                        />
                        <div className='min-w-0 space-y-1'>
                            <Label
                                htmlFor='sync-auto-sync-enabled'
                                className='text-foreground cursor-pointer text-sm font-medium'>
                                <LocalizedMessage id='sync.menu.autoSync.label' />
                            </Label>
                            <p className='text-muted-foreground text-xs leading-5'>
                                <LocalizedMessage id='settings.sync.whenEnabledLocalChangesAreUploadedForThe' />
                            </p>
                        </div>
                    </div>

                    {draft.syncAutoSyncEnabled && (
                        <div className='grid gap-2 pl-7 sm:grid-cols-2'>
                            {AUTO_SYNC_SCOPE_OPTIONS.map((scope) => (
                                <label
                                    key={scope.key}
                                    htmlFor={`sync-auto-scope-${scope.key}`}
                                    className='border-border/70 bg-muted/20 flex cursor-pointer items-start gap-2 rounded-lg border p-2.5'>
                                    <Checkbox
                                        id={`sync-auto-scope-${scope.key}`}
                                        checked={draft.syncAutoSyncScopes[scope.key]}
                                        onCheckedChange={(checked) =>
                                            draft.handleAutoSyncScopeChange(scope.key, !!checked)
                                        }
                                        className='mt-0.5'
                                    />
                                    <span className='min-w-0'>
                                        <span className='text-foreground block text-sm font-medium'>{scope.label}</span>
                                        <span className='text-muted-foreground mt-0.5 block text-xs leading-5'>
                                            {scope.description}
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    )}
                </div>

                <div className='flex flex-wrap gap-2'>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        onClick={persistence.handleFetchS3Status}
                        disabled={draft.s3StatusLoading}
                        className='rounded-xl'>
                        {draft.s3StatusLoading ? <Spinner size='sm' className='mr-1' /> : null}
                        <LocalizedMessage id='settings.sync.refreshStatus' />
                    </Button>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        onClick={persistence.handleTestS3Connection}
                        disabled={draft.s3TestLoading || !draft.isS3Configured}
                        className='rounded-xl'>
                        {draft.s3TestLoading ? <Spinner size='sm' className='mr-1' /> : null}
                        <LocalizedMessage id='settings.sync.testS3Connection' />
                    </Button>
                    <Button
                        type='button'
                        variant='ghost'
                        size='sm'
                        onClick={persistence.handleClearLocalS3Settings}
                        className='text-muted-foreground rounded-xl hover:bg-red-500/10 hover:text-red-600'>
                        <LocalizedMessage id='settings.sync.clearLocalS3Settings' />
                    </Button>
                </div>

                {draft.s3Status && (
                    <div className='border-border bg-background/60 space-y-1 rounded-xl border p-3 text-xs'>
                        <div className='grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3'>
                            <span className='text-muted-foreground'>
                                <LocalizedMessage id='common.endpoint' />
                            </span>
                            <span className='text-foreground col-span-2 truncate font-mono'>
                                {draft.s3Status.endpoint || '—'}
                            </span>
                            <span className='text-muted-foreground'>
                                <LocalizedMessage id='common.bucket' />
                            </span>
                            <span className='text-foreground col-span-2 truncate font-mono'>
                                {draft.s3Status.bucket || '—'}
                            </span>
                            <span className='text-muted-foreground'>Region</span>
                            <span className='text-foreground col-span-2 font-mono'>{draft.s3Status.region || '—'}</span>
                            <span className='text-muted-foreground'>
                                <LocalizedMessage id='settings.sync.rootPrefix' />
                            </span>
                            <span className='text-foreground col-span-2 truncate font-mono'>
                                {draft.s3Status.rootPrefix || '—'}
                            </span>
                            <span className='text-muted-foreground'>Profile</span>
                            <span className='text-foreground col-span-2 font-mono'>
                                {draft.s3Status.profileId || '—'}
                            </span>
                            <span className='text-muted-foreground'>
                                <LocalizedMessage id='common.remoteDelete' />
                            </span>
                            <span className='text-foreground col-span-2'>
                                {draft.s3Status.allowRemoteDeletion ? t('settings.sync.allowed') : t('settings.sync.notEnabled')}
                            </span>
                        </div>
                    </div>
                )}
                {draft.s3TestResult && (
                    <div
                        className={`rounded-xl border p-3 text-xs ${draft.s3TestResult.ok ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' : 'border-red-500/25 bg-red-500/10 text-red-800 dark:text-red-200'}`}>
                        {draft.s3TestResult.message}
                    </div>
                )}
                <p className='text-muted-foreground text-xs'>
                    <LocalizedMessage id='settings.sync.afterSavingACloudSyncIconAppearsIn' />
                </p>
            </div>
        </ProviderSection>
    );
}
