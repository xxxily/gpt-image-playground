'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import * as React from 'react';

type TurnstileApi = {
    render: (container: HTMLElement, options: Record<string, unknown>) => string;
    remove: (widgetId: string) => void;
    reset: (widgetId: string) => void;
};

declare global {
    interface Window {
        turnstile?: TurnstileApi;
    }
}

let scriptPromise: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
    if (typeof window === 'undefined') return Promise.resolve();
    if (window.turnstile) return Promise.resolve();
    if (scriptPromise) return scriptPromise;
    scriptPromise = new Promise((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>('script[data-account-turnstile]');
        if (existing) {
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error('turnstile load failed')), { once: true });
            return;
        }
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.accountTurnstile = 'true';
        script.addEventListener('load', () => resolve(), { once: true });
        script.addEventListener('error', () => reject(new Error('turnstile load failed')), { once: true });
        document.head.appendChild(script);
    });
    return scriptPromise;
}

export function TurnstileWidget({ siteKey, onTokenChange }: { siteKey: string; onTokenChange: (token: string) => void }) {
    const { language } = useAppLanguage();
    const containerRef = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
        let cancelled = false;
        let widgetId: string | null = null;
        void loadTurnstile().then(() => {
            if (cancelled || !containerRef.current || !window.turnstile) return;
            widgetId = window.turnstile.render(containerRef.current, {
                sitekey: siteKey,
                language,
                theme: 'auto',
                callback: (token: string) => onTokenChange(token),
                'expired-callback': () => onTokenChange(''),
                'error-callback': () => onTokenChange('')
            });
        });
        return () => {
            cancelled = true;
            if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
        };
    }, [language, onTokenChange, siteKey]);

    return <div ref={containerRef} className='min-h-16 w-full overflow-hidden' />;
}
