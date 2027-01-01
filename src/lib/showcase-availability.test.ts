import { DEFAULT_CONFIG } from './config';
import { DEFAULT_SHOWCASE_CATALOG } from './default-showcases';
import { DEFAULT_IMAGE_FORM_PREFERENCES } from './form-preferences';
import { getShowcaseTopicAvailability } from './showcase-availability';
import { describe, expect, it } from 'vitest';

const topic = DEFAULT_SHOWCASE_CATALOG.topics.find((item) => item.id === 'old-photo-restoration')!;

describe('showcase topic availability', () => {
    it('requires a configured compatible model when no credential is available', () => {
        expect(
            getShowcaseTopicAvailability(
                DEFAULT_SHOWCASE_CATALOG,
                topic,
                DEFAULT_CONFIG,
                DEFAULT_IMAGE_FORM_PREFERENCES
            )
        ).toBe('needs-compatible-model');
    });

    it('is ready when the current compatible provider has a credential', () => {
        const config = {
            ...DEFAULT_CONFIG,
            providerEndpoints: DEFAULT_CONFIG.providerEndpoints.map((endpoint) =>
                endpoint.id === 'openai:default' ? { ...endpoint, apiKey: 'configured-for-test' } : endpoint
            )
        };
        expect(
            getShowcaseTopicAvailability(
                DEFAULT_SHOWCASE_CATALOG,
                topic,
                config,
                DEFAULT_IMAGE_FORM_PREFERENCES
            )
        ).toBe('ready');
    });

    it('uses the provider endpoint selected in the current form preferences', () => {
        const config = {
            ...DEFAULT_CONFIG,
            providerEndpoints: DEFAULT_CONFIG.providerEndpoints
                .map((endpoint) => (endpoint.id === 'openai:default' ? { ...endpoint, apiKey: '' } : endpoint))
                .concat({
                    id: 'openai:team',
                    provider: 'openai-compatible' as const,
                    name: 'Team endpoint',
                    apiKey: 'configured-for-test',
                    apiBaseUrl: 'https://api.example.com/v1',
                    protocol: 'openai-images' as const,
                    enabled: true
                })
        };
        expect(
            getShowcaseTopicAvailability(DEFAULT_SHOWCASE_CATALOG, topic, config, {
                ...DEFAULT_IMAGE_FORM_PREFERENCES,
                providerInstanceId: 'openai:team'
            })
        ).toBe('ready');
    });

    it('detects a configured compatible endpoint even when it is not currently selected', () => {
        const config = {
            ...DEFAULT_CONFIG,
            providerEndpoints: DEFAULT_CONFIG.providerEndpoints.concat({
                id: 'openai:team',
                provider: 'openai-compatible' as const,
                name: 'Team endpoint',
                apiKey: 'configured-for-test',
                apiBaseUrl: 'https://api.example.com/v1',
                protocol: 'openai-images' as const,
                enabled: true
            })
        };
        expect(
            getShowcaseTopicAvailability(
                DEFAULT_SHOWCASE_CATALOG,
                topic,
                config,
                DEFAULT_IMAGE_FORM_PREFERENCES
            )
        ).toBe('compatible-unconfigured');
    });
});
