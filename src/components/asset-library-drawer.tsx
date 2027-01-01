'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import {
    Drawer,
    DrawerBody,
    DrawerContent,
    DrawerDescription,
    DrawerHeader,
    DrawerTitle
} from '@/components/ui/drawer';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ZoomViewer } from '@/components/zoom-viewer';
import { cn } from '@/lib/utils';
import { Boxes, Compass } from 'lucide-react';
import * as React from 'react';
import { AssetBatchBar } from './asset-library/asset-batch-bar';
import { AssetCollectionView } from './asset-library/asset-collection-view';
import { AssetDeleteDialogs } from './asset-library/asset-delete-dialogs';
import { AssetDetailsPanel } from './asset-library/asset-details-panel';
import { AssetLibraryToolbar } from './asset-library/asset-library-toolbar';
import { InspirationIframeDrawer } from './asset-library/inspiration-iframe-drawer';
import { InspirationSiteManagerDrawer } from './asset-library/inspiration-site-manager-drawer';
import { InspirationSitesTab } from './asset-library/inspiration-sites-tab';
import type { AssetLibraryDrawerProps, AssetLibraryDrawerTab } from './asset-library/types';
import { useAssetLibraryState } from './asset-library/use-asset-library-state';
import { useInspirationSitesState } from './asset-library/use-inspiration-sites-state';

export type { AssetLibraryDrawerProps, AssetLibraryDrawerTab };

type DrawerTabSyncState = {
    tab: AssetLibraryDrawerTab;
    open: boolean;
    initialTab: AssetLibraryDrawerTab;
};

