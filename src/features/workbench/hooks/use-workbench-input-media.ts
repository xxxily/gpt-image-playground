'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { EditingFormHandle } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import {
    isEditablePasteTarget,
    isLargeLayout,
    prefersReducedMotion,
    type DesktopRemoteImageResponse
} from '@/features/workbench/state/runtime';
import type { ImageReferenceNoticeFormatter } from '@/features/workbench/state/submission-builders';
import type { DrawnPoint, ShareTextApplyResult } from '@/features/workbench/state/workbench-types';
import { getFetchableImageUrl } from '@/features/workbench/utils/image-files';
import { getApiResponseErrorMessage } from '@/lib/api-error';
import {
    getClipboardImageFiles,
    getClipboardImageSources,
    getClipboardText,
    isImageFileLike
} from '@/lib/clipboard-images';
import type { DesktopProxyConfig } from '@/lib/desktop-config';
import { invokeDesktopCommand, isTauriDesktop, readDesktopClipboardImageFile } from '@/lib/desktop-runtime';
import {
    getImageReferenceConstraints,
    selectValidImageReferenceFilesForAdd
} from '@/lib/image-reference-limits';
import { getRemovedBlobObjectUrls, revokeBlobObjectUrls } from '@/lib/object-url';
import * as React from 'react';

type UseWorkbenchInputMediaParams = {
    desktopProxyConfig: DesktopProxyConfig;
    editReferenceImageConstraints: ReturnType<typeof getImageReferenceConstraints>;
    getImageReferenceNotice: ImageReferenceNoticeFormatter;
    isBatchPlannerOpen: boolean;
    applyShareUrlTextRef: React.RefObject<(text: string) => ShareTextApplyResult>;
};

