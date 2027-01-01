import { LocalFileAssetStore } from '../assets.js';
import { timingSafeStringEqual } from '../auth.js';
import { isPublicIpAddress, validatePublicHttpBaseUrl, validatePublicHttpBaseUrlWithDns } from '../url-safety.js';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('timingSafeStringEqual handles equal, unequal, different-length, and empty strings safely', () => {
    assert.equal(timingSafeStringEqual('secret-token-abc', 'secret-token-abc'), true);
    assert.equal(timingSafeStringEqual('secret-token-abc', 'secret-token-abd'), false);
    assert.equal(timingSafeStringEqual('short', 'much-longer-expected-token'), false);
    assert.equal(timingSafeStringEqual('', ''), false);
    assert.equal(timingSafeStringEqual('', 'non-empty'), false);
});

test('LocalFileAssetStore validates download tokens in constant time and enforces maxAssets and expiry', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'gpt-image-task-asset-sec-'));
    try {
        const store = new LocalFileAssetStore({ rootDir, maxAssets: 2, retentionMs: 60_000 });
        const a1 = await store.saveTextOutput({
            taskId: 't1',
            kind: 'image',
            filename: 'a1.txt',
            mimeType: 'text/plain',
            content: 'first'
        });
        const a2 = await store.saveTextOutput({
            taskId: 't2',
            kind: 'image',
            filename: 'a2.txt',
            mimeType: 'text/plain',
            content: 'second'
        });

        // Wrong token (same and different lengths) and null token are rejected.
        await assert.rejects(() => store.getDownload(a1.assetId, null), { code: 'task_not_found' });
        await assert.rejects(() => store.getDownload(a1.assetId, 'short'), { code: 'task_not_found' });
        await assert.rejects(
            () => store.getDownload(a1.assetId, `${a1.downloadToken.slice(0, -1)}0`),
            { code: 'task_not_found' }
        );

        const validDownload = await store.getDownload(a1.assetId, a1.downloadToken);
        assert.equal(validDownload.sha256, a1.sha256);

        // Saving a 3rd asset evicts the oldest (a1) to keep stored assets <= maxAssets (2).
        const a3 = await store.saveTextOutput({
            taskId: 't3',
            kind: 'image',
            filename: 'a3.txt',
            mimeType: 'text/plain',
            content: 'third'
        });
        assert.equal(store.summary().storedAssets, 2);
        assert.equal(store.summary().maxStoredAssets, 2);
        await assert.rejects(() => store.getDownload(a1.assetId, a1.downloadToken), { code: 'task_not_found' });
        assert.equal((await store.getDownload(a2.assetId, a2.downloadToken)).sha256, a2.sha256);
        assert.equal((await store.getDownload(a3.assetId, a3.downloadToken)).sha256, a3.sha256);

        // Wait briefly for best-effort unlink of evicted file.
        await new Promise((resolve) => setTimeout(resolve, 20));
        await assert.rejects(() => stat(a1.filePath));
    } finally {
        await rm(rootDir, { recursive: true, force: true });
    }
});

test('LocalFileAssetStore expires assets after retentionMs and prunes them', async () => {
    const rootDir = await mkdtemp(join(tmpdir(), 'gpt-image-task-asset-exp-'));
    try {
        const store = new LocalFileAssetStore({ rootDir, retentionMs: 20 });
        const asset = await store.saveTextOutput({
            taskId: 't-exp',
            kind: 'image',
            filename: 'exp.txt',
            mimeType: 'text/plain',
            content: 'ephemeral'
        });
        await new Promise((resolve) => setTimeout(resolve, 35));

        // Wrong token must still return task_not_found (no expiry oracle).
        await assert.rejects(() => store.getDownload(asset.assetId, 'wrong'), { code: 'task_not_found' });

        // Valid token receives asset_retention_expired and removes the entry from memory.
        await assert.rejects(() => store.getDownload(asset.assetId, asset.downloadToken), {
            code: 'asset_retention_expired'
        });
        assert.equal(store.summary().storedAssets, 0);
    } finally {
        await rm(rootDir, { recursive: true, force: true });
    }
});

