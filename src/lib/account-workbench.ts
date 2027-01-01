import type { AccountIntegrationInfo, AccountModel, AccountUser } from '@/lib/account-client';
import type { AppConfig } from '@/lib/config';
import { inferDiscoveredModelCapabilities } from '@/lib/models';
import {
    createCustomModelCatalogEntry,
    type ModelCapabilities,
    type ModelCatalogEntry,
    type ModelModality,
    type ModelTaskCapability,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';

export const ACCOUNT_MANAGED_ENDPOINT_PREFIX = 'account-managed:';

export type AccountWorkbenchProvider = {
    endpoint: ProviderEndpoint & { source: 'account-managed'; apiKey: '' };
    modelCatalog: ModelCatalogEntry[];
};

export function getAccountManagedEndpointId(integrationId: string, integrationEpoch: number): string {
    return `${ACCOUNT_MANAGED_ENDPOINT_PREFIX}${integrationId}:${integrationEpoch}`;
}

export function buildAccountWorkbenchProvider(input: {
    user: AccountUser | null;
    integration: AccountIntegrationInfo | null;
    models: readonly AccountModel[];
}): AccountWorkbenchProvider | null {
    const { user, integration } = input;
    if (!user || !integration || user.provisionState !== 'ready' || !user.defaultUpstreamTokenId) return null;
    if (integration.healthStatus === 'incompatible' || integration.healthStatus === 'retired') return null;

    const endpointId = getAccountManagedEndpointId(integration.id, integration.integrationEpoch);
    const modelIds = Array.from(
        new Set(input.models.map((model) => model.id.trim()).filter((modelId) => modelId.length > 0))
    );
    const endpoint: AccountWorkbenchProvider['endpoint'] = {
        id: endpointId,
        source: 'account-managed',
        provider: 'openai-compatible',
        name: integration.name,
        apiKey: '',
        apiBaseUrl: '',
        protocol: 'openai-images',
        modelIds,
        enabled: true,
        modelDiscovery: { enabled: false }
    };
    const labels = new Map(input.models.map((model) => [model.id, model.label]));
    const modelCatalog = modelIds
        .map((modelId) => {
            const inferred = inferDiscoveredModelCapabilities(modelId, {
                provider: 'openai-compatible',
                protocol: 'openai-images'
            });
            const hasImageTask = inferred.tasks.includes('image.generate');
            const capabilities: ModelCapabilities | undefined = hasImageTask
                ? {
                      tasks: inferred.tasks as ModelTaskCapability[],
                      inputModalities: inferred.inputModalities as ModelModality[],
                      outputModalities: inferred.outputModalities as ModelModality[],
                      ...(inferred.features
                          ? { features: inferred.features as ModelCapabilities['features'] }
                          : { features: { outputFormat: true } })
                  }
                : undefined;
            return createCustomModelCatalogEntry(endpoint, modelId, {
                displayLabel: labels.get(modelId) || modelId,
                upstreamVendor: integration.name,
                ...(capabilities ? { capabilities, capabilityConfidence: inferred.confidence } : {})
            });
        })
        .filter((entry): entry is ModelCatalogEntry => Boolean(entry));
    const imageEntries = modelCatalog.filter((entry) => entry.capabilities.tasks.includes('image.generate'));
    if (imageEntries.length === 0) return null;

    return { endpoint, modelCatalog };
}

export function withAccountWorkbenchProvider(
    config: AppConfig,
    provider: AccountWorkbenchProvider | null
): AppConfig {
    const externalEndpoints = config.providerEndpoints.filter(
        (endpoint) => endpoint.source !== 'account-managed' && !endpoint.id.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)
    );
    const externalCatalog = config.modelCatalog.filter(
        (entry) => !entry.providerEndpointId.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)
    );
    if (!provider) {
        if (
            externalEndpoints.length === config.providerEndpoints.length &&
            externalCatalog.length === config.modelCatalog.length
        ) {
            return config;
        }
        return {
            ...config,
            providerEndpoints: externalEndpoints,
            modelCatalog: externalCatalog
        };
    }
    return {
        ...config,
        providerEndpoints: [provider.endpoint, ...externalEndpoints],
        modelCatalog: [...provider.modelCatalog, ...externalCatalog]
    };
}
