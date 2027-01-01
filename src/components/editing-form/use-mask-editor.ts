'use client';

import type { DrawnPoint } from '@/components/editing-form/editing-form.types';
import type { TranslateFn } from '@/components/editing-form/helpers';
import * as React from 'react';

type NoticeFn = (message: string, options?: 'info' | 'warning' | 'error' | 'success') => void;

type UseMaskEditorParams = {
    imageFiles: File[];
    sourceImagePreviewUrls: string[];
    editBrushSize: number[];
    setEditShowMaskEditor: React.Dispatch<React.SetStateAction<boolean>>;
    setEditGeneratedMaskFile: React.Dispatch<React.SetStateAction<File | null>>;
    setEditIsMaskSaved: React.Dispatch<React.SetStateAction<boolean>>;
    editOriginalImageSize: { width: number; height: number } | null;
    setEditOriginalImageSize: React.Dispatch<React.SetStateAction<{ width: number; height: number } | null>>;
    editDrawnPoints: DrawnPoint[];
    setEditDrawnPoints: React.Dispatch<React.SetStateAction<DrawnPoint[]>>;
    setEditMaskPreviewUrl: React.Dispatch<React.SetStateAction<string | null>>;
    addNotice: NoticeFn;
    t: TranslateFn;
};

export function useMaskEditor({
    imageFiles,
    sourceImagePreviewUrls,
    editBrushSize,
    setEditShowMaskEditor,
    setEditGeneratedMaskFile,
    setEditIsMaskSaved,
    editOriginalImageSize,
    setEditOriginalImageSize,
    editDrawnPoints,
    setEditDrawnPoints,
    setEditMaskPreviewUrl,
    addNotice,
    t
}: UseMaskEditorParams) {
    const maskInputRef = React.useRef<HTMLInputElement>(null);
    const canvasRef = React.useRef<HTMLCanvasElement>(null);
    const visualFeedbackCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const isDrawingRef = React.useRef(false);
    const lastPosRef = React.useRef<{ x: number; y: number } | null>(null);

    const firstImagePreviewUrl =
        imageFiles.length > 0 && sourceImagePreviewUrls.length > 0 ? sourceImagePreviewUrls[0] : null;

    React.useEffect(() => {
        if (editOriginalImageSize) {
            if (!visualFeedbackCanvasRef.current) {
                visualFeedbackCanvasRef.current = document.createElement('canvas');
            }
            visualFeedbackCanvasRef.current.width = editOriginalImageSize.width;
            visualFeedbackCanvasRef.current.height = editOriginalImageSize.height;
        }
    }, [editOriginalImageSize]);

    React.useEffect(() => {
        setEditGeneratedMaskFile(null);
        setEditIsMaskSaved(false);
        setEditOriginalImageSize(null);
        setEditDrawnPoints([]);
        setEditMaskPreviewUrl(null);

        if (!firstImagePreviewUrl) {
            setEditShowMaskEditor(false);
            return;
        }

        let cancelled = false;
        const img = new window.Image();
        img.onload = () => {
            if (!cancelled) {
                setEditOriginalImageSize({ width: img.width, height: img.height });
            }
        };
        img.src = firstImagePreviewUrl;
        return () => {
            cancelled = true;
        };
    }, [
        firstImagePreviewUrl,
        imageFiles,
        sourceImagePreviewUrls,
        setEditGeneratedMaskFile,
        setEditIsMaskSaved,
        setEditOriginalImageSize,
        setEditDrawnPoints,
        setEditMaskPreviewUrl,
        setEditShowMaskEditor
    ]);

    React.useEffect(() => {
        const displayCtx = canvasRef.current?.getContext('2d');
        const displayCanvas = canvasRef.current;
        const feedbackCanvas = visualFeedbackCanvasRef.current;

        if (!displayCtx || !displayCanvas || !feedbackCanvas || !editOriginalImageSize) return;

        const feedbackCtx = feedbackCanvas.getContext('2d');
        if (!feedbackCtx) return;

        feedbackCtx.clearRect(0, 0, feedbackCanvas.width, feedbackCanvas.height);
        feedbackCtx.fillStyle = 'red';
        editDrawnPoints.forEach((point) => {
            feedbackCtx.beginPath();
            feedbackCtx.arc(point.x, point.y, point.size, 0, Math.PI * 2);
            feedbackCtx.fill();
        });

        displayCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
        displayCtx.save();
        displayCtx.globalAlpha = 0.5;
        displayCtx.drawImage(feedbackCanvas, 0, 0, displayCanvas.width, displayCanvas.height);
        displayCtx.restore();
    }, [editDrawnPoints, editOriginalImageSize]);

    const getMousePos = React.useCallback((e: React.MouseEvent | React.TouchEvent) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY
        };
    }, []);

    const addPoint = React.useCallback(
        (x: number, y: number) => {
            setEditDrawnPoints((prevPoints) => [...prevPoints, { x, y, size: editBrushSize[0] }]);
            setEditIsMaskSaved(false);
            setEditMaskPreviewUrl(null);
        },
        [editBrushSize, setEditDrawnPoints, setEditIsMaskSaved, setEditMaskPreviewUrl]
    );

    const startDrawing = React.useCallback(
        (e: React.MouseEvent | React.TouchEvent) => {
            e.preventDefault();
            isDrawingRef.current = true;
            const currentPos = getMousePos(e);
            if (!currentPos) return;
            lastPosRef.current = currentPos;
            addPoint(currentPos.x, currentPos.y);
        },
        [addPoint, getMousePos]
    );

    const drawLine = React.useCallback(
        (e: React.MouseEvent | React.TouchEvent) => {
            if (!isDrawingRef.current) return;
            e.preventDefault();
            const currentPos = getMousePos(e);
            if (!currentPos || !lastPosRef.current) return;

            const dist = Math.hypot(currentPos.x - lastPosRef.current.x, currentPos.y - lastPosRef.current.y);
            const angle = Math.atan2(currentPos.y - lastPosRef.current.y, currentPos.x - lastPosRef.current.x);
            const step = Math.max(1, editBrushSize[0] / 4);

            for (let i = step; i < dist; i += step) {
                addPoint(lastPosRef.current.x + Math.cos(angle) * i, lastPosRef.current.y + Math.sin(angle) * i);
            }
            addPoint(currentPos.x, currentPos.y);
            lastPosRef.current = currentPos;
        },
        [addPoint, editBrushSize, getMousePos]
    );

    const stopDrawing = React.useCallback(() => {
        isDrawingRef.current = false;
        lastPosRef.current = null;
    }, []);

    const handleClearMask = React.useCallback(() => {
        setEditDrawnPoints([]);
        setEditGeneratedMaskFile(null);
        setEditIsMaskSaved(false);
        setEditMaskPreviewUrl(null);
    }, [setEditDrawnPoints, setEditGeneratedMaskFile, setEditIsMaskSaved, setEditMaskPreviewUrl]);

    const generateAndSaveMask = React.useCallback(() => {
        if (!editOriginalImageSize || editDrawnPoints.length === 0) {
            setEditGeneratedMaskFile(null);
            setEditIsMaskSaved(false);
            setEditMaskPreviewUrl(null);
            return;
        }

        const offscreenCanvas = document.createElement('canvas');
        offscreenCanvas.width = editOriginalImageSize.width;
        offscreenCanvas.height = editOriginalImageSize.height;
        const offscreenCtx = offscreenCanvas.getContext('2d');
        if (!offscreenCtx) return;

        offscreenCtx.fillStyle = '#000000';
        offscreenCtx.fillRect(0, 0, offscreenCanvas.width, offscreenCanvas.height);
        offscreenCtx.globalCompositeOperation = 'destination-out';
        editDrawnPoints.forEach((point) => {
            offscreenCtx.fillStyle = 'black';
            offscreenCtx.beginPath();
            offscreenCtx.arc(point.x, point.y, point.size, 0, Math.PI * 2);
            offscreenCtx.fill();
        });

        try {
            setEditMaskPreviewUrl(offscreenCanvas.toDataURL('image/png'));
        } catch (e) {
            console.error('Error generating mask preview data URL:', e);
            setEditMaskPreviewUrl(null);
        }

        offscreenCanvas.toBlob((blob) => {
            if (blob) {
                setEditGeneratedMaskFile(new File([blob], 'generated-mask.png', { type: 'image/png' }));
                setEditIsMaskSaved(true);
            } else {
                console.error('Failed to generate mask blob.');
                setEditIsMaskSaved(false);
                setEditMaskPreviewUrl(null);
            }
        }, 'image/png');
    }, [
        editDrawnPoints,
        editOriginalImageSize,
        setEditGeneratedMaskFile,
        setEditIsMaskSaved,
        setEditMaskPreviewUrl
    ]);

    const handleMaskFileChange = React.useCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            if (!file || !editOriginalImageSize) {
                event.target.value = '';
                return;
            }

            if (file.type !== 'image/png') {
                addNotice(t('editingForm.invalidMaskFileType'), 'warning');
                event.target.value = '';
                return;
            }

            const reader = new FileReader();
            const img = new window.Image();
            const objectUrl = URL.createObjectURL(file);

            img.onload = () => {
                if (img.width !== editOriginalImageSize.width || img.height !== editOriginalImageSize.height) {
                    addNotice(
                        t('editingForm.maskSizeMismatch', {
                            maskWidth: img.width,
                            maskHeight: img.height,
                            sourceWidth: editOriginalImageSize.width,
                            sourceHeight: editOriginalImageSize.height
                        }),
                        'warning'
                    );
                    URL.revokeObjectURL(objectUrl);
                    event.target.value = '';
                    return;
                }

                setEditGeneratedMaskFile(file);
                setEditIsMaskSaved(true);
                setEditDrawnPoints([]);

                reader.onloadend = () => {
                    setEditMaskPreviewUrl(reader.result as string);
                    URL.revokeObjectURL(objectUrl);
                };
                reader.onerror = () => {
                    console.error('Error reading mask file for preview.');
                    setEditMaskPreviewUrl(null);
                    URL.revokeObjectURL(objectUrl);
                };
                reader.readAsDataURL(file);
                event.target.value = '';
            };

            img.onerror = () => {
                addNotice(t('editingForm.cannotReadMaskDimensions'), 'error');
                URL.revokeObjectURL(objectUrl);
                event.target.value = '';
            };

            img.src = objectUrl;
        },
        [
            addNotice,
            editOriginalImageSize,
            setEditDrawnPoints,
            setEditGeneratedMaskFile,
            setEditIsMaskSaved,
            setEditMaskPreviewUrl,
            t
        ]
    );

    const resetMaskControls = React.useCallback(() => {
        setEditGeneratedMaskFile(null);
        setEditIsMaskSaved(false);
        setEditOriginalImageSize(null);
        setEditDrawnPoints([]);
        setEditMaskPreviewUrl(null);
        setEditShowMaskEditor(false);
        if (maskInputRef.current) {
            maskInputRef.current.value = '';
        }
    }, [
        setEditDrawnPoints,
        setEditGeneratedMaskFile,
        setEditIsMaskSaved,
        setEditMaskPreviewUrl,
        setEditOriginalImageSize,
        setEditShowMaskEditor
    ]);

    return {
        firstImagePreviewUrl,
        maskInputRef,
        canvasRef,
        startDrawing,
        drawLine,
        stopDrawing,
        handleClearMask,
        generateAndSaveMask,
        handleMaskFileChange,
        resetMaskControls
    };
}
