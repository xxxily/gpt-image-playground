'use client';

import { formatApiError, readApiResponseBody } from '@/lib/api-error';
import { getBatchPlanningSystemPrompt, planningModeToBatchStrategyId } from '@/lib/batch-config';
import {
    buildBatchPlanPrompt,
    DEFAULT_BATCH_PLAN_MAX_COUNT,
    DEFAULT_BATCH_PLAN_MAX_TOKENS,
    parseBatchPlanText,
    type BatchCountMode,
    type BatchPlan,
    type BatchPlanningMode,
    type BuildBatchPlanPromptParams
} from '@/lib/batch-plan-core';
import { loadConfig, type AppConfig } from '@/lib/config';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import { getClientDirectLinkRestriction } from '@/lib/connection-policy';
import { desktopProxyConfigFromAppConfig } from '@/lib/desktop-config';
import { appendDesktopAppGuidance, isLikelyWebDirectAccessError } from '@/lib/desktop-guidance';
import { invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import { isAnthropicProviderProtocol, isGeminiProviderProtocol } from '@/lib/prompt-polish-core';
import {
    executeTextCompletionProtocol,
    resolveTextExecutionProtocol,
    type SerializedEndpointPayload
} from '@/lib/protocols';
import { resolvePromptPolishCatalogSelection } from '@/lib/provider-model-catalog';

export type PlanBatchParams = {
    sourceText: string;
    sourceImageCount: number;
    planningMode: BatchPlanningMode;
    countMode: BatchCountMode;
    targetCount?: number;
    maxCount?: number;
    adjustmentInstruction?: string;
    previousPlan?: BatchPlan | null;
    config?: AppConfig;
    clientDirectLinkPriority?: boolean;
    signal?: AbortSignal;
};

export type PlanBatchResult = {
    plan: BatchPlan;
    rawText: string;
};

const DEFAULT_BATCH_PLAN_ERROR_MESSAGE = '批量规划失败，请稍后重试。';
const MISSING_BATCH_PLAN_MODEL_MESSAGE = CONFIGURATION_REQUIRED_MESSAGE;

function buildFallback(params: PlanBatchParams): BuildBatchPlanPromptParams {
    return {
        sourceText: params.sourceText,
        sourceImageCount: params.sourceImageCount,
        planningMode: params.planningMode,
        countMode: params.countMode,
        targetCount: params.targetCount,
        maxCount: params.maxCount ?? DEFAULT_BATCH_PLAN_MAX_COUNT,
        adjustmentInstruction: params.adjustmentInstruction,
        previousPlan: params.previousPlan
    };
}

function getBatchPlanErrorMessage(error: unknown): string {
    const message = formatApiError(error, DEFAULT_BATCH_PLAN_ERROR_MESSAGE).trim();
    return message || DEFAULT_BATCH_PLAN_ERROR_MESSAGE;
}

function buildHttpErrorFallback(prefix: string, response: Response): string {
    return `${prefix}：${response.statusText || `HTTP ${response.status}`}`;
}

function buildRequestPrompt(params: PlanBatchParams): string {
    return buildBatchPlanPrompt(buildFallback(params));
}

function resolveBatchPlanSystemPrompt(config: AppConfig, planningMode: BatchPlanningMode): string {
    return getBatchPlanningSystemPrompt(config.batch, planningModeToBatchStrategyId(planningMode));
}

function ensureBatchPlanSelection(selection: ReturnType<typeof resolvePromptPolishCatalogSelection>): void {
    if (!selection.endpoint || !selection.modelId || !selection.apiKey) {
        throw new Error(MISSING_BATCH_PLAN_MODEL_MESSAGE);
    }
}

function buildBatchPlanEndpointPayload(
    selection: ReturnType<typeof resolvePromptPolishCatalogSelection>
): SerializedEndpointPayload {
    const protocol = resolveTextExecutionProtocol({
        provider: selection.endpoint?.provider,
        protocol: selection.endpoint?.protocol
    });
    return {
        ...(selection.endpoint?.id ? { id: selection.endpoint.id, endpointId: selection.endpoint.id } : {}),
        ...(selection.endpoint?.source ? { source: selection.endpoint.source } : {}),
        provider:
            selection.endpoint?.provider ||
            (protocol === 'anthropic-messages'
                ? 'anthropic'
                : protocol === 'gemini-generate-content'
                  ? 'google-gemini'
                  : 'openai-compatible'),
        protocol,
        ...(selection.apiBaseUrl ? { apiBaseUrl: selection.apiBaseUrl } : {}),
        ...(selection.apiKey ? { apiKey: selection.apiKey } : {}),
        ...(selection.modelId ? { rawModelId: selection.modelId } : {}),
        capability: 'prompt.batchPlan'
    };
}

async function planBatchViaDesktop(params: PlanBatchParams): Promise<PlanBatchResult> {
    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg, 'prompt.batchPlan');
    ensureBatchPlanSelection(selection);
    const proxyConfig = desktopProxyConfigFromAppConfig(cfg);
    const prompt = buildRequestPrompt(params);
    const systemPrompt = resolveBatchPlanSystemPrompt(cfg, params.planningMode);
    const endpoint = buildBatchPlanEndpointPayload(selection);

    if (cfg.runtime.desktopDebugMode) {
        console.info('[Desktop proxy debug] batch plan request', {
            model: selection.modelId,
            providerEndpointId: selection.endpoint?.id,
            protocol: endpoint.protocol,
            proxyMode: proxyConfig.mode,
            hasApiBaseUrl: Boolean(selection.apiBaseUrl),
            sourceImageCount: params.sourceImageCount
        });
    }

    const result = await invokeDesktopCommand<{ planText: string }>('proxy_batch_plan', {
        request: {
            prompt,
            endpoint,
            apiKey: selection.apiKey || undefined,
            apiBaseUrl: selection.apiBaseUrl || undefined,
            modelId: selection.modelId || undefined,
            protocol: endpoint.protocol,
            systemPrompt,
            thinkingEnabled: selection.thinkingEnabled,
            thinkingEffort: selection.thinkingEffort,
            thinkingEffortFormat: selection.thinkingEffortFormat,
            proxyConfig,
            debugMode: cfg.runtime.desktopDebugMode
        }
    });

    if (!result.planText?.trim()) {
        throw new Error('批量规划失败：模型未返回有效内容。');
    }

    return {
        plan: parseBatchPlanText(result.planText, buildFallback(params)),
        rawText: result.planText
    };
}

