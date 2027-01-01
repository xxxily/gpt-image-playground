'use client';

import type { DrawnPoint } from '@/components/editing-form/editing-form.types';
import type { TranslateFn } from '@/components/editing-form/helpers';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { AlertTriangle, CheckCircle2, Eraser, Save, ScanEye, UploadCloud } from 'lucide-react';
import Image from 'next/image';
import * as React from 'react';

export type MaskEditorSectionProps = {
    editShowMaskEditor: boolean;
    setEditShowMaskEditor: React.Dispatch<React.SetStateAction<boolean>>;
    editGeneratedMaskFile: File | null;
    editIsMaskSaved: boolean;
    editOriginalImageSize: { width: number; height: number } | null;
    firstImagePreviewUrl: string | null;
    editBrushSize: number[];
    setEditBrushSize: React.Dispatch<React.SetStateAction<number[]>>;
    editDrawnPoints: DrawnPoint[];
    editMaskPreviewUrl: string | null;
    canvasRef: React.RefObject<HTMLCanvasElement | null>;
    maskInputRef: React.RefObject<HTMLInputElement | null>;
    onStartDrawing: (e: React.MouseEvent | React.TouchEvent) => void;
    onDrawLine: (e: React.MouseEvent | React.TouchEvent) => void;
    onStopDrawing: () => void;
    onMaskFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onClearMask: () => void;
    onGenerateAndSaveMask: () => void;
    t: TranslateFn;
};

