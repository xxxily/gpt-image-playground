import type { AppConfig } from '@/lib/config';
import { getProviderLabel, type ImageProviderId } from '@/lib/model-registry';
import {
    findImageEndpoint,
    getDefaultImageEndpointId
} from '@/lib/provider-model-catalog';

export const SENSENOVA_DEFAULT_BASE_URL = 'https://token.sensenova.cn/v1';
export const SEEDREAM_DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';

export type ProviderCredentialOverrides = {
    apiKey?: string;
    apiBaseUrl?: string;
};

export type ProviderCredentialConfig = {
    apiKey: string;
    apiBaseUrl: string;
    providerLabel: string;
    providerInstanceId: string;
    providerInstanceName: string;
};

export function normalizeOpenAICompatibleBaseUrl(value: string | undefined): string {
    const trimmed = value?.trim() ?? '';
    if (!trimmed) return '';

    const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

    try {
        const url = new URL(withProtocol);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return trimmed;

        url.username = '';
        url.password = '';
        url.search = '';
        url.hash = '';

        const normalizedPathname = url.pathname.replace(/\/+$/g, '');
        url.pathname = normalizedPathname || '/v1';

        return url.toString();
    } catch {
        return trimmed;
    }
}

export function getProviderCredentialConfig(
    config: Pick<AppConfig, 'providerEndpoints'>,
    provider: ImageProviderId,
    providerEndpointId?: string,
    overrides: ProviderCredentialOverrides = {}
): ProviderCredentialConfig {
    const endpoint = findImageEndpoint(config.providerEndpoints, provider, providerEndpointId);
    const apiKey = overrides.apiKey?.trim() || endpoint?.apiKey?.trim() || '';
    const rawBaseUrl = overrides.apiBaseUrl?.trim() || endpoint?.apiBaseUrl?.trim() || '';
    const apiBaseUrl = provider === 'openai' ? normalizeOpenAICompatibleBaseUrl(rawBaseUrl) : rawBaseUrl;
    const providerLabel = getProviderLabel(provider);

    return {
        apiKey,
        apiBaseUrl,
        providerLabel,
        providerInstanceId: endpoint?.id || getDefaultImageEndpointId(provider),
        providerInstanceName: endpoint?.name || providerLabel
    };
}

export function getProviderDefaultBaseUrl(provider: ImageProviderId): string {
    if (provider === 'sensenova') return SENSENOVA_DEFAULT_BASE_URL;
    if (provider === 'seedream') return SEEDREAM_DEFAULT_BASE_URL;
    if (provider === 'google') return 'https://generativelanguage.googleapis.com/v1beta';
    return 'https://api.openai.com/v1';
}
