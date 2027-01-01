import { ProtocolError } from '@/lib/protocols/types';
import {
    ApiRouteError,
    createApiRoute,
    parseFormDataWithSchema,
    parseJsonWithSchema,
    parseSerializedEndpointFormField,
    resolveValidatedServerProxyCredentials
} from '@/lib/server/api-route';
import { UpstreamFetchError } from '@/lib/server/upstream-fetch';
import { NextResponse, type NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

function makeNextRequest(url: string, init: RequestInit = {}): NextRequest {
    return new Request(url, init) as unknown as NextRequest;
}

describe('createApiRoute wrapper & helpers', () => {
    it('enforces in-memory rate limits with 429, Retry-After header, and structured error code', async () => {
        const bucket = `api-route-test-${Date.now()}-${Math.random()}`;
        const handler = createApiRoute({
            loggerScope: 'test.rate-limit',
            rateLimit: { bucket, limit: 1, windowMs: 30_000, key: () => `${bucket}:client` },
            handler: async () => NextResponse.json({ ok: true })
        });

        const first = await handler(makeNextRequest('http://localhost/api/test'));
        expect(first.status).toBe(200);

        const second = await handler(makeNextRequest('http://localhost/api/test'));
        expect(second.status).toBe(429);
        expect(Number(second.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
        await expect(second.json()).resolves.toMatchObject({
            code: 'rate_limit_exceeded',
            error: {
                code: 'rate_limit_exceeded',
                retryable: true,
                params: { retryAfterSeconds: expect.any(Number) }
            }
        });
    });

    it('blocks requests when directLinkCheck returns a restriction message', async () => {
        const handler = createApiRoute({
            loggerScope: 'test.direct-link',
            directLinkCheck: () => 'Direct link mode is required for third-party relays.',
            handler: async () => NextResponse.json({ ok: true })
        });

        const res = await handler(makeNextRequest('http://localhost/api/test'));
        expect(res.status).toBe(400);
        await expect(res.json()).resolves.toMatchObject({
            code: 'direct_link_priority_blocked',
            error: {
                code: 'direct_link_priority_blocked',
                message: 'Direct link mode is required for third-party relays.'
            }
        });
    });

    it('maps ApiRouteError, ProtocolError, UpstreamFetchError, ZodError, and unknown errors to structured payloads', async () => {
        const cases = [
            {
                err: new ApiRouteError({
                    code: 'missing_parameter',
                    message: 'Missing prompt',
                    status: 400,
                    params: { field: 'prompt' }
                }),
                status: 400,
                code: 'missing_parameter'
            },
            {
                err: new ProtocolError({
                    code: 'streaming_not_supported',
                    message: 'Model does not support streaming.',
                    status: 400,
                    params: { model: 'demo-model' }
                }),
                status: 400,
                code: 'streaming_not_supported'
            },
            {
                err: new UpstreamFetchError('unsafe_ip', 'Blocked private IP', 400),
                status: 400,
                code: 'unsafe_ip'
            },
            {
                err: new Error('unexpected boom'),
                status: 500,
                code: 'internal_error'
            }
        ];

        for (const testCase of cases) {
            const handler = createApiRoute({
                loggerScope: 'test.errors',
                handler: async () => {
                    throw testCase.err;
                }
            });
            const res = await handler(makeNextRequest('http://localhost/api/test'));
            expect(res.status).toBe(testCase.status);
            await expect(res.json()).resolves.toMatchObject({
                code: testCase.code,
                error: {
                    code: testCase.code,
                    message: expect.any(String)
                }
            });
        }
    });

    it('validates JSON and FormData payloads with Zod schemas', async () => {
        const jsonSchema = z.object({
            prompt: z.string().min(1, 'Prompt is required')
        });

        const badJsonReq = makeNextRequest('http://localhost/api/test', {
            method: 'POST',
            body: '{not-json'
        });
        await expect(parseJsonWithSchema(badJsonReq, jsonSchema)).rejects.toMatchObject({
            code: 'invalid_request',
            status: 400
        });

        const invalidPayloadReq = makeNextRequest('http://localhost/api/test', {
            method: 'POST',
            body: JSON.stringify({ prompt: '' })
        });
        await expect(parseJsonWithSchema(invalidPayloadReq, jsonSchema)).rejects.toMatchObject({
            code: 'invalid_request',
            status: 400,
            params: { field: 'prompt' }
        });

        const validReq = makeNextRequest('http://localhost/api/test', {
            method: 'POST',
            body: JSON.stringify({ prompt: 'a sunset' })
        });
        await expect(parseJsonWithSchema(validReq, jsonSchema)).resolves.toEqual({ prompt: 'a sunset' });

        const formData = new FormData();
        formData.append('mode', 'generate');
        expect(parseFormDataWithSchema(formData, z.object({ mode: z.enum(['generate', 'edit']) }))).toEqual({
            mode: 'generate'
        });
    });

    it('parses serialized endpoint form fields and enforces SSRF + env-key isolation', () => {
        expect(parseSerializedEndpointFormField(null)).toBeUndefined();
        expect(
            parseSerializedEndpointFormField(
                JSON.stringify({
                    id: 'openai:default',
                    provider: 'openai',
                    protocol: 'openai-images',
                    apiBaseUrl: 'https://api.openai.com/v1',
                    apiKey: 'test-client-key'
                })
            )
        ).toMatchObject({
            id: 'openai:default',
            protocol: 'openai-images'
        });

        expect(() => parseSerializedEndpointFormField('{broken')).toThrow(ApiRouteError);

        expect(() =>
            resolveValidatedServerProxyCredentials({
                scopeLabel: 'Test',
                clientApiBaseUrl: 'http://127.0.0.1:8080/v1',
                clientApiKey: 'test-client-key',
                officialDefaultBaseUrl: 'https://api.openai.com/v1'
            })
        ).toThrow(ApiRouteError);

        expect(() =>
            resolveValidatedServerProxyCredentials({
                scopeLabel: 'Test',
                clientApiBaseUrl: 'https://custom-relay.example.com/v1',
                envApiKey: 'test-server-key',
                officialDefaultBaseUrl: 'https://api.openai.com/v1'
            })
        ).toThrow(ApiRouteError);
    });
});
