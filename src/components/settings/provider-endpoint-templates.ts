import type { ImageProviderId } from '@/lib/model-registry';
import {
    getEndpointHostname,
    isImageProviderEndpoint as isCatalogImageProviderEndpoint,
    isPromptPolishProviderEndpoint,
    isVideoProviderProtocol,
    type ProviderEndpoint,
    type ProviderKind,
    type ProviderProtocol
} from '@/lib/provider-model-catalog';

export type ProviderEndpointTemplate = {
    category: 'text' | 'image' | 'video';
    kind: ProviderKind;
    protocol: ProviderProtocol;
    title: string;
    descriptionKey: string;
    placeholder: string;
    baseUrlPlaceholder: string;
    imageProvider?: ImageProviderId;
    supportedByDiscovery?: boolean;
    adapterStatus?: 'implemented';
};

export const TEXT_PROVIDER_ENDPOINT_TEMPLATES: ProviderEndpointTemplate[] = [
    {
        category: 'text',
        kind: 'openai-compatible',
        protocol: 'openai-chat-completions',
        title: 'OpenAI Compatible / Chat Completions',
        descriptionKey: 'models.endpoints.openaiChat.description',
        placeholder: 'GPT-5.6 / Text Relay',
        baseUrlPlaceholder: 'https://api.openai.com/v1',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    },
    {
        category: 'text',
        kind: 'openai',
        protocol: 'openai-responses',
        title: 'OpenAI / Responses (GPT-5.6)',
        descriptionKey: 'models.endpoints.openaiResponses.description',
        placeholder: 'OpenAI Responses',
        baseUrlPlaceholder: 'https://api.openai.com/v1',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    },
    {
        category: 'text',
        kind: 'anthropic',
        protocol: 'anthropic-messages',
        title: 'Anthropic / Messages (Claude 5.6)',
        descriptionKey: 'models.endpoints.anthropicMessages.description',
        placeholder: 'Anthropic Claude',
        baseUrlPlaceholder: 'https://api.anthropic.com/v1',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    },
    {
        category: 'text',
        kind: 'anthropic-compatible',
        protocol: 'anthropic-compatible-messages',
        title: 'Anthropic Compatible / Messages',
        descriptionKey: 'models.endpoints.anthropicCompatible.description',
        placeholder: 'Anthropic Relay',
        baseUrlPlaceholder: 'https://api.anthropic.com/v1',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    },
    {
        category: 'text',
        kind: 'google-gemini',
        protocol: 'gemini-generate-content',
        title: 'Google Gemini / GenerateContent (Gemini 4)',
        descriptionKey: 'models.endpoints.geminiText.description',
        placeholder: 'Google Gemini Multimodal',
        baseUrlPlaceholder: 'https://generativelanguage.googleapis.com/v1beta',
        supportedByDiscovery: false,
        adapterStatus: 'implemented'
    }
];

export const IMAGE_PROVIDER_ENDPOINT_TEMPLATES: ProviderEndpointTemplate[] = [
    {
        category: 'image',
        kind: 'openai-compatible',
        protocol: 'openai-images',
        title: 'OpenAI Compatible / Images (GPT Image 2.6)',
        descriptionKey: 'models.endpoints.openaiImages.description',
        placeholder: 'OpenAI Images',
        baseUrlPlaceholder: 'https://api.openai.com/v1',
        imageProvider: 'openai',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    },
    {
        category: 'image',
        kind: 'google-gemini',
        protocol: 'gemini-generate-content',
        title: 'Google Gemini / Images (Nano Banana 3)',
        descriptionKey: 'models.endpoints.geminiImages.description',
        placeholder: 'Google Gemini',
        baseUrlPlaceholder: 'https://generativelanguage.googleapis.com/v1beta',
        imageProvider: 'google',
        supportedByDiscovery: false,
        adapterStatus: 'implemented'
    },
    {
        category: 'image',
        kind: 'volcengine-ark',
        protocol: 'ark-openai-compatible',
        title: 'Volcengine Ark / Seedream 5.5',
        descriptionKey: 'models.endpoints.seedreamImages.description',
        placeholder: 'Seedream 5.5',
        baseUrlPlaceholder: 'https://ark.cn-beijing.volces.com/api/v3',
        imageProvider: 'seedream',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    },
    {
        category: 'image',
        kind: 'sensenova',
        protocol: 'openai-images',
        title: 'SenseNova (U1 Fast)',
        descriptionKey: 'models.endpoints.sensenovaImages.description',
        placeholder: 'SenseNova',
        baseUrlPlaceholder: 'https://token.sensenova.cn/v1',
        imageProvider: 'sensenova',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    }
];

export const VIDEO_PROVIDER_ENDPOINT_TEMPLATES: ProviderEndpointTemplate[] = [
    {
        category: 'video',
        kind: 'aliyun-dashscope',
        protocol: 'dashscope-video-generation',
        title: 'Aliyun DashScope / Wan 3.0',
        descriptionKey: 'models.endpoints.dashscope.description',
        placeholder: 'DashScope Wan 3.0',
        baseUrlPlaceholder: 'https://dashscope.aliyuncs.com',
        supportedByDiscovery: false,
        adapterStatus: 'implemented'
    },
    {
        category: 'video',
        kind: 'openai-compatible',
        protocol: 'openai-videos',
        title: 'OpenAI Compatible / Videos (/v1/videos)',
        descriptionKey: 'models.endpoints.openaiVideos.description',
        placeholder: 'Video Gateway (/v1/videos)',
        baseUrlPlaceholder: 'https://api.openai.com/v1',
        supportedByDiscovery: true,
        adapterStatus: 'implemented'
    }
];

export const PROVIDER_ENDPOINT_TEMPLATES: ProviderEndpointTemplate[] = [
    ...TEXT_PROVIDER_ENDPOINT_TEMPLATES,
    ...IMAGE_PROVIDER_ENDPOINT_TEMPLATES,
    ...VIDEO_PROVIDER_ENDPOINT_TEMPLATES
];

export function normalizeProviderEndpointSlug(value: string): string {
    const slug = value
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    return slug || 'default';
}

export function createProviderEndpointId(
    provider: ProviderKind,
    nameOrBaseUrl: string,
    existingIds: readonly string[]
): string {
    const host = getEndpointHostname(nameOrBaseUrl) || nameOrBaseUrl;
    const base = `${provider}:${normalizeProviderEndpointSlug(host)}`;
    if (!existingIds.includes(base)) return base;
    let index = 2;
    while (existingIds.includes(`${base}-${index}`)) index += 1;
    return `${base}-${index}`;
}

export function getProviderEndpointTemplateKey(template: ProviderEndpointTemplate): string {
    return `${template.category}:${template.kind}:${template.protocol}`;
}

export function getProviderEndpointTemplateByKey(key: string): ProviderEndpointTemplate | null {
    return (
        PROVIDER_ENDPOINT_TEMPLATES.find((template) => getProviderEndpointTemplateKey(template) === key) ??
        PROVIDER_ENDPOINT_TEMPLATES.find((template) => `${template.kind}:${template.protocol}` === key) ??
        null
    );
}

export function isImageProviderEndpoint(endpoint: ProviderEndpoint): boolean {
    return isCatalogImageProviderEndpoint(endpoint);
}

export function isTextProviderEndpoint(endpoint: ProviderEndpoint): boolean {
    if (isImageProviderEndpoint(endpoint) || isVideoProviderProtocol(endpoint.protocol)) return false;
    return isPromptPolishProviderEndpoint(endpoint);
}
