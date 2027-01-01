const ANALYTICS_BLOCKED_PREFIXES = ['/admin', '/account'] as const;

export type ValidatedUmamiConfig = {
    scriptUrl: string;
    scriptOrigin: string;
    websiteId: string;
};

export function normalizeHttpsAnalyticsUrl(rawUrl: string | undefined): { url: string; origin: string } | null {
    const trimmed = rawUrl?.trim();
    if (!trimmed) return null;

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return null;
        if (parsed.username || parsed.password) return null;
        return { url: parsed.toString(), origin: parsed.origin };
    } catch {
        return null;
    }
}

export function resolveUmamiConfig(
    rawScriptUrl: string | undefined = process.env.UMAMI_SCRIPT_URL,
    rawWebsiteId: string | undefined = process.env.UMAMI_WEBSITE_ID
): ValidatedUmamiConfig | null {
    const websiteId = rawWebsiteId?.trim();
    if (!websiteId) return null;

    const normalized = normalizeHttpsAnalyticsUrl(rawScriptUrl);
    if (!normalized) return null;

    return {
        scriptUrl: normalized.url,
        scriptOrigin: normalized.origin,
        websiteId
    };
}

export function isUmamiBlockedPathname(pathname: string | null | undefined): boolean {
    if (!pathname) return false;
    const normalized = pathname.trim().toLowerCase();
    return ANALYTICS_BLOCKED_PREFIXES.some(
        (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
    );
}
