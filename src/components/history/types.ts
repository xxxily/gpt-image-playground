import type { useAppLanguage } from '@/components/app-language-provider';
import { convertDesktopFileSrc, isTauriDesktop } from '@/lib/desktop-runtime';
import { isExampleHistoryImage, type ExampleHistoryMetadata } from '@/lib/example-history';
import type { SyncStatusDetails } from '@/lib/sync/status-details';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import type { CreativeWorkspace, CreativeWorkspaceHistoryScope } from '@/types/creative-workspace';
import type {
    HistoryImage,
    HistoryImageSyncStatus,
    HistoryMetadata,
    VisionTextHistoryMetadata,
    VisionTextSourceImageRef
} from '@/types/history';

export type ImageSyncActionOptions = {
    force?: boolean;
    since?: number;
    historyType?: 'image' | 'vision-text';
    filenames?: string[];
};

export type HistoryPanelTab = 'images' | 'vision-text' | 'video';
export type RecentSyncAction = 'upload' | 'restore';
export type RecentRangeUnit = 'hours' | 'days';
export type BatchMoveKind = 'image' | 'vision-text' | 'video';
export type HistoryTranslateFn = ReturnType<typeof useAppLanguage>['t'];
export type HistoryFormatDateTimeFn = ReturnType<typeof useAppLanguage>['formatDateTime'];

export type SelectionRect = {
    left: number;
    top: number;
    width: number;
    height: number;
};

export type PreviewImage = {
    src: string;
    filename: string;
    canSendToEdit: boolean;
    sizeBytes?: number;
};

export type HistoryPanelProps = {
    history: HistoryMetadata[];
    visionTextHistory?: VisionTextHistoryMetadata[];
    videoHistory?: VideoHistoryMetadata[];
    showWorkspaceBadges?: boolean;
    getWorkspaceLabel?: (entry: { workspaceId?: string; workspaceNameSnapshot?: string }) => string | undefined;
    activeHistoryTab?: HistoryPanelTab;
    onHistoryTabChange?: (tab: HistoryPanelTab) => void;
    exampleHistory?: ExampleHistoryMetadata[];
    onSelectImage: (item: HistoryMetadata) => void;
    onSelectVisionTextHistory?: (item: VisionTextHistoryMetadata) => void;
    onOpenVisionTextHistoryViewer?: (item: VisionTextHistoryMetadata, sourceImageIndex: number) => void;
    onDeleteVisionTextHistoryRequest?: (item: VisionTextHistoryMetadata) => void;
    onDeleteSelectedVisionTextHistory?: (ids: string[]) => boolean | void | Promise<boolean | void>;
    onMoveSelectedVisionTextHistory?: (workspaceId: string, ids: string[]) => boolean | void | Promise<boolean | void>;
    onClearVisionTextHistory?: () => void;
    onSelectVideoHistory?: (item: VideoHistoryMetadata) => void;
    onDeleteVideoHistoryRequest?: (item: VideoHistoryMetadata) => void;
    onDeleteSelectedVideoHistory?: (ids: string[]) => boolean | void | Promise<boolean | void>;
    onMoveSelectedVideoHistory?: (workspaceId: string, ids: string[]) => boolean | void | Promise<boolean | void>;
    onClearVideoHistory?: () => void;
    onCopyVideoPrompt?: (prompt: string) => void | Promise<void>;
    onCopyVideoTaskId?: (taskId: string) => void | Promise<void>;
    onRegenerateVideoHistory?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onRestoreVideoHistoryToWorkbench?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onSendVisionTextHistoryToGenerator?: (prompt: string) => void;
    onReplacePromptFromVisionTextHistory?: (prompt: string) => void;
    onAppendPromptFromVisionTextHistory?: (prompt: string) => void;
    onClearHistory: () => void;
    getImageSrc: (filename: string) => string | undefined;
    getVisionTextSourceImageSrc?: (ref: VisionTextSourceImageRef) => string | undefined;
    onDeleteItemRequest: (item: HistoryMetadata) => void;
    itemPendingDeleteConfirmation: HistoryMetadata | null;
    onConfirmDeletion: () => void;
    onCancelDeletion: () => void;
    deletePreferenceDialogValue: boolean;
    onDeletePreferenceDialogChange: (isChecked: boolean) => void;
    showRemoteDeleteOption?: boolean;
    deleteRemoteDialogValue?: boolean;
    onDeleteRemoteDialogChange?: (isChecked: boolean) => void;
    onSendToEdit: (filename: string) => void | Promise<void>;
    onDeleteExampleItem?: (item: ExampleHistoryMetadata) => void;
    selectionMode: boolean;
    selectedIds: Set<number>;
    onSelectItem: (id: number) => void;
    onSelectAll: (ids: number[]) => void;
    onReplaceSelectedItems: (ids: number[]) => void;
    onToggleSelectionMode: () => void;
    onDownloadSingle: (item: HistoryMetadata) => void | Promise<void>;
    onDownloadAllSelected: () => void | Promise<void>;
    workspaces?: CreativeWorkspace[];
    currentWorkspaceScope?: CreativeWorkspaceHistoryScope;
    onCreateWorkspaceForBatchMove?: (input: {
        name: string;
        description?: string;
        color?: string;
    }) => { ok: true; workspaceId?: string } | { ok: false; reason: string };
    onMoveSelectedHistoryItems?: (workspaceId: string, ids: number[]) => boolean | void | Promise<boolean | void>;
    onDeleteSelected: () => void | Promise<void>;
    onCancelSelection: () => void;
    onSyncUploadMetadata?: () => void | Promise<void>;
    onSyncUploadFull?: (options?: ImageSyncActionOptions) => void | Promise<void>;
    onSyncRestore?: (options?: ImageSyncActionOptions) => void | Promise<void>;
    /** Split restore actions — if provided, these replace the generic onSyncRestore in the menu */
    onSyncRestoreMetadata?: () => void | Promise<void>;
    onSyncRestoreImages?: (options?: ImageSyncActionOptions) => void | Promise<void>;
    onSyncHistoryItem?: (item: HistoryMetadata) => void | Promise<void>;
    onSyncSelectedHistoryItems?: (ids: number[]) => void | Promise<void>;
    onSyncVisionTextHistoryItem?: (item: VisionTextHistoryMetadata) => void | Promise<void>;
    onSyncSelectedVisionTextHistory?: (ids: string[]) => void | Promise<void>;
    onSyncVideoHistoryItem?: (item: VideoHistoryMetadata) => void | Promise<void>;
    onSyncVisionTextHistoryFull?: (options?: ImageSyncActionOptions) => void | Promise<void>;
    onRestoreVisionTextHistory?: (options?: ImageSyncActionOptions) => void | Promise<void>;
    syncAutoSyncEnabled?: boolean;
    onSyncAutoSyncChange?: (enabled: boolean) => void | Promise<void>;
    imageSyncStatuses?: Record<string, HistoryImageSyncStatus | undefined>;
    isSyncing?: boolean;
    /** Legacy simple status label; superseded by syncStatus if both provided */
    syncStatusLabel?: string;
    /** Rich sync/restore status detail */
    syncStatus?: SyncStatusDetails | null;
};

