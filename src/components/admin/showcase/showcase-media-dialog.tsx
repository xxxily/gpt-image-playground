'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { ShowcaseMedia } from '@/components/showcase/showcase-media';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ShowcaseAssetProvenanceType } from '@/lib/server/schema';
import type { ShowcaseManagedAsset } from '@/lib/server/showcase/media';
import { ImagePlus, Loader2, Trash2 } from 'lucide-react';
import type * as React from 'react';
import type { MediaUploadDraft } from './types';

type ShowcaseMediaDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    canWrite: boolean;
    busyKey: string;
    managedAssets: ShowcaseManagedAsset[];
    mediaUpload: MediaUploadDraft;
    setMediaUpload: React.Dispatch<React.SetStateAction<MediaUploadDraft>>;
    mediaUploadReady: boolean;
    onUploadAsset: () => void;
    onAssignAsset: (asset: ShowcaseManagedAsset) => void;
    onRequestDeleteAsset: (asset: ShowcaseManagedAsset) => void;
};

export function ShowcaseMediaDialog({
    open,
    onOpenChange,
    canWrite,
    busyKey,
    managedAssets,
    mediaUpload,
    setMediaUpload,
    mediaUploadReady,
    onUploadAsset,
    onAssignAsset,
    onRequestDeleteAsset
}: ShowcaseMediaDialogProps) {
    const { t } = useAppLanguage();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className='max-w-5xl'>
                <DialogHeader>
                    <DialogTitle>{t('admin.showcases.media.dialogTitle')}</DialogTitle>
                    <DialogDescription>{t('admin.showcases.media.dialogDescription')}</DialogDescription>
                </DialogHeader>
                <div className='grid max-h-[70dvh] gap-4 overflow-y-auto pr-1 lg:grid-cols-[minmax(17rem,0.7fr)_minmax(0,1.3fr)]'>
                    <div className='app-panel-subtle space-y-3 rounded-xl border p-3'>
                        <p className='text-sm font-semibold'>{t('admin.showcases.media.uploadTitle')}</p>
                        <Input
                            type='file'
                            accept='image/jpeg,image/png,image/webp,image/avif'
                            disabled={!canWrite}
                            onChange={(event) =>
                                setMediaUpload((value) => ({ ...value, file: event.target.files?.[0] ?? null }))
                            }
                        />
                        <label className='block space-y-1 text-sm'>
                            <span className='font-medium'>{t('admin.showcases.media.provenanceType')}</span>
                            <select
                                value={mediaUpload.provenanceType}
                                disabled={!canWrite}
                                className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'
                                onChange={(event) =>
                                    setMediaUpload((value) => ({
                                        ...value,
                                        provenanceType: event.target.value as ShowcaseAssetProvenanceType,
                                        reviewApproved:
                                            event.target.value === 'ai-generated' ? value.reviewApproved : false
                                    }))
                                }>
                                <option value='licensed-source'>
                                    {t('admin.showcases.media.provenance.licensed-source')}
                                </option>
                                <option value='ai-generated'>
                                    {t('admin.showcases.media.provenance.ai-generated')}
                                </option>
                            </select>
                        </label>
                        {(['sourceLabel', 'licenseNote'] as const).map((field) => (
                            <label key={field} className='block space-y-1 text-sm'>
                                <span className='font-medium'>{t(`admin.showcases.media.${field}`)}</span>
                                {field === 'licenseNote' ? (
                                    <Textarea
                                        value={mediaUpload[field]}
                                        disabled={!canWrite}
                                        className='min-h-20'
                                        onChange={(event) =>
                                            setMediaUpload((value) => ({ ...value, [field]: event.target.value }))
                                        }
                                    />
                                ) : (
                                    <Input
                                        value={mediaUpload[field]}
                                        disabled={!canWrite}
                                        onChange={(event) =>
                                            setMediaUpload((value) => ({ ...value, [field]: event.target.value }))
                                        }
                                    />
                                )}
                            </label>
                        ))}
                        {mediaUpload.provenanceType === 'ai-generated' ? (
                            <fieldset className='border-border bg-background/55 space-y-3 rounded-xl border p-3'>
                                <legend className='px-1 text-sm font-semibold'>
                                    {t('admin.showcases.media.generationEvidence')}
                                </legend>
                                <p className='text-muted-foreground text-xs leading-5'>
                                    {t('admin.showcases.media.generationEvidenceDescription')}
                                </p>
                                <label className='block space-y-1 text-sm'>
                                    <span className='font-medium'>
                                        {t('admin.showcases.media.generationModelId')}
                                    </span>
                                    <Input
                                        value={mediaUpload.generationModelId}
                                        disabled={!canWrite}
                                        placeholder={t('admin.showcases.media.generationModelIdPlaceholder')}
                                        onChange={(event) =>
                                            setMediaUpload((value) => ({
                                                ...value,
                                                generationModelId: event.target.value
                                            }))
                                        }
                                    />
                                </label>
                                <div className='grid gap-3 sm:grid-cols-2'>
                                    <label className='block space-y-1 text-sm'>
                                        <span className='font-medium'>
                                            {t('admin.showcases.media.generationRecipeVersion')}
                                        </span>
                                        <Input
                                            type='number'
                                            min={1}
                                            value={mediaUpload.generationRecipeVersion}
                                            disabled={!canWrite}
                                            onChange={(event) =>
                                                setMediaUpload((value) => ({
                                                    ...value,
                                                    generationRecipeVersion: event.target.value
                                                }))
                                            }
                                        />
                                    </label>
                                    <label className='block space-y-1 text-sm'>
                                        <span className='font-medium'>
                                            {t('admin.showcases.media.candidateCount')}
                                        </span>
                                        <Input
                                            type='number'
                                            min={1}
                                            value={mediaUpload.candidateCount}
                                            disabled={!canWrite}
                                            onChange={(event) =>
                                                setMediaUpload((value) => ({
                                                    ...value,
                                                    candidateCount: event.target.value
                                                }))
                                            }
                                        />
                                    </label>
                                </div>
                                <label className='block space-y-1 text-sm'>
                                    <span className='font-medium'>{t('admin.showcases.media.generatedAt')}</span>
                                    <Input
                                        type='datetime-local'
                                        value={mediaUpload.generatedAt}
                                        disabled={!canWrite}
                                        onChange={(event) =>
                                            setMediaUpload((value) => ({
                                                ...value,
                                                generatedAt: event.target.value
                                            }))
                                        }
                                    />
                                </label>
                                <label className='block space-y-1 text-sm'>
                                    <span className='font-medium'>{t('admin.showcases.media.reviewNote')}</span>
                                    <Textarea
                                        value={mediaUpload.reviewNote}
                                        disabled={!canWrite}
                                        className='min-h-20'
                                        onChange={(event) =>
                                            setMediaUpload((value) => ({
                                                ...value,
                                                reviewNote: event.target.value
                                            }))
                                        }
                                    />
                                </label>
                                <label className='border-border flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm'>
                                    <Checkbox
                                        checked={mediaUpload.reviewApproved}
                                        disabled={!canWrite}
                                        onCheckedChange={(checked) =>
                                            setMediaUpload((value) => ({
                                                ...value,
                                                reviewApproved: checked === true
                                            }))
                                        }
                                    />
                                    <span className='min-w-0 leading-5'>
                                        {t('admin.showcases.media.reviewApproved')}
                                    </span>
                                </label>
                            </fieldset>
                        ) : null}
                        {(['altZhCN', 'altEnUS'] as const).map((field) => (
                            <label key={field} className='block space-y-1 text-sm'>
                                <span className='font-medium'>{t(`admin.showcases.media.${field}`)}</span>
                                <Input
                                    value={mediaUpload[field]}
                                    disabled={!canWrite}
                                    onChange={(event) =>
                                        setMediaUpload((value) => ({ ...value, [field]: event.target.value }))
                                    }
                                />
                            </label>
                        ))}
                        <Button
                            className='w-full'
                            disabled={!canWrite || !mediaUploadReady || Boolean(busyKey)}
                            onClick={onUploadAsset}>
                            {busyKey === 'media-upload' ? (
                                <Loader2 className='animate-spin motion-reduce:animate-none' />
                            ) : (
                                <ImagePlus />
                            )}
                            {t('admin.showcases.media.uploadAndUse')}
                        </Button>
                    </div>
                    <div className='grid content-start gap-3 sm:grid-cols-2'>
                        {managedAssets.map((asset) => (
                            <div key={asset.id} className='app-panel-subtle overflow-hidden rounded-xl border'>
                                <ShowcaseMedia
                                    asset={asset.catalogAsset}
                                    className='aspect-[4/3] w-full object-cover'
                                />
                                <div className='space-y-2 p-3'>
                                    <div className='flex flex-wrap items-center gap-1.5'>
                                        <span className='border-border bg-muted text-muted-foreground rounded-full border px-2 py-0.5 text-[11px]'>
                                            {t(`admin.showcases.media.provenance.${asset.provenanceType}`)}
                                        </span>
                                        {asset.provenanceType === 'ai-generated' ? (
                                            <span className='rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-300'>
                                                {t(`admin.showcases.media.review.${asset.reviewStatus}`)}
                                            </span>
                                        ) : null}
                                    </div>
                                    <p className='line-clamp-2 text-sm font-medium'>{asset.alt['zh-CN']}</p>
                                    <p className='text-muted-foreground text-xs' data-i18n-skip='true'>
                                        {asset.width}×{asset.height} · {Math.round(asset.byteSize / 1024)} KB
                                    </p>
                                    <p className='text-muted-foreground line-clamp-2 text-xs'>{asset.sourceLabel}</p>
                                    {asset.provenanceType === 'ai-generated' ? (
                                        <p className='text-muted-foreground line-clamp-2 text-xs'>
                                            {asset.generationModelId} · v{asset.generationRecipeVersion} ·{' '}
                                            {asset.candidateCount} {t('admin.showcases.media.candidatesUnit')}
                                        </p>
                                    ) : null}
                                    <div className='flex gap-2'>
                                        <Button
                                            size='sm'
                                            className='flex-1'
                                            onClick={() => onAssignAsset(asset)}>
                                            {t('admin.showcases.media.use')}
                                        </Button>
                                        <Button
                                            size='icon'
                                            variant='outline'
                                            disabled={!canWrite}
                                            aria-label={t('admin.showcases.media.delete')}
                                            onClick={() => onRequestDeleteAsset(asset)}>
                                            <Trash2 />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        ))}
                        {managedAssets.length === 0 ? (
                            <div className='border-border text-muted-foreground rounded-xl border border-dashed px-4 py-12 text-center text-sm sm:col-span-2'>
                                {t('admin.showcases.media.empty')}
                            </div>
                        ) : null}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