test('validatePublicHttpBaseUrl blocks full IPv6 reserved ranges and private IPv4 targets', () => {
    const blockedUrls = [
        // IPv6 link-local fe80::/10 (entire block, not just fe80:)
        'http://[fe80::1]/v1',
        'http://[fe81::1]/v1',
        'http://[fe9f::1234]/v1',
        'http://[febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff]/v1',
        // IPv6 deprecated site-local fec0::/10
        'http://[fec0::1]/v1',
        'http://[feff::1]/v1',
        // IPv6 multicast ff00::/8
        'http://[ff00::1]/v1',
        'http://[ff02::1]/v1',
        'http://[ffff::1]/v1',
        // NAT64 well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48
        'http://[64:ff9b::127.0.0.1]/v1',
        'http://[64:ff9b::7f00:1]/v1',
        'http://[64:ff9b::a9fe:a9fe]/v1',
        'http://[64:ff9b:1::1]/v1',
        // 6to4 2002::/16
        'http://[2002::1]/v1',
        'http://[2002:7f00:0001::1]/v1',
        // Documentation 2001:db8::/32
        'http://[2001:db8::1]/v1',
        'http://[2001:0db8:85a3::8a2e:0370:7334]/v1',
        // Teredo 2001::/32, discard 100::/64, ULA fc00::/7
        'http://[2001::1]/v1',
        'http://[100::1]/v1',
        'http://[fc00::1]/v1',
        'http://[fd00:ec2::254]/v1',
        // Unspecified, loopback (compressed & expanded), IPv4-compatible, IPv4-mapped, IPv4-translated
        'http://[::]/v1',
        'http://[::1]/v1',
        'http://[0:0:0:0:0:0:0:1]/v1',
        'http://[::7f00:1]/v1',
        'http://[::ffff:127.0.0.1]/v1',
        'http://[::ffff:7f00:1]/v1',
        'http://[::ffff:0:127.0.0.1]/v1',
        // Private / metadata / loopback IPv4 & hostnames
        'http://127.0.0.1/v1',
        'http://169.254.169.254/latest/meta-data',
        'http://10.0.0.1/v1',
        'http://100.64.0.1/v1',
        'http://172.16.0.1/v1',
        'http://192.168.1.1/v1',
        'http://localhost./v1',
        'http://api.localhost./v1',
        'http://metadata.google.internal./',
        'https://user:pass@api.example.com/v1',
        'file:///etc/passwd'
    ];

    for (const url of blockedUrls) {
        const result = validatePublicHttpBaseUrl(url);
        assert.equal(result.ok, false, `Expected URL to be blocked: ${url}`);
    }

    assert.equal(isPublicIpAddress('fe80::1%eth0'), false);
    assert.equal(isPublicIpAddress('2606:4700:4700::1111'), true);
    assert.equal(isPublicIpAddress('1.1.1.1'), true);

    const allowedUrls = [
        'https://api.openai.com/v1',
        'https://gateway.example.com/v1',
        'https://[2606:4700:4700::1111]/v1',
        'https://1.1.1.1/v1'
    ];
    for (const url of allowedUrls) {
        const result = validatePublicHttpBaseUrl(url);
        assert.equal(result.ok, true, `Expected public URL to be allowed: ${url}`);
    }
});

test('validatePublicHttpBaseUrlWithDns blocks hostnames resolving to private or reserved IPs', async () => {
    const publicRes = await validatePublicHttpBaseUrlWithDns('https://api.example.com/v1', async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }
    ]);
    assert.equal(publicRes.ok, true);

    const mixedRes = await validatePublicHttpBaseUrlWithDns('https://rebind.example.com/v1', async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '64:ff9b::7f00:1', family: 6 }
    ]);
    assert.equal(mixedRes.ok, false);

    const linkLocalRes = await validatePublicHttpBaseUrlWithDns('https://ll.example.com/v1', async () => [
        { address: 'fe81::1', family: 6 }
    ]);
    assert.equal(linkLocalRes.ok, false);

    const failedDns = await validatePublicHttpBaseUrlWithDns('https://missing.example.com/v1', async () => {
        throw new Error('ENOTFOUND');
    });
    assert.equal(failedDns.ok, false);
});

test('Dockerfile uses Node 22 LTS, non-root USER, and defaults HOST to 127.0.0.1', async () => {
    const dockerfile = await readFile(new URL('../../Dockerfile', import.meta.url), 'utf8');
    assert.match(dockerfile, /^FROM node:22-bookworm-slim AS deps/m);
    assert.match(dockerfile, /^FROM node:22-bookworm-slim AS runtime/m);
    assert.match(dockerfile, /\bHOST=127\.0\.0\.1\b/);
    assert.match(dockerfile, /^USER tasksvc$/m);
});