export const EMPTY_EXAMPLE_HISTORY: ExampleHistoryMetadata[] = [];

export function formatHistoryDuration(ms: number): string {
    if (ms < 1000) {
        return `${ms}ms`;
    }
    return `${(ms / 1000).toFixed(1)}s`;
}

export function formatCostShort(value: number): string {
    return value.toFixed(2);
}

export function formatCostPrecise(value: number): string {
    return value.toFixed(4);
}

export function isBrowserAddressableImagePath(pathOrUrl: string): boolean {
    try {
        const base = typeof window !== 'undefined' ? window.location.href : 'http://localhost';
        const url = new URL(pathOrUrl, base);
        return ['http:', 'https:', 'blob:', 'data:', 'asset:'].includes(url.protocol);
    } catch {
        return false;
    }
}

export function getDesktopDisplayImagePath(pathOrUrl: string): string {
    if (!isTauriDesktop() || isBrowserAddressableImagePath(pathOrUrl)) return pathOrUrl;
    return convertDesktopFileSrc(pathOrUrl);
}

export function getNormalizedRect(
    startX: number,
    startY: number,
    currentX: number,
    currentY: number
): SelectionRect {
    return {
        left: Math.min(startX, currentX),
        top: Math.min(startY, currentY),
        width: Math.abs(currentX - startX),
        height: Math.abs(currentY - startY)
    };
}

export function rectIntersects(
    a: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>,
    b: SelectionRect
): boolean {
    const bRight = b.left + b.width;
    const bBottom = b.top + b.height;

    return !(a.right < b.left || a.left > bRight || a.bottom < b.top || a.top > bBottom);
}

export function calculateHistoryTotals(history: readonly HistoryMetadata[]): {
    totalCost: number;
    totalImages: number;
    averageCost: number;
} {
    let cost = 0;
    let totalImages = 0;
    history.forEach((item) => {
        if (item.costDetails) {
            cost += item.costDetails.estimated_cost_usd;
        }
        totalImages += item.images?.length ?? 0;
    });
    const totalCost = Math.round(cost * 10000) / 10000;
    return {
        totalCost,
        totalImages,
        averageCost: totalImages > 0 ? totalCost / totalImages : 0
    };
}

export function resolveHistoryImageSrc(
    image: HistoryImage,
    getImageSrc: (filename: string) => string | undefined
): string | undefined {
    if (isExampleHistoryImage(image)) return image.thumbnailPath;
    if (image.path && !image.path.startsWith('/api/image/')) {
        if (isTauriDesktop() && !isBrowserAddressableImagePath(image.path)) {
            return getImageSrc(image.filename);
        }
        return getDesktopDisplayImagePath(image.path);
    }
    return getImageSrc(image.filename);
}

export function resolveHistoryPreviewImageSrc(
    image: HistoryImage,
    getImageSrc: (filename: string) => string | undefined
): string | undefined {
    if (isExampleHistoryImage(image)) return image.previewPath;
    return resolveHistoryImageSrc(image, getImageSrc);
}

export function collectHistoryPreviewImages(
    displayHistory: ReadonlyArray<HistoryMetadata | ExampleHistoryMetadata>,
    getImageSrc: (filename: string) => string | undefined
): PreviewImage[] {
    return displayHistory.flatMap((item) =>
        (item.images ?? []).flatMap((image) => {
            const src = resolveHistoryPreviewImageSrc(image, getImageSrc);
            return src
                ? [
                      {
                          src,
                          filename: image.filename,
                          canSendToEdit: !isExampleHistoryImage(image),
                          sizeBytes: image.size
                      }
                  ]
                : [];
        })
    );
}
