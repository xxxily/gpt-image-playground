'use client';

import { LocalizedMessage } from '@/components/localized-message';
import { ProviderSection, statusBadge } from '@/components/settings/view-shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ExternalLink } from '@/components/ui/external-link';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { DesktopPromoServiceMode, DesktopProxyMode } from '@/lib/desktop-config';
import { DESKTOP_APP_DOWNLOAD_URL, DESKTOP_ONLY_SETTINGS_MESSAGE } from '@/lib/desktop-guidance';
import { AlertTriangle, Bug, Download, Globe, Plus, Trash2, Wifi } from 'lucide-react';
import * as React from 'react';
import type { SettingsPanelProps } from './types';

export function MainDesktopPanel({ controller }: SettingsPanelProps) {
    const { t, hasLegacyConfigBackup, draft, persistence } = controller;
    const importConfigFileRef = React.useRef<HTMLInputElement>(null);

    return (
        <>
            <ProviderSection
                title={t('settings.desktop.desktopSettings')}
                description={t('settings.desktop.tauriDesktopRustProxyAndDebugMode')}
                icon={<Bug className='h-4 w-4' />}>
                {draft.isDesktopRuntime ? (
                    <>
                        <div className='space-y-3'>
                            <div className='flex flex-wrap items-center gap-2'>
                                <Label className='flex items-center gap-2'>
                                    <Wifi className='text-muted-foreground h-4 w-4' />
                                    <LocalizedMessage id='settings.desktop.proxyModeDesktopRustRequestsOnly' />
                                </Label>
                                {statusBadge(
                                    draft.desktopProxyMode,
                                    draft.desktopProxyMode === 'disabled'
                                        ? 'amber'
                                        : draft.desktopProxyMode === 'system'
                                          ? 'green'
                                          : 'blue'
                                )}
                            </div>
                            <div className='grid grid-cols-1 gap-2 sm:grid-cols-3'>
                                {(
                                    [
                                        ['disabled', t('settings.desktop.disableProxy')],
                                        ['system', t('settings.desktop.defaultEnvironmentProxy')],
                                        ['manual', t('settings.desktop.manualProxy')]
                                    ] as [DesktopProxyMode, string][]
                                ).map(([value, label]) => (
                                    <button
                                        key={value}
                                        type='button'
                                        onClick={() => {
                                            draft.setDesktopProxyMode(value);
                                            draft.setProxyUrlError('');
                                        }}
                                        aria-pressed={draft.desktopProxyMode === value}
                                        className={`focus-visible:ring-ring/50 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none ${draft.desktopProxyMode === value ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                            {draft.desktopProxyMode === 'manual' && (
                                <div className='space-y-2'>
                                    <Label htmlFor='desktop-proxy-url' className='text-muted-foreground text-xs'>
                                        <LocalizedMessage id='settings.desktop.proxyAddress' />
                                    </Label>
                                    <Input
                                        id='desktop-proxy-url'
                                        type='text'
                                        placeholder={t('settings.desktop.1270017890OrSocks5127')}
                                        value={draft.desktopProxyUrl}
                                        onChange={(event) => {
                                            draft.setDesktopProxyUrl(event.target.value);
                                            draft.setProxyUrlError('');
                                        }}
                                        autoComplete='off'
                                        className={`bg-background text-foreground h-10 rounded-xl ${draft.proxyUrlError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                                    />
                                    {draft.proxyUrlError && (
                                        <p className='text-xs text-red-500' role='alert'>
                                            {draft.proxyUrlError}
                                        </p>
                                    )}
                                </div>
                            )}
                            {draft.desktopProxyMode === 'system' && (
                                <p className='text-muted-foreground text-xs'>
                                    <LocalizedMessage id='settings.desktop.useTheDefaultProxyBehaviorOfTheRust' />
                                </p>
                            )}
                            {draft.desktopProxyMode === 'disabled' && (
                                <p className='text-muted-foreground text-xs'>
                                    <LocalizedMessage id='settings.desktop.theRustProxyConnectsDirectlyToApiServers' />
                                </p>
                            )}
                        </div>

                        <div className='space-y-3'>
                            <div className='flex flex-wrap items-center gap-2'>
                                <Label className='flex items-center gap-2'>
                                    <Globe className='text-muted-foreground h-4 w-4' />
                                    <LocalizedMessage id='settings.desktop.promoContentFetching' />
                                </Label>
                                {statusBadge(
                                    draft.desktopPromoServiceMode === 'disabled'
                                        ? t('common.close')
                                        : draft.desktopPromoServiceMode === 'current'
                                          ? t('settings.desktop.currentSite')
                                          : draft.desktopPromoServiceMode === 'origin'
                                            ? t('settings.desktop.customDomain')
                                            : t('settings.desktop.fullEndpoint'),
                                    draft.desktopPromoServiceMode === 'disabled' ? 'amber' : 'blue'
                                )}
                            </div>
                            <div className='grid grid-cols-1 gap-2 sm:grid-cols-4'>
                                {(
                                    [
                                        ['current', t('settings.desktop.currentSite')],
                                        ['origin', t('settings.desktop.customDomain')],
                                        ['endpoint', t('settings.desktop.fullEndpoint')],
                                        ['disabled', t('common.close')]
                                    ] as [DesktopPromoServiceMode, string][]
                                ).map(([value, label]) => (
                                    <button
                                        key={value}
                                        type='button'
                                        onClick={() => {
                                            draft.setDesktopPromoServiceMode(value);
                                            draft.setPromoServiceUrlError('');
                                            if (value === 'disabled' || value === 'current') {
                                                draft.setDesktopPromoServiceUrl('');
                                            }
                                        }}
                                        aria-pressed={draft.desktopPromoServiceMode === value}
                                        className={`focus-visible:ring-ring/50 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-visible:ring-[3px] focus-visible:outline-none ${draft.desktopPromoServiceMode === value ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'}`}>
                                        {label}
                                    </button>
                                ))}
                            </div>
                            {draft.desktopPromoServiceMode === 'origin' && (
                                <div className='space-y-2'>
                                    <Label htmlFor='desktop-promo-service-url' className='text-muted-foreground text-xs'>
                                        <LocalizedMessage id='settings.desktop.promoServiceDomain' />
                                    </Label>
                                    <Input
                                        id='desktop-promo-service-url'
                                        type='text'
                                        placeholder='https://content.example.com'
                                        value={draft.desktopPromoServiceUrl}
                                        onChange={(event) => {
                                            draft.setDesktopPromoServiceUrl(event.target.value);
                                            draft.setPromoServiceUrlError('');
                                        }}
                                        autoComplete='off'
                                        className={`bg-background text-foreground h-10 rounded-xl ${draft.promoServiceUrlError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                                    />
                                </div>
                            )}
                            {draft.desktopPromoServiceMode === 'endpoint' && (
                                <div className='space-y-2'>
                                    <Label
                                        htmlFor='desktop-promo-service-endpoint'
                                        className='text-muted-foreground text-xs'>
                                        <LocalizedMessage id='settings.desktop.fullPromoApiUrl' />
                                    </Label>
                                    <Input
                                        id='desktop-promo-service-endpoint'
                                        type='text'
                                        placeholder='https://content.example.com/api/promo/placements'
                                        value={draft.desktopPromoServiceUrl}
                                        onChange={(event) => {
                                            draft.setDesktopPromoServiceUrl(event.target.value);
                                            draft.setPromoServiceUrlError('');
                                        }}
                                        autoComplete='off'
                                        className={`bg-background text-foreground h-10 rounded-xl ${draft.promoServiceUrlError ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                                    />
                                </div>
                            )}
                            {draft.desktopPromoServiceMode === 'current' && (
                                <p className='text-muted-foreground text-xs'>
                                    <LocalizedMessage id='settings.desktop.desktopRequestsApiPromoPlacementsFromTheCurrent' />
                                </p>
                            )}
                            {draft.desktopPromoServiceMode === 'disabled' && (
                                <p className='text-muted-foreground text-xs'>
                                    <LocalizedMessage id='settings.desktop.desktopDoesNotRequestThePromoApiAnd' />
                                </p>
                            )}
                            {draft.promoServiceUrlError && (
                                <p className='text-xs text-red-500' role='alert'>
                                    {draft.promoServiceUrlError}
                                </p>
                            )}
                            {draft.desktopPromoPlacementsUrl && draft.desktopPromoServiceMode !== 'disabled' && (
                                <p className='border-border bg-background text-muted-foreground rounded-xl border px-3 py-2 text-xs break-all'>
                                    {draft.desktopPromoPlacementsUrl}
                                </p>
                            )}
                        </div>

                        <div className='space-y-3'>
                            <div className='flex items-center gap-2'>
                                <Label htmlFor='desktop-debug-mode' className='flex items-center gap-2'>
                                    <Bug className='text-muted-foreground h-4 w-4' />
                                    <LocalizedMessage id='settings.desktop.debugMode' />
                                </Label>
                                {draft.desktopDebugMode
                                    ? statusBadge(t('common.on'), 'blue')
                                    : statusBadge(t('common.close'), 'amber')}
                            </div>
                            <div className='flex items-center space-x-2'>
                                <Checkbox
                                    id='desktop-debug-mode'
                                    checked={draft.desktopDebugMode}
                                    onCheckedChange={(checked) => draft.setDesktopDebugMode(!!checked)}
                                />
                                <label
                                    htmlFor='desktop-debug-mode'
                                    className='text-muted-foreground cursor-pointer text-sm'>
                                    <LocalizedMessage id='settings.desktop.whenEnabledTheRustProxyAttachesDebugHeaders' />
                                </label>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className='rounded-xl border border-sky-500/25 bg-sky-500/10 p-4'>
                        <div className='flex gap-3'>
                            <Bug className='mt-0.5 h-5 w-5 shrink-0 text-sky-600 dark:text-sky-300' />
                            <div className='space-y-3 text-sm text-sky-900 dark:text-sky-100'>
                                <div className='space-y-1'>
                                    <p className='font-semibold'>
                                        <LocalizedMessage id='settings.desktop.thisIsTheWebAppDesktopSettingsAre' />
                                    </p>
                                    <p className='text-xs leading-5 text-sky-800/85 dark:text-sky-100/80'>
                                        {DESKTOP_ONLY_SETTINGS_MESSAGE}
                                    </p>
                                </div>
                                <Button
                                    asChild
                                    variant='outline'
                                    size='sm'
                                    className='bg-background/80 hover:bg-background min-h-[44px] rounded-xl border-sky-500/30 text-sky-700 dark:text-sky-100'>
                                    <ExternalLink href={DESKTOP_APP_DOWNLOAD_URL}>
                                        <Download className='h-4 w-4' />
                                        <LocalizedMessage id='settings.desktop.downloadOrUpdateDesktopApp' />
                                    </ExternalLink>
                                </Button>
                            </div>
                        </div>
                    </div>
                )}
            </ProviderSection>

            {hasLegacyConfigBackup && (
                <div className='space-y-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4'>
                    <div className='flex items-start gap-2.5'>
                        <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300' />
                        <div className='min-w-0 flex-1 space-y-1'>
                            <p className='text-foreground text-sm font-medium'>
                                {t('settings.legacyBackup.bannerTitle')}
                            </p>
                            <p className='text-muted-foreground text-xs leading-5'>
                                {t('settings.legacyBackup.bannerDescription')}
                            </p>
                        </div>
                    </div>
                    <div className='flex flex-wrap gap-2'>
                        <Button
                            type='button'
                            size='sm'
                            onClick={persistence.handleExportLegacyBackup}
                            className='min-h-[36px] rounded-xl'>
                            <Download className='h-4 w-4' />
                            {t('settings.legacyBackup.exportButton')}
                        </Button>
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            onClick={persistence.handleClearLegacyBackup}
                            className='min-h-[36px] rounded-xl'>
                            <Trash2 className='h-4 w-4' />
                            {t('settings.legacyBackup.clearButton')}
                        </Button>
                    </div>
                </div>
            )}

            <div className='border-border flex flex-wrap items-center gap-3 border-t pt-2'>
                <Button
                    variant='ghost'
                    size='sm'
                    onClick={persistence.handleReset}
                    className='text-muted-foreground h-auto p-0 hover:bg-transparent hover:text-red-600'>
                    <Plus className='mr-1 h-3 w-3 rotate-45' />
                    <LocalizedMessage id='settings.desktop.resetAllSettings' />
                </Button>
                <span className='text-muted-foreground/40'>·</span>
                <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => persistence.performExportConfig(false)}
                    className='text-muted-foreground hover:text-foreground h-auto p-0 hover:bg-transparent'>
                    <LocalizedMessage id='settings.desktop.exportWithoutSecrets' />
                </Button>
                <span className='text-muted-foreground/40'>·</span>
                <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => persistence.performExportConfig(true)}
                    className='text-muted-foreground h-auto p-0 hover:bg-transparent hover:text-amber-600'>
                    <LocalizedMessage id='settings.desktop.exportWithSecrets' />
                </Button>
                <span className='text-muted-foreground/40'>·</span>
                <Button
                    variant='ghost'
                    size='sm'
                    onClick={() => importConfigFileRef.current?.click()}
                    className='text-muted-foreground hover:text-foreground h-auto p-0 hover:bg-transparent'>
                    <LocalizedMessage id='settings.import.button' />
                </Button>
                <input
                    ref={importConfigFileRef}
                    type='file'
                    accept='application/json,.json'
                    className='hidden'
                    onChange={persistence.handleImportConfigChange}
                />
            </div>
        </>
    );
}
