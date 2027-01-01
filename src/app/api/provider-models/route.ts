import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    formatClientDirectLinkRestriction,
    getClientDirectLinkRestriction,
    isEnabledEnvFlag
} from '@/lib/connection-policy';
import { discoverAnthropicModels, discoverOpenAICompatibleModels } from '@/lib/model-discovery';
import { isAnthropicProviderProtocol } from '@/lib/prompt-polish-core';
import { serializedEndpointSchema } from '@/lib/protocols';
import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';
import {
    getProviderEndpointCompatibilityFamily,
    supportsProviderEndpointModelDiscovery
} from '@/lib/provider-model-binding';
import { supportsProviderModelDiscovery } from '@/lib/provider-model-catalog';
import {
    ApiRouteError,
    createApiRoute,
    parseJsonWithSchema,
    resolveValidatedServerProxyCredentials
} from '@/lib/server/api-route';
import { createSafeServerFetch } from '@/lib/server/upstream-fetch';
import { NextResponse } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';

const providerModelsRequestSchema = z.object({
    endpoint: serializedEndpointSchema.extend({
        id: z.string().trim().min(1, 'Missing provider endpoint.')
    })
});

function normalizeOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export const POST = createApiRoute({
    loggerScope: 'api.provider-models',
    fallbackErrorMessage: 'Model discovery failed.',
    handler: async ({ request }) => {
        const { endpoint } = await parseJsonWithSchema(request, providerModelsRequestSchema);

        const protocol = normalizeOptionalString(endpoint.protocol);
        const provider = normalizeOptionalString(endpoint.provider);
        if (
            !supportsProviderEndpointModelDiscovery({ provider, protocol }) &&
            !supportsProviderModelDiscovery(protocol)
        ) {
            throw new ApiRouteError({
                code: 'model_discovery_not_supported',
                message: 'Automatic model discovery is not supported for this provider.',
                status: 400
            });
        }

        const compatibilityFamily = getProviderEndpointCompatibilityFamily({ provider, protocol });
        const usesAnthropicModels =
            compatibilityFamily === 'anthropic-compatible' || isAnthropicProviderProtocol(protocol);
        const clientApiBaseUrl = normalizeOptionalString(endpoint.apiBaseUrl);
        const clientApiKey = normalizeOptionalString(endpoint.apiKey);
        const envApiBaseUrl = usesAnthropicModels
            ? process.env.ANTHROPIC_API_BASE_URL
            : process.env.OPENAI_API_BASE_URL;
        const envApiKey = usesAnthropicModels ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY;
        const officialDefaultBaseUrl = usesAnthropicModels
            ? 'https://api.anthropic.com/v1'
            : 'https://api.openai.com/v1';

        const directLinkRestriction = getClientDirectLinkRestriction({
            enabled: isEnabledEnvFlag(
                process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
            ),
            additionalOpenaiCompatibleBaseUrl: usesAnthropicModels ? undefined : clientApiBaseUrl,
            envAdditionalOpenaiCompatibleBaseUrl: usesAnthropicModels ? undefined : envApiBaseUrl,
            anthropicApiBaseUrl: usesAnthropicMessagesBaseUrl(usesAnthropicModels, clientApiBaseUrl),
            envAnthropicApiBaseUrl: usesAnthropicMessagesBaseUrl(usesAnthropicModels, envApiBaseUrl),
            providers: usesAnthropicModels ? ['anthropic'] : ['openai']
        });
        if (directLinkRestriction) {
            throw new ApiRouteError({
                code: 'direct_link_priority_blocked',
                message: formatClientDirectLinkRestriction(directLinkRestriction),
                status: 400
            });
        }

        const credentials = resolveValidatedServerProxyCredentials({
            scopeLabel: 'Provider model discovery',
            clientApiKey,
            clientApiBaseUrl,
            envApiKey,
            envApiBaseUrl,
            officialDefaultBaseUrl,
            normalizeBaseUrl: normalizeOpenAICompatibleBaseUrl
        });

        const apiBaseUrl = credentials.apiBaseUrl || '';
        const apiKey = credentials.apiKey || '';
        if (!apiKey) {
            throw new ApiRouteError({
                code: 'configuration_required',
                message: CONFIGURATION_REQUIRED_MESSAGE,
                status: 400
            });
        }

        const safeFetch = createSafeServerFetch({ maxResponseBytes: 10 * 1024 * 1024, timeoutMs: 30_000 });
        const result = usesAnthropicModels
            ? await discoverAnthropicModels({ apiKey, apiBaseUrl }, { fetchImpl: safeFetch })
            : await discoverOpenAICompatibleModels({ apiKey, apiBaseUrl }, { fetchImpl: safeFetch });

        return NextResponse.json(result);
    }
});

function usesAnthropicMessagesBaseUrl(usesAnthropic: boolean, value: string | undefined): string | undefined {
    return usesAnthropic ? value : undefined;
}
