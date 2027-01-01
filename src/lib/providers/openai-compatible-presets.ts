import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    SEEDREAM_5_5_MODEL,
    SENSENOVA_U1_FAST_MODEL,
    type ImageProviderId
} from '@/lib/model-registry';
import { resolveModelSpec } from '@/lib/models';
import { SEEDREAM_DEFAULT_BASE_URL, SENSENOVA_DEFAULT_BASE_URL } from '@/lib/provider-config';
import type { OpenAICompatibleProviderDefaults } from '@/lib/providers/openai-compatible';

const SENSENOVA_SPEC = resolveModelSpec(SENSENOVA_U1_FAST_MODEL);
const SEEDREAM_DEFAULT_SPEC = resolveModelSpec(SEEDREAM_5_5_MODEL);

export const SENSENOVA_PROVIDER_DEFAULTS: OpenAICompatibleProviderDefaults = {
    providerLabel: 'SenseNova',
    defaultBaseUrl: SENSENOVA_DEFAULT_BASE_URL,
    missingApiKeyMessage: CONFIGURATION_REQUIRED_MESSAGE,
    defaultGenerateParams: {
        size: SENSENOVA_SPEC?.image?.sizePolicy.defaultSize ?? '2752x1536',
        n: 1
    },
    maxImages: SENSENOVA_SPEC?.image?.maxOutputCount ?? 10
};

export const SEEDREAM_PROVIDER_DEFAULTS: OpenAICompatibleProviderDefaults = {
    providerLabel: 'Seedream',
    defaultBaseUrl: SEEDREAM_DEFAULT_BASE_URL,
    missingApiKeyMessage: CONFIGURATION_REQUIRED_MESSAGE,
    defaultGenerateParams: {
        size: SEEDREAM_DEFAULT_SPEC?.image?.sizePolicy.defaultSize ?? '2K',
        response_format: SEEDREAM_DEFAULT_SPEC?.image?.providerExtensions?.seedreamResponseFormats?.[0] ?? 'url',
        watermark: false
    },
    defaultEditParams: {
        size: SEEDREAM_DEFAULT_SPEC?.image?.sizePolicy.defaultSize ?? '2K',
        response_format: SEEDREAM_DEFAULT_SPEC?.image?.providerExtensions?.seedreamResponseFormats?.[0] ?? 'url',
        watermark: false
    },
    editRequestMode: SEEDREAM_DEFAULT_SPEC?.image?.providerExtensions?.seedreamEditMode ?? 'generations-json',
    defaultOutputFormat: SEEDREAM_DEFAULT_SPEC?.image?.defaultOutputFormat ?? 'jpeg',
    maxImages: SEEDREAM_DEFAULT_SPEC?.image?.maxOutputCount ?? 10
};

export function getOpenAICompatibleProviderDefaults(
    provider: ImageProviderId
): OpenAICompatibleProviderDefaults | null {
    if (provider === 'sensenova') return SENSENOVA_PROVIDER_DEFAULTS;
    if (provider === 'seedream') return SEEDREAM_PROVIDER_DEFAULTS;
    return null;
}