export function useWorkbenchInputMedia({
    desktopProxyConfig,
    editReferenceImageConstraints,
    getImageReferenceNotice,
    isBatchPlannerOpen,
    applyShareUrlTextRef
}: UseWorkbenchInputMediaParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const imageOutputAnchorRef = React.useRef<HTMLDivElement>(null);
    const editingFormRef = React.useRef<EditingFormHandle>(null);
    const generationAnnouncementTimerRef = React.useRef<number | null>(null);
    const editSourceImagePreviewUrlsRef = React.useRef<string[]>([]);

    const [settledEditPrompt, setSettledEditPrompt] = React.useState('');
    const [generationAnnouncement, setGenerationAnnouncement] = React.useState('');
    const [isGlobalDragOver, setIsGlobalDragOver] = React.useState(false);

    const [editImageFiles, setEditImageFiles] = React.useState<File[]>([]);
    const [editSourceImagePreviewUrls, setEditSourceImagePreviewUrls] = React.useState<string[]>([]);
    const [editShowMaskEditor, setEditShowMaskEditor] = React.useState(false);
    const [editGeneratedMaskFile, setEditGeneratedMaskFile] = React.useState<File | null>(null);
    const [editIsMaskSaved, setEditIsMaskSaved] = React.useState(false);
    const [editOriginalImageSize, setEditOriginalImageSize] = React.useState<{ width: number; height: number } | null>(
        null
    );
    const [editDrawnPoints, setEditDrawnPoints] = React.useState<DrawnPoint[]>([]);
    const [editMaskPreviewUrl, setEditMaskPreviewUrl] = React.useState<string | null>(null);

    const showGlobalDragOverlay = isGlobalDragOver && !isBatchPlannerOpen;

    const scrollToEditForm = React.useCallback(() => {
        const editForm = document.querySelector<HTMLElement>('[data-editing-form-anchor]');
        if (editForm) {
            editForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }, []);

    const getWorkbenchPrompt = React.useCallback(
        () => editingFormRef.current?.getPrompt() ?? settledEditPrompt,
        [settledEditPrompt]
    );

    const setWorkbenchPrompt = React.useCallback(
        (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => {
            editingFormRef.current?.setPrompt(prompt, options);
            setSettledEditPrompt(prompt);
        },
        []
    );

    const appendWorkbenchPrompt = React.useCallback(
        (prompt: string, options?: Parameters<EditingFormHandle['setPrompt']>[1]) => {
            const currentPrompt = editingFormRef.current?.getPrompt() ?? settledEditPrompt;
            const nextPrompt = currentPrompt.trim() ? `${currentPrompt.trim()}\n\n${prompt}` : prompt;
            editingFormRef.current?.setPrompt(nextPrompt, options);
            setSettledEditPrompt(nextPrompt);
        },
        [settledEditPrompt]
    );

    const announceGenerationStatus = React.useCallback((message: string) => {
        setGenerationAnnouncement('');
        if (generationAnnouncementTimerRef.current !== null) {
            window.clearTimeout(generationAnnouncementTimerRef.current);
        }
        generationAnnouncementTimerRef.current = window.setTimeout(() => {
            setGenerationAnnouncement(message);
            generationAnnouncementTimerRef.current = null;
        }, 50);
    }, []);

    const scrollToImageOutputOnMobile = React.useCallback(() => {
        if (isLargeLayout()) return;
        window.setTimeout(() => {
            const outputAnchor = imageOutputAnchorRef.current;
            if (!outputAnchor) return;
            try {
                outputAnchor.scrollIntoView({
                    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                    block: 'center',
                    inline: 'nearest'
                });
            } catch (error) {
                console.warn('Falling back to basic output section scroll:', error);
                outputAnchor.scrollIntoView();
            }
        }, 250);
    }, []);

    const addImageFilesToEdit = React.useCallback(
        (files: File[]): boolean => {
            const imageFiles = files.filter((file) => isImageFileLike(file));
            if (imageFiles.length === 0) return false;

            const selection = selectValidImageReferenceFilesForAdd(
                imageFiles,
                editImageFiles,
                editReferenceImageConstraints
            );
            if (selection.issues.length > 0) {
                addNotice(getImageReferenceNotice(selection.issues[0]), 'warning');
            }
            const filesToAdd = selection.acceptedFiles;
            if (filesToAdd.length === 0) return false;

            setEditImageFiles((prevFiles) => [...prevFiles, ...filesToAdd]);
            setEditSourceImagePreviewUrls((prevUrls) => [
                ...prevUrls,
                ...filesToAdd.map((file) => URL.createObjectURL(file))
            ]);
            return true;
        },
        [addNotice, editImageFiles, editReferenceImageConstraints, getImageReferenceNotice]
    );

    const resolveClipboardImageFileFromSource = React.useCallback(
        async (source: string, index: number): Promise<File | null> => {
            const trimmedSource = source.trim();
            if (!trimmedSource) return null;

            try {
                const parsedUrl = new URL(trimmedSource, window.location.href);
                const isRemoteHttp =
                    (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') &&
                    parsedUrl.origin !== window.location.origin;

                if (isTauriDesktop() && isRemoteHttp) {
                    const image = await invokeDesktopCommand<DesktopRemoteImageResponse>(
                        'proxy_remote_image_with_type',
                        { url: trimmedSource, proxyConfig: desktopProxyConfig }
                    );
                    const blob = new Blob([new Uint8Array(image.bytes)], {
                        type: image.contentType || 'image/png'
                    });
                    return new File([blob], `clipboard-image-${index + 1}.png`, {
                        type: image.contentType || blob.type || 'image/png'
                    });
                }
            } catch (error) {
                console.warn('Desktop clipboard image proxy failed:', error);
            }

            try {
                const fetchUrl = getFetchableImageUrl(trimmedSource);
                if (!fetchUrl) return null;
                const response = await fetch(fetchUrl);
                if (!response.ok) {
                    throw new Error(await getApiResponseErrorMessage(response, 'Failed to fetch image.'));
                }
                const blob = await response.blob();
                const contentType = response.headers.get('Content-Type') || blob.type || 'image/png';
                return new File([blob], `clipboard-image-${index + 1}.png`, { type: contentType });
            } catch (error) {
                console.warn('Failed to resolve clipboard image source:', error);
                return null;
            }
        },
        [desktopProxyConfig]
    );

    const resolveClipboardImageFiles = React.useCallback(
        async (dataTransfer: DataTransfer): Promise<File[]> => {
            const directFiles = getClipboardImageFiles(dataTransfer);
            if (directFiles.length > 0) return directFiles;

            const imageSources = getClipboardImageSources(dataTransfer);
            if (imageSources.length > 0) {
                const resolvedFiles: File[] = [];
                for (const [index, source] of imageSources.entries()) {
                    const file = await resolveClipboardImageFileFromSource(source, index);
                    if (file) resolvedFiles.push(file);
                }
                if (resolvedFiles.length > 0) return resolvedFiles;
            }

            const desktopFile = await readDesktopClipboardImageFile();
            if (desktopFile) return [desktopFile];
            return [];
        },
        [resolveClipboardImageFileFromSource]
    );

    React.useEffect(() => {
        const removedUrls = getRemovedBlobObjectUrls(editSourceImagePreviewUrlsRef.current, editSourceImagePreviewUrls);
        revokeBlobObjectUrls(removedUrls);
        editSourceImagePreviewUrlsRef.current = editSourceImagePreviewUrls;
    }, [editSourceImagePreviewUrls]);

    React.useEffect(() => {
        return () => {
            revokeBlobObjectUrls(editSourceImagePreviewUrlsRef.current);
            editSourceImagePreviewUrlsRef.current = [];
        };
    }, []);

    React.useEffect(() => {
        return () => {
            if (generationAnnouncementTimerRef.current !== null) {
                window.clearTimeout(generationAnnouncementTimerRef.current);
            }
        };
    }, []);

    React.useEffect(() => {
        let dragCounter = 0;
        const handleDragEnter = (e: DragEvent) => {
            e.preventDefault();
            if (isBatchPlannerOpen) {
                dragCounter = 0;
                setIsGlobalDragOver(false);
                return;
            }
            dragCounter++;
            if (e.dataTransfer?.types?.includes('Files')) setIsGlobalDragOver(true);
        };
        const handleDragLeave = (e: DragEvent) => {
            e.preventDefault();
            if (isBatchPlannerOpen) {
                dragCounter = 0;
                setIsGlobalDragOver(false);
                return;
            }
            dragCounter--;
            if (dragCounter === 0) setIsGlobalDragOver(false);
        };
        const handleDragOver = (e: DragEvent) => {
            e.preventDefault();
            if (isBatchPlannerOpen) setIsGlobalDragOver(false);
        };
        const handleDrop = (e: DragEvent) => {
            e.preventDefault();
            dragCounter = 0;
            setIsGlobalDragOver(false);
            if (isBatchPlannerOpen) return;
            const files = e.dataTransfer?.files;
            if (files && files.length > 0) addImageFilesToEdit(Array.from(files));
        };

        document.addEventListener('dragenter', handleDragEnter);
        document.addEventListener('dragleave', handleDragLeave);
        document.addEventListener('dragover', handleDragOver);
        document.addEventListener('drop', handleDrop);
        return () => {
            document.removeEventListener('dragenter', handleDragEnter);
            document.removeEventListener('dragleave', handleDragLeave);
            document.removeEventListener('dragover', handleDragOver);
            document.removeEventListener('drop', handleDrop);
        };
    }, [addImageFilesToEdit, isBatchPlannerOpen]);

    React.useEffect(() => {
        const handlePaste = (event: ClipboardEvent) => {
            const clipboardData = event.clipboardData;
            if (!clipboardData) return;

            const imageFiles = getClipboardImageFiles(clipboardData);
            const imageSources = getClipboardImageSources(clipboardData);
            const text = getClipboardText(clipboardData, imageSources);
            const hasText = text.trim().length > 0;
            const isEditPromptTarget = event.target instanceof HTMLElement && event.target.id === 'edit-prompt';
            const shouldRouteClipboardImagesToEdit = isEditPromptTarget || !isEditablePasteTarget(event.target);

            const applyTextToPrompt = () => {
                if (!hasText) return false;
                if (event.target instanceof HTMLTextAreaElement && event.target.id === 'edit-prompt') {
                    const textarea = event.target;
                    const selectionStart = textarea.selectionStart ?? textarea.value.length;
                    const selectionEnd = textarea.selectionEnd ?? selectionStart;
                    const nextPrompt = `${textarea.value.slice(0, selectionStart)}${text}${textarea.value.slice(selectionEnd)}`;
                    setWorkbenchPrompt(nextPrompt, { focus: false });
                    window.requestAnimationFrame(() => {
                        textarea.focus();
                        const caret = selectionStart + text.length;
                        textarea.setSelectionRange(caret, caret);
                    });
                    return true;
                }
                setWorkbenchPrompt(text);
                return true;
            };

            if (hasText && applyShareUrlTextRef.current(text).recognized) {
                event.preventDefault();
                return;
            }

            if (shouldRouteClipboardImagesToEdit && (imageFiles.length > 0 || imageSources.length > 0)) {
                event.preventDefault();
                const didApplyText = applyTextToPrompt();
                void (async () => {
                    try {
                        const resolvedFiles = await resolveClipboardImageFiles(clipboardData);
                        if (resolvedFiles.length === 0) {
                            addNotice(t('workbench.clipboard.readImageFailed'), 'warning');
                            return;
                        }
                        if (addImageFilesToEdit(resolvedFiles)) scrollToEditForm();
                        else if (didApplyText) scrollToEditForm();
                    } catch (error) {
                        console.warn('Failed to handle clipboard image paste:', error);
                        addNotice(t('workbench.clipboard.readImageFailed'), 'warning');
                        if (didApplyText) scrollToEditForm();
                    }
                })();
                return;
            }

            if (hasText && !isEditablePasteTarget(event.target)) {
                event.preventDefault();
                applyTextToPrompt();
                scrollToEditForm();
            }
        };

        const handleBeforeInput = (event: InputEvent) => {
            if (event.inputType !== 'insertFromPaste') return;
            const text = typeof event.data === 'string' ? event.data : '';
            if (!text.trim()) return;
            if (applyShareUrlTextRef.current(text).recognized) event.preventDefault();
        };

        window.addEventListener('paste', handlePaste, { capture: true });
        window.addEventListener('beforeinput', handleBeforeInput, { capture: true });
        return () => {
            window.removeEventListener('paste', handlePaste, { capture: true });
            window.removeEventListener('beforeinput', handleBeforeInput, { capture: true });
        };
    }, [
        addImageFilesToEdit,
        addNotice,
        applyShareUrlTextRef,
        resolveClipboardImageFiles,
        scrollToEditForm,
        setWorkbenchPrompt,
        t
    ]);

    return {
        imageOutputAnchorRef,
        editingFormRef,
        settledEditPrompt,
        setSettledEditPrompt,
        getWorkbenchPrompt,
        setWorkbenchPrompt,
        appendWorkbenchPrompt,
        scrollToEditForm,
        scrollToImageOutputOnMobile,
        generationAnnouncement,
        announceGenerationStatus,
        showGlobalDragOverlay,
        editImageFiles,
        setEditImageFiles,
        editSourceImagePreviewUrls,
        setEditSourceImagePreviewUrls,
        editShowMaskEditor,
        setEditShowMaskEditor,
        editGeneratedMaskFile,
        setEditGeneratedMaskFile,
        editIsMaskSaved,
        setEditIsMaskSaved,
        editOriginalImageSize,
        setEditOriginalImageSize,
        editDrawnPoints,
        setEditDrawnPoints,
        editMaskPreviewUrl,
        setEditMaskPreviewUrl,
        addImageFilesToEdit
    };
}