export function AssetLibraryDrawer({
    open,
    onOpenChange,
    initialTab = 'assets',
    currentSourceFiles,
    onUseAssetFiles
}: AssetLibraryDrawerProps) {
    const { t, language } = useAppLanguage();
    const { addNotice } = useNotice();
    const [tabState, setTabState] = React.useState<DrawerTabSyncState>({
        tab: initialTab,
        open,
        initialTab
    });

    if (tabState.open !== open || tabState.initialTab !== initialTab) {
        setTabState({
            tab: open ? initialTab : tabState.tab,
            open,
            initialTab
        });
    }

    const activeTab = tabState.tab;
    const handleTabChange = React.useCallback((value: string) => {
        const nextTab: AssetLibraryDrawerTab = value === 'inspiration' ? 'inspiration' : 'assets';
        setTabState((prev) => ({ ...prev, tab: nextTab }));
    }, []);

    const assets = useAssetLibraryState({
        open,
        onUseAssetFiles,
        addNotice,
        t
    });

    const inspiration = useInspirationSitesState({
        addNotice,
        t
    });

    const previewAsset =
        assets.previewAssetIndex !== null ? (assets.previewableAssets[assets.previewAssetIndex] ?? null) : null;

    return (
        <>
            <Drawer open={open} onOpenChange={onOpenChange} side='right' preferredWidth='min(980px,82vw)'>
                <DrawerContent>
                    <DrawerHeader>
                        <DrawerTitle>{t('assets.drawer.title')}</DrawerTitle>
                        <DrawerDescription>{t('assets.drawer.description')}</DrawerDescription>
                    </DrawerHeader>
                    <DrawerBody className='p-0'>
                        <Tabs value={activeTab} onValueChange={handleTabChange} className='h-full gap-0'>
                            <div className='border-border/60 bg-background/95 sticky top-0 z-10 border-b px-4 py-3 backdrop-blur sm:px-5'>
                                <TabsList className='w-full rounded-xl sm:w-auto'>
                                    <TabsTrigger
                                        value='assets'
                                        className='flex-1 gap-1.5 rounded-lg text-xs font-semibold sm:flex-none'>
                                        <Boxes className='h-3.5 w-3.5' />
                                        {t('assets.tab.assets')}
                                    </TabsTrigger>
                                    <TabsTrigger
                                        value='inspiration'
                                        className='flex-1 gap-1.5 rounded-lg text-xs font-semibold sm:flex-none'>
                                        <Compass className='h-3.5 w-3.5' />
                                        {t('assets.tab.inspiration')}
                                    </TabsTrigger>
                                </TabsList>
                            </div>

                            <TabsContent value='assets' className='m-0 h-full overflow-hidden'>
                                <div className='grid h-[calc(100dvh-7.5rem)] grid-cols-1 gap-0 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_22rem] lg:overflow-hidden'>
                                    <section
                                        className={cn(
                                            'border-border/50 scrollbar-none h-full min-w-0 overflow-y-auto border-b p-4 sm:p-5 lg:border-r lg:border-b-0',
                                            assets.selectedAsset && 'hidden lg:block'
                                        )}>
                                        <AssetLibraryToolbar
                                            storageEstimate={assets.storageEstimate}
                                            isDraggingAssets={assets.isDraggingAssets}
                                            onDraggingChange={assets.setIsDraggingAssets}
                                            currentSourceFiles={currentSourceFiles}
                                            onImportFiles={assets.handleImportFiles}
                                            onExportAssetIndex={assets.handleExportAssetIndex}
                                            onImportAssetIndexFile={assets.handleImportAssetIndexFile}
                                            search={assets.search}
                                            onSearchChange={assets.setSearch}
                                            categoryFilter={assets.categoryFilter}
                                            onCategoryFilterChange={assets.setCategoryFilter}
                                            categories={assets.categories}
                                            kindFilter={assets.kindFilter}
                                            onKindFilterChange={assets.setKindFilter}
                                            viewMode={assets.viewMode}
                                            onViewModeChange={assets.setViewMode}
                                            filteredAssetsCount={assets.filteredAssets.length}
                                            allFilteredAssetsSelected={assets.allFilteredAssetsSelected}
                                            onToggleSelectAll={assets.handleToggleSelectAll}
                                            t={t}
                                        />
                                        <AssetCollectionView
                                            items={assets.filteredAssets}
                                            viewMode={assets.viewMode}
                                            selectedAssetId={assets.selectedAssetId}
                                            selectedAssetIds={assets.selectedAssetIds}
                                            selectedFilteredAssetCount={assets.selectedFilteredAssetCount}
                                            allFilteredAssetsSelected={assets.allFilteredAssetsSelected}
                                            categoryById={assets.categoryById}
                                            language={language}
                                            onToggleSelectAsset={assets.handleToggleSelectAsset}
                                            onToggleSelectAll={assets.handleToggleSelectAll}
                                            onOpenAssetOrPreview={assets.handleOpenAssetOrPreview}
                                            onSelectAsset={assets.setSelectedAssetId}
                                            onToggleFavorite={assets.handleToggleFavoriteForItem}
                                            onUseAsset={assets.handleUseAsset}
                                            onDownloadAsset={assets.handleDownloadAsset}
                                            onRequestDelete={assets.setDeleteAssetId}
                                            t={t}
                                        />
                                        <AssetBatchBar
                                            selectedCount={assets.selectedFilteredAssetCount}
                                            categories={assets.categories}
                                            batchTagInput={assets.batchTagInput}
                                            onBatchTagInputChange={assets.setBatchTagInput}
                                            onBatchMoveCategory={assets.handleBatchMoveCategory}
                                            onBatchAddTags={assets.handleBatchAddTags}
                                            onRequestBatchDelete={() => assets.setIsBatchDeleteConfirmOpen(true)}
                                            t={t}
                                        />
                                    </section>
                                    <AssetDetailsPanel
                                        selectedAsset={assets.selectedAsset}
                                        categories={assets.categories}
                                        customCategoryDraft={assets.customCategoryDraft}
                                        onCustomCategoryDraftChange={assets.setCustomCategoryDraft}
                                        onCreateCategory={assets.handleCreateCategory}
                                        onClearSelection={() => assets.setSelectedAssetId(null)}
                                        onToggleFavorite={assets.handleToggleFavorite}
                                        onCategoryChange={assets.handleCategoryChange}
                                        onSaveMetadata={assets.handleSaveMetadata}
                                        onUseAsset={assets.handleUseAsset}
                                        onDownloadAsset={assets.handleDownloadAsset}
                                        onRequestDelete={assets.setDeleteAssetId}
                                        language={language}
                                        t={t}
                                    />
                                </div>
                            </TabsContent>

                            <TabsContent value='inspiration' className='m-0 h-full overflow-hidden'>
                                <InspirationSitesTab
                                    categories={inspiration.inspirationCategories}
                                    categoryById={inspiration.inspirationCategoryById}
                                    activeCategoryId={inspiration.activeInspirationCategoryId}
                                    onActiveCategoryChange={inspiration.setActiveInspirationCategoryId}
                                    search={inspiration.inspirationSearch}
                                    onSearchChange={inspiration.setInspirationSearch}
                                    visibleSites={inspiration.visibleSites}
                                    onOpenSiteManager={inspiration.handleOpenSiteManager}
                                    onOpenSite={inspiration.handleOpenSite}
                                    onTogglePinSite={(site) => inspiration.updateSite(site.id, { pinned: !site.pinned })}
                                    t={t}
                                />
                            </TabsContent>
                        </Tabs>
                    </DrawerBody>
                </DrawerContent>
            </Drawer>

            <InspirationSiteManagerDrawer
                open={inspiration.siteManagerOpen}
                onOpenChange={inspiration.handleSiteManagerOpenChange}
                editingSiteId={inspiration.editingSiteId}
                siteTitleDraft={inspiration.siteTitleDraft}
                onSiteTitleDraftChange={inspiration.setSiteTitleDraft}
                siteUrlDraft={inspiration.siteUrlDraft}
                onSiteUrlDraftChange={inspiration.setSiteUrlDraft}
                siteCategoryDraft={inspiration.siteCategoryDraft}
                onSiteCategoryDraftChange={inspiration.setSiteCategoryDraft}
                siteCategoryNameDraft={inspiration.siteCategoryNameDraft}
                onSiteCategoryNameDraftChange={inspiration.setSiteCategoryNameDraft}
                siteTagsDraft={inspiration.siteTagsDraft}
                onSiteTagsDraftChange={inspiration.setSiteTagsDraft}
                siteOpenModeDraft={inspiration.siteOpenModeDraft}
                onSiteOpenModeDraftChange={inspiration.setSiteOpenModeDraft}
                categories={inspiration.inspirationCategories}
                categoryById={inspiration.inspirationCategoryById}
                managerSites={inspiration.managerSites}
                getOpenModeLabel={inspiration.getOpenModeLabel}
                onAddCategory={inspiration.handleAddInspirationCategory}
                onSaveSite={inspiration.handleSaveSite}
                onResetDrafts={inspiration.resetSiteDrafts}
                onExportJson={inspiration.handleExportInspirationSites}
                onImportJsonFile={inspiration.handleImportInspirationFile}
                onRestoreDefaults={inspiration.handleRestoreDefaultInspiration}
                onEditSite={inspiration.handleEditSite}
                onToggleSiteEnabled={(siteId, enabled) => inspiration.updateSite(siteId, { enabled })}
                onDeleteCustomSite={inspiration.handleDeleteCustomSite}
                t={t}
            />

            <InspirationIframeDrawer
                iframeSite={inspiration.iframeSite}
                iframeBusy={inspiration.iframeBusy}
                iframeTimedOut={inspiration.iframeTimedOut}
                iframeNoticeDismissed={inspiration.iframeNoticeDismissed}
                iframeReloadKey={inspiration.iframeReloadKey}
                onClose={() => inspiration.setIframeSite(null)}
                onOpenExternal={inspiration.handleOpenIframeExternal}
                onReload={inspiration.handleReloadIframe}
                onCopyUrl={inspiration.handleCopyIframeUrl}
                onDismissNotice={inspiration.handleDismissIframeNotice}
                onIframeLoad={inspiration.handleIframeLoad}
                onIframeError={inspiration.handleIframeError}
                t={t}
            />

            <AssetDeleteDialogs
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
                src={previewAsset ? (assets.previewUrls[previewAsset.id] ?? null) : null}
                open={assets.previewAssetIndex !== null}
                onClose={() => assets.setPreviewAssetIndex(null)}
                onSendToEdit={
                    previewAsset
                        ? () => {
                              assets.setPreviewAssetIndex(null);
                              void assets.handleUseAsset(previewAsset);
                          }
                        : undefined
                }
                images={assets.zoomImages}
                currentIndex={assets.previewAssetIndex ?? 0}
                onNavigate={assets.setPreviewAssetIndex}
            />
        </>
    );
}
