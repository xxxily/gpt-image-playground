import { DEFAULT_BATCH_PLAN_MAX_TOKENS, DEFAULT_BATCH_PLAN_SYSTEM_PROMPT } from '@/lib/batch-plan-core';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    formatClientDirectLinkRestriction,
    getClientDirectLinkRestriction,
    isEnabledEnvFlag
} from '@/lib/connection-policy';
import {
    normalizePromptPolishThinkingEffort,
    normalizePromptPolishThinkingEffortFormat,
    normalizePromptPolishThinkingEnabled
} from '@/lib/prompt-polish-core';
import {
    executeTextCompletionProtocol,
    getOfficialDefaultBaseUrlForProtocol,
    resolveTextExecutionProtocol,
    serializedEndpointSchema
} from '@/lib/protocols';
import { normalizeOpenAICompatibleBaseUrl } from '@/lib/provider-config';
import {
    ApiRouteError,
    createApiRoute,
    parseJsonWithSchema,
    parseSerializedEndpointFormField,
    resolveValidatedServerProxyCredentials
} from '@/lib/server/api-route';
import { createSafeServerFetch } from '@/lib/server/upstream-fetch';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

const batchPlanJsonSchema = z.object({
    prompt: z.string().optional(),
    endpoint: serializedEndpointSchema.optional(),
    apiKey: z.string().optional(),
    apiBaseUrl: z.string().optional(),
    modelId: z.string().optional(),
    protocol: z.string().optional(),
    systemPrompt: z.string().optional(),
    thinkingEnabled: z.union([z.boolean(), z.string()]).optional(),
    thinkingEffort: z.string().optional(),
    thinkingEffortFormat: z.string().optional()
});

type BatchPlanBody = z.infer<typeof batchPlanJsonSchema>;

function normalizeOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

async function readBatchPlanBody(request: NextRequest): Promise<BatchPlanBody> {
    const contentType = request.headers.get('content-type')?.toLowerCase() || '';

    if (contentType.includes('multipart/form-data') || contentType.includes('application/x-www-form-urlencoded')) {
        const formData = await request.formData();
        return {
            prompt: normalizeOptionalString(formData.get('prompt')),
            endpoint: parseSerializedEndpointFormField(formData.get('endpoint')),
            apiKey: normalizeOptionalString(formData.get('x_config_provider_api_key')),
            apiBaseUrl: normalizeOptionalString(formData.get('x_config_provider_api_base_url')),
            modelId: normalizeOptionalString(formData.get('x_config_provider_model_id')),
            protocol: normalizeOptionalString(formData.get('x_config_provider_protocol')),
            systemPrompt: normalizeOptionalString(formData.get('x_config_polishing_prompt')),
            thinkingEnabled: normalizeOptionalString(formData.get('x_config_polishing_thinking_enabled')),
            thinkingEffort: normalizeOptionalString(formData.get('x_config_polishing_thinking_effort')),
            thinkingEffortFormat: normalizeOptionalString(formData.get('x_config_polishing_thinking_effort_format'))
        };
    }

    return parseJsonWithSchema(request, batchPlanJsonSchema);
}

