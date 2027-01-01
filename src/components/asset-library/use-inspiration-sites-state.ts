'use client';

import { copyTextToClipboard, openExternalUrl } from '@/lib/desktop-runtime';
import {
    INSPIRATION_IFRAME_LOAD_TIMEOUT_MS,
    INSPIRATION_IFRAME_NOTICE_AUTO_DISMISS_MS
} from '@/lib/inspiration-iframe';
import {
    DEFAULT_INSPIRATION_CATEGORIES,
    DEFAULT_INSPIRATION_SITES,
    INSPIRATION_SITES_CHANGED_EVENT,
    createInspirationCategory,
    createInspirationSite,
    importInspirationSitesState,
    loadInspirationSitesState,
    restoreDefaultInspirationSites,
    saveInspirationSitesState,
    validateInspirationUrl
} from '@/lib/inspiration-sites';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import type {
    InspirationSite,
    InspirationSiteCategory,
    InspirationSiteOpenMode,
    InspirationSitesState
} from '@/types/inspiration-sites';
import * as React from 'react';
import {
    downloadJson,
    filterVisibleInspirationSites,
    parseCommaSeparatedTags,
    readJsonFile,
    sortInspirationManagerSites
} from './helpers';
import type { EditableInspirationOpenMode, TranslateFn } from './types';

type NoticeTone = 'info' | 'success' | 'warning' | 'error';

type UseInspirationSitesStateOptions = {
    addNotice: (message: string, tone?: NoticeTone) => void;
    t: TranslateFn;
};

const SERVER_INSPIRATION_SNAPSHOT: InspirationSitesState = {
    categories: DEFAULT_INSPIRATION_CATEGORIES,
    sites: DEFAULT_INSPIRATION_SITES
};

let cachedInspirationRaw: string | null | undefined;
let cachedInspirationValue: InspirationSitesState | null = null;

function readInspirationStorageRaw(): string | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage.getItem(STORAGE_KEYS.inspirationSites);
    } catch {
        return null;
    }
}

function getInspirationSitesSnapshot(): InspirationSitesState {
    if (typeof window === 'undefined') return SERVER_INSPIRATION_SNAPSHOT;
    const raw = readInspirationStorageRaw();
    if (cachedInspirationValue && raw === cachedInspirationRaw) {
        return cachedInspirationValue;
    }
    cachedInspirationRaw = raw;
    cachedInspirationValue = loadInspirationSitesState();
    return cachedInspirationValue;
}

function getInspirationSitesServerSnapshot(): InspirationSitesState {
    return SERVER_INSPIRATION_SNAPSHOT;
}

function subscribeInspirationSites(onStoreChange: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handleChange = () => {
        cachedInspirationRaw = undefined;
        onStoreChange();
    };
    const handleStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === STORAGE_KEYS.inspirationSites) {
            handleChange();
        }
    };
    window.addEventListener(INSPIRATION_SITES_CHANGED_EVENT, handleChange);
    window.addEventListener('storage', handleStorage);
    return () => {
        window.removeEventListener(INSPIRATION_SITES_CHANGED_EVENT, handleChange);
        window.removeEventListener('storage', handleStorage);
    };
}

