import type { ApiErrorCode } from '@/lib/api-error';
import { isAnthropicProviderProtocol, isGeminiProviderProtocol } from '@/lib/prompt-polish-core';
import {
    SEEDREAM_DEFAULT_BASE_URL,
    SENSENOVA_DEFAULT_BASE_URL
} from '@/lib/provider-config';
import type {
    ModelTaskCapability,
    ProviderEndpointSource,
    ProviderKind,
    ProviderProtocol
} from '@/lib/provider-model-catalog';
import { z } from 'zod';

export type ExecutionProtocol =
    | 'openai-images'
    | 'gemini-generate-content'
    | 'ark-images'
    | 'sensenova-images'
    | 'openai-responses'
    | 'openai-chat-completions'
    | 'anthropic-messages';

export type ImageExecutionProtocol =
    | 'openai-images'
    | 'gemini-generate-content'
    | 'ark-images'
    | 'sensenova-images';

export type TextExecutionProtocol =
    | 'openai-responses'
    | 'openai-chat-completions'
    | 'anthropic-messages'
    | 'gemini-generate-content';

export type ResolvedExecutionTarget = {
    endpointId?: string;
    source?: ProviderEndpointSource;
    provider: ProviderKind | string;
    protocol: ExecutionProtocol;
    apiBaseUrl: string;
    apiKey: string;
    rawModelId: string;
    capability: ModelTaskCapability;
};

export type SerializedEndpointPayload = {
    id?: string;
    endpointId?: string;
    source?: ProviderEndpointSource;
    provider?: string;
    protocol?: string;
    apiBaseUrl?: string;
    apiKey?: string;
    rawModelId?: string;
    capability?: ModelTaskCapability | string;
};

export const serializedEndpointSchema = z.object({
    id: z.string().trim().min(1).optional(),
    endpointId: z.string().trim().min(1).optional(),
    source: z.enum(['external-local', 'account-managed']).optional(),
    provider: z.string().trim().min(1).optional(),
    protocol: z.string().trim().min(1).optional(),
    apiBaseUrl: z.string().trim().optional(),
    apiKey: z.string().trim().optional(),
    rawModelId: z.string().trim().min(1).optional(),
    capability: z.string().trim().min(1).optional()
});

export class ProtocolError extends Error {
    readonly code: ApiErrorCode;
    readonly status: number;
    readonly params?: Record<string, string | number>;
    readonly retryable?: boolean;

    constructor(input: {
        code: ApiErrorCode;
        message: string;
        status?: number;
        params?: Record<string, string | number>;
        retryable?: boolean;
        cause?: unknown;
    }) {
        super(input.message, input.cause ? { cause: input.cause } : undefined);
        this.name = 'ProtocolError';
        this.code = input.code;
        this.status = input.status ?? 400;
        this.params = input.params;
        this.retryable = input.retryable;
    }
}

export function resolveImageExecutionProtocol(input: {
    provider?: string | null;
    protocol?: ProviderProtocol | string | null;
}): ImageExecutionProtocol {
    const normalizedProtocol = input.protocol?.trim().toLowerCase() ?? '';
    const normalizedProvider = input.provider?.trim().toLowerCase() ?? '';

    if (
        normalizedProtocol === 'gemini-generate-content' ||
        normalizedProvider === 'google' ||
        normalizedProvider === 'google-gemini'
    ) {
        return 'gemini-generate-content';
    }

    if (
        normalizedProtocol === 'ark-images' ||
        normalizedProtocol === 'ark-openai-compatible' ||
        normalizedProvider === 'seedream' ||
        normalizedProvider === 'volcengine-ark'
    ) {
        return 'ark-images';
    }

    if (normalizedProtocol === 'sensenova-images' || normalizedProvider === 'sensenova') {
        return 'sensenova-images';
    }

    return 'openai-images';
}

export function resolveTextExecutionProtocol(input: {
    provider?: string | null;
    protocol?: ProviderProtocol | string | null;
    apiCompatibility?: 'responses' | 'chat-completions' | 'chat_completions' | 'gemini-generate-content';
}): TextExecutionProtocol {
    const normalizedProtocol = input.protocol?.trim().toLowerCase() ?? '';
    const normalizedProvider = input.provider?.trim().toLowerCase() ?? '';

    if (
        isGeminiProviderProtocol(normalizedProtocol) ||
        normalizedProvider === 'google' ||
        normalizedProvider === 'google-gemini' ||
        normalizedProvider === 'gemini' ||
        input.apiCompatibility === 'gemini-generate-content'
    ) {
        return 'gemini-generate-content';
    }

    if (
        isAnthropicProviderProtocol(normalizedProtocol) ||
        normalizedProvider === 'anthropic' ||
        normalizedProvider === 'anthropic-compatible'
    ) {
        return 'anthropic-messages';
    }

    if (normalizedProtocol === 'openai-responses' || input.apiCompatibility === 'responses') {
        return 'openai-responses';
    }

    return 'openai-chat-completions';
}

export function getOfficialDefaultBaseUrlForProtocol(protocol: ExecutionProtocol): string {
    switch (protocol) {
        case 'gemini-generate-content':
            return 'https://generativelanguage.googleapis.com/v1beta';
        case 'ark-images':
            return SEEDREAM_DEFAULT_BASE_URL;
        case 'sensenova-images':
            return SENSENOVA_DEFAULT_BASE_URL;
        case 'anthropic-messages':
            return 'https://api.anthropic.com/v1';
        case 'openai-images':
        case 'openai-responses':
        case 'openai-chat-completions':
        default:
            return 'https://api.openai.com/v1';
    }
}

export function mapImageProtocolToProviderFamily(
    protocol: ImageExecutionProtocol
): 'openai' | 'google' | 'seedream' | 'sensenova' {
    switch (protocol) {
        case 'gemini-generate-content':
            return 'google';
        case 'ark-images':
            return 'seedream';
        case 'sensenova-images':
            return 'sensenova';
        case 'openai-images':
        default:
            return 'openai';
    }
}

export function mapImageProtocolToProviderKind(protocol: ImageExecutionProtocol): ProviderKind {
    switch (protocol) {
        case 'gemini-generate-content':
            return 'google-gemini';
        case 'ark-images':
            return 'volcengine-ark';
        case 'sensenova-images':
            return 'sensenova';
        case 'openai-images':
        default:
            return 'openai';
    }
}