export const POST = createApiRoute({
    loggerScope: 'api.batch-plan',
    fallbackErrorMessage: 'Batch planning failed.',
    handler: async ({ request }) => {
        const body = await readBatchPlanBody(request);

        const prompt = normalizeOptionalString(body.prompt);
        if (!prompt) {
            throw new ApiRouteError({
                code: 'missing_parameter',
                message: 'Missing required parameter: prompt',
                status: 400,
                params: { field: 'prompt' }
            });
        }

        const clientApiBaseUrl =
            normalizeOptionalString(body.endpoint?.apiBaseUrl) ||
            normalizeOptionalString(body.apiBaseUrl) ||
            normalizeOptionalString(request.headers.get('x-provider-api-base-url'));
        const clientApiKey =
            normalizeOptionalString(body.endpoint?.apiKey) ||
            normalizeOptionalString(body.apiKey) ||
            normalizeOptionalString(request.headers.get('x-provider-api-key'));
        const rawProtocol = normalizeOptionalString(body.endpoint?.protocol) || normalizeOptionalString(body.protocol);
        const resolvedProtocol = resolveTextExecutionProtocol({
            protocol: rawProtocol,
            provider: body.endpoint?.provider
        });
        const usesAnthropicMessages = resolvedProtocol === 'anthropic-messages';
        const usesGeminiGenerateContent = resolvedProtocol === 'gemini-generate-content';

        const envApiBaseUrl = usesAnthropicMessages
            ? process.env.ANTHROPIC_API_BASE_URL
            : usesGeminiGenerateContent
              ? process.env.GEMINI_API_BASE_URL
              : process.env.OPENAI_API_BASE_URL;
        const envApiKey = usesAnthropicMessages
            ? process.env.ANTHROPIC_API_KEY
            : usesGeminiGenerateContent
              ? process.env.GEMINI_API_KEY
              : process.env.OPENAI_API_KEY;

        const directLinkRestriction = getClientDirectLinkRestriction({
            enabled: isEnabledEnvFlag(
                process.env.CLIENT_DIRECT_LINK_PRIORITY || process.env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
            ),
            additionalOpenaiCompatibleBaseUrl:
                !usesAnthropicMessages && !usesGeminiGenerateContent ? clientApiBaseUrl : undefined,
            envAdditionalOpenaiCompatibleBaseUrl:
                !usesAnthropicMessages && !usesGeminiGenerateContent ? envApiBaseUrl : undefined,
            anthropicApiBaseUrl: usesAnthropicMessages ? clientApiBaseUrl : undefined,
            envAnthropicApiBaseUrl: usesAnthropicMessages ? envApiBaseUrl : undefined,
            geminiApiBaseUrl: usesGeminiGenerateContent ? clientApiBaseUrl : undefined,
            envGeminiApiBaseUrl: usesGeminiGenerateContent ? envApiBaseUrl : undefined,
            providers: usesAnthropicMessages ? ['anthropic'] : usesGeminiGenerateContent ? ['google'] : ['openai']
        });
        if (directLinkRestriction) {
            throw new ApiRouteError({
                code: 'direct_link_priority_blocked',
                message: formatClientDirectLinkRestriction(directLinkRestriction),
                status: 400
            });
        }

        const credentials = resolveValidatedServerProxyCredentials({
            scopeLabel: 'Batch plan',
            clientApiKey,
            clientApiBaseUrl,
            envApiKey,
            envApiBaseUrl,
            officialDefaultBaseUrl: getOfficialDefaultBaseUrlForProtocol(resolvedProtocol),
            normalizeBaseUrl: usesGeminiGenerateContent ? undefined : normalizeOpenAICompatibleBaseUrl
        });

        const apiKey = credentials.apiKey;
        const apiBaseUrl = credentials.apiBaseUrl || '';
        const modelId = normalizeOptionalString(body.modelId);
        if (!apiKey || !modelId) {
            throw new ApiRouteError({
                code: 'configuration_required',
                message: CONFIGURATION_REQUIRED_MESSAGE,
                status: 400
            });
        }

        const systemPrompt = normalizeOptionalString(body.systemPrompt) || DEFAULT_BATCH_PLAN_SYSTEM_PROMPT;
        const thinkingEnabled = normalizePromptPolishThinkingEnabled(
            body.thinkingEnabled ?? process.env.POLISHING_THINKING_ENABLED
        );
        const thinkingEffort = normalizePromptPolishThinkingEffort(
            body.thinkingEffort ?? process.env.POLISHING_THINKING_EFFORT
        );
        const thinkingEffortFormat = normalizePromptPolishThinkingEffortFormat(
            body.thinkingEffortFormat ?? process.env.POLISHING_THINKING_EFFORT_FORMAT
        );

        const result = await executeTextCompletionProtocol(
            {
                target: {
                    protocol: resolvedProtocol,
                    provider: body.endpoint?.provider,
                    apiBaseUrl,
                    apiKey,
                    rawModelId: modelId
                },
                prompt,
                systemPrompt,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: prompt }
                ],
                temperature: 0.4,
                maxTokens: DEFAULT_BATCH_PLAN_MAX_TOKENS,
                thinkingEnabled,
                thinkingEffort,
                thinkingEffortFormat,
                responseMimeType: 'application/json'
            },
            {
                fetch: createSafeServerFetch({ maxResponseBytes: 10 * 1024 * 1024, timeoutMs: 60_000 })
            }
        );

        return NextResponse.json({ planText: result.text });
    }
});
