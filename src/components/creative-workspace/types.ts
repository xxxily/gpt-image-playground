import type { WorkspacePanelTab } from '@/types/workspace-panel';

export type CreativeResourceWorkspacePanelProps = {
    activeTab: WorkspacePanelTab;
    currentSourceFiles: readonly File[];
    onActiveTabChange: (tab: WorkspacePanelTab) => void;
    onUseAssetFiles: (files: File[]) => void | boolean;
    onOpenDrawer: (tab: WorkspacePanelTab) => void;
};

export type StorageEstimateState = {
    usage?: number;
    quota?: number;
    ratio?: number;
};

export type CreativeWorkspaceViewMode = 'grid' | 'list';

export type AssetImportSource = 'file-picker' | 'drop' | 'current-source' | 'history';

export type AssetMetadataDraft = {
    displayName: string;
    tags: string;
    note: string;
};

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string;
