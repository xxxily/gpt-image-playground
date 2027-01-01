'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ZoomViewer } from '@/components/zoom-viewer';
import type { WorkspacePanelTab } from '@/types/workspace-panel';
import { Boxes, Compass } from 'lucide-react';
import { AssetsTab } from './creative-workspace/assets-tab';
import { DeleteDialogs } from './creative-workspace/delete-dialogs';
import { InspirationTab } from './creative-workspace/inspiration-tab';
import type { CreativeResourceWorkspacePanelProps } from './creative-workspace/types';
import { useCreativeWorkspaceAssets } from './creative-workspace/use-creative-workspace-assets';
import { useCreativeWorkspaceInspiration } from './creative-workspace/use-creative-workspace-inspiration';

export type { CreativeResourceWorkspacePanelProps };

export function CreativeResourceWorkspacePanel({
    activeTab,
    currentSourceFiles,
    onActiveTabChange,
    onUseAssetFiles,
    onOpenDrawer
}: CreativeResourceWorkspacePanelProps) {
    const { t, language } = useAppLanguage();
    const { addNotice } = useNotice();

    const assets = useCreativeWorkspaceAssets({
        onUseAssetFiles,
        addNotice,
        t
    });

    const inspiration = useCreativeWorkspaceInspiration();

    const activePreviewAsset =
        assets.resolvedPreviewAssetIndex !== null
            ? assets.previewableAssets[assets.resolvedPreviewAssetIndex]
            : undefined;

    return (
        <>
            <Tabs
                value={activeTab}
                onValueChange={(value) => onActiveTabChange(value as WorkspacePanelTab)}
                className='h-full gap-0'>
                <div className='border-border bg-background/95 sticky top-0 z-10 border-b px-3 py-2 backdrop-blur'>
                    <TabsList className='grid w-full grid-cols-2 rounded-xl'>
                        <TabsTrigger value='assets' className='gap-1.5 rounded-lg text-xs font-semibold'>
                            <Boxes className='h-3.5 w-3.5' />
                            {t('assets.tab.assets')}
                        </TabsTrigger>
                        <TabsTrigger value='inspiration' className='gap-1.5 rounded-lg text-xs font-semibold'>
                            <Compass className='h-3.5 w-3.5' />
                            {t('assets.tab.inspiration')}
                        </TabsTrigger>
                    </TabsList>
                </div>

                <TabsContent value='assets' className='m-0 min-h-0 overflow-y-auto overscroll-contain'>
                    <AssetsTab
                        language={language}
                        currentSourceFiles={currentSourceFiles}
                        categories={assets.categories}
                        categoryById={assets.categoryById}
                        filteredAssets={assets.filteredAssets}
                        selectedAssetId={assets.selectedAssetId}
                        selectedAsset={assets.selectedAsset}
                        onSelectAssetId={assets.setSelectedAssetId}
                        search={assets.search}
                        onSearchChange={assets.setSearch}
                        categoryFilter={assets.categoryFilter}
                        onCategoryFilterChange={assets.setCategoryFilter}
                        kindFilter={assets.kindFilter}
                        onKindFilterChange={assets.setKindFilter}
                        storageEstimate={assets.storageEstimate}
                        storageTone={assets.storageTone}
                        isDraggingAssets={assets.isDraggingAssets}
                        onDraggingAssetsChange={assets.setIsDraggingAssets}
                        viewMode={assets.viewMode}
                        onViewModeChange={assets.setViewMode}
                        selectedAssetIds={assets.selectedAssetIds}
                        selectedFilteredAssetCount={assets.selectedFilteredAssetCount}
                        allFilteredAssetsSelected={assets.allFilteredAssetsSelected}
                        batchTagInput={assets.batchTagInput}
                        onBatchTagInputChange={assets.setBatchTagInput}
                        onImportFiles={assets.handleImportFiles}
                        onExportAssetIndex={assets.handleExportAssetIndex}
                        onImportAssetIndexFile={assets.handleImportAssetIndexFile}
                        onOpenAssetsDrawer={() => onOpenDrawer('assets')}
                        onToggleSelectAsset={assets.handleToggleSelectAsset}
                        onToggleSelectAll={assets.handleToggleSelectAll}
                        onInspectOrPreviewAsset={assets.handleInspectOrPreviewAsset}
                        onToggleFavoriteSelected={assets.handleToggleFavorite}
                        onToggleFavoriteForItem={assets.handleToggleFavoriteForItem}
                        onCategoryChangeSelected={assets.handleCategoryChange}
                        onCreateCategory={assets.handleCreateCategory}
                        onSaveMetadata={assets.handleSaveMetadata}
                        onUseAsset={assets.handleUseAsset}
                        onDownloadAsset={assets.handleDownloadAsset}
                        onRequestDeleteAsset={assets.setDeleteAssetId}
                        onBatchMoveCategory={assets.handleBatchMoveCategory}
                        onBatchAddTags={assets.handleBatchAddTags}
                        onOpenBatchDeleteConfirm={() => assets.setIsBatchDeleteConfirmOpen(true)}
                        t={t}
                    />
                </TabsContent>

                <TabsContent value='inspiration' className='m-0 min-h-0 overflow-y-auto overscroll-contain'>
                    <InspirationTab
                        inspirationSearch={inspiration.inspirationSearch}
                        onInspirationSearchChange={inspiration.setInspirationSearch}
                        activeInspirationCategoryId={inspiration.activeInspirationCategoryId}
                        onActiveInspirationCategoryChange={inspiration.setActiveInspirationCategoryId}
                        inspirationCategories={inspiration.inspirationCategories}
                        inspirationCategoryById={inspiration.inspirationCategoryById}
                        visibleSites={inspiration.visibleSites}
                        iframeSite={inspiration.iframeSite}
                        iframeBusy={inspiration.iframeBusy}
                        iframeTimedOut={inspiration.iframeTimedOut}
                        iframeNoticeDismissed={inspiration.iframeNoticeDismissed}
                        iframeReloadKey={inspiration.iframeReloadKey}
                        onOpenInspirationDrawer={() => onOpenDrawer('inspiration')}
                        onOpenSite={inspiration.handleOpenSite}
                        onTogglePinSite={(site) => inspiration.updateSite(site.id, { pinned: !site.pinned })}
                        onOpenExternalUrl={inspiration.handleOpenExternalUrl}
                        onCopySiteUrl={inspiration.handleCopySiteUrl}
                        onCloseIframe={inspiration.handleCloseIframe}
                        onReloadIframe={inspiration.handleReloadIframe}
                        onDismissIframeNotice={inspiration.handleDismissIframeNotice}
                        onIframeLoad={inspiration.handleIframeLoad}
                        onIframeError={inspiration.handleIframeError}
                        t={t}
                    />
                </TabsContent>
            </Tabs>

            <DeleteDialogs
                deleteAssetId={assets.deleteAssetId}
                onCloseDeleteAsset={() => assets.setDeleteAssetId(null)}
                onConfirmDeleteAsset={assets.handleDeleteSelected}
                isBatchDeleteConfirmOpen={assets.isBatchDeleteConfirmOpen}
                selectedFilteredAssetCount={assets.selectedFilteredAssetCount}
                onCloseBatchDelete={() => assets.setIsBatchDeleteConfirmOpen(false)}
                onConfirmBatchDelete={assets.handleBatchDelete}
                t={t}
            />

            <ZoomViewer
                src={activePreviewAsset ? (assets.previewUrls[activePreviewAsset.id] ?? null) : null}
                open={assets.resolvedPreviewAssetIndex !== null}
                onClose={() => assets.setPreviewAssetIndex(null)}
                onSendToEdit={
                    activePreviewAsset
                        ? () => {
                              assets.setPreviewAssetIndex(null);
                              void assets.handleUseAsset(activePreviewAsset);
                          }
                        : undefined
                }
                images={assets.zoomImages}
                currentIndex={assets.resolvedPreviewAssetIndex ?? 0}
                onNavigate={(index) => assets.setPreviewAssetIndex(index)}
            />
        </>
    );
}
