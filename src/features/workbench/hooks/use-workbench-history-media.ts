'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import type { WorkbenchTaskMode } from '@/components/editing-form';
import { useNotice } from '@/components/notice-provider';
import type { DesktopRemoteImageResponse } from '@/features/workbench/state/runtime';
import {
    getFetchableImageUrl,
    getImageMimeTypeFromFilename,
    isBrowserAddressableImagePath
} from '@/features/workbench/utils/image-files';
import { getApiResponseErrorMessage } from '@/lib/api-error';
import { blobUrlStore } from '@/lib/blob-url-store';
import { db } from '@/lib/db';
import type { DesktopProxyConfig } from '@/lib/desktop-config';
import { convertDesktopFileSrc, invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import type { HistoryImage, HistoryMetadata, ImageStorageMode } from '@/types/history';
import * as React from 'react';

type UseWorkbenchHistoryMediaParams = {
    history: HistoryMetadata[];
    selectedIds: Set<number>;
    editImageFiles: File[];
    desktopStoragePath: string;
    desktopProxyConfig: DesktopProxyConfig;
    setEditImageFiles: React.Dispatch<React.SetStateAction<File[]>>;
    setEditSourceImagePreviewUrls: React.Dispatch<React.SetStateAction<string[]>>;
    setTaskMode: React.Dispatch<React.SetStateAction<WorkbenchTaskMode>>;
    onError: (message: string | null) => void;
};

export function useWorkbenchHistoryMedia({
    history,
    selectedIds,
    editImageFiles,
    desktopStoragePath,
    desktopProxyConfig,
    setEditImageFiles,
    setEditSourceImagePreviewUrls,
    setTaskMode,
    onError
}: UseWorkbenchHistoryMediaParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const fetchRemoteOrLocalUrlBlob = React.useCallback(
        async (url: string, fallbackErrorMessage: string): Promise<Blob | null> => {
            if (isTauriDesktop()) {
                try {
                    const extUrl = new URL(url, window.location.href);
                    if (
                        (extUrl.protocol === 'http:' || extUrl.protocol === 'https:') &&
                        extUrl.origin !== window.location.origin
                    ) {
                        const proxiedImage = await invokeDesktopCommand<DesktopRemoteImageResponse>(
                            'proxy_remote_image_with_type',
                            { url, proxyConfig: desktopProxyConfig }
                        );
                        return new Blob([new Uint8Array(proxiedImage.bytes)], { type: proxiedImage.contentType });
                    }
                } catch (proxyError) {
                    console.warn('Desktop remote image proxy failed, falling back to fetch:', proxyError);
                }
            }
            const proxyUrl = getFetchableImageUrl(url);
            if (!proxyUrl) return null;
            const response = await fetch(proxyUrl);
            if (!response.ok) {
                throw new Error(await getApiResponseErrorMessage(response, fallbackErrorMessage));
            }
            return response.blob();
        },
        [desktopProxyConfig]
    );

    const resolveHistoryImageBlob = React.useCallback(
        async (image: HistoryImage, storageMode: ImageStorageMode) => {
            const { filename } = image;

            if (image.path) {
                if (isTauriDesktop() && !isBrowserAddressableImagePath(image.path)) {
                    try {
                        const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                            filename,
                            customStoragePath: desktopStoragePath || undefined
                        });
                        return new Blob([new Uint8Array(bytes)], {
                            type: getImageMimeTypeFromFilename(filename)
                        });
                    } catch (localError) {
                        console.warn(
                            'Desktop local history image read failed, falling back to asset fetch:',
                            localError
                        );
                        const response = await fetch(convertDesktopFileSrc(image.path));
                        if (!response.ok) {
                            throw new Error(
                                await getApiResponseErrorMessage(
                                    response,
                                    t('workbench.media.downloadImageFailed', { filename: image.filename })
                                )
                            );
                        }
                        return response.blob();
                    }
                }

                const fetched = await fetchRemoteOrLocalUrlBlob(
                    image.path,
                    t('workbench.media.downloadImageFailed', { filename: image.filename })
                );
                if (fetched) return fetched;
            }

            if (storageMode === 'indexeddb') {
                const cachedUrl = blobUrlStore.getCached(filename);
                if (cachedUrl) {
                    const response = await fetch(cachedUrl);
                    if (!response.ok) {
                        throw new Error(
                            await getApiResponseErrorMessage(
                                response,
                                t('workbench.media.readCacheFailed', { filename })
                            )
                        );
                    }
                    return response.blob();
                }

                const record = await db.images.get(filename);
                if (record?.blob) return record.blob;
                throw new Error(t('workbench.media.imageNotFound', { filename }));
            }

            if (isTauriDesktop()) {
                const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                    filename,
                    customStoragePath: desktopStoragePath || undefined
                });
                return new Blob([new Uint8Array(bytes)], {
                    type: getImageMimeTypeFromFilename(filename)
                });
            }

            throw new Error(`Image ${filename} not found in local storage.`);
        },
        [desktopStoragePath, fetchRemoteOrLocalUrlBlob, t]
    );

    const triggerBrowserDownload = React.useCallback((blob: Blob, downloadName: string) => {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = downloadName;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
    }, []);

    const saveImageToDesktopDownloads = React.useCallback(
        async (imageBytes: number[], downloadName: string): Promise<{ path: string; filename: string } | null> => {
            if (!isTauriDesktop()) return null;
            return invokeDesktopCommand<{ path: string; filename: string }>('save_image_to_downloads', {
                filename: downloadName,
                bytes: imageBytes
            });
        },
        []
    );

    const handleDownloadSingle = React.useCallback(
        async (item: HistoryMetadata) => {
            const storageMode = item.storageModeUsed || (isTauriDesktop() ? 'fs' : 'indexeddb');
            const ext = item.output_format || 'png';
            const timestamp = item.timestamp;

            onError(null);
            if (item.images.length > 0) {
                addNotice(t('workbench.media.downloadStart', { count: item.images.length }), 'info');
            }

            try {
                let downloadedCount = 0;
                for (let i = 0; i < item.images.length; i++) {
                    const image = item.images[i];
                    const blob = await resolveHistoryImageBlob(image, storageMode);
                    const downloadName = `history-${timestamp}-${i + 1}.${ext}`;

                    if (isTauriDesktop()) {
                        const saveResult = await saveImageToDesktopDownloads(
                            Array.from(new Uint8Array(await blob.arrayBuffer())),
                            downloadName
                        );
                        if (saveResult) {
                            console.log(`Saved to downloads: ${saveResult.path}`);
                        } else {
                            triggerBrowserDownload(blob, downloadName);
                        }
                    } else {
                        triggerBrowserDownload(blob, downloadName);
                    }
                    downloadedCount += 1;
                    await new Promise((resolve) => setTimeout(resolve, 200));
                }
                addNotice(
                    isTauriDesktop()
                        ? t('workbench.media.savedToDesktopDownloads', { count: downloadedCount })
                        : t('workbench.media.triggeredBrowserDownloads', { count: downloadedCount }),
                    'success'
                );
            } catch (e: unknown) {
                console.error('Error downloading history item:', e);
                const message = e instanceof Error ? e.message : t('workbench.media.downloadUnknownError');
                onError(message);
                addNotice(message, 'error');
            }
        },
        [addNotice, onError, resolveHistoryImageBlob, saveImageToDesktopDownloads, t, triggerBrowserDownload]
    );

    const handleDownloadAllSelected = React.useCallback(async () => {
        const selectedItems = history.filter((h) => selectedIds.has(h.timestamp));
        const totalImages = selectedItems.reduce((total, item) => total + item.images.length, 0);

        onError(null);
        if (totalImages === 0) {
            addNotice(t('workbench.media.noSelectedImagesToDownload'), 'warning');
            return;
        }

        addNotice(t('workbench.media.batchDownloadStart', { count: totalImages }), 'info');
        let processedCount = 0;
        let downloadedCount = 0;
        const failures: string[] = [];

        for (const item of selectedItems) {
            const storageMode = item.storageModeUsed || (isTauriDesktop() ? 'fs' : 'indexeddb');
            const ext = item.output_format || 'png';
            const timestamp = item.timestamp;

            for (let i = 0; i < item.images.length; i++) {
                const downloadName = `history-${timestamp}-${i + 1}.${ext}`;
                try {
                    const blob = await resolveHistoryImageBlob(item.images[i], storageMode);
                    if (isTauriDesktop()) {
                        const saveResult = await saveImageToDesktopDownloads(
                            Array.from(new Uint8Array(await blob.arrayBuffer())),
                            downloadName
                        );
                        if (saveResult) {
                            console.log(`Saved to downloads: ${saveResult.path}`);
                        } else {
                            triggerBrowserDownload(blob, downloadName);
                        }
                    } else {
                        triggerBrowserDownload(blob, downloadName);
                    }
                    downloadedCount += 1;
                } catch (e: unknown) {
                    console.error(`Error downloading ${downloadName}:`, e);
                    failures.push(
                        `${downloadName}: ${e instanceof Error ? e.message : t('workbench.media.unknownError')}`
                    );
                } finally {
                    processedCount += 1;
                    if (processedCount === 1 || processedCount === totalImages || processedCount % 5 === 0) {
                        addNotice(
                            t('workbench.media.batchDownloadProgress', {
                                processed: processedCount,
                                total: totalImages
                            }),
                            'info'
                        );
                    }
                    await new Promise((resolve) => setTimeout(resolve, 300));
                }
            }
        }

        if (failures.length > 0) {
            const message = t('workbench.media.batchDownloadPartial', {
                downloaded: downloadedCount,
                total: totalImages,
                failed: failures.length
            });
            onError(`${message}\n${failures.slice(0, 3).join('\n')}`);
            addNotice(message, downloadedCount > 0 ? 'warning' : 'error');
            return;
        }

        addNotice(
            isTauriDesktop()
                ? t('workbench.media.savedToDesktopDownloads', { count: downloadedCount })
                : t('workbench.media.triggeredBrowserDownloads', { count: downloadedCount }),
            'success'
        );
    }, [
        addNotice,
        history,
        onError,
        resolveHistoryImageBlob,
        saveImageToDesktopDownloads,
        selectedIds,
        t,
        triggerBrowserDownload
    ]);

    const handleSendToEdit = React.useCallback(
        async (filename: string) => {
            onError(null);
            if (editImageFiles.some((file) => file.name === filename)) return;

            try {
                let blob: Blob | undefined;
                let mimeType = 'image/png';

                const cachedUrl = blobUrlStore.getCached(filename);
                const historyImage = history
                    .flatMap((entry) => entry.images)
                    .find((image) => image.filename === filename);
                const record = await db.images.get(filename);

                if (record?.blob) {
                    blob = record.blob;
                    mimeType = blob.type || mimeType;
                } else if (cachedUrl) {
                    const fetched = await fetchRemoteOrLocalUrlBlob(cachedUrl, 'Failed to fetch image.');
                    if (fetched) {
                        blob = fetched;
                        mimeType = blob.type || mimeType;
                    }
                } else if (historyImage?.path) {
                    if (isTauriDesktop() && !isBrowserAddressableImagePath(historyImage.path)) {
                        try {
                            const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                                filename,
                                customStoragePath: desktopStoragePath || undefined
                            });
                            blob = new Blob([new Uint8Array(bytes)], {
                                type: getImageMimeTypeFromFilename(filename)
                            });
                            mimeType = blob.type || mimeType;
                        } catch (localError) {
                            console.warn('Desktop local history image read failed while sending to edit:', localError);
                            const response = await fetch(convertDesktopFileSrc(historyImage.path));
                            if (!response.ok) {
                                throw new Error(
                                    await getApiResponseErrorMessage(response, 'Failed to fetch local desktop image.')
                                );
                            }
                            blob = await response.blob();
                            mimeType = response.headers.get('Content-Type') || blob.type || mimeType;
                        }
                    } else {
                        const fetched = await fetchRemoteOrLocalUrlBlob(historyImage.path, 'Failed to fetch image.');
                        if (fetched) {
                            blob = fetched;
                            mimeType = blob.type || mimeType;
                        }
                    }
                } else if (isTauriDesktop()) {
                    const bytes = await invokeDesktopCommand<number[]>('serve_local_image', {
                        filename,
                        customStoragePath: desktopStoragePath || undefined
                    });
                    blob = new Blob([new Uint8Array(bytes)]);
                    mimeType = blob.type || mimeType;
                } else {
                    throw new Error(`Image ${filename} not found.`);
                }

                if (!blob) {
                    throw new Error(`Could not retrieve image data for ${filename}.`);
                }

                const newFile = new File([blob], filename, { type: mimeType });
                const newPreviewUrl = URL.createObjectURL(blob);

                setEditImageFiles([newFile]);
                setEditSourceImagePreviewUrls([newPreviewUrl]);
                setTaskMode('image-edit');
                addNotice(t('workbench.media.sentToEdit'), 'success');
            } catch (err: unknown) {
                console.error('Error sending image to edit:', err);
                onError(err instanceof Error ? err.message : t('workbench.media.sendToEditFailed'));
            }
        },
        [
            addNotice,
            desktopStoragePath,
            editImageFiles,
            fetchRemoteOrLocalUrlBlob,
            history,
            onError,
            setEditImageFiles,
            setEditSourceImagePreviewUrls,
            setTaskMode,
            t
        ]
    );

    return {
        handleDownloadSingle,
        handleDownloadAllSelected,
        handleSendToEdit
    };
}
