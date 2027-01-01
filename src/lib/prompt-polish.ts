'use client';

import { formatApiError, readApiResponseBody } from '@/lib/api-error';
import { loadConfig, type AppConfig } from '@/lib/config';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import { getClientDirectLinkRestriction } from '@/lib/connection-policy';
import { desktopProxyConfigFromAppConfig } from '@/lib/desktop-config';
import { appendDesktopAppGuidance, isLikelyWebDirectAccessError } from '@/lib/desktop-guidance';
import { invokeDesktopCommand, isTauriDesktop } from '@/lib/desktop-runtime';
import {
    buildPromptPolishMessages,
    DEFAULT_POLISHING_PRESET_ID,
    isAnthropicProviderProtocol,
    isGeminiProviderProtocol,
    normalizePromptPolishPresetId,
    resolvePolishSystemPrompt,
    type PromptPolishResolveSystemPromptResult
} from '@/lib/prompt-polish-core';
import {
    executeTextCompletionProtocol,
    resolveTextExecutionProtocol,
    type SerializedEndpointPayload
} from '@/lib/protocols';
import { resolvePromptPolishCatalogSelection } from '@/lib/provider-model-catalog';

export type PolishPromptParams = {
    prompt: string;
    config?: AppConfig;
    clientDirectLinkPriority?: boolean;
    signal?: AbortSignal;
    systemPrompt?: string;
};

export type PolishPromptResult = {
    polishedPrompt: string;
};

const DEFAULT_PROMPT_POLISH_ERROR_MESSAGE = '提示词润色失败，请稍后重试。';
const MISSING_PROMPT_POLISH_MODEL_MESSAGE = CONFIGURATION_REQUIRED_MESSAGE;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function extractProxyPolishedPrompt(value: unknown): string | null {
    if (!isRecord(value)) return null;

    const polishedPrompt = value.polishedPrompt;
    return typeof polishedPrompt === 'string' && polishedPrompt.trim() ? polishedPrompt.trim() : null;
}

function buildHttpErrorFallback(prefix: string, response: Response): string {
    return `${prefix}：${response.statusText || `HTTP ${response.status}`}`;
}

function normalizeDesktopPolishError(error: unknown): string {
    if (typeof error === 'string') return error;
    if (typeof error === 'object' && error !== null) {
        const record = error as { message?: string; kind?: string };
        if (typeof record.message === 'string' && record.message.trim()) return record.message;
    }
    return DEFAULT_PROMPT_POLISH_ERROR_MESSAGE;
}

export function getPromptPolishErrorMessage(error: unknown): string {
    const message = formatApiError(error, DEFAULT_PROMPT_POLISH_ERROR_MESSAGE).trim();
    return message || DEFAULT_PROMPT_POLISH_ERROR_MESSAGE;
}

function resolvePolishSystemPromptForConfig(
    cfg: AppConfig,
    requestSystemPrompt?: string
): PromptPolishResolveSystemPromptResult {
    return resolvePolishSystemPrompt({
        requestSystemPrompt,
        presetId: cfg.promptPolish.presetId,
        configCustomPrompt: cfg.promptPolish.systemPrompt
    });
}

function shouldDeferProxySystemPromptToServer(cfg: AppConfig, requestSystemPrompt?: string): boolean {
    if (requestSystemPrompt?.trim()) return false;
    const presetId = normalizePromptPolishPresetId(cfg.promptPolish.presetId);
    return presetId === DEFAULT_POLISHING_PRESET_ID;
}

function ensurePromptPolishSelection(selection: ReturnType<typeof resolvePromptPolishCatalogSelection>): void {
    if (!selection.endpoint || !selection.modelId || !selection.apiKey) {
        throw new Error(MISSING_PROMPT_POLISH_MODEL_MESSAGE);
    }
}

function buildPromptPolishEndpointPayload(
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
        capability: 'prompt.polish'
    };
}

