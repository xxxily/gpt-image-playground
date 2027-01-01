import { describe, expect, it } from 'vitest';
import {
    getForwardedRequestOrigin,
    getHeadersPublicOrigin,
    getRequestPublicOrigin,
    getTrustedMutationOrigins,
    parseConfiguredOrigins
} from './request-origin';

describe('server request origin helpers', () => {
    it('ignores X-Forwarded-Host unless TRUST_PROXY_HEADERS=true and origin is allowlisted', () => {
        const spoofedRequest = new Request('http://127.0.0.1:3000/api/share/short-links', {
            headers: {
                host: '127.0.0.1:3000',
                'x-forwarded-host': 'evil.example',
                'x-forwarded-proto': 'https'
            }
        });

        expect(getForwardedRequestOrigin(spoofedRequest.headers, spoofedRequest.url, {})).toBeNull();
        expect(getRequestPublicOrigin(spoofedRequest, {})).toBe('http://127.0.0.1:3000');
        expect(
            getRequestPublicOrigin(spoofedRequest, {
                TRUST_PROXY_HEADERS: 'true',
                PUBLIC_ALLOWED_ORIGINS: 'https://img-playground.anzz.site'
            })
        ).toBe('https://img-playground.anzz.site');
        expect(
            getTrustedMutationOrigins(spoofedRequest, [], {
                TRUST_PROXY_HEADERS: 'true',
                PUBLIC_ALLOWED_ORIGINS: 'https://img-playground.anzz.site'
            }).has('https://evil.example')
        ).toBe(false);
    });

    it('accepts forwarded host and proto when TRUST_PROXY_HEADERS=true and allowlisted', () => {
        const request = new Request('http://127.0.0.1:3000/api/share/short-links', {
            headers: {
                host: '127.0.0.1:3000',
                'x-forwarded-host': 'i.anzz.site',
                'x-forwarded-proto': 'https'
            }
        });
        const env = {
            TRUST_PROXY_HEADERS: 'true',
            AUTH_TRUSTED_ORIGINS: 'https://i.anzz.site'
        };

        expect(getRequestPublicOrigin(request, env)).toBe('https://i.anzz.site');
    });

    it('does not inherit an internal http protocol for a public host when proxy headers are trusted', () => {
        const origin = getForwardedRequestOrigin(
            new Headers({
                host: '127.0.0.1:3000',
                'x-forwarded-host': 'i.anzz.site'
            }),
            'http://127.0.0.1:3000/api/admin/login',
            {
                TRUST_PROXY_HEADERS: 'true',
                AUTH_TRUSTED_ORIGINS: 'https://i.anzz.site'
            }
        );

        expect(origin).toBe('https://i.anzz.site');
    });

    it('uses host headers before origin headers when deriving auth origin from server component headers', () => {
        const headers = new Headers({
            host: 'i.anzz.site',
            origin: 'https://img-playground.anzz.site'
        });

        expect(getHeadersPublicOrigin(headers, 'http://localhost:3000', {})).toBe('https://i.anzz.site');
    });

    it('parses comma or whitespace separated configured origins', () => {
        expect(parseConfiguredOrigins(['https://img-playground.anzz.site, https://i.anzz.site  docs.example'])).toEqual([
            'https://img-playground.anzz.site',
            'https://i.anzz.site',
            'https://docs.example'
        ]);
    });
});
