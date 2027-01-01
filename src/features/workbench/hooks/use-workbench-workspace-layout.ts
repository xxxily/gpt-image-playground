'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import { useClientStore, workspaceLayoutStore } from '@/features/workbench/state/client-stores';
import {
    LEFT_RESOURCE_PANE_ID,
    RIGHT_RESOURCE_PANE_ID,
    WORKSPACE_RIGHT_COLLAPSED_WIDTH_PX,
    WORKSPACE_RIGHT_MIN_WIDTH_PX,
    WORKSPACE_SPLIT_DEFAULT_VIEWPORT_PX,
    getWorkspaceRightPaneDefaultWidth,
    getWorkspaceRightPaneMaxWidth,
    loadWorkspacePanelPreferences,
    normalizeWorkspaceLayoutState,
    saveWorkspaceLayoutState,
    saveWorkspacePanelPreferences
} from '@/lib/workspace-panel-preferences';
import type { WorkspaceLayoutState, WorkspaceOpenSurface, WorkspacePanelTab } from '@/types/workspace-panel';
import * as React from 'react';

type UseWorkbenchWorkspaceLayoutParams = {
    addImageFilesToEdit: (files: File[]) => boolean;
    scrollToEditForm: () => void;
};

export function useWorkbenchWorkspaceLayout({
    addImageFilesToEdit,
    scrollToEditForm
}: UseWorkbenchWorkspaceLayoutParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const [assetLibraryOpen, setAssetLibraryOpen] = React.useState(false);
    const [creativeWorkspacesOpen, setCreativeWorkspacesOpen] = React.useState(false);

    const layoutSnapshot = useClientStore(workspaceLayoutStore);
    const {
        containerWidth: workspaceContainerWidth,
        layout: workspaceLayout,
        canSplit: workspaceCanSplit,
        leftTab: leftWorkspacePanelTab,
        rightTab: rightWorkspacePanelTab,
        assetLibraryInitialTab
    } = layoutSnapshot;

    const leftResourcePane = React.useMemo(
        () => workspaceLayout.panes.find((pane) => pane.id === LEFT_RESOURCE_PANE_ID),
        [workspaceLayout.panes]
    );
    const rightResourcePane = React.useMemo(
        () => workspaceLayout.panes.find((pane) => pane.id === RIGHT_RESOURCE_PANE_ID),
        [workspaceLayout.panes]
    );
    const leftWorkspacePanelActive = Boolean(leftResourcePane?.active);
    const leftWorkspacePanelCollapsed = Boolean(leftResourcePane?.collapsed);
    const leftWorkspacePanelWidth =
        leftResourcePane?.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth);
    const rightWorkspacePanelActive = Boolean(rightResourcePane?.active);
    const rightWorkspacePanelCollapsed = Boolean(rightResourcePane?.collapsed);
    const rightWorkspacePanelWidth =
        rightResourcePane?.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth);
    const workspaceFeatureMenuRightBoundary =
        rightWorkspacePanelActive && !rightWorkspacePanelCollapsed
            ? Math.max(0, workspaceContainerWidth - rightWorkspacePanelWidth - 12)
            : workspaceContainerWidth;

    const persistWorkspaceLayout = React.useCallback((layout: WorkspaceLayoutState) => {
        saveWorkspaceLayoutState({ ...layout, lastUpdatedAt: Date.now() });
    }, []);

    const updateResourcePane = React.useCallback(
        (
            side: 'left' | 'right',
            updater: (pane: NonNullable<typeof rightResourcePane>) => NonNullable<typeof rightResourcePane>,
            options: { persist?: boolean } = { persist: true }
        ) => {
            workspaceLayoutStore.setState((currentState) => {
                const normalized = normalizeWorkspaceLayoutState(currentState.layout, currentState.containerWidth);
                const paneId = side === 'left' ? LEFT_RESOURCE_PANE_ID : RIGHT_RESOURCE_PANE_ID;
                const currentPane = side === 'left' ? normalized.leftPane : normalized.rightPane;
                const otherPane = side === 'left' ? normalized.rightPane : normalized.leftPane;
                const nextPane = updater(currentPane);
                const activeAuxiliaryPaneId = nextPane.active
                    ? paneId
                    : normalized.layout.activeAuxiliaryPaneId === paneId
                      ? otherPane.active
                          ? otherPane.id
                          : undefined
                      : normalized.layout.activeAuxiliaryPaneId;
                const nextLayout: WorkspaceLayoutState = {
                    ...normalized.layout,
                    panes: normalized.layout.panes.map((pane) => (pane.id === paneId ? nextPane : pane)),
                    activeAuxiliaryPaneId,
                    lastUpdatedAt: Date.now()
                };
                if (options.persist !== false) persistWorkspaceLayout(nextLayout);
                return { ...currentState, layout: nextLayout };
            });
        },
        [persistWorkspaceLayout]
    );

    const openSplitPaneForTab = React.useCallback(
        (side: 'left' | 'right', tab: WorkspacePanelTab) => {
            workspaceLayoutStore.setState((prev) => ({
                ...prev,
                ...(side === 'left' ? { leftTab: tab } : { rightTab: tab })
            }));
            updateResourcePane(side, (pane) => ({
                ...pane,
                active: true,
                collapsed: false,
                sizePx: pane.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth),
                previousSizePx:
                    pane.previousSizePx ?? pane.sizePx ?? getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth)
            }));
            const oppositeSide = side === 'left' ? 'right' : 'left';
            const oppositeActive = side === 'left' ? rightWorkspacePanelActive : leftWorkspacePanelActive;
            const oppositeTab = side === 'left' ? rightWorkspacePanelTab : leftWorkspacePanelTab;
            if (oppositeActive && oppositeTab === tab) {
                updateResourcePane(oppositeSide, (pane) => ({
                    ...pane,
                    active: false,
                    collapsed: false,
                    previousSizePx: pane.collapsed
                        ? (pane.previousSizePx ?? pane.sizePx)
                        : (pane.sizePx ?? pane.previousSizePx)
                }));
            }
        },
        [
            leftWorkspacePanelActive,
            leftWorkspacePanelTab,
            rightWorkspacePanelActive,
            rightWorkspacePanelTab,
            updateResourcePane,
            workspaceContainerWidth
        ]
    );

    const handleOpenAssetLibrarySurface = React.useCallback(
        (tab: 'assets' | 'inspiration' = 'assets', surface: WorkspaceOpenSurface = 'default') => {
            workspaceLayoutStore.setState((prev) => ({ ...prev, assetLibraryInitialTab: tab }));
            saveWorkspacePanelPreferences({
                lastTab: tab,
                lastFeature: tab === 'inspiration' ? 'inspiration-hub' : 'asset-library'
            });

            if (surface === 'external') {
                setAssetLibraryOpen(true);
                return;
            }

            const preferences = loadWorkspacePanelPreferences();
            const preferredSide = tab === 'inspiration' ? preferences.inspirationDockSide : preferences.assetsDockSide;
            const side = surface === 'left' || surface === 'right' ? surface : preferredSide;
            const wantsDrawer = surface === 'drawer' || preferences.defaultDesktopSurface === 'drawer';
            const canUseSplit =
                surface === 'split' ||
                surface === 'left' ||
                surface === 'right' ||
                (surface === 'default' && !wantsDrawer && window.innerWidth >= WORKSPACE_SPLIT_DEFAULT_VIEWPORT_PX);

            if (!workspaceCanSplit || !canUseSplit) {
                setAssetLibraryOpen(true);
                if ((surface === 'split' || surface === 'left' || surface === 'right') && !workspaceCanSplit) {
                    addNotice(t('workspace.notice.splitUnavailable'), 'info');
                }
                return;
            }

            setAssetLibraryOpen(false);
            saveWorkspacePanelPreferences({
                [tab === 'inspiration' ? 'inspirationDockSide' : 'assetsDockSide']: side,
                [side === 'left' ? 'leftTab' : 'rightTab']: tab
            });
            openSplitPaneForTab(side, tab);
        },
        [addNotice, openSplitPaneForTab, t, workspaceCanSplit]
    );

    const handleOpenCreativeWorkspacesSurface = React.useCallback(
        (surface: WorkspaceOpenSurface = 'default') => {
            saveWorkspacePanelPreferences({
                lastTab: 'workspaces',
                lastFeature: 'creative-workspaces'
            });
            const preferences = loadWorkspacePanelPreferences();
            const side = surface === 'left' || surface === 'right' ? surface : preferences.workspacesDockSide;
            const wantsDrawer = surface === 'drawer' || preferences.defaultDesktopSurface === 'drawer';
            const canUseSplit =
                surface === 'split' ||
                surface === 'left' ||
                surface === 'right' ||
                (surface === 'default' && !wantsDrawer && window.innerWidth >= WORKSPACE_SPLIT_DEFAULT_VIEWPORT_PX);

            if (!workspaceCanSplit || !canUseSplit) {
                setCreativeWorkspacesOpen(true);
                if ((surface === 'split' || surface === 'left' || surface === 'right') && !workspaceCanSplit) {
                    addNotice(t('workspace.notice.splitUnavailable'), 'info');
                }
                return;
            }

            setCreativeWorkspacesOpen(false);
            saveWorkspacePanelPreferences({
                workspacesDockSide: side,
                [side === 'left' ? 'leftTab' : 'rightTab']: 'workspaces'
            });
            openSplitPaneForTab(side, 'workspaces');
        },
        [addNotice, openSplitPaneForTab, t, workspaceCanSplit]
    );

    const handleUseAssetLibraryFiles = React.useCallback(
        (files: File[]) => {
            if (addImageFilesToEdit(files)) {
                scrollToEditForm();
                return true;
            }
            return false;
        },
        [addImageFilesToEdit, scrollToEditForm]
    );

    const handleWorkspacePanelTabChange = React.useCallback((side: 'left' | 'right', tab: WorkspacePanelTab) => {
        workspaceLayoutStore.setState((prev) => ({
            ...prev,
            ...(side === 'left' ? { leftTab: tab } : { rightTab: tab }),
            ...(tab !== 'workspaces' ? { assetLibraryInitialTab: tab } : {})
        }));
        saveWorkspacePanelPreferences({
            lastTab: tab,
            lastFeature:
                tab === 'workspaces'
                    ? 'creative-workspaces'
                    : tab === 'inspiration'
                      ? 'inspiration-hub'
                      : 'asset-library',
            [side === 'left' ? 'leftTab' : 'rightTab']: tab
        });
    }, []);

    const handleWorkspacePanelClose = React.useCallback(
        (side: 'left' | 'right') => {
            updateResourcePane(side, (pane) => ({
                ...pane,
                active: false,
                collapsed: false,
                previousSizePx: pane.collapsed
                    ? (pane.previousSizePx ?? pane.sizePx)
                    : (pane.sizePx ?? pane.previousSizePx)
            }));
        },
        [updateResourcePane]
    );

    const handleWorkspacePanelCollapseChange = React.useCallback(
        (side: 'left' | 'right', collapsed: boolean) => {
            updateResourcePane(side, (pane) => {
                const fallbackSize = getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth);
                if (collapsed) {
                    return {
                        ...pane,
                        collapsed: true,
                        previousSizePx: pane.sizePx ?? pane.previousSizePx ?? fallbackSize,
                        sizePx: WORKSPACE_RIGHT_COLLAPSED_WIDTH_PX
                    };
                }
                const restoredSize = Math.min(
                    Math.max(pane.previousSizePx ?? fallbackSize, WORKSPACE_RIGHT_MIN_WIDTH_PX),
                    getWorkspaceRightPaneMaxWidth(workspaceContainerWidth)
                );
                return { ...pane, collapsed: false, sizePx: restoredSize, previousSizePx: restoredSize };
            });
        },
        [updateResourcePane, workspaceContainerWidth]
    );

    const handleWorkspacePanelWidthChange = React.useCallback(
        (side: 'left' | 'right', widthPx: number, options?: { persist?: boolean }) => {
            updateResourcePane(
                side,
                (pane) => ({
                    ...pane,
                    collapsed: false,
                    sizePx: widthPx,
                    sizeRatio: workspaceContainerWidth > 0 ? widthPx / workspaceContainerWidth : pane.sizeRatio,
                    previousSizePx: widthPx
                }),
                { persist: options?.persist !== false }
            );
        },
        [updateResourcePane, workspaceContainerWidth]
    );

    const handleWorkspacePanelResizeEnd = React.useCallback(
        (side: 'left' | 'right', widthPx: number) => {
            handleWorkspacePanelWidthChange(side, widthPx);
        },
        [handleWorkspacePanelWidthChange]
    );

    const handleWorkspacePanelReset = React.useCallback(
        (side: 'left' | 'right') => {
            handleWorkspacePanelWidthChange(side, getWorkspaceRightPaneDefaultWidth(workspaceContainerWidth));
        },
        [handleWorkspacePanelWidthChange, workspaceContainerWidth]
    );

    return {
        assetLibraryOpen,
        setAssetLibraryOpen,
        assetLibraryInitialTab,
        creativeWorkspacesOpen,
        setCreativeWorkspacesOpen,
        leftWorkspacePanelTab,
        leftWorkspacePanelActive,
        leftWorkspacePanelCollapsed,
        leftWorkspacePanelWidth,
        rightWorkspacePanelTab,
        rightWorkspacePanelActive,
        rightWorkspacePanelCollapsed,
        rightWorkspacePanelWidth,
        workspaceFeatureMenuRightBoundary,
        handleOpenAssetLibrarySurface,
        handleOpenCreativeWorkspacesSurface,
        handleUseAssetLibraryFiles,
        handleWorkspacePanelTabChange,
        handleWorkspacePanelClose,
        handleWorkspacePanelCollapseChange,
        handleWorkspacePanelWidthChange,
        handleWorkspacePanelResizeEnd,
        handleWorkspacePanelReset
    };
}