async function polishPromptViaDesktop(params: PolishPromptParams): Promise<PolishPromptResult> {
    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg);
    ensurePromptPolishSelection(selection);
    const proxyConfig = desktopProxyConfigFromAppConfig(cfg);
    const resolved = resolvePolishSystemPromptForConfig(cfg, params.systemPrompt);
    const endpoint = buildPromptPolishEndpointPayload(selection);

    if (cfg.runtime.desktopDebugMode) {
        console.info('[Desktop proxy debug] prompt polish request', {
            model: selection.modelId,
            providerEndpointId: selection.endpoint?.id,
            protocol: endpoint.protocol,
            proxyMode: proxyConfig.mode,
            hasApiBaseUrl: Boolean(selection.apiBaseUrl),
            thinkingEnabled: selection.thinkingEnabled
        });
    }

    const result = await invokeDesktopCommand<{ polishedPrompt: string }>('proxy_prompt_polish', {
        request: {
            prompt: params.prompt,
            endpoint,
            apiKey: selection.apiKey || undefined,
            apiBaseUrl: selection.apiBaseUrl || undefined,
            modelId: selection.modelId || undefined,
            protocol: endpoint.protocol,
            systemPrompt: shouldDeferProxySystemPromptToServer(cfg, params.systemPrompt)
                ? undefined
                : resolved.systemPrompt,
            thinkingEnabled: selection.thinkingEnabled,
            thinkingEffort: selection.thinkingEffort,
            thinkingEffortFormat: selection.thinkingEffortFormat,
            proxyConfig,
            debugMode: cfg.runtime.desktopDebugMode
        }
    });

    if (!result.polishedPrompt) {
        throw new Error('提示词润色失败：模型未返回有效内容。');
    }

    return { polishedPrompt: result.polishedPrompt };
}

async function polishPromptViaProxy(params: PolishPromptParams): Promise<PolishPromptResult> {
    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg);
    ensurePromptPolishSelection(selection);
    const resolved = resolvePolishSystemPromptForConfig(cfg, params.systemPrompt);
    const endpoint = buildPromptPolishEndpointPayload(selection);
    const headers: HeadersInit = { 'Content-Type': 'application/json' };

    const response = await fetch('/api/prompt-polish', {
        method: 'POST',
        headers,
        signal: params.signal,
        body: JSON.stringify({
            prompt: params.prompt,
            endpoint,
            modelId: selection.modelId || undefined,
            protocol: endpoint.protocol,
            systemPrompt: shouldDeferProxySystemPromptToServer(cfg, params.systemPrompt)
                ? undefined
                : resolved.systemPrompt,
            thinkingEnabled: selection.thinkingEnabled,
            thinkingEffort: selection.thinkingEffort,
            thinkingEffortFormat: selection.thinkingEffortFormat
        })
    });

    const data = await readApiResponseBody(response);
    if (!response.ok) {
        throw new Error(formatApiError(data, buildHttpErrorFallback('提示词润色失败', response)));
    }

    const polishedPrompt = extractProxyPolishedPrompt(data);
    if (!polishedPrompt) {
        throw new Error('提示词润色失败：模型未返回有效内容。');
    }

    return { polishedPrompt };
}

async function polishPromptDirect(params: PolishPromptParams): Promise<PolishPromptResult> {
    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg);
    ensurePromptPolishSelection(selection);
    const resolved = resolvePolishSystemPromptForConfig(cfg, params.systemPrompt);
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
            prompt: params.prompt,
            systemPrompt: resolved.systemPrompt,
            messages: buildPromptPolishMessages(params.prompt, resolved.systemPrompt),
            temperature: 0.7,
            maxTokens: 1200,
            thinkingEnabled: selection.thinkingEnabled,
            thinkingEffort: selection.thinkingEffort,
            thinkingEffortFormat: selection.thinkingEffortFormat,
            signal: params.signal
        },
        { dangerouslyAllowBrowser: true }
    );

    return { polishedPrompt: result.text };
}

export async function polishPrompt(params: PolishPromptParams): Promise<PolishPromptResult> {
    const prompt = params.prompt.trim();
    if (!prompt) {
        throw new Error('请先输入提示词，再进行润色。');
    }

    const cfg = params.config ?? loadConfig();
    const selection = resolvePromptPolishCatalogSelection(cfg);
    ensurePromptPolishSelection(selection);

    if (isTauriDesktop()) {
        try {
            return await polishPromptViaDesktop({ ...params, prompt, config: cfg });
        } catch (error) {
            throw new Error(normalizeDesktopPolishError(error));
        }
    }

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
            ? polishPromptDirect({ ...params, prompt, config: cfg })
            : polishPromptViaProxy({ ...params, prompt, config: cfg }));
    } catch (error) {
        const message = getPromptPolishErrorMessage(error);
        if (connectionMode === 'direct' && isLikelyWebDirectAccessError(message)) {
            throw new Error(
                appendDesktopAppGuidance(`直连模式润色失败：目标地址可能不支持 CORS。原始错误: ${message}`)
            );
        }
        throw new Error(message);
    }
}
