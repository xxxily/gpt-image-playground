'use client';

import { LocalizedMessage } from '@/components/localized-message';
import {
    VIDEO_ASPECT_RATIO_OPTIONS,
    VIDEO_RESOLUTION_TIER_OPTIONS,
    VIDEO_SYNC_OPTION_CONFIGS
} from '@/components/settings/settings-options';
import { ProviderSection } from '@/components/settings/view-shared';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
    findModelCatalogEntry,
    getCatalogEntryLabel,
    getModelCatalogEntriesForTask,
    resolveDefaultModelCatalogEntry
} from '@/lib/provider-model-catalog';
import type { VideoTaskDefaults } from '@/lib/video-types';
import { Cloud, Settings } from 'lucide-react';
import type { SettingsPanelProps } from './types';

export function MainVideoDefaultsSubsection({ controller }: SettingsPanelProps) {
    const { t, draft, catalog } = controller;

    return (
        <div className='space-y-3'>
            <div className='space-y-1'>
                <Label className='flex items-center gap-2'>
                    <Cloud className='text-muted-foreground h-4 w-4' />
                    {t('settings.video.title')}
                </Label>
                <p className='text-muted-foreground text-xs leading-5'>{t('settings.video.description')}</p>
            </div>
            <ProviderSection
                title={t('settings.taskDefaults.title')}
                description={t('settings.taskDefaults.description')}
                icon={<Settings className='h-4 w-4' />}
                defaultOpen>
                <div className='grid gap-3 sm:grid-cols-2'>
                    {catalog.videoTaskDefaultRows.map((row) => {
                        const entries = getModelCatalogEntriesForTask(catalog.unifiedModelCatalogConfig, row.task);
                        const selectedEntry =
                            findModelCatalogEntry(catalog.unifiedModelCatalogConfig, {
                                catalogEntryId: draft.modelTaskDefaultCatalogEntryIds[row.task]
                            }) || resolveDefaultModelCatalogEntry(catalog.unifiedModelCatalogConfig, row.task);
                        const selectedEndpointId = selectedEntry?.providerEndpointId || '';
                        return (
                            <div key={row.task} className='space-y-2'>
                                <Label className='text-muted-foreground text-xs'>{t(row.titleKey)}</Label>
                                <Select
                                    value={selectedEntry?.id || draft.modelTaskDefaultCatalogEntryIds[row.task] || ''}
                                    onValueChange={(value) => {
                                        const entry = findModelCatalogEntry(catalog.unifiedModelCatalogConfig, {
                                            catalogEntryId: value
                                        });
                                        if (!entry) return;
                                        draft.setModelTaskDefaultCatalogEntryIds((current) => ({
                                            ...current,
                                            [row.task]: entry.id
                                        }));
                                        if (row.task === 'vision.text') {
                                            draft.setVisionTextModelSelectionEndpointId(entry.providerEndpointId);
                                        }
                                    }}>
                                    <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
                                        <SelectValue
                                            placeholder={
                                                entries.length > 0
                                                    ? t('settings.modelCatalog.selectPlaceholder.chooseAvailable')
                                                    : t('settings.modelCatalog.selectPlaceholder.refresh')
                                            }
                                        />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {entries.map((entry) => {
                                            const endpoint = catalog.modelCatalogEndpointById.get(
                                                entry.providerEndpointId
                                            );
                                            return (
                                                <SelectItem key={entry.id} value={entry.id}>
                                                    {getCatalogEntryLabel(entry, endpoint)}
                                                    <span className='text-muted-foreground ml-2 text-xs'>
                                                        {entry.capabilityConfidence === 'low'
                                                            ? t('settings.modelCatalog.status.unclassified')
                                                            : t('settings.modelCatalog.status.discovered')}
                                                    </span>
                                                </SelectItem>
                                            );
                                        })}
                                    </SelectContent>
                                </Select>
                                <p className='text-muted-foreground text-xs'>
                                    {t(row.descriptionKey)}
                                    {selectedEndpointId
                                        ? ` · ${t('settings.taskDefaults.currentEndpoint', { id: selectedEndpointId })}`
                                        : ''}
                                </p>
                            </div>
                        );
                    })}
                </div>
            </ProviderSection>

            <div className='grid gap-3 sm:grid-cols-2'>
                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>
                        {t('settings.video.pollingIntervalSeconds.label')}
                    </Label>
                    <div className='flex items-center gap-4'>
                        <input
                            type='range'
                            min='1'
                            max='30'
                            value={draft.videoTaskDefaults.pollingIntervalSeconds}
                            onChange={(event) =>
                                draft.setVideoTaskDefaults((current) => ({
                                    ...current,
                                    pollingIntervalSeconds: Math.max(1, parseInt(event.target.value, 10) || 1)
                                }))
                            }
                            className='bg-muted h-2 flex-1 appearance-none rounded-full accent-violet-600'
                        />
                        <span className='text-muted-foreground w-10 text-right font-mono text-sm tabular-nums'>
                            {draft.videoTaskDefaults.pollingIntervalSeconds}
                        </span>
                    </div>
                    <p className='text-muted-foreground text-xs'>
                        {t('settings.video.pollingIntervalSeconds.description')}
                    </p>
                </div>
                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>
                        {t('settings.video.pollingTimeoutMinutes.label')}
                    </Label>
                    <div className='flex items-center gap-4'>
                        <input
                            type='range'
                            min='1'
                            max='180'
                            value={draft.videoTaskDefaults.pollingTimeoutMinutes}
                            onChange={(event) =>
                                draft.setVideoTaskDefaults((current) => ({
                                    ...current,
                                    pollingTimeoutMinutes: Math.max(1, parseInt(event.target.value, 10) || 1)
                                }))
                            }
                            className='bg-muted h-2 flex-1 appearance-none rounded-full accent-violet-600'
                        />
                        <span className='text-muted-foreground w-10 text-right font-mono text-sm tabular-nums'>
                            {draft.videoTaskDefaults.pollingTimeoutMinutes}
                        </span>
                    </div>
                    <p className='text-muted-foreground text-xs'>
                        {t('settings.video.pollingTimeoutMinutes.description')}
                    </p>
                </div>
                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>{t('settings.video.maxRetries.label')}</Label>
                    <div className='flex items-center gap-4'>
                        <input
                            type='range'
                            min='0'
                            max='5'
                            value={draft.videoTaskDefaults.maxFailureRetries}
                            onChange={(event) =>
                                draft.setVideoTaskDefaults((current) => ({
                                    ...current,
                                    maxFailureRetries: Math.max(0, parseInt(event.target.value, 10) || 0)
                                }))
                            }
                            className='bg-muted h-2 flex-1 appearance-none rounded-full accent-violet-600'
                        />
                        <span className='text-muted-foreground w-10 text-right font-mono text-sm tabular-nums'>
                            {draft.videoTaskDefaults.maxFailureRetries}
                        </span>
                    </div>
                </div>
                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>
                        {t('settings.video.defaultDuration.label')}
                    </Label>
                    <Input
                        type='number'
                        min={1}
                        max={180}
                        value={draft.videoTaskDefaults.defaultDurationSeconds ?? ''}
                        onChange={(event) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                defaultDurationSeconds: event.target.value
                                    ? Math.max(1, parseInt(event.target.value, 10) || 1)
                                    : undefined
                            }))
                        }
                        className='bg-background text-foreground h-10 rounded-xl'
                    />
                    <p className='text-muted-foreground text-xs'>{t('settings.video.defaultDuration.label')}</p>
                </div>
                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>
                        {t('settings.video.defaultAspectRatio.label')}
                    </Label>
                    <Select
                        value={draft.videoTaskDefaults.defaultAspectRatio ?? '__model-default__'}
                        onValueChange={(value) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                defaultAspectRatio: value === '__model-default__' ? undefined : value
                            }))
                        }>
                        <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='__model-default__'>
                                <LocalizedMessage id='video.form.modelDefault' />
                            </SelectItem>
                            {VIDEO_ASPECT_RATIO_OPTIONS.map((ratio) => (
                                <SelectItem key={ratio} value={ratio}>
                                    {ratio}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className='space-y-2'>
                    <Label className='text-muted-foreground text-xs'>
                        {t('settings.video.defaultResolutionTier.label')}
                    </Label>
                    <Select
                        value={draft.videoTaskDefaults.defaultResolutionTier ?? '__model-default__'}
                        onValueChange={(value) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                defaultResolutionTier:
                                    value === '__model-default__'
                                        ? undefined
                                        : (value as NonNullable<VideoTaskDefaults['defaultResolutionTier']>)
                            }))
                        }>
                        <SelectTrigger className='bg-background text-foreground h-10 rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='__model-default__'>
                                <LocalizedMessage id='video.form.modelDefault' />
                            </SelectItem>
                            {VIDEO_RESOLUTION_TIER_OPTIONS.map((tier) => (
                                <SelectItem key={tier} value={tier}>
                                    {t(`video.params.resolutionTier.${tier}`)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            <div className='grid gap-2 sm:grid-cols-2'>
                <label className='border-border bg-muted/20 flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm'>
                    <Checkbox
                        checked={draft.videoTaskDefaults.defaultPromptEnhanceEnabled === true}
                        onCheckedChange={(checked) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                defaultPromptEnhanceEnabled: checked === true
                            }))
                        }
                        className='mt-0.5'
                    />
                    <span className='min-w-0'>
                        <span className='text-foreground block font-medium'>
                            {t('settings.video.promptEnhance.label')}
                        </span>
                        <span className='text-muted-foreground mt-0.5 block text-xs leading-5'>
                            {t('video.params.promptEnhance.description')}
                        </span>
                    </span>
                </label>
                <label className='border-border bg-muted/20 flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm'>
                    <Checkbox
                        checked={draft.videoTaskDefaults.defaultNativeAudioEnabled === true}
                        onCheckedChange={(checked) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                defaultNativeAudioEnabled: checked === true
                            }))
                        }
                        className='mt-0.5'
                    />
                    <span className='min-w-0'>
                        <span className='text-foreground block font-medium'>
                            {t('settings.video.nativeAudio.label')}
                        </span>
                        <span className='text-muted-foreground mt-0.5 block text-xs leading-5'>
                            {t('video.params.nativeAudio.description')}
                        </span>
                    </span>
                </label>
                <label className='border-border bg-muted/20 flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm'>
                    <Checkbox
                        checked={draft.videoTaskDefaults.saveHistoryEnabled}
                        onCheckedChange={(checked) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                saveHistoryEnabled: checked === true
                            }))
                        }
                        className='mt-0.5'
                    />
                    <span className='min-w-0'>
                        <span className='text-foreground block font-medium'>
                            {t('settings.video.saveHistory.label')}
                        </span>
                        <span className='text-muted-foreground mt-0.5 block text-xs leading-5'>
                            {t('settings.video.saveHistory.description')}
                        </span>
                    </span>
                </label>
                <label className='border-border bg-muted/20 flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm'>
                    <Checkbox
                        checked={draft.videoTaskDefaults.autoDownloadEnabled}
                        onCheckedChange={(checked) =>
                            draft.setVideoTaskDefaults((current) => ({
                                ...current,
                                autoDownloadEnabled: checked === true
                            }))
                        }
                        className='mt-0.5'
                    />
                    <span className='min-w-0'>
                        <span className='text-foreground block font-medium'>
                            {t('settings.video.autoDownload.label')}
                        </span>
                        <span className='text-muted-foreground mt-0.5 block text-xs leading-5'>
                            {t('settings.video.autoDownload.description')}
                        </span>
                    </span>
                </label>
            </div>

            <div className='border-border bg-muted/20 space-y-3 rounded-xl border p-3'>
                <div className='flex items-center gap-2'>
                    <Cloud className='text-muted-foreground h-4 w-4' />
                    <Label className='text-foreground text-sm font-medium'>{t('settings.video.sync.title')}</Label>
                </div>
                <div className='grid gap-2 sm:grid-cols-2'>
                    {VIDEO_SYNC_OPTION_CONFIGS.map((option) => (
                        <label
                            key={option.key}
                            className='border-border/70 bg-background/60 flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-sm'>
                            <Checkbox
                                checked={draft.videoSyncOptions[option.key]}
                                onCheckedChange={(checked) =>
                                    draft.setVideoSyncOptions((current) => ({
                                        ...current,
                                        [option.key]: checked === true
                                    }))
                                }
                            />
                            <span>{t(option.labelKey)}</span>
                        </label>
                    ))}
                </div>
                <div className='grid gap-3 sm:grid-cols-2'>
                    <div className='space-y-1.5'>
                        <Label className='text-muted-foreground text-xs'>
                            {t('settings.video.sync.recentDays.label')}
                        </Label>
                        <Input
                            type='number'
                            min={1}
                            max={365}
                            value={draft.videoSyncOptions.recentVideoRangeDays}
                            onChange={(event) =>
                                draft.setVideoSyncOptions((current) => ({
                                    ...current,
                                    recentVideoRangeDays: Math.max(1, parseInt(event.target.value, 10) || 1)
                                }))
                            }
                            className='bg-background text-foreground h-10 rounded-xl'
                        />
                    </div>
                    <div className='space-y-1.5'>
                        <Label className='text-muted-foreground text-xs'>
                            {t('settings.video.sync.maxBytes.label')}
                        </Label>
                        <Input
                            type='number'
                            min={1048576}
                            step={1048576}
                            value={draft.videoSyncOptions.maxVideoAssetBytes}
                            onChange={(event) =>
                                draft.setVideoSyncOptions((current) => ({
                                    ...current,
                                    maxVideoAssetBytes: Math.max(1048576, parseInt(event.target.value, 10) || 1048576)
                                }))
                            }
                            className='bg-background text-foreground h-10 rounded-xl'
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}
