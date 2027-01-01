'use client';

import type { DrawnPoint } from '@/components/editing-form/editing-form.types';
import {
    SOURCE_IMAGE_CLICK_SUPPRESSION_MS,
    SOURCE_IMAGE_DRAG_ACTIVATION_PX,
    type SourceImageDragState,
    type TranslateFn
} from '@/components/editing-form/helpers';
import { useMaskEditor } from '@/components/editing-form/use-mask-editor';
import { isImageFileLike } from '@/lib/clipboard-images';
import {
    getImageReferenceConstraints,
    getImageReferenceValidationIssueMessageDescriptor,
    selectValidImageReferenceFilesForAdd,
    validateImageReferenceFileDimensions
} from '@/lib/image-reference-limits';
import { moveSourceImageItem } from '@/lib/source-image-order';
import * as React from 'react';

type NoticeFn = (message: string, options?: 'info' | 'warning' | 'error' | 'success') => void;

type UseSourceImagesAndMaskParams = {
    imageFiles: File[];
    sourceImagePreviewUrls: string[];
    setImageFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setSourceImagePreviewUrls: React.Dispatch<React.SetStateAction<string[]>>;
    referenceImageConstraints: ReturnType<typeof getImageReferenceConstraints>;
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

export function useSourceImagesAndMask(params: UseSourceImagesAndMaskParams) {
    const {
        imageFiles,
        sourceImagePreviewUrls,
        setImageFiles,
        setSourceImagePreviewUrls,
        referenceImageConstraints,
        addNotice,
        t
    } = params;

    const mask = useMaskEditor(params);

    const [zoomOpen, setZoomOpen] = React.useState(false);
    const [zoomSrc, setZoomSrc] = React.useState<string | null>(null);
    const [zoomIndex, setZoomIndex] = React.useState(0);
    const [sourceImageDraggingIndex, setSourceImageDraggingIndex] = React.useState<number | null>(null);
    const [sourceImageDragOverIndex, setSourceImageDragOverIndex] = React.useState<number | null>(null);

    const imageFilesInputRef = React.useRef<HTMLInputElement>(null);
    const sourceImageSelectionVersionRef = React.useRef(0);
    const sourceImageDragStateRef = React.useRef<SourceImageDragState | null>(null);
    const sourceImageDragSuppressClickRef = React.useRef(false);

    const canReorderSourceImages = imageFiles.length > 1 && sourceImagePreviewUrls.length === imageFiles.length;

    const openZoom = React.useCallback((src: string, index?: number) => {
        setZoomSrc(src);
        setZoomIndex(index ?? 0);
        setZoomOpen(true);
    }, []);

    const closeZoom = React.useCallback(() => {
        setZoomOpen(false);
        setZoomSrc(null);
    }, []);

    const zoomImageList = React.useMemo(
        () =>
            sourceImagePreviewUrls.map((url, i) => ({
                src: url,
                filename: imageFiles[i]?.name,
                sizeBytes: imageFiles[i]?.size
            })),
        [sourceImagePreviewUrls, imageFiles]
    );

    const handleZoomNavigate = React.useCallback(
        (nextIndex: number) => {
            setZoomIndex(nextIndex);
            if (zoomImageList[nextIndex]) {
                setZoomSrc(zoomImageList[nextIndex].src);
            }
        },
        [zoomImageList]
    );

    const getImageReferenceNotice = React.useCallback(
        (issue: Parameters<typeof getImageReferenceValidationIssueMessageDescriptor>[0]) => {
            const descriptor = getImageReferenceValidationIssueMessageDescriptor(issue);
            return t(descriptor.key, descriptor.params);
        },
        [t]
    );

    const clearSourceImageSelection = React.useCallback(() => {
        sourceImageSelectionVersionRef.current += 1;
        sourceImageDragStateRef.current = null;
        setSourceImageDraggingIndex(null);
        setSourceImageDragOverIndex(null);
        setImageFiles([]);
        setSourceImagePreviewUrls([]);
        mask.resetMaskControls();
        setZoomOpen(false);
        setZoomSrc(null);
        setZoomIndex(0);
        if (imageFilesInputRef.current) {
            imageFilesInputRef.current.value = '';
        }
    }, [mask, setImageFiles, setSourceImagePreviewUrls]);

    const processImageFiles = React.useCallback(
        async (files: File[]) => {
            const imageCandidates = files.filter((f) => isImageFileLike(f));
            if (imageCandidates.length === 0) return;
            const imageSelectionVersion = sourceImageSelectionVersionRef.current;

            const selection = selectValidImageReferenceFilesForAdd(
                imageCandidates,
                imageFiles,
                referenceImageConstraints
            );
            const validFiles: File[] = [];
            const issues = [...selection.issues];
            for (const file of selection.acceptedFiles) {
                const issue = await validateImageReferenceFileDimensions(file, referenceImageConstraints);
                if (issue) {
                    issues.push(issue);
                } else {
                    validFiles.push(file);
                }
            }

            if (issues.length > 0) {
                addNotice(getImageReferenceNotice(issues[0]), 'warning');
            }
            if (validFiles.length === 0) return;
            if (sourceImageSelectionVersionRef.current !== imageSelectionVersion) return;

            setImageFiles((prev) => [...prev, ...validFiles]);
            Promise.all(
                validFiles.map(
                    (file) =>
                        new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onloadend = () => resolve(reader.result as string);
                            reader.onerror = reject;
                            reader.readAsDataURL(file);
                        })
                )
            ).then((urls) => {
                if (sourceImageSelectionVersionRef.current !== imageSelectionVersion) return;
                setSourceImagePreviewUrls((prev) => [...prev, ...urls]);
            });
        },
        [addNotice, getImageReferenceNotice, imageFiles, referenceImageConstraints, setImageFiles, setSourceImagePreviewUrls]
    );

    const handleImageFileChange = React.useCallback(
        (event: React.ChangeEvent<HTMLInputElement>) => {
            if (event.target.files) {
                void processImageFiles(Array.from(event.target.files));
                event.target.value = '';
            }
        },
        [processImageFiles]
    );

    const handleRemoveImage = React.useCallback(
        (indexToRemove: number) => {
            sourceImageDragStateRef.current = null;
            setSourceImageDraggingIndex(null);
            setSourceImageDragOverIndex(null);
            setImageFiles((prevFiles) => prevFiles.filter((_, index) => index !== indexToRemove));
            setSourceImagePreviewUrls((prevUrls) => prevUrls.filter((_, index) => index !== indexToRemove));
        },
        [setImageFiles, setSourceImagePreviewUrls]
    );

    const handleSourceImageReorder = React.useCallback(
        (fromIndex: number, toIndex: number) => {
            if (fromIndex === toIndex) return;
            setImageFiles((prevFiles) => moveSourceImageItem(prevFiles, fromIndex, toIndex));
            setSourceImagePreviewUrls((prevUrls) => moveSourceImageItem(prevUrls, fromIndex, toIndex));
            setZoomIndex((currentIndex) => {
                if (currentIndex === fromIndex) return toIndex;
                if (fromIndex < toIndex && currentIndex > fromIndex && currentIndex <= toIndex) return currentIndex - 1;
                if (fromIndex > toIndex && currentIndex >= toIndex && currentIndex < fromIndex) return currentIndex + 1;
                return currentIndex;
            });
        },
        [setImageFiles, setSourceImagePreviewUrls]
    );

    const resetSourceImageDragState = React.useCallback((control?: HTMLButtonElement) => {
        if (control) {
            control.style.removeProperty('transform');
            control.style.removeProperty('pointer-events');
        }
        sourceImageDragStateRef.current = null;
        setSourceImageDraggingIndex(null);
        setSourceImageDragOverIndex(null);
    }, []);

    const suppressNextSourceImageClick = React.useCallback(() => {
        sourceImageDragSuppressClickRef.current = true;
        window.setTimeout(() => {
            sourceImageDragSuppressClickRef.current = false;
        }, SOURCE_IMAGE_CLICK_SUPPRESSION_MS);
    }, []);

    const handleSourceImageDragPointerDown = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>, index: number, url: string) => {
            if (event.button !== 0 || !canReorderSourceImages) return;
            event.stopPropagation();

            const control = event.currentTarget;
            control.setPointerCapture(event.pointerId);
            sourceImageDragSuppressClickRef.current = false;
            sourceImageDragStateRef.current = {
                pointerId: event.pointerId,
                fromIndex: index,
                overIndex: index,
                startX: event.clientX,
                startY: event.clientY,
                moved: false,
                url,
                control
            };
            setSourceImageDraggingIndex(index);
            setSourceImageDragOverIndex(index);
        },
        [canReorderSourceImages]
    );

    const handleSourceImageDragPointerMove = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const dragState = sourceImageDragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            event.preventDefault();
            event.stopPropagation();

            const deltaX = event.clientX - dragState.startX;
            const deltaY = event.clientY - dragState.startY;
            if (
                Math.abs(deltaX) > SOURCE_IMAGE_DRAG_ACTIVATION_PX ||
                Math.abs(deltaY) > SOURCE_IMAGE_DRAG_ACTIVATION_PX
            ) {
                dragState.moved = true;
                dragState.control.style.transform = `translate3d(${deltaX}px, ${deltaY}px, 0)`;
            }

            let target: Element | null = null;
            dragState.control.style.pointerEvents = 'none';
            try {
                target = document.elementFromPoint(event.clientX, event.clientY);
            } finally {
                dragState.control.style.removeProperty('pointer-events');
            }
            const rawIndex = target?.closest<HTMLElement>('[data-source-image-index]')?.dataset.sourceImageIndex;
            const overIndex = rawIndex ? Number(rawIndex) : Number.NaN;
            if (!Number.isInteger(overIndex) || overIndex < 0 || overIndex >= imageFiles.length) return;
            if (overIndex === dragState.overIndex) return;

            dragState.overIndex = overIndex;
            setSourceImageDragOverIndex(overIndex);
        },
        [imageFiles.length]
    );

    const handleSourceImageDragPointerEnd = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const dragState = sourceImageDragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            event.preventDefault();
            event.stopPropagation();

            if (dragState.control.hasPointerCapture(event.pointerId)) {
                dragState.control.releasePointerCapture(event.pointerId);
            }
            suppressNextSourceImageClick();
            if (dragState.moved) {
                if (dragState.fromIndex !== dragState.overIndex) {
                    handleSourceImageReorder(dragState.fromIndex, dragState.overIndex);
                }
            } else {
                openZoom(dragState.url, dragState.fromIndex);
            }
            resetSourceImageDragState(dragState.control);
        },
        [handleSourceImageReorder, openZoom, resetSourceImageDragState, suppressNextSourceImageClick]
    );

    const handleSourceImageDragPointerCancel = React.useCallback(
        (event: React.PointerEvent<HTMLButtonElement>) => {
            const dragState = sourceImageDragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            if (dragState.control.hasPointerCapture(event.pointerId)) {
                dragState.control.releasePointerCapture(event.pointerId);
            }
            resetSourceImageDragState(dragState.control);
        },
        [resetSourceImageDragState]
    );

    const handleSourceImagePreviewClick = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>, url: string, index: number) => {
            if (sourceImageDragSuppressClickRef.current) {
                sourceImageDragSuppressClickRef.current = false;
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            openZoom(url, index);
        },
        [openZoom]
    );

    const handleSourceImageOrderKeyDown = React.useCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
            if (!canReorderSourceImages) return;

            const lastIndex = imageFiles.length - 1;
            const nextIndex =
                event.key === 'ArrowLeft' || event.key === 'ArrowUp'
                    ? Math.max(0, index - 1)
                    : event.key === 'ArrowRight' || event.key === 'ArrowDown'
                      ? Math.min(lastIndex, index + 1)
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? lastIndex
                          : index;

            if (nextIndex === index) return;
            event.preventDefault();
            event.stopPropagation();
            handleSourceImageReorder(index, nextIndex);
        },
        [canReorderSourceImages, handleSourceImageReorder, imageFiles.length]
    );

    return {
        ...mask,
        canReorderSourceImages,
        zoomOpen,
        zoomSrc,
        zoomIndex,
        zoomImageList,
        closeZoom,
        handleZoomNavigate,
        sourceImageDraggingIndex,
        sourceImageDragOverIndex,
        imageFilesInputRef,
        clearSourceImageSelection,
        handleImageFileChange,
        handleRemoveImage,
        handleSourceImageDragPointerDown,
        handleSourceImageDragPointerMove,
        handleSourceImageDragPointerEnd,
        handleSourceImageDragPointerCancel,
        handleSourceImagePreviewClick,
        handleSourceImageOrderKeyDown
    };
}
