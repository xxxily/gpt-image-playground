import { buildAccountWorkbenchProvider, withAccountWorkbenchProvider } from '@/lib/account-workbench';
import { DEFAULT_CONFIG } from '@/lib/config';
import { describe, expect, it } from 'vitest';

const user = {
    id: 'upstream-user',
    username: 'demo',
    displayName: 'Demo',
    email: 'demo@example.com',
    role: 1,
    status: 1,
    group: 'default',
    quota: 100,
    usedQuota: 10,
    requestCount: 2,
    affiliateCode: '',
    affiliateCount: 0,
    affiliateQuota: 0,
    shadowUserId: 'shadow-user',
    integrationId: 'integration-a',
    integrationEpoch: 3,
    provisionState: 'ready',
    defaultUpstreamTokenId: 'token-a'
};

const integration = {
    id: 'integration-a',
    name: 'Workspace Account',
    publicBaseUrl: 'https://new-api.example.com',
    integrationEpoch: 3,
    healthStatus: 'healthy'
};

describe('account workbench provider', () => {
    it('builds a keyless runtime endpoint and image model catalog', () => {
        const provider = buildAccountWorkbenchProvider({
            user,
            integration,
            models: [
                { id: 'gpt-image-2', label: 'GPT Image 2' },
                { id: 'flux-kontext-pro', label: 'Flux Kontext Pro' },
                { id: 'gpt-4.1-mini', label: 'GPT 4.1 mini' }
            ]
        });

        expect(provider?.endpoint).toMatchObject({
            id: 'account-managed:integration-a:3',
            source: 'account-managed',
            apiKey: '',
            apiBaseUrl: '',
            modelIds: ['gpt-image-2', 'flux-kontext-pro', 'gpt-4.1-mini']
        });
        expect(
            provider?.modelCatalog
                .filter((entry) => entry.capabilities.tasks.includes('image.generate'))
                .map((entry) => entry.rawModelId)
        ).toEqual(['gpt-image-2', 'flux-kontext-pro']);
        expect(provider?.modelCatalog).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ rawModelId: 'gpt-image-2', providerEndpointId: provider?.endpoint.id })
            ])
        );
    });

    it('does not expose the endpoint until default-token provisioning is ready', () => {
        expect(
            buildAccountWorkbenchProvider({
                user: { ...user, provisionState: 'retryable_error', defaultUpstreamTokenId: null },
                integration,
                models: [{ id: 'gpt-image-2', label: 'GPT Image 2' }]
            })
        ).toBeNull();
    });

    it('injects and removes only runtime account records without changing external endpoints', () => {
        const provider = buildAccountWorkbenchProvider({
            user,
            integration,
            models: [{ id: 'gpt-image-2', label: 'GPT Image 2' }]
        });
        const externalEndpointIds = DEFAULT_CONFIG.providerEndpoints.map((endpoint) => endpoint.id);
        const merged = withAccountWorkbenchProvider(DEFAULT_CONFIG, provider);
        const restored = withAccountWorkbenchProvider(merged, null);

        expect(merged.providerEndpoints[0]?.source).toBe('account-managed');
        expect(restored.providerEndpoints.map((endpoint) => endpoint.id)).toEqual(externalEndpointIds);
        expect(restored.providerEndpoints.every((endpoint) => endpoint.source !== 'account-managed')).toBe(true);
    });
});
