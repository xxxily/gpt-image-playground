'use client';

import { PromoCarousel, type PromoViewportDevice } from '@/components/promo-carousel';
import { loadConfig, CONFIG_CHANGED_EVENT } from '@/lib/config';
import { BREAKPOINTS, isAboveOrAtBreakpoint } from '@/lib/breakpoints';
import { desktopPromoServiceConfigFromAppConfig } from '@/lib/desktop-config';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import { getPromoSlotCreativeGuidance, type PromoPlacement, type PromoSlotKey } from '@/lib/promo';
import { cn } from '@/lib/utils';
import * as React from 'react';

function getPromoSlotWrapperClassName(slotKey: string, className?: string): string {
    const baseClassName = slotKey === 'generation_form_header' ? 'w-full min-w-0' : 'w-full h-auto';
    return cn(baseClassName, className);
}

function getPromoSlotImageSizes(slotKey: string): string {
    const guidance = getPromoSlotCreativeGuidance(slotKey);
    if (!guidance) return '100vw';

    if (slotKey === 'generation_form_header') {
        return '(min-width: 1280px) 248px, (min-width: 768px) 240px, (min-width: 640px) 224px, calc(100vw - 48px)';
    }

    return '(min-width: 768px) 50vw, 100vw';
}

type PromoSlotProps = {
    slotKey: PromoSlotKey | string;
    surface?: string;
    promoProfileId?: string | null;
    className?: string;
};

type PromoPlacementsResponse = {
    placements?: PromoPlacement[];
};

const PROMO_PLACEMENT_CACHE_TTL_MS = 5 * 60 * 1000;

type PromoPlacementCacheEntry = {
    placement: PromoPlacement | null;
    expiresAt: number;
};

const promoPlacementCache = new Map<string, PromoPlacementCacheEntry>();

function getPromoPlacementCache(key: string): PromoPlacementCacheEntry | null {
    const cached = promoPlacementCache.get(key);
    if (!cached) return null;
    if (cached.expiresAt <= Date.now()) {
        promoPlacementCache.delete(key);
        return null;
    }
    return cached;
}

function setPromoPlacementCache(key: string, placement: PromoPlacement | null): void {
    promoPlacementCache.set(key, {
        placement,
        expiresAt: Date.now() + PROMO_PLACEMENT_CACHE_TTL_MS
    });
}

function subscribePromoViewportDevice(onStoreChange: () => void): () => void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
    const media = window.matchMedia(`(min-width: ${BREAKPOINTS.md}px)`);
    if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', onStoreChange);
        return () => media.removeEventListener('change', onStoreChange);
    }
    media.addListener(onStoreChange);
    return () => media.removeListener(onStoreChange);
}

function getPromoViewportDeviceSnapshot(): PromoViewportDevice {
    return isAboveOrAtBreakpoint('md') ? 'desktop' : 'mobile';
}

function usePromoViewportDevice(): PromoViewportDevice {
    return React.useSyncExternalStore(
        subscribePromoViewportDevice,
        getPromoViewportDeviceSnapshot,
        () => 'mobile' as PromoViewportDevice
    );
}

function useIntersectionObserver(node: HTMLElement | null, rootMargin = '200px'): boolean {
    const [observedVisible, setObservedVisible] = React.useState(false);
    const supportsIntersectionObserver = typeof IntersectionObserver !== 'undefined';

    React.useEffect(() => {
        if (!node || !supportsIntersectionObserver) return undefined;

        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) {
                        setObservedVisible(true);
                        return;
                    }
                }
            },
            {
                rootMargin,
                threshold: 0.01
            }
        );

        observer.observe(node);
        return () => observer.disconnect();
    }, [node, rootMargin, supportsIntersectionObserver]);

    return Boolean(node && !supportsIntersectionObserver) || observedVisible;
}

function resolvePromoPlacementsEndpoint(): string | null {
    if (typeof window === 'undefined') return '/api/promo/placements';
    if (!isTauriDesktop()) return '/api/promo/placements';
    return desktopPromoServiceConfigFromAppConfig(loadConfig()).placementsUrl;
}

function subscribeConfigChanges(onStoreChange: () => void): () => void {
    if (typeof window === 'undefined') return () => undefined;
    window.addEventListener(CONFIG_CHANGED_EVENT, onStoreChange);
    return () => window.removeEventListener(CONFIG_CHANGED_EVENT, onStoreChange);
}

function usePromoPlacementsEndpoint(): string | null {
    return React.useSyncExternalStore(
        subscribeConfigChanges,
        resolvePromoPlacementsEndpoint,
        () => '/api/promo/placements'
    );
}

