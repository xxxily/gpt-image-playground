'use client';

import type { WorkbenchTaskMode } from '@/components/editing-form/editing-form.types';
import type { TranslateFn } from '@/components/editing-form/helpers';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AppConfig } from '@/lib/config';
import {
    getCatalogEntryLabel,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import * as React from 'react';

export type VideoOptionsPanelProps = {
    appConfig: AppConfig;
    effectiveTaskMode: WorkbenchTaskMode;
    setTaskMode: React.Dispatch<React.SetStateAction<WorkbenchTaskMode>>;
    hasSourceImages: boolean;
    sourceImageCount: number;
    videoModelSelectItems: ModelCatalogEntry[];
    selectedVideoCatalogEntry: ModelCatalogEntry | null;
    selectedVideoEndpoint: ProviderEndpoint | undefined;
    onSelectVideoModel: (value: string) => void;
    t: TranslateFn;
};

export const VideoOptionsPanel = React.memo(function VideoOptionsPanel({
    appConfig,
    effectiveTaskMode,
    setTaskMode,
    hasSourceImages,
    sourceImageCount,
    videoModelSelectItems,
    selectedVideoCatalogEntry,
    selectedVideoEndpoint,
    onSelectVideoModel,
    t
}: VideoOptionsPanelProps) {
    const selectedVideoFeatures = selectedVideoCatalogEntry?.capabilities.features?.video;
    const selectedVideoDefaultDuration =
        selectedVideoCatalogEntry?.defaults?.video?.durationSeconds ??
        appConfig.video.taskDefaults.defaultDurationSeconds;
    const selectedVideoDefaultAspectRatio =
        selectedVideoCatalogEntry?.defaults?.video?.aspectRatio ?? appConfig.video.taskDefaults.defaultAspectRatio;
    const selectedVideoDefaultResolution =
        selectedVideoCatalogEntry?.defaults?.video?.resolutionTier ??
        selectedVideoCatalogEntry?.defaults?.video?.size ??
        appConfig.video.taskDefaults.defaultResolutionTier;

    return (
        <div className='space-y-5'>
            <div className='grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]'>
                <div className='space-y-1.5'>
                    <Label htmlFor='video-task-mode-select' className='text-foreground'>
                        {t('video.form.mode.label')}
                    </Label>
                    <Select
                        value={effectiveTaskMode}
                        onValueChange={(value) => {
                            if (value === 'text-to-video' || value === 'image-to-video') {
                                setTaskMode(value);
                            }
                        }}>
                        <SelectTrigger
                            id='video-task-mode-select'
                            className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                            <SelectItem value='text-to-video'>{t('video.mode.textToVideo.title')}</SelectItem>
                            <SelectItem value='image-to-video' disabled={!hasSourceImages}>
                                {t('video.mode.imageToVideo.title')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div className='space-y-1.5'>
                    <Label htmlFor='video-model-select' className='text-foreground'>
                        {t('video.form.model.label')}
                    </Label>
                    <Select value={selectedVideoCatalogEntry?.id ?? ''} onValueChange={onSelectVideoModel}>
                        <SelectTrigger
                            id='video-model-select'
                            className='border-border bg-background text-foreground focus:border-ring focus:ring-ring/30 w-full rounded-xl transition-[color,box-shadow,border-color] duration-200'>
                            <SelectValue placeholder={t('video.form.modelNotSelected')} />
                        </SelectTrigger>
                        <SelectContent className='border-border bg-popover text-popover-foreground shadow-xl'>
                            {videoModelSelectItems.map((entry) => (
                                <SelectItem key={entry.id} value={entry.id}>
                                    {getCatalogEntryLabel(
                                        entry,
                                        appConfig.providerEndpoints.find(
                                            (endpoint) => endpoint.id === entry.providerEndpointId
                                        )
                                    )}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>

            {videoModelSelectItems.length === 0 ? (
                <div className='rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-100'>
                    {t('video.form.providerNotConfigured')}
                </div>
            ) : (
                <div className='rounded-xl border border-sky-500/20 bg-sky-500/10 p-3 text-xs leading-5 text-sky-950/85 dark:text-sky-100/85'>
                    {t('video.form.catalogInfo', {
                        endpoint: selectedVideoEndpoint?.name ?? t('video.form.endpointNotSelected'),
                        model: selectedVideoCatalogEntry?.label ?? t('video.form.modelNotSelected')
                    })}
                </div>
            )}

            <div className='grid gap-3 sm:grid-cols-2'>
                <div className='border-border bg-muted/20 rounded-xl border p-3'>
                    <p className='text-muted-foreground text-xs'>{t('video.form.defaultDuration')}</p>
                    <p className='text-foreground mt-1 text-sm font-medium'>
                        {selectedVideoDefaultDuration ? `${selectedVideoDefaultDuration}s` : t('video.form.modelDefault')}
                    </p>
                </div>
                <div className='border-border bg-muted/20 rounded-xl border p-3'>
                    <p className='text-muted-foreground text-xs'>{t('video.form.defaultAspectRatio')}</p>
                    <p className='text-foreground mt-1 text-sm font-medium'>
                        {selectedVideoDefaultAspectRatio ?? t('video.form.modelDefault')}
                    </p>
                </div>
                <div className='border-border bg-muted/20 rounded-xl border p-3'>
                    <p className='text-muted-foreground text-xs'>{t('video.form.defaultResolution')}</p>
                    <p className='text-foreground mt-1 text-sm font-medium'>
                        {selectedVideoDefaultResolution ?? t('video.form.modelDefault')}
                    </p>
                </div>
                <div className='border-border bg-muted/20 rounded-xl border p-3'>
                    <p className='text-muted-foreground text-xs'>{t('video.form.sourceImages')}</p>
                    <p className='text-foreground mt-1 text-sm font-medium'>
                        {effectiveTaskMode === 'image-to-video'
                            ? t('video.history.metadata.sourceCount', { count: sourceImageCount })
                            : t('video.form.noSourceImages')}
                    </p>
                </div>
            </div>

            <div className='grid gap-2 sm:grid-cols-2'>
                <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                    <span className='text-foreground block font-medium'>{t('video.params.promptEnhance.label')}</span>
                    <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                        {(selectedVideoCatalogEntry?.defaults?.video?.promptEnhanceEnabled ??
                        appConfig.video.taskDefaults.defaultPromptEnhanceEnabled)
                            ? t('video.form.defaultEnabled')
                            : selectedVideoFeatures?.promptEnhance
                              ? t('video.form.modelSupported')
                              : t('video.form.modelNotDeclared')}
                    </span>
                </div>
                <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                    <span className='text-foreground block font-medium'>{t('video.params.nativeAudio.label')}</span>
                    <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                        {(selectedVideoCatalogEntry?.defaults?.video?.nativeAudioEnabled ??
                        appConfig.video.taskDefaults.defaultNativeAudioEnabled)
                            ? t('video.form.defaultEnabled')
                            : selectedVideoFeatures?.nativeAudio
                              ? t('video.form.modelSupported')
                              : t('video.form.modelNotDeclared')}
                    </span>
                </div>
                <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                    <span className='text-foreground block font-medium'>{t('video.form.polling')}</span>
                    <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                        {t('video.form.pollingSummary', {
                            seconds: appConfig.video.taskDefaults.pollingIntervalSeconds,
                            minutes: appConfig.video.taskDefaults.pollingTimeoutMinutes
                        })}
                    </span>
                </div>
                <div className='border-border bg-muted/20 rounded-xl border p-3 text-sm'>
                    <span className='text-foreground block font-medium'>{t('video.form.localAssets')}</span>
                    <span className='text-muted-foreground mt-1 block text-xs leading-5'>
                        {appConfig.video.taskDefaults.autoDownloadEnabled
                            ? t('video.form.autoDownloadEnabled')
                            : t('video.form.remoteUrlOnly')}
                    </span>
                </div>
            </div>

            <p className='text-muted-foreground text-xs leading-5'>{t('video.form.imageParamsExcluded')}</p>
        </div>
    );
});
