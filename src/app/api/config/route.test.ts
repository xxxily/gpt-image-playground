import { GET as getBootstrapStatus } from '@/app/api/admin/bootstrap/status/route';
import { GET as getConfig } from '@/app/api/config/route';
import { GET as getPublicRuntimeConfigRoute } from '@/app/api/public-runtime-config/route';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { getAdminBootstrapStateMock, getPublicRuntimeConfigMock } = vi.hoisted(() => ({
    getAdminBootstrapStateMock: vi.fn(),
    getPublicRuntimeConfigMock: vi.fn()
}));

vi.mock('@/lib/server/auth', () => ({
    getAdminBootstrapState: getAdminBootstrapStateMock
}));
vi.mock('@/lib/server/public-action-configs', () => ({
    getPublicRuntimeConfig: getPublicRuntimeConfigMock
}));

afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
});

describe('public & bootstrap config endpoint minimization', () => {
    it('GET /api/config returns only boolean availability and direct-link flag without leaking relay URLs or APP_PASSWORD', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'test-openai-key-value');
        vi.stubEnv('OPENAI_API_BASE_URL', 'https://internal-relay.example.net/v1');
        vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key-value');
        vi.stubEnv('GEMINI_API_BASE_URL', 'https://gemini-relay.example.net/v1beta');
        vi.stubEnv('SENSENOVA_API_BASE_URL', 'https://sensenova-relay.example.net/v1');
        vi.stubEnv('SEEDREAM_API_BASE_URL', 'https://seedream-relay.example.net/v3');
        vi.stubEnv('VISION_TEXT_API_BASE_URL', 'https://vision-relay.example.net/v1');
        vi.stubEnv('APP_PASSWORD', 'legacy-password-should-not-appear');
        vi.stubEnv('CLIENT_DIRECT_LINK_PRIORITY', 'true');

        const response = await getConfig();
        expect(response.status).toBe(200);
        const body = (await response.json()) as Record<string, unknown>;

        expect(body).toEqual({
            hasEnvApiKey: true,
            hasEnvGeminiApiKey: true,
            hasEnvSensenovaApiKey: false,
            hasEnvSeedreamApiKey: false,
            hasEnvPolishingPrompt: false,
            hasEnvVisionTextApiKey: false,
            hasEnvVisionTextSystemPrompt: false,
            clientDirectLinkPriority: true
        });
        expect('hasAppPassword' in body).toBe(false);
        expect('envApiBaseUrl' in body).toBe(false);
        expect('envGeminiApiBaseUrl' in body).toBe(false);
        expect('envSensenovaApiBaseUrl' in body).toBe(false);
        expect('envSeedreamApiBaseUrl' in body).toBe(false);
        expect('envVisionTextApiBaseUrl' in body).toBe(false);
        expect('envStorageMode' in body).toBe(false);
        expect(JSON.stringify(body)).not.toContain('relay.example.net');
    });

    it('GET /api/admin/bootstrap/status exposes only initialized boolean without ownerCount', async () => {
        getAdminBootstrapStateMock.mockResolvedValueOnce({ hasOwner: true, ownerCount: 3 });

        const response = await getBootstrapStatus();
        expect(response.status).toBe(200);
        const body = (await response.json()) as Record<string, unknown>;

        expect(body).toEqual({ initialized: true });
        expect('ownerCount' in body).toBe(false);
    });

    it('GET /api/public-runtime-config returns sanitized CTA config with cache header', async () => {
        getPublicRuntimeConfigMock.mockResolvedValueOnce({
            apiKeyPurchaseCta: { label: 'Get Key', url: 'https://shop.example.test' }
        });

        const response = await getPublicRuntimeConfigRoute();
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toContain('max-age=30');
        expect(await response.json()).toEqual({
            apiKeyPurchaseCta: { label: 'Get Key', url: 'https://shop.example.test' }
        });
    });
});
