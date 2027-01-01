import * as React from 'react';

type WakeLockSentinelLike = EventTarget & {
    released: boolean;
    release: () => Promise<void>;
};

type WakeLockNavigator = Navigator & {
    wakeLock?: {
        request: (type: 'screen') => Promise<WakeLockSentinelLike>;
    };
};

export type ScreenWakeLockState = {
    supported: boolean;
    active: boolean;
    error: string | null;
};

const emptySubscribe = () => () => undefined;

function getWakeLockSupportedSnapshot(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export function useScreenWakeLock(enabled: boolean): ScreenWakeLockState {
    const sentinelRef = React.useRef<WakeLockSentinelLike | null>(null);
    const supported = React.useSyncExternalStore(
        emptySubscribe,
        getWakeLockSupportedSnapshot,
        () => true
    );
    const [state, setState] = React.useState<{ active: boolean; error: string | null }>({
        active: false,
        error: null
    });

    React.useEffect(() => {
        if (!supported) {
            return;
        }

        let cancelled = false;
        const wakeLock = (navigator as WakeLockNavigator).wakeLock;

        const releaseCurrent = async () => {
            const sentinel = sentinelRef.current;
            sentinelRef.current = null;
            if (sentinel && !sentinel.released) {
                await sentinel.release().catch((error) => {
                    if (process.env.NODE_ENV !== 'production') {
                        console.warn('[useScreenWakeLock] release failed', error);
                    }
                });
            }
            if (!cancelled) {
                setState((current) => (current.active ? { ...current, active: false } : current));
            }
        };

        const requestWakeLock = async () => {
            if (!enabled || !wakeLock || document.visibilityState !== 'visible') {
                await releaseCurrent();
                return;
            }
            if (sentinelRef.current && !sentinelRef.current.released) {
                return;
            }

            try {
                const sentinel = await wakeLock.request('screen');
                if (cancelled) {
                    await sentinel.release().catch((error) => {
                        if (process.env.NODE_ENV !== 'production') {
                            console.warn('[useScreenWakeLock] release-on-cancel failed', error);
                        }
                    });
                    return;
                }
                sentinelRef.current = sentinel;
                setState({ active: true, error: null });
                sentinel.addEventListener('release', () => {
                    if (sentinelRef.current === sentinel) {
                        sentinelRef.current = null;
                    }
                    if (!cancelled) {
                        setState((current) => ({ ...current, active: false }));
                    }
                });
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Screen wake lock request failed.';
                if (!cancelled) {
                    setState({ active: false, error: message });
                }
            }
        };

        const handleVisibilityChange = () => {
            void requestWakeLock();
        };

        void requestWakeLock();
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            cancelled = true;
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            void releaseCurrent();
        };
    }, [enabled, supported]);

    return React.useMemo(
        () => ({
            supported,
            active: supported ? state.active : false,
            error: supported ? state.error : null
        }),
        [state.active, state.error, supported]
    );
}