function buildPromoRequestUrl(endpoint: string, params: URLSearchParams): string {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(endpoint)) {
        const url = new URL(endpoint);
        for (const [key, value] of params) {
            url.searchParams.set(key, value);
        }
        return url.toString();
    }

    const separator = endpoint.includes('?') ? '&' : '?';
    return `${endpoint}${separator}${params.toString()}`;
}

async function fetchPromoPlacement(
    endpoint: string | null,
    slotKey: string,
    surface: string,
    device: PromoViewportDevice,
    promoProfileId: string | null | undefined,
    signal: AbortSignal
): Promise<PromoPlacement | null> {
    if (!endpoint) return null;

    const params = new URLSearchParams();
    params.set('slots', slotKey);
    params.set('surface', surface);
    params.set('device', device);
    if (promoProfileId?.trim()) {
        params.set('promoProfileId', promoProfileId.trim());
    }

    const cacheKey = `${endpoint}|${slotKey}|${surface}|${device}|${promoProfileId?.trim() || ''}`;
    const cached = getPromoPlacementCache(cacheKey);
    const requestUrl = buildPromoRequestUrl(endpoint, params);

    try {
        const response = await fetch(requestUrl, {
            signal,
            headers: {
                accept: 'application/json'
            },
            cache: 'no-store'
        });

        if (!response.ok) throw new Error('Promo content request failed.');

        const payload = (await response.json().catch(() => null)) as PromoPlacementsResponse | null;
        const placements = payload?.placements || [];
        const placement = placements.find((entry) => entry.slotKey === slotKey) || null;
        setPromoPlacementCache(cacheKey, placement);
        return placement;
    } catch (error) {
        if (cached) return cached.placement;
        throw error;
    }
}

export function PromoSlot({ slotKey, surface = 'home', promoProfileId, className }: PromoSlotProps) {
    const device = usePromoViewportDevice();
    const placementsEndpoint = usePromoPlacementsEndpoint();
    const [slotState, setSlotState] = React.useState<{
        queryKey: string;
        placement: PromoPlacement | null;
        loadState: 'ready' | 'error';
    } | null>(null);
    const [slotElement, setSlotElement] = React.useState<HTMLDivElement | null>(null);
    const isVisible = useIntersectionObserver(slotElement);
    const shouldLoadImmediately = slotKey === 'generation_form_header';
    const loadedQueryKeyRef = React.useRef('');
    const queryKey = `${slotKey}|${surface}|${device}|${promoProfileId?.trim() || ''}|${placementsEndpoint || 'disabled'}`;
    const wrapperClassName = React.useMemo(() => getPromoSlotWrapperClassName(slotKey, className), [className, slotKey]);
    const sizes = React.useMemo(() => getPromoSlotImageSizes(slotKey), [slotKey]);

    React.useEffect(() => {
        if (!shouldLoadImmediately && !isVisible) return undefined;
        if (loadedQueryKeyRef.current === queryKey) return undefined;

        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 2000);
        let cancelled = false;

        const run = async () => {
            try {
                const nextPlacement = await fetchPromoPlacement(
                    placementsEndpoint,
                    slotKey,
                    surface,
                    device,
                    promoProfileId,
                    controller.signal
                );
                if (cancelled) return;

                loadedQueryKeyRef.current = queryKey;
                setSlotState({ queryKey, placement: nextPlacement, loadState: 'ready' });
            } catch {
                if (cancelled) return;

                loadedQueryKeyRef.current = queryKey;
                setSlotState((current) => ({
                    queryKey,
                    placement: current?.queryKey === queryKey ? current.placement : null,
                    loadState: 'error'
                }));
            } finally {
                window.clearTimeout(timeout);
            }
        };

        void run();

        return () => {
            cancelled = true;
            controller.abort();
            window.clearTimeout(timeout);
        };
    }, [device, isVisible, placementsEndpoint, promoProfileId, queryKey, shouldLoadImmediately, slotKey, surface]);

    const placement = slotState?.queryKey === queryKey ? slotState.placement : null;
    const loadState: 'idle' | 'loading' | 'ready' | 'error' =
        slotState?.queryKey === queryKey ? slotState.loadState : shouldLoadImmediately || isVisible ? 'loading' : 'idle';

    if (!placement) {
        const emptyClassName = slotKey === 'generation_form_header' ? wrapperClassName : 'h-px w-full';
        return <div ref={setSlotElement} className={emptyClassName} data-slot-load-state={loadState} aria-hidden='true' />;
    }

    return (
        <div ref={setSlotElement} className={wrapperClassName}>
            <PromoCarousel placement={placement} device={device} sizes={sizes} className='h-full w-full' />
        </div>
    );
}
