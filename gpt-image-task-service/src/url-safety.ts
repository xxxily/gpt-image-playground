import { lookup } from 'node:dns/promises';
import net, { BlockList } from 'node:net';

export type UrlSafetyResult = { ok: true; normalizedUrl: string } | { ok: false; reason: string };
export type DnsLookupAddress = { address: string; family: number };
export type DnsLookupFn = (hostname: string) => Promise<DnsLookupAddress[]>;

const BLOCKED_HOSTNAMES = new Set([
    'localhost',
    'localhost.localdomain',
    'metadata.google.internal',
    'metadata.goog'
]);

const BLOCKED_IPV4_NETWORKS = new BlockList();
for (const [address, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4]
] as const) {
    BLOCKED_IPV4_NETWORKS.addSubnet(address, prefix, 'ipv4');
}

const BLOCKED_IPV6_NETWORKS = new BlockList();
for (const [address, prefix] of [
    ['::', 96], // Unspecified (::/128), loopback (::1/128), deprecated IPv4-compatible IPv6
    ['::ffff:0:0', 96], // IPv4-mapped IPv6
    ['::ffff:0:0:0', 96], // IPv4-translated IPv6
    ['64:ff9b::', 96], // NAT64 well-known prefix
    ['64:ff9b:1::', 48], // NAT64 local-use prefix
    ['100::', 64], // Discard-only address block
    ['2001::', 32], // Teredo tunneling
    ['2001:2::', 48], // Benchmarking
    ['2001:10::', 28], // ORCHID
    ['2001:20::', 28], // ORCHIDv2
    ['2001:db8::', 32], // Documentation
    ['2002::', 16], // 6to4
    ['fc00::', 7], // Unique local addresses (ULA)
    ['fe80::', 10], // Link-local unicast (fe80:: through febf::)
    ['fec0::', 10], // Deprecated site-local (fec0:: through feff::)
    ['ff00::', 8] // Multicast
] as const) {
    BLOCKED_IPV6_NETWORKS.addSubnet(address, prefix, 'ipv6');
}

function parseHttpUrl(value: string): URL | null {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
        return new URL(trimmed);
    } catch {
        try {
            return new URL(`https://${trimmed}`);
        } catch {
            return null;
        }
    }
}

function normalizeHostname(hostname: string): string {
    return hostname
        .trim()
        .toLowerCase()
        .replace(/^\[/u, '')
        .replace(/\]$/u, '')
        .replace(/\.+$/u, '');
}

export function isPublicIpAddress(ip: string): boolean {
    const normalized = normalizeHostname(ip);
    if (!normalized || normalized.includes('%')) return false;
    const version = net.isIP(normalized);
    if (version === 4) return !BLOCKED_IPV4_NETWORKS.check(normalized, 'ipv4');
    if (version === 6) return !BLOCKED_IPV6_NETWORKS.check(normalized, 'ipv6');
    return false;
}

export function validatePublicHttpBaseUrl(value: string): UrlSafetyResult {
    const parsed = parseHttpUrl(value);
    if (!parsed) return { ok: false, reason: 'Base URL is not a valid URL.' };
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, reason: 'Base URL must use http or https.' };
    }
    if (parsed.username || parsed.password) {
        return { ok: false, reason: 'Base URL must not include credentials.' };
    }
    const hostname = normalizeHostname(parsed.hostname);
    if (!hostname) return { ok: false, reason: 'Base URL is missing a hostname.' };
    if (hostname.includes('%')) {
        return { ok: false, reason: 'Base URL must not contain an IPv6 zone identifier.' };
    }
    if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) {
        return { ok: false, reason: 'Base URL must not target localhost.' };
    }
    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4 && !isPublicIpAddress(hostname)) {
        return { ok: false, reason: 'Base URL must not target private, link-local, loopback, or reserved IPv4.' };
    }
    if (ipVersion === 6 && !isPublicIpAddress(hostname)) {
        return { ok: false, reason: 'Base URL must not target private, link-local, loopback, or reserved IPv6.' };
    }
    return { ok: true, normalizedUrl: parsed.toString().replace(/\/+$/u, '') };
}

export async function validatePublicHttpBaseUrlWithDns(
    value: string,
    lookupFn: DnsLookupFn = (hostname) => lookup(hostname, { all: true, verbatim: true })
): Promise<UrlSafetyResult> {
    const syntaxResult = validatePublicHttpBaseUrl(value);
    if (!syntaxResult.ok) return syntaxResult;

    const parsed = new URL(syntaxResult.normalizedUrl);
    const hostname = normalizeHostname(parsed.hostname);
    if (net.isIP(hostname) !== 0) {
        return syntaxResult;
    }

    let resolved: DnsLookupAddress[];
    try {
        resolved = await lookupFn(hostname);
    } catch {
        return { ok: false, reason: 'Base URL hostname could not be resolved.' };
    }

    if (!Array.isArray(resolved) || resolved.length === 0) {
        return { ok: false, reason: 'Base URL hostname did not resolve to any IP address.' };
    }

    for (const record of resolved) {
        if (!isPublicIpAddress(record.address)) {
            return {
                ok: false,
                reason: 'Base URL hostname resolved to a private, link-local, loopback, or reserved IP address.'
            };
        }
    }

    return syntaxResult;
}