async function planBatchViaProxy(params: PlanBatchParams): Promise<PlanBatchResult> {
    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg, 'prompt.batchPlan');
    ensureBatchPlanSelection(selection);
    const systemPrompt = resolveBatchPlanSystemPrompt(cfg, params.planningMode);
    const endpoint = buildBatchPlanEndpointPayload(selection);
    const headers: HeadersInit = { 'Content-Type': 'application/json' };

    const response = await fetch('/api/batch-plan', {
        method: 'POST',
        headers,
        signal: params.signal,
        body: JSON.stringify({
            prompt: buildRequestPrompt(params),
            endpoint,
            modelId: selection.modelId || undefined,
            protocol: endpoint.protocol,
            systemPrompt,
            thinkingEnabled: selection.thinkingEnabled,
            thinkingEffort: selection.thinkingEffort,
            thinkingEffortFormat: selection.thinkingEffortFormat
        })
    });

    const data = await readApiResponseBody(response);
    if (!response.ok) {
        throw new Error(formatApiError(data, buildHttpErrorFallback('批量规划失败', response)));
    }

    const planText = typeof data === 'object' && data && 'planText' in data ? String(data.planText || '') : '';
    if (!planText.trim()) {
        throw new Error('批量规划失败：模型未返回有效内容。');
    }

    return {
        plan: parseBatchPlanText(planText, buildFallback(params)),
        rawText: planText
    };
}

async function planBatchDirect(params: PlanBatchParams): Promise<PlanBatchResult> {
    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg, 'prompt.batchPlan');
    ensureBatchPlanSelection(selection);
    const prompt = buildRequestPrompt(params);
    const systemPrompt = resolveBatchPlanSystemPrompt(cfg, params.planningMode);
    const protocol = resolveTextExecutionProtocol({
        provider: selection.endpoint?.provider,
        protocol: selection.endpoint?.protocol
    });

    const result = await executeTextCompletionProtocol(
        {
            target: {
                protocol,
                provider: selection.endpoint?.provider,
                apiBaseUrl: selection.apiBaseUrl || '',
                apiKey: selection.apiKey,
                rawModelId: selection.modelId
            },
            prompt,
            systemPrompt,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: prompt }
            ],
            temperature: 0.4,
            maxTokens: DEFAULT_BATCH_PLAN_MAX_TOKENS,
            thinkingEnabled: selection.thinkingEnabled,
            thinkingEffort: selection.thinkingEffort,
            thinkingEffortFormat: selection.thinkingEffortFormat,
            responseMimeType: 'application/json',
            signal: params.signal
        },
        { dangerouslyAllowBrowser: true }
    );

    return {
        plan: parseBatchPlanText(result.text, buildFallback(params)),
        rawText: result.text
    };
}

export async function planBatchPrompts(params: PlanBatchParams): Promise<PlanBatchResult> {
    const sourceText = params.sourceText.trim();
    if (!sourceText) {
        throw new Error('请先输入文案、文章或创作需求，再进行批量规划。');
    }

    const cfg = params.config ?? loadConfig();

    if (isTauriDesktop()) {
        try {
            return await planBatchViaDesktop({ ...params, sourceText, config: cfg });
        } catch (error) {
            throw new Error(getBatchPlanErrorMessage(error));
        }
    }

    const selection = resolvePromptPolishCatalogSelection(cfg, 'prompt.batchPlan');
    ensureBatchPlanSelection(selection);
    const isAnthropic = isAnthropicProviderProtocol(selection.endpoint?.protocol);
    const isGemini =
        isGeminiProviderProtocol(selection.endpoint?.protocol) || selection.endpoint?.provider === 'google-gemini';
    const directLinkRestriction = getClientDirectLinkRestriction({
        enabled: params.clientDirectLinkPriority === true,
        providers: isAnthropic ? ['anthropic'] : isGemini ? ['google'] : ['openai'],
        openaiApiBaseUrl: !isAnthropic && !isGemini ? selection.apiBaseUrl : undefined,
        anthropicApiBaseUrl: isAnthropic ? selection.apiBaseUrl : undefined,
        geminiApiBaseUrl: isGemini ? selection.apiBaseUrl : undefined
    });
    const connectionMode = directLinkRestriction ? 'direct' : cfg.runtime.connectionMode;

    try {
        return await (connectionMode === 'direct'
            ? planBatchDirect({ ...params, sourceText, config: cfg })
            : planBatchViaProxy({ ...params, sourceText, config: cfg }));
    } catch (error) {
        const message = getBatchPlanErrorMessage(error);
        if (connectionMode === 'direct' && isLikelyWebDirectAccessError(message)) {
            throw new Error(
                appendDesktopAppGuidance(`直连模式批量规划失败：目标地址可能不支持 CORS。原始错误: ${message}`)
            );
        }
        throw new Error(message);
    }
}
