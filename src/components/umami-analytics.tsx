'use client';

import { isTauriDesktop } from '@/lib/desktop-runtime';
import { isUmamiBlockedPathname } from '@/lib/umami-config';
import { usePathname } from 'next/navigation';
import Script from 'next/script';

type UmamiAnalyticsProps = {
    scriptUrl: string;
    websiteId: string;
};

export function UmamiAnalytics({ scriptUrl, websiteId }: UmamiAnalyticsProps) {
    const pathname = usePathname();

    if (isTauriDesktop() || isUmamiBlockedPathname(pathname)) {
        return null;
    }

    return (
        <Script
            id='umami-analytics'
            src={scriptUrl}
            strategy='afterInteractive'
            data-website-id={websiteId}
        />
    );
}
