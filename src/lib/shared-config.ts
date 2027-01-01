import type { AppConfig, AppConfigPartialUpdate } from '@/lib/config';
import { getClientDirectLinkRestriction } from '@/lib/connection-policy';
import { getImageModel, IMAGE_MODEL_IDS, type ImageProviderId } from '@/lib/model-registry';
import {
    getProviderCredentialConfig,
    getProviderDefaultBaseUrl,
    normalizeOpenAICompatibleBaseUrl
} from '@/lib/provider-config';
import {
    createCustomModelCatalogEntry,
    extractCustomImageModelsFromCatalog,
    findImageEndpoint,
    getDefaultEndpointNameForImageProvider,
    getEndpointHostname,
    getImageEndpoints,
    getImageProviderForEndpoint,
    imageProviderToEndpointKind,
    imageProviderToEndpointProtocol,
    normalizeUnifiedProviderModelConfig,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';
import type { ParsedUrlParams } from '@/lib/url-params';

type BuildSharedConfigUpdatesOptions = {
    clientDirectLinkPriority?: boolean;
    modelFallback: string;
};

type ResolveClientDirectLinkConnectionModeOptions = {
    clientDirectLinkPriority?: boolean;
    model: string;
    providerInstanceId?: string;
};

function hasNonEmptyValue(value: string | undefined): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function normalizeSharedBaseUrl(provider: ImageProviderId, baseUrl: string): string {
    return provider === 'openai' ? normalizeOpenAICompatibleBaseUrl(baseUrl) : baseUrl.trim();
}

function normalizeSlug(value: string): string {
    const slug = value
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    return slug || 'default';
}

function createSharedEndpointId(
    provider: ImageProviderId,
    baseUrl: string,
    preferredId: string | undefined,
    existingIds: readonly string[]
): string {
    const trimmedPreferred = preferredId?.trim() || '';
    if (trimmedPreferred) return trimmedPreferred;

    const host = getEndpointHostname(baseUrl) || baseUrl || provider;
    const base = `${provider}:${normalizeSlug(host)}`;
    const used = new Set(existingIds);
    if (!used.has(base)) return base;

    let index = 2;
    while (used.has(`${base}-${index}`)) index += 1;
    return `${base}-${index}`;
}

function findEndpointByBaseUrl(
    endpoints: readonly ProviderEndpoint[],
    provider: ImageProviderId,
    baseUrl: string
): ProviderEndpoint | null {
    const normalizedBaseUrl = normalizeSharedBaseUrl(provider, baseUrl);
    if (!normalizedBaseUrl) return null;

    const matching =
        endpoints.find(
            (endpoint) =>
                getImageProviderForEndpoint(endpoint) === provider &&
                normalizeSharedBaseUrl(provider, endpoint.apiBaseUrl) === normalizedBaseUrl
        ) || null;
    if (matching) return matching;

    const defaultBaseUrl = normalizeSharedBaseUrl(provider, getProviderDefaultBaseUrl(provider));
    if (normalizedBaseUrl === defaultBaseUrl) {
        return endpoints.find((endpoint) => getImageProviderForEndpoint(endpoint) === provider && endpoint.isDefault) || null;
    }

    return null;
}

function createTargetEndpoint(
    provider: ImageProviderId,
    baseUrl: string,
    preferredId: string | undefined,
    endpoints: readonly ProviderEndpoint[]
): ProviderEndpoint {
    const trimmedPreferred = preferredId?.trim() || '';
    if (trimmedPreferred) {
        const existing = endpoints.find(
            (endpoint) => getImageProviderForEndpoint(endpoint) === provider && endpoint.id === trimmedPreferred
        );
        if (existing) return existing;
    }

    const id = createSharedEndpointId(
        provider,
        baseUrl,
        trimmedPreferred || undefined,
        endpoints.map((endpoint) => endpoint.id)
    );

    return {
        id,
        source: 'external-local',
        provider: imageProviderToEndpointKind(provider),
        name: getDefaultEndpointNameForImageProvider(provider, baseUrl),
        apiKey: '',
        apiBaseUrl: '',
        protocol: imageProviderToEndpointProtocol(provider),
        enabled: true,
        modelDiscovery: {
            enabled: provider === 'openai' || provider === 'seedream' || provider === 'sensenova'
        }
    };
}

export function shouldPromptForConfigPersistence(parsed: ParsedUrlParams): parsed is ParsedUrlParams & {
    apiKey: string;
    baseUrl: string;
    model: string;
} {
    return (
        parsed.apiKeyTempOnly !== true &&
        hasNonEmptyValue(parsed.apiKey) &&
        hasNonEmptyValue(parsed.baseUrl) &&
        hasNonEmptyValue(parsed.model)
    );
}

export function hasMatchingStoredSharedConfig(parsed: ParsedUrlParams, storedConfig: AppConfig): boolean {
    if (!shouldPromptForConfigPersistence(parsed)) return false;

    const customModels = extractCustomImageModelsFromCatalog(storedConfig.providerEndpoints, storedConfig.modelCatalog);
    const provider = getImageModel(parsed.model, customModels).provider;
    const storedProviderConfig = getProviderCredentialConfig(storedConfig, provider, parsed.providerInstanceId);
    const storedApiKey = storedProviderConfig.apiKey.trim();
    const storedBaseUrl = normalizeSharedBaseUrl(provider, storedProviderConfig.apiBaseUrl);
    const sharedBaseUrl = normalizeSharedBaseUrl(provider, parsed.baseUrl);

    const matchingEndpoint = getImageEndpoints(storedConfig.providerEndpoints, provider).find((endpoint) => {
        const credentials = getProviderCredentialConfig(storedConfig, provider, endpoint.id);
        return (
            credentials.apiKey.trim() === parsed.apiKey.trim() &&
            normalizeSharedBaseUrl(provider, credentials.apiBaseUrl) === sharedBaseUrl
        );
    });
    if (matchingEndpoint) return true;

    return storedApiKey === parsed.apiKey.trim() && storedBaseUrl === sharedBaseUrl;
}

export function buildPromptOnlyUrlParams(parsed: ParsedUrlParams): ParsedUrlParams {
    const result: ParsedUrlParams = {};
    if (parsed.prompt !== undefined) result.prompt = parsed.prompt;
    if (parsed.promoProfileId !== undefined) result.promoProfileId = parsed.promoProfileId;
    if (parsed.videoTaskMode !== undefined) result.videoTaskMode = parsed.videoTaskMode;
    if (parsed.videoCatalogEntryId !== undefined) result.videoCatalogEntryId = parsed.videoCatalogEntryId;
    if (parsed.videoRawModelId !== undefined) result.videoRawModelId = parsed.videoRawModelId;
    return result;
}

function upsertSharedEndpoint(
    endpoints: readonly ProviderEndpoint[],
    targetEndpoint: ProviderEndpoint,
    updates: { apiKey?: string; apiBaseUrl?: string; model?: string }
): ProviderEndpoint[] {
    const existingModelIds = targetEndpoint.modelIds ?? [];
    const nextModelIds =
        updates.model && !existingModelIds.includes(updates.model)
            ? [...existingModelIds, updates.model]
            : targetEndpoint.modelIds;

    const nextEndpoint: ProviderEndpoint = {
        ...targetEndpoint,
        apiKey: updates.apiKey !== undefined ? updates.apiKey : targetEndpoint.apiKey,
        apiBaseUrl: updates.apiBaseUrl !== undefined ? updates.apiBaseUrl : targetEndpoint.apiBaseUrl,
        ...(nextModelIds && nextModelIds.length > 0 ? { modelIds: nextModelIds } : {})
    };

    const imageProvider = getImageProviderForEndpoint(targetEndpoint);
    if (imageProvider && (!targetEndpoint.name.trim() || updates.apiBaseUrl !== undefined)) {
        const hostname = getEndpointHostname(nextEndpoint.apiBaseUrl);
        if (hostname && (!targetEndpoint.name.trim() || targetEndpoint.name === imageProvider)) {
            nextEndpoint.name = hostname;
        }
    }

    let updated = false;
    const result = endpoints.map((endpoint) => {
        if (endpoint.id !== targetEndpoint.id) return endpoint;
        updated = true;
        return nextEndpoint;
    });

    return updated ? result : [...result, nextEndpoint];
}

export function buildSharedConfigUpdates(
    parsed: ParsedUrlParams,
    currentConfig: AppConfig,
    options: BuildSharedConfigUpdatesOptions
): AppConfigPartialUpdate {
    const configUpdates: AppConfigPartialUpdate = {};
    const customModels = extractCustomImageModelsFromCatalog(currentConfig.providerEndpoints, currentConfig.modelCatalog);
    const modelForProvider = parsed.model ?? options.modelFallback;
    const provider = getImageModel(modelForProvider, customModels).provider;
    const hasBaseUrl = parsed.baseUrl !== undefined;
    const matchingEndpoint = hasBaseUrl
        ? findEndpointByBaseUrl(currentConfig.providerEndpoints, provider, parsed.baseUrl || '')
        : null;
    const targetEndpoint =
        matchingEndpoint ||
        (hasBaseUrl
            ? createTargetEndpoint(provider, parsed.baseUrl || '', parsed.providerInstanceId, currentConfig.providerEndpoints)
            : findImageEndpoint(currentConfig.providerEndpoints, provider, parsed.providerInstanceId) ||
              createTargetEndpoint(provider, '', parsed.providerInstanceId, currentConfig.providerEndpoints));

    let nextEndpoints = currentConfig.providerEndpoints;
    let nextModelCatalog: ModelCatalogEntry[] = currentConfig.modelCatalog;

    if (parsed.apiKey !== undefined || parsed.baseUrl !== undefined || parsed.model !== undefined) {
        nextEndpoints = upsertSharedEndpoint(currentConfig.providerEndpoints, targetEndpoint, {
            apiKey: parsed.apiKey,
            apiBaseUrl: parsed.baseUrl,
            model: parsed.model
        });

        const updatedTarget = nextEndpoints.find((ep) => ep.id === targetEndpoint.id) || targetEndpoint;
        if (parsed.model && !IMAGE_MODEL_IDS.includes(parsed.model)) {
            const customEntry = createCustomModelCatalogEntry(updatedTarget, parsed.model);
            if (customEntry && !nextModelCatalog.some((entry) => entry.id === customEntry.id)) {
                nextModelCatalog = [...nextModelCatalog, customEntry];
            }
        }

        const unified = normalizeUnifiedProviderModelConfig({
            providerEndpoints: nextEndpoints,
            modelCatalog: nextModelCatalog,
            taskDefaults: currentConfig.taskDefaults
        });
        configUpdates.providerEndpoints = unified.providerEndpoints;
        configUpdates.modelCatalog = unified.modelCatalog;
        configUpdates.taskDefaults = unified.taskDefaults;
    }

    const effectiveEndpoint = findImageEndpoint(
        configUpdates.providerEndpoints ?? currentConfig.providerEndpoints,
        provider,
        targetEndpoint.id
    );
    const directLinkRestriction = getClientDirectLinkRestriction({
        enabled: options.clientDirectLinkPriority === true,
        providers: [provider],
        providerEndpoints: effectiveEndpoint ? [effectiveEndpoint] : []
    });

    if (directLinkRestriction) {
        configUpdates.runtime = { connectionMode: 'direct' };
    }

    return configUpdates;
}

export function resolveClientDirectLinkConnectionMode(
    config: AppConfig,
    options: ResolveClientDirectLinkConnectionModeOptions
): AppConfig['runtime']['connectionMode'] {
    const customModels = extractCustomImageModelsFromCatalog(config.providerEndpoints, config.modelCatalog);
    const provider = getImageModel(options.model, customModels).provider;
    const selectedEndpoint = findImageEndpoint(config.providerEndpoints, provider, options.providerInstanceId);
    const directLinkRestriction = getClientDirectLinkRestriction({
        enabled: options.clientDirectLinkPriority === true,
        providers: [provider],
        providerEndpoints: selectedEndpoint ? [selectedEndpoint] : []
    });

    return directLinkRestriction ? 'direct' : config.runtime.connectionMode;
}

export function maskSharedSecret(value: string): string {
    const trimmed = value.trim();
    if (!trimmed) return '未提供';
    if (trimmed.length <= 8) return '已提供';
    return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
