'use client';

import type { TranslateFn } from '@/components/editing-form/helpers';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { Maximize2, UploadCloud, X } from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

export type SourceImagesSectionProps = {
    imageFiles: File[];
    sourceImagePreviewUrls: string[];
    maxImages: number;
    referenceImageAccept: string;
    referenceImageTypesLabel: string;
    canReorderSourceImages: boolean;
    sourceImageDraggingIndex: number | null;
    sourceImageDragOverIndex: number | null;
    imageFilesInputRef: React.RefObject<HTMLInputElement | null>;
    onImageFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onRemoveImage: (index: number) => void;
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>, index: number, url: string) => void;
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onPointerCancel: (event: React.PointerEvent<HTMLButtonElement>) => void;
    onOrderKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => void;
    onPreviewClick: (event: React.MouseEvent<HTMLButtonElement>, url: string, index: number) => void;
    t: TranslateFn;
};

export const SourceImagesSection = React.memo(function SourceImagesSection({
    imageFiles,
    sourceImagePreviewUrls,
    maxImages,
    referenceImageAccept,
    referenceImageTypesLabel,
    canReorderSourceImages,
    sourceImageDraggingIndex,
    sourceImageDragOverIndex,
    imageFilesInputRef,
    onImageFileChange,
    onRemoveImage,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onOrderKeyDown,
    onPreviewClick,
    t
}: SourceImagesSectionProps) {
    const fileNamesSummary =
        imageFiles.length === 0
            ? null
            : imageFiles.length === 1
              ? imageFiles[0].name
              : t('editingForm.selectedSourceImages', { count: imageFiles.length });

    return (
        <div className='space-y-3'>
            <div className='flex items-center gap-2'>
                <Label className='text-foreground'>{t('imageReference.label.sourceImages', { maxImages })}</Label>
            </div>
            <input
                ref={imageFilesInputRef}
                id='image-files-input'
                type='file'
                accept={referenceImageAccept}
                multiple
                onChange={onImageFileChange}
                disabled={imageFiles.length >= maxImages}
                tabIndex={-1}
                aria-hidden='true'
                hidden
                className='hidden'
            />
            <div className='flex gap-3 overflow-x-auto py-1.5'>
                {sourceImagePreviewUrls.map((url, index) => (
                    <div
                        key={`${url}-${index}`}
                        className={cn(
                            'relative h-24 w-24 shrink-0 rounded-xl transition-[opacity,transform] duration-150 sm:h-28 sm:w-28',
                            sourceImageDraggingIndex === index && 'scale-[0.98] opacity-65',
                            sourceImageDragOverIndex === index &&
                                sourceImageDraggingIndex !== null &&
                                sourceImageDraggingIndex !== index &&
                                'ring-primary/70 ring-offset-background ring-2 ring-offset-2'
                        )}
                        data-source-image-index={index}>
                        <button
                            type='button'
                            className={cn(
                                'group border-panel-divider bg-panel-ghost hover:border-panel-divider relative h-full w-full cursor-pointer overflow-hidden rounded-xl border transition-all duration-200 hover:shadow-lg hover:shadow-violet-500/5 focus:ring-2 focus:ring-violet-500/50 focus:outline-none',
                                canReorderSourceImages && 'cursor-grab touch-none active:cursor-grabbing'
                            )}
                            onPointerDown={(event) => onPointerDown(event, index, url)}
                            onPointerMove={onPointerMove}
                            onPointerUp={onPointerUp}
                            onPointerCancel={onPointerCancel}
                            onKeyDown={(event) => onOrderKeyDown(event, index)}
                            onClick={(event) => onPreviewClick(event, url, index)}
                            title={
                                canReorderSourceImages
                                    ? t('editingForm.viewSourceImageDragToReorder', { index: index + 1 })
                                    : t('editingForm.viewSourceImage', { index: index + 1 })
                            }
                            aria-label={t('editingForm.viewSourceImage', { index: index + 1 })}>
                            <Image
                                src={url}
                                alt={t('editingForm.sourceImagePreviewAlt', { index: index + 1 })}
                                fill
                                sizes='112px'
                                className='object-cover transition-transform duration-200 group-hover:scale-[1.02]'
                                unoptimized
                            />
                            <div className='bg-foreground/0 group-hover:bg-foreground/30 absolute inset-0 flex items-center justify-center opacity-0 transition-all duration-200 group-hover:opacity-100'>
                                <Maximize2 className='text-foreground/85 h-6 w-6' />
                            </div>
                        </button>
                        <Button
                            type='button'
                            variant='destructive'
                            size='icon'
                            className='bg-destructive text-destructive-foreground hover:bg-destructive/90 absolute top-1.5 right-1.5 z-10 h-6 w-6 rounded-full p-0 shadow-lg'
                            onClick={(e) => {
                                e.stopPropagation();
                                onRemoveImage(index);
                            }}
                            aria-label={t('editingForm.removeSourceImage', { index: index + 1 })}>
                            <X className='h-3.5 w-3.5' />
                        </Button>
                    </div>
                ))}
                {imageFiles.length < maxImages ? (
                    <button
                        type='button'
                        onClick={() => imageFilesInputRef.current?.click()}
                        className='group border-panel-divider bg-panel-ghost flex h-24 w-24 shrink-0 cursor-pointer flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-dashed p-2 text-center transition-all duration-200 hover:border-violet-400/45 hover:bg-violet-500/10 focus-visible:ring-2 focus-visible:ring-violet-500/50 focus-visible:outline-none sm:h-28 sm:w-28 sm:gap-2 sm:p-2.5'>
                        <span className='bg-accent text-on-panel-muted group-hover:text-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-200 group-hover:bg-violet-500/25 sm:h-10 sm:w-10'>
                            <UploadCloud className='h-5 w-5' />
                        </span>
                        <span className='text-on-panel-muted text-xs font-medium'>
                            {imageFiles.length > 0 ? t('imageReference.action.addMore') : t('imageReference.action.add')}
                        </span>
                        <span
                            className='text-on-panel-faint line-clamp-2 w-full max-w-full text-[10px] leading-3.5 break-all sm:text-[11px] sm:leading-4'
                            title={t('imageReference.status.countAndTypes', {
                                count: imageFiles.length,
                                maxImages,
                                types: referenceImageTypesLabel
                            })}>
                            {t('imageReference.status.countAndTypes', {
                                count: imageFiles.length,
                                maxImages,
                                types: referenceImageTypesLabel
                            })}
                        </span>
                    </button>
                ) : (
                    <div
                        aria-disabled='true'
                        className='border-panel-divider bg-panel-ghost flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center opacity-60 sm:h-28 sm:w-28'>
                        <span className='bg-accent text-on-panel-muted flex h-10 w-10 items-center justify-center rounded-full'>
                            <UploadCloud className='h-5 w-5' />
                        </span>
                        <span className='text-on-panel-muted text-xs font-medium'>
                            {t('imageReference.status.limitReached')}
                        </span>
                        <span className='text-on-panel-faint text-[11px] leading-4'>
                            {imageFiles.length}/{maxImages}
                        </span>
                    </div>
                )}
            </div>
            {fileNamesSummary && <p className='text-on-panel-faint text-xs'>{fileNamesSummary}</p>}
        </div>
    );
});
