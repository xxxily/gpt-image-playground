import {
    isBlockedHostname,
    isPublicNetworkAddress,
    validatePublicHttpBaseUrl,
    validatePublicHttpUrl
} from './server-url-safety';
import { describe, expect, it } from 'vitest';

describe('validatePublicHttpBaseUrl', () => {
    it('allows public http and https API endpoints', () => {
        expect(validatePublicHttpBaseUrl('https://api.example.com/v1')).toEqual({
            ok: true,
            normalizedUrl: 'https://api.example.com/v1'
        });
        expect(validatePublicHttpBaseUrl('relay.example.com/v1')).toEqual({
            ok: true,
            normalizedUrl: 'https://relay.example.com/v1'
        });
    });

    it('rejects non-http protocols and embedded credentials', () => {
        expect(validatePublicHttpBaseUrl('file:///etc/passwd').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('gopher://127.0.0.1:6379/_INFO').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('https://user:pass@api.example.com/v1').ok).toBe(false);
    });

    it('rejects localhost, metadata, and internal hostnames', () => {
        expect(validatePublicHttpBaseUrl('http://localhost:3000/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://localhost.:3000/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://sub.localhost/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://metadata.google.internal/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://metadata.goog/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://service.internal/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://printer.local/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://nas.lan/v1').ok).toBe(false);
        expect(isBlockedHostname('localhost')).toBe(true);
        expect(isBlockedHostname('api.openai.com')).toBe(false);
    });

    it('rejects private, loopback, link-local, and reserved IPv4 ranges', () => {
        expect(validatePublicHttpBaseUrl('http://0.0.0.0/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://127.0.0.1/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://10.0.0.5/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://100.64.0.1/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://172.16.0.5/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://192.168.1.10/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://169.254.169.254/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://224.0.0.1/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://240.0.0.1/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://198.18.0.1/v1').ok).toBe(false);
        expect(validatePublicHttpBaseUrl('http://203.0.113.10/v1').ok).toBe(false);
    });

    it('rejects loopback, private, NAT64, site-local, multicast, and reserved IPv6 ranges', () => {
        const blockedIpv6Urls = [
            'http://[::]/v1',
            'http://[::1]/v1',
            'http://[::127.0.0.1]/v1',
            'http://[::ffff:127.0.0.1]/v1',
            'http://[::ffff:169.254.169.254]/v1',
            'http://[::ffff:0:127.0.0.1]/v1',
            'http://[64:ff9b::7f00:1]/v1',
            'http://[64:ff9b::a9fe:a9fe]/v1',
            'http://[64:ff9b:1::1]/v1',
            'http://[100::1]/v1',
            'http://[2001::1]/v1',
            'http://[2001:db8::1]/v1',
            'http://[2002:7f00:1::]/v1',
            'http://[fc00::1]/v1',
            'http://[fd00::1]/v1',
            'http://[fe80::1]/v1',
            'http://[fec0::1]/v1',
            'http://[ff02::1]/v1'
        ];
        for (const url of blockedIpv6Urls) {
            expect(validatePublicHttpBaseUrl(url).ok, url).toBe(false);
        }
    });

    it('identifies only globally routable literal addresses as public', () => {
        expect(isPublicNetworkAddress('8.8.8.8')).toBe(true);
        expect(isPublicNetworkAddress('2606:4700:4700::1111')).toBe(true);
        expect(isPublicNetworkAddress('192.0.2.1')).toBe(false);
        expect(isPublicNetworkAddress('::ffff:127.0.0.1')).toBe(false);
        expect(isPublicNetworkAddress('::ffff:8.8.8.8')).toBe(false);
        expect(isPublicNetworkAddress('64:ff9b::7f00:1')).toBe(false);
        expect(isPublicNetworkAddress('64:ff9b:1::1')).toBe(false);
        expect(isPublicNetworkAddress('fec0::1')).toBe(false);
        expect(isPublicNetworkAddress('fe80::1%en0')).toBe(false);
        expect(isPublicNetworkAddress('ff02::1')).toBe(false);
        expect(isPublicNetworkAddress('2002::1')).toBe(false);
        expect(isPublicNetworkAddress('not-an-ip')).toBe(false);
    });

    it('enforces explicit protocols and port allowlists in validatePublicHttpUrl', () => {
        expect(
            validatePublicHttpUrl('https://cdn.example.com/video.mp4', {
                allowedProtocols: ['https:'],
                allowedPorts: ['443']
            }).ok
        ).toBe(true);
        expect(
            validatePublicHttpUrl('http://cdn.example.com/video.mp4', {
                allowedProtocols: ['https:'],
                allowedPorts: ['443']
            }).ok
        ).toBe(false);
        expect(
            validatePublicHttpUrl('https://cdn.example.com:8443/video.mp4', {
                allowedProtocols: ['https:'],
                allowedPorts: ['443']
            }).ok
        ).toBe(false);
    });
});