export const MaskEditorSection = React.memo(function MaskEditorSection({
    editShowMaskEditor,
    setEditShowMaskEditor,
    editGeneratedMaskFile,
    editIsMaskSaved,
    editOriginalImageSize,
    firstImagePreviewUrl,
    editBrushSize,
    setEditBrushSize,
    editDrawnPoints,
    editMaskPreviewUrl,
    canvasRef,
    maskInputRef,
    onStartDrawing,
    onDrawLine,
    onStopDrawing,
    onMaskFileChange,
    onClearMask,
    onGenerateAndSaveMask,
    t
}: MaskEditorSectionProps) {
    return (
        <div className='space-y-3'>
            <Label className='text-foreground block'>
                <LocalizedMessage id='editingForm.mask' />
            </Label>
            <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => setEditShowMaskEditor(!editShowMaskEditor)}
                disabled={!editOriginalImageSize}
                className='border-border text-foreground/80 hover:bg-accent hover:text-foreground w-full justify-start px-3'>
                {editShowMaskEditor
                    ? t('editingForm.closeMaskEditor')
                    : editGeneratedMaskFile
                      ? t('editingForm.editSavedMask')
                      : t('editingForm.createMask')}
                {editIsMaskSaved && !editShowMaskEditor && (
                    <span className='ml-auto inline-flex items-center gap-1 text-xs text-green-400'>
                        <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                        <LocalizedMessage id='editingForm.saved' />
                    </span>
                )}
                <ScanEye className='mt-0.5' />
            </Button>

            {editShowMaskEditor && firstImagePreviewUrl && editOriginalImageSize && (
                <div className='border-border bg-muted/30 space-y-3 rounded-xl border p-3'>
                    <p className='text-muted-foreground text-xs'>
                        <LocalizedMessage id='editingForm.drawOnTheImageBelowToMarkThe' />
                    </p>
                    <div
                        className='border-border relative mx-auto w-full overflow-hidden rounded border'
                        style={{
                            maxWidth: `min(100%, ${editOriginalImageSize.width}px)`,
                            aspectRatio: `${editOriginalImageSize.width} / ${editOriginalImageSize.height}`
                        }}>
                        <Image
                            src={firstImagePreviewUrl}
                            alt='Image preview for masking'
                            width={editOriginalImageSize.width}
                            height={editOriginalImageSize.height}
                            className='block h-auto w-full'
                            unoptimized
                        />
                        <canvas
                            ref={canvasRef}
                            width={editOriginalImageSize.width}
                            height={editOriginalImageSize.height}
                            className='absolute top-0 left-0 h-full w-full cursor-crosshair'
                            onMouseDown={onStartDrawing}
                            onMouseMove={onDrawLine}
                            onMouseUp={onStopDrawing}
                            onMouseLeave={onStopDrawing}
                            onTouchStart={onStartDrawing}
                            onTouchMove={onDrawLine}
                            onTouchEnd={onStopDrawing}
                        />
                    </div>
                    <div className='space-y-2 pt-2'>
                        <Label htmlFor='brush-size-slider' className='text-foreground text-sm'>
                            <LocalizedMessage id='editingForm.brushSize' /> {editBrushSize[0]}px
                        </Label>
                        <Slider
                            id='brush-size-slider'
                            min={5}
                            max={100}
                            step={1}
                            value={editBrushSize}
                            onValueChange={setEditBrushSize}
                            className='mt-1'
                        />
                    </div>
                    <div className='flex items-center justify-between gap-2 pt-3'>
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            onClick={() => maskInputRef.current?.click()}
                            disabled={!editOriginalImageSize}
                            className='border-border text-foreground/80 hover:bg-accent hover:text-foreground mr-auto'>
                            <UploadCloud className='mr-1.5 h-4 w-4' /> <LocalizedMessage id='editingForm.uploadMask' />
                        </Button>
                        <Input
                            ref={maskInputRef}
                            id='mask-file-input'
                            type='file'
                            accept='image/png'
                            onChange={onMaskFileChange}
                            className='sr-only'
                        />
                        <div className='flex gap-2'>
                            <Button
                                type='button'
                                variant='outline'
                                size='sm'
                                onClick={onClearMask}
                                className='border-border text-foreground/80 hover:bg-accent hover:text-foreground'>
                                <Eraser className='mr-1.5 h-4 w-4' /> <LocalizedMessage id='editingForm.clear' />
                            </Button>
                            <Button
                                type='button'
                                variant='default'
                                size='sm'
                                onClick={onGenerateAndSaveMask}
                                disabled={editDrawnPoints.length === 0}
                                className='bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50'>
                                <Save className='mr-1.5 h-4 w-4' /> <LocalizedMessage id='editingForm.saveMask' />
                            </Button>
                        </div>
                    </div>
                    {editMaskPreviewUrl && (
                        <div className='border-border mt-3 border-t pt-3 text-center'>
                            <Label className='text-foreground mb-1.5 block text-sm'>
                                <LocalizedMessage id='editingForm.maskPreview' />
                            </Label>
                            <div className='border-border bg-card inline-block rounded border p-1'>
                                <Image
                                    src={editMaskPreviewUrl}
                                    alt='Generated mask preview'
                                    width={0}
                                    height={134}
                                    className='block max-w-full'
                                    style={{ width: 'auto', height: '134px' }}
                                    unoptimized
                                />
                            </div>
                        </div>
                    )}
                    {editIsMaskSaved && !editMaskPreviewUrl && (
                        <p className='inline-flex items-center justify-center gap-1 pt-1 text-center text-xs text-yellow-400'>
                            <AlertTriangle className='h-3 w-3' aria-hidden='true' />
                            <LocalizedMessage id='editingForm.generatingMask' />
                        </p>
                    )}
                    {editIsMaskSaved && editMaskPreviewUrl && (
                        <p className='inline-flex items-center justify-center gap-1 pt-1 text-center text-xs text-green-400'>
                            <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                            <LocalizedMessage id='editingForm.maskSavedSuccessfully' />
                        </p>
                    )}
                </div>
            )}
            {!editShowMaskEditor && editGeneratedMaskFile && (
                <p className='inline-flex items-center gap-1 pt-1 text-xs text-green-400'>
                    <CheckCircle2 className='h-3 w-3' aria-hidden='true' />
                    <LocalizedMessage id='editingForm.appliedMask' /> {editGeneratedMaskFile.name}
                </p>
            )}
        </div>
    );
});
