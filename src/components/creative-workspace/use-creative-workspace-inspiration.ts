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
    loadInspirationSitesState,
    saveInspirationSitesState
} from '@/lib/inspiration-sites';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import type { InspirationSite, InspirationSiteCategory, InspirationSitesState } from '@/types/inspiration-sites';
import * as React from 'react';
import { filterVisibleInspirationSites } from './helpers';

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

export function useCreativeWorkspaceInspiration() {
    const inspirationState = React.useSyncExternalStore(
        subscribeInspirationSites,
        getInspirationSitesSnapshot,
        getInspirationSitesServerSnapshot
    );
    const [inspirationSearch, setInspirationSearch] = React.useState('');
    const [activeInspirationCategoryId, setActiveInspirationCategoryId] = React.useState('all');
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
        () =>
            filterVisibleInspirationSites(
                inspirationState.sites,
                activeInspirationCategoryId,
                inspirationSearch
            ),
        [activeInspirationCategoryId, inspirationSearch, inspirationState.sites]
    );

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

    const handleOpenSite = React.useCallback(
        async (site: InspirationSite) => {
            updateSite(site.id, { lastOpenedAt: Date.now() });
            if (site.defaultOpenMode !== 'drawer') {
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

    const handleCloseIframe = React.useCallback(() => {
        setIframeSite(null);
    }, []);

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

    const handleOpenExternalUrl = React.useCallback(async (url: string) => {
        await openExternalUrl(url);
    }, []);

    const handleCopySiteUrl = React.useCallback(async (url: string) => {
        await copyTextToClipboard(url);
    }, []);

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
        inspirationSearch,
        setInspirationSearch,
        activeInspirationCategoryId,
        setActiveInspirationCategoryId,
        inspirationCategories,
        inspirationCategoryById,
        visibleSites,
        iframeSite,
        iframeBusy,
        iframeTimedOut,
        iframeNoticeDismissed,
        iframeReloadKey,
        updateSite,
        handleOpenSite,
        handleCloseIframe,
        handleReloadIframe,
        handleDismissIframeNotice,
        handleIframeLoad,
        handleIframeError,
        handleOpenExternalUrl,
        handleCopySiteUrl
    };
}
