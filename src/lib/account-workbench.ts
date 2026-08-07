import type { AccountIntegrationInfo, AccountModel, AccountUser } from '@/lib/account-client';
import type { AppConfig } from '@/lib/config';
import type { StoredCustomImageModel } from '@/lib/model-registry';
import type { ProviderInstance } from '@/lib/provider-instances';
import {
    createCustomModelCatalogEntry,
    type ModelCapabilities,
    type ModelCatalogEntry,
    type ProviderEndpoint
} from '@/lib/provider-model-catalog';

export const ACCOUNT_MANAGED_ENDPOINT_PREFIX = 'account-managed:';

export type AccountWorkbenchProvider = {
    endpoint: ProviderEndpoint & { source: 'account-managed'; apiKey: '' };
    providerInstance: ProviderInstance & { source: 'account-managed' };
    modelCatalog: ModelCatalogEntry[];
    customImageModels: StoredCustomImageModel[];
};

export function getAccountManagedEndpointId(integrationId: string, integrationEpoch: number): string {
    return `${ACCOUNT_MANAGED_ENDPOINT_PREFIX}${integrationId}:${integrationEpoch}`;
}

function accountImageModel(entry: ModelCatalogEntry, endpointId: string): StoredCustomImageModel | null {
    if (!entry.capabilities.tasks.includes('image.generate')) return null;
    const features = entry.capabilities.features;
    return {
        id: entry.rawModelId,
        provider: 'openai',
        instanceId: endpointId,
        label: entry.displayLabel || entry.label,
        capabilities: {
            supportsStreaming: features?.streaming === true,
            supportsEditing: entry.capabilities.tasks.includes('image.edit'),
            supportsMask: features?.imageMask === true,
            supportsCustomSize: features?.customImageSize === true,
            supportsQuality: true,
            supportsOutputFormat: features?.outputFormat !== false,
            supportsBackground: true,
            supportsModeration: true,
            supportsCompression: features?.outputCompression === true
        }
    };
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
            const normalized = modelId.toLowerCase();
            const imageLike =
                /(?:gpt-image|image|dall-e|flux|seedream|seededit|stable-diffusion|sdxl|imagen|ideogram|midjourney|kolors)/u.test(
                    normalized
                );
            const editing = /(?:gpt-image|image-edit|seededit|kontext|\bedit\b)/u.test(normalized);
            const capabilities: ModelCapabilities | undefined = imageLike
                ? {
                      tasks: editing ? ['image.generate', 'image.edit'] : ['image.generate'],
                      inputModalities: editing ? ['text', 'image'] : ['text'],
                      outputModalities: ['image'],
                      features: { outputFormat: true, customImageSize: normalized.includes('gpt-image-2') }
                  }
                : undefined;
            return createCustomModelCatalogEntry(endpoint, modelId, {
                displayLabel: labels.get(modelId) || modelId,
                upstreamVendor: integration.name,
                ...(capabilities ? { capabilities, capabilityConfidence: 'medium' as const } : {})
            });
        })
        .filter((entry): entry is ModelCatalogEntry => Boolean(entry));
    const imageEntries = modelCatalog.filter((entry) => entry.capabilities.tasks.includes('image.generate'));
    if (imageEntries.length === 0) return null;
    const customImageModels = imageEntries
        .map((entry) => accountImageModel(entry, endpointId))
        .filter((model): model is StoredCustomImageModel => Boolean(model));
    const providerInstance: AccountWorkbenchProvider['providerInstance'] = {
        id: endpointId,
        type: 'openai',
        name: integration.name,
        apiKey: '',
        apiBaseUrl: '',
        models: imageEntries.map((entry) => entry.rawModelId),
        source: 'account-managed'
    };
    return { endpoint, providerInstance, modelCatalog, customImageModels };
}

export function withAccountWorkbenchProvider(
    config: AppConfig,
    provider: AccountWorkbenchProvider | null
): AppConfig {
    const externalProviderInstances = config.providerInstances.filter(
        (instance) => instance.source !== 'account-managed' && !instance.id.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)
    );
    const externalEndpoints = config.providerEndpoints.filter(
        (endpoint) => endpoint.source !== 'account-managed' && !endpoint.id.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)
    );
    const externalCatalog = config.modelCatalog.filter(
        (entry) => !entry.providerEndpointId.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)
    );
    const externalCustomModels = config.customImageModels.filter(
        (model) => !model.instanceId?.startsWith(ACCOUNT_MANAGED_ENDPOINT_PREFIX)
    );
    if (!provider) {
        if (
            externalProviderInstances.length === config.providerInstances.length &&
            externalEndpoints.length === config.providerEndpoints.length &&
            externalCatalog.length === config.modelCatalog.length &&
            externalCustomModels.length === config.customImageModels.length
        ) {
            return config;
        }
        return {
            ...config,
            providerInstances: externalProviderInstances,
            providerEndpoints: externalEndpoints,
            modelCatalog: externalCatalog,
            customImageModels: externalCustomModels
        };
    }
    return {
        ...config,
        providerInstances: [provider.providerInstance, ...externalProviderInstances],
        providerEndpoints: [provider.endpoint, ...externalEndpoints],
        modelCatalog: [...provider.modelCatalog, ...externalCatalog],
        customImageModels: [...provider.customImageModels, ...externalCustomModels]
    };
}
