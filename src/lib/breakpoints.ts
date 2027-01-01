import { useCallback, useSyncExternalStore } from 'react';

export const BREAKPOINTS = {
    sm: 640,
    md: 768,
    lg: 1024,
    xl: 1280,
    '2xl': 1536
} as const;

export type Breakpoint = keyof typeof BREAKPOINTS;

export function isBelowBreakpoint(bp: Breakpoint): boolean {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(`(max-width: ${BREAKPOINTS[bp] - 1}px)`).matches;
}

export function isAboveOrAtBreakpoint(bp: Breakpoint): boolean {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(`(min-width: ${BREAKPOINTS[bp]}px)`).matches;
}

export const isMobileViewport = () => isBelowBreakpoint('lg');

export function useMediaQueryAtLeast(bp: Breakpoint): boolean {
    const subscribe = useCallback(
        (onStoreChange: () => void) => {
            if (typeof window === 'undefined') return () => undefined;
            const mql = window.matchMedia(`(min-width: ${BREAKPOINTS[bp]}px)`);
            mql.addEventListener('change', onStoreChange);
            return () => mql.removeEventListener('change', onStoreChange);
        },
        [bp]
    );
    return useSyncExternalStore(
        subscribe,
        () => isAboveOrAtBreakpoint(bp),
        () => false
    );
}

export function useIsMobileViewport(): boolean {
    return !useMediaQueryAtLeast('lg');
}