export function useInspirationSitesState({ addNotice, t }: UseInspirationSitesStateOptions) {
    const inspirationState = React.useSyncExternalStore(
        subscribeInspirationSites,
        getInspirationSitesSnapshot,
        getInspirationSitesServerSnapshot
    );
    const [inspirationSearch, setInspirationSearch] = React.useState('');
    const [activeInspirationCategoryId, setActiveInspirationCategoryId] = React.useState('all');
    const [siteTitleDraft, setSiteTitleDraft] = React.useState('');
    const [siteUrlDraft, setSiteUrlDraft] = React.useState('');
    const [siteTagsDraft, setSiteTagsDraft] = React.useState('');
    const [siteCategoryDraft, setSiteCategoryDraft] = React.useState('design');
    const [siteOpenModeDraft, setSiteOpenModeDraft] =
        React.useState<EditableInspirationOpenMode>('external-browser');
    const [siteCategoryNameDraft, setSiteCategoryNameDraft] = React.useState('');
    const [editingSiteId, setEditingSiteId] = React.useState<string | null>(null);
    const [siteManagerOpen, setSiteManagerOpen] = React.useState(false);

    const [iframeSite, setIframeSite] = React.useState<InspirationSite | null>(null);
    const [iframeBusy, setIframeBusy] = React.useState(false);
    const [iframeTimedOut, setIframeTimedOut] = React.useState(false);
    const [iframeNoticeDismissed, setIframeNoticeDismissed] = React.useState(false);
    const [iframeReloadKey, setIframeReloadKey] = React.useState(0);

    const saveInspirationState = React.useCallback((next: InspirationSitesState) => {
        cachedInspirationRaw = undefined;
        saveInspirationSitesState(next);
    }, []);

    const inspirationCategories = React.useMemo(
        () => inspirationState.categories.filter((category) => category.enabled),
        [inspirationState.categories]
    );

    const inspirationCategoryById = React.useMemo(() => {
        const map = new Map<string, InspirationSiteCategory>();
        inspirationState.categories.forEach((category) => map.set(category.id, category));
        return map;
    }, [inspirationState.categories]);

    const visibleSites = React.useMemo(
        () => filterVisibleInspirationSites(inspirationState.sites, activeInspirationCategoryId, inspirationSearch),
        [activeInspirationCategoryId, inspirationSearch, inspirationState.sites]
    );

    const managerSites = React.useMemo(
        () => sortInspirationManagerSites(inspirationState.sites),
        [inspirationState.sites]
    );

    const resetSiteDrafts = React.useCallback(() => {
        setEditingSiteId(null);
        setSiteTitleDraft('');
        setSiteUrlDraft('');
        setSiteTagsDraft('');
        setSiteOpenModeDraft('external-browser');
    }, []);

    const getOpenModeLabel = React.useCallback(
        (mode: InspirationSiteOpenMode) =>
            mode === 'drawer' ? t('inspiration.openMode.iframe') : t('inspiration.openMode.external'),
        [t]
    );

    const handleSaveSite = React.useCallback(() => {
        const safeUrl = validateInspirationUrl(siteUrlDraft);
        if (!siteTitleDraft.trim() || !safeUrl) {
            addNotice(t('inspiration.notice.invalidSite'), 'warning');
            return;
        }

        if (editingSiteId) {
            saveInspirationState({
                ...inspirationState,
                sites: inspirationState.sites.map((site) =>
                    site.id === editingSiteId
                        ? {
                              ...site,
                              title: siteTitleDraft.trim(),
                              url: safeUrl,
                              categoryId: siteCategoryDraft,
                              defaultOpenMode: siteOpenModeDraft,
                              openModeUpdatedAt: Date.now(),
                              tags: parseCommaSeparatedTags(siteTagsDraft),
                              updatedAt: Date.now()
                          }
                        : site
                )
            });
            resetSiteDrafts();
            setSiteManagerOpen(false);
            addNotice(t('inspiration.notice.siteSaved'), 'success');
            return;
        }

        const site = createInspirationSite({
            title: siteTitleDraft,
            url: safeUrl,
            categoryId: siteCategoryDraft,
            defaultOpenMode: siteOpenModeDraft,
            tags: siteTagsDraft.split(',')
        });
        if (!site) {
            addNotice(t('inspiration.notice.invalidSite'), 'warning');
            return;
        }
        saveInspirationState({ ...inspirationState, sites: [...inspirationState.sites, site] });
        resetSiteDrafts();
        setSiteManagerOpen(false);
        addNotice(t('inspiration.notice.siteAdded'), 'success');
    }, [
        addNotice,
        editingSiteId,
        inspirationState,
        resetSiteDrafts,
        saveInspirationState,
        siteCategoryDraft,
        siteOpenModeDraft,
        siteTagsDraft,
        siteTitleDraft,
        siteUrlDraft,
        t
    ]);

    const handleEditSite = React.useCallback((site: InspirationSite) => {
        setEditingSiteId(site.id);
        setSiteTitleDraft(site.title);
        setSiteUrlDraft(site.url);
        setSiteTagsDraft(site.tags.join(', '));
        setSiteCategoryDraft(site.categoryId);
        setSiteOpenModeDraft(site.defaultOpenMode === 'drawer' ? 'drawer' : 'external-browser');
        setSiteManagerOpen(true);
    }, []);

    const handleOpenSiteManager = React.useCallback(() => {
        resetSiteDrafts();
        setSiteManagerOpen(true);
    }, [resetSiteDrafts]);

    const handleSiteManagerOpenChange = React.useCallback(
        (nextOpen: boolean) => {
            setSiteManagerOpen(nextOpen);
            if (!nextOpen) resetSiteDrafts();
        },
        [resetSiteDrafts]
    );

    const handleImportInspirationFile = React.useCallback(
        async (file: File | null | undefined) => {
            if (!file) return;
            try {
                const next = importInspirationSitesState(await readJsonFile(file), inspirationState);
                if (!next) {
                    addNotice(t('inspiration.notice.invalidImport'), 'warning');
                    return;
                }
                saveInspirationState(next);
                resetSiteDrafts();
                addNotice(t('inspiration.notice.imported'), 'success');
            } catch (error) {
                console.warn('Failed to import inspiration sites:', error);
                addNotice(t('inspiration.notice.invalidImport'), 'warning');
            }
        },
        [addNotice, inspirationState, resetSiteDrafts, saveInspirationState, t]
    );

    const handleRestoreDefaultInspiration = React.useCallback(() => {
        saveInspirationState(restoreDefaultInspirationSites(inspirationState));
        resetSiteDrafts();
        addNotice(t('inspiration.notice.defaultsRestored'), 'success');
    }, [addNotice, inspirationState, resetSiteDrafts, saveInspirationState, t]);

    const handleExportInspirationSites = React.useCallback(() => {
        downloadJson('gpt-image-playground-inspiration-sites.json', inspirationState);
    }, [inspirationState]);

    const handleAddInspirationCategory = React.useCallback(() => {
        const category = createInspirationCategory(siteCategoryNameDraft, 1000 + inspirationState.categories.length);
        if (!category) return;
        saveInspirationState({ ...inspirationState, categories: [...inspirationState.categories, category] });
        setSiteCategoryNameDraft('');
        setSiteCategoryDraft(category.id);
    }, [inspirationState, saveInspirationState, siteCategoryNameDraft]);

    const updateSite = React.useCallback(
        (siteId: string, updates: Partial<InspirationSite>) => {
            saveInspirationState({
                ...inspirationState,
                sites: inspirationState.sites.map((site) =>
                    site.id === siteId ? { ...site, ...updates, updatedAt: Date.now() } : site
                )
            });
        },
        [inspirationState, saveInspirationState]
    );

    const handleDeleteCustomSite = React.useCallback(
        (siteId: string) => {
            saveInspirationState({
                ...inspirationState,
                sites: inspirationState.sites.filter((item) => item.id !== siteId)
            });
        },
        [inspirationState, saveInspirationState]
    );

    const handleOpenSite = React.useCallback(
        async (site: InspirationSite, mode: 'drawer' | 'external' = 'drawer') => {
            updateSite(site.id, { lastOpenedAt: Date.now() });
            if (mode === 'external' || site.defaultOpenMode !== 'drawer') {
                await openExternalUrl(site.url);
                return;
            }
            setIframeSite(site);
            setIframeBusy(true);
            setIframeTimedOut(false);
            setIframeNoticeDismissed(false);
            setIframeReloadKey((current) => current + 1);
        },
        [updateSite]
    );

    const handleReloadIframe = React.useCallback(() => {
        setIframeBusy(true);
        setIframeTimedOut(false);
        setIframeNoticeDismissed(false);
        setIframeReloadKey((current) => current + 1);
    }, []);

    const handleDismissIframeNotice = React.useCallback(() => {
        setIframeBusy(false);
        setIframeTimedOut(false);
        setIframeNoticeDismissed(true);
    }, []);

    const handleIframeLoad = React.useCallback(() => {
        setIframeBusy(false);
        setIframeTimedOut(false);
        setIframeNoticeDismissed(false);
    }, []);

    const handleIframeError = React.useCallback(() => {
        setIframeBusy(false);
        setIframeTimedOut(true);
        setIframeNoticeDismissed(false);
    }, []);

    const handleOpenIframeExternal = React.useCallback(async () => {
        if (!iframeSite) return;
        await openExternalUrl(iframeSite.url);
    }, [iframeSite]);

    const handleCopyIframeUrl = React.useCallback(async () => {
        if (!iframeSite) return;
        await copyTextToClipboard(iframeSite.url);
    }, [iframeSite]);

    React.useEffect(() => {
        if (!iframeSite || !iframeBusy) return;
        const timer = window.setTimeout(() => {
            setIframeTimedOut(true);
            setIframeBusy(false);
            setIframeNoticeDismissed(false);
        }, INSPIRATION_IFRAME_LOAD_TIMEOUT_MS);
        return () => window.clearTimeout(timer);
    }, [iframeBusy, iframeReloadKey, iframeSite]);

    React.useEffect(() => {
        if ((!iframeBusy && !iframeTimedOut) || iframeNoticeDismissed) return;
        const timer = window.setTimeout(() => {
            setIframeNoticeDismissed(true);
        }, INSPIRATION_IFRAME_NOTICE_AUTO_DISMISS_MS);
        return () => window.clearTimeout(timer);
    }, [iframeBusy, iframeNoticeDismissed, iframeTimedOut]);

    return {
        inspirationCategories,
        inspirationCategoryById,
        inspirationSearch,
        setInspirationSearch,
        activeInspirationCategoryId,
        setActiveInspirationCategoryId,
        visibleSites,
        managerSites,
        siteManagerOpen,
        editingSiteId,
        siteTitleDraft,
        setSiteTitleDraft,
        siteUrlDraft,
        setSiteUrlDraft,
        siteTagsDraft,
        setSiteTagsDraft,
        siteCategoryDraft,
        setSiteCategoryDraft,
        siteOpenModeDraft,
        setSiteOpenModeDraft,
        siteCategoryNameDraft,
        setSiteCategoryNameDraft,
        resetSiteDrafts,
        getOpenModeLabel,
        handleSaveSite,
        handleEditSite,
        handleOpenSiteManager,
        handleSiteManagerOpenChange,
        handleImportInspirationFile,
        handleRestoreDefaultInspiration,
        handleExportInspirationSites,
        handleAddInspirationCategory,
        updateSite,
        handleDeleteCustomSite,
        handleOpenSite,
        iframeSite,
        setIframeSite,
        iframeBusy,
        iframeTimedOut,
        iframeNoticeDismissed,
        iframeReloadKey,
        handleReloadIframe,
        handleDismissIframeNotice,
        handleIframeLoad,
        handleIframeError,
        handleOpenIframeExternal,
        handleCopyIframeUrl
    };
}
