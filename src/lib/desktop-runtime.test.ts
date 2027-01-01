import {
    buildDesktopProviderApiKeySecretKey,
    buildDesktopS3SecretKey,
    checkDesktopUpdate,
    convertDesktopFileSrc,
    DESKTOP_PROVIDER_API_KEY_PREFIX,
    desktopSecretStoreClearPrefix,
    desktopSecretStoreDelete,
    desktopSecretStoreGet,
    desktopSecretStoreSet,
    getAuthorizedImageStorageDir,
    getDefaultImageStorageDir,
    installDesktopUpdate,
    invokeDesktopCommand,
    invokeDesktopStreamingCommand,
    isTauriDesktop,
    openExternalUrl,
    relaunchDesktopApp,
    setAuthorizedImageStorageDir,
    toDesktopSecretKeySuffix,
    validateExternalHttpUrl,
    type DesktopUpdate,
    type DesktopUpdateDownloadEvent
} from './desktop-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';

type MockChannel = {
    onmessage: ((value: unknown) => void) | null;
};

const tauriMocks = vi.hoisted(() => ({
    invoke: vi.fn(),
    convertFileSrc: vi.fn((filePath: string, protocol = 'asset') => `${protocol}://localhost/${encodeURIComponent(filePath)}`),
    checkUpdate: vi.fn(),
    relaunch: vi.fn(),
    channels: [] as MockChannel[]
}));

vi.mock('@tauri-apps/api/core', () => ({
    invoke: tauriMocks.invoke,
    convertFileSrc: tauriMocks.convertFileSrc,
    Channel: class {
        onmessage: ((value: unknown) => void) | null = null;

        constructor() {
            tauriMocks.channels.push(this);
        }
    }
}));

vi.mock('@tauri-apps/plugin-updater', () => ({
    check: tauriMocks.checkUpdate
}));

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: tauriMocks.relaunch
}));

function stubTauriWindow() {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
}

function getChannel(value: unknown): MockChannel | null {
    if (typeof value !== 'object' || value === null || !('onmessage' in value)) return null;
    const channel = value as { onmessage?: unknown };
    if (channel.onmessage === null) return { onmessage: null };
    if (typeof channel.onmessage !== 'function') return null;
    const onmessage = channel.onmessage as (value: unknown) => void;
    return { onmessage };
}

afterEach(() => {
    tauriMocks.invoke.mockReset();
    tauriMocks.convertFileSrc.mockClear();
    tauriMocks.checkUpdate.mockReset();
    tauriMocks.relaunch.mockReset();
    tauriMocks.channels.length = 0;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('isTauriDesktop', () => {
    it('returns false when __TAURI_INTERNALS__ is not present', () => {
        delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
        expect(isTauriDesktop()).toBe(false);
    });

    it('returns false in a non-browser environment (no window)', async () => {
        const result = isTauriDesktop();
        expect(result).toBe(false);
    });

    it('returns true when Tauri internals are present on window', () => {
        stubTauriWindow();
        expect(isTauriDesktop()).toBe(true);
    });
});

describe('convertDesktopFileSrc', () => {
    it('returns the original path unchanged on Web', () => {
        expect(convertDesktopFileSrc('/tmp/image.png')).toBe('/tmp/image.png');
        expect(tauriMocks.convertFileSrc).not.toHaveBeenCalled();
    });

    it('delegates to @tauri-apps/api/core convertFileSrc on Tauri desktop', () => {
        stubTauriWindow();
        expect(convertDesktopFileSrc('/tmp/image.png')).toBe('asset://localhost/%2Ftmp%2Fimage.png');
        expect(tauriMocks.convertFileSrc).toHaveBeenCalledWith('/tmp/image.png', 'asset');
    });
});

describe('validateExternalHttpUrl & openExternalUrl', () => {
    it('accepts valid http and https URLs and rejects unsafe schemes or credentials', () => {
        expect(validateExternalHttpUrl('https://example.com/docs?a=1#top')).toBe('https://example.com/docs?a=1#top');
        expect(validateExternalHttpUrl('http://example.com:8080/path')).toBe('http://example.com:8080/path');

        for (const badUrl of [
            '',
            '  https://example.com',
            'file:///etc/passwd',
            'javascript:alert(1)',
            'ftp://example.com/file',
            'tauri://localhost/index.html',
            'https://user:pass@example.com/',
            'https://example.com/has space'
        ]) {
            expect(() => validateExternalHttpUrl(badUrl)).toThrow();
        }
    });

    it('opens validated http(s) URLs with window.open on Web', async () => {
        const openSpy = vi.fn();
        vi.stubGlobal('window', { open: openSpy });

        await openExternalUrl('https://example.com/release');
        expect(openSpy).toHaveBeenCalledWith('https://example.com/release', '_blank', 'noopener,noreferrer');
        expect(tauriMocks.invoke).not.toHaveBeenCalled();

        await expect(openExternalUrl('file:///etc/passwd')).rejects.toThrow('open_external_url_disallowed_scheme');
        expect(openSpy).toHaveBeenCalledTimes(1);
    });

    it('invokes Rust open_external_url command on Tauri desktop', async () => {
        stubTauriWindow();
        tauriMocks.invoke.mockResolvedValueOnce(undefined);

        await openExternalUrl('https://github.com/xxxily/gpt-image-playground');
        expect(tauriMocks.invoke).toHaveBeenCalledWith('open_external_url', {
            url: 'https://github.com/xxxily/gpt-image-playground'
        });

        await expect(openExternalUrl('javascript:alert(1)')).rejects.toThrow('open_external_url_disallowed_scheme');
        expect(tauriMocks.invoke).toHaveBeenCalledTimes(1);
    });
});

describe('OS Keyring secret store IPC helpers', () => {
    it('sanitizes key suffixes safely and constructs namespace keys', () => {
        expect(toDesktopSecretKeySuffix('openai:default')).toBe('openai:default');
        expect(toDesktopSecretKeySuffix('bad/../path with spaces')).toBe('bad_path_with_spaces');
        expect(buildDesktopProviderApiKeySecretKey('openai:relay')).toBe('provider_api_key:openai:relay');
        expect(buildDesktopS3SecretKey('work-profile')).toBe('s3_secret:work-profile');
    });

    it('no-ops cleanly on Web without invoking Tauri IPC', async () => {
        expect(await desktopSecretStoreGet('provider_api_key:openai:default')).toBeNull();
        await desktopSecretStoreSet('provider_api_key:openai:default', 'sk-1');
        await desktopSecretStoreDelete('provider_api_key:openai:default');
        await desktopSecretStoreClearPrefix(DESKTOP_PROVIDER_API_KEY_PREFIX);
        expect(tauriMocks.invoke).not.toHaveBeenCalled();
    });

    it('delegates secret store operations to Rust commands on Tauri desktop', async () => {
        stubTauriWindow();
        tauriMocks.invoke
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce('sk-secret')
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(undefined);

        await desktopSecretStoreSet('provider_api_key:openai:default', 'sk-secret');
        expect(await desktopSecretStoreGet('provider_api_key:openai:default')).toBe('sk-secret');
        await desktopSecretStoreDelete('provider_api_key:openai:default');
        await desktopSecretStoreClearPrefix(DESKTOP_PROVIDER_API_KEY_PREFIX);

        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(1, 'secret_store_set', {
            key: 'provider_api_key:openai:default',
            value: 'sk-secret'
        });
        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(2, 'secret_store_get', {
            key: 'provider_api_key:openai:default'
        });
        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(3, 'secret_store_delete', {
            key: 'provider_api_key:openai:default'
        });
        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(4, 'secret_store_clear_prefix', {
            prefix: 'provider_api_key:'
        });
    });
});

describe('authorized desktop image storage directory IPC helpers', () => {
    it('returns null on Web for getAuthorizedImageStorageDir', async () => {
        expect(await getAuthorizedImageStorageDir()).toBeNull();
        expect(tauriMocks.invoke).not.toHaveBeenCalled();
    });

    it('invokes Rust default/get/set authorized image storage dir commands on Tauri desktop', async () => {
        stubTauriWindow();
        tauriMocks.invoke
            .mockResolvedValueOnce('/Users/demo/Library/Application Support/app/generated-images')
            .mockResolvedValueOnce('/Users/demo/Pictures/gen')
            .mockResolvedValueOnce('/Users/demo/Pictures/custom')
            .mockResolvedValueOnce(null);

        expect(await getDefaultImageStorageDir()).toBe('/Users/demo/Library/Application Support/app/generated-images');
        expect(await getAuthorizedImageStorageDir()).toBe('/Users/demo/Pictures/gen');
        expect(await setAuthorizedImageStorageDir('  /Users/demo/Pictures/custom  ')).toBe('/Users/demo/Pictures/custom');
        expect(await setAuthorizedImageStorageDir('   ')).toBeNull();

        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(1, 'get_default_image_storage_dir', undefined);
        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(2, 'get_authorized_image_storage_dir', undefined);
        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(3, 'set_authorized_image_storage_dir', {
            path: '/Users/demo/Pictures/custom'
        });
        expect(tauriMocks.invoke).toHaveBeenNthCalledWith(4, 'set_authorized_image_storage_dir', {
            path: null
        });
    });
});

describe('invokeDesktopCommand', () => {
    it('throws when not in Tauri desktop environment', async () => {
        delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
        await expect(invokeDesktopCommand('proxy_images', {})).rejects.toThrow('当前运行环境不是 Tauri 桌面端');
    });

    it('invokes a Tauri command with the provided args', async () => {
        stubTauriWindow();
        tauriMocks.invoke.mockResolvedValueOnce({ ok: true });

        await expect(invokeDesktopCommand('proxy_images', { request: { model: 'gpt-image-2' } })).resolves.toEqual({
            ok: true
        });

        expect(tauriMocks.invoke).toHaveBeenCalledWith('proxy_images', { request: { model: 'gpt-image-2' } });
    });
});

describe('invokeDesktopStreamingCommand', () => {
    it('throws when not in Tauri desktop environment', async () => {
        delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
        await expect(invokeDesktopStreamingCommand('proxy_images_streaming', {}, () => {})).rejects.toThrow(
            '当前运行环境不是 Tauri 桌面端'
        );
    });

    it('passes a Channel to Tauri and forwards channel messages', async () => {
        stubTauriWindow();
        const events: unknown[] = [];

        tauriMocks.invoke.mockImplementationOnce((_command: string, args?: Record<string, unknown>) => {
            const channel = getChannel(args?.channel);
            channel?.onmessage?.({ eventType: 'image_generation.partial_image', data: { b64_json: 'abc' } });
            return Promise.resolve(undefined);
        });

        await invokeDesktopStreamingCommand(
            'proxy_images_streaming',
            { request: { enableStreaming: true } },
            (event) => {
                events.push(event);
            }
        );

        expect(tauriMocks.channels).toHaveLength(1);
        expect(tauriMocks.invoke).toHaveBeenCalledWith('proxy_images_streaming', {
            request: { enableStreaming: true },
            channel: tauriMocks.channels[0]
        });
        expect(events).toEqual([{ eventType: 'image_generation.partial_image', data: { b64_json: 'abc' } }]);
    });
});

describe('checkDesktopUpdate', () => {
    it('throws when not in Tauri desktop environment', async () => {
        delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
        await expect(checkDesktopUpdate()).rejects.toThrow('当前运行环境不是 Tauri 桌面端');
    });

    it('checks for an update through the Tauri updater plugin', async () => {
        stubTauriWindow();
        const update = {
            currentVersion: '1.0.0',
            version: '1.1.0',
            downloadAndInstall: vi.fn()
        } satisfies DesktopUpdate;

        tauriMocks.checkUpdate.mockResolvedValueOnce(update);

        await expect(checkDesktopUpdate()).resolves.toBe(update);
        expect(tauriMocks.checkUpdate).toHaveBeenCalledWith({ timeout: 15_000 });
    });
});

describe('installDesktopUpdate', () => {
    it('throws when not in Tauri desktop environment', async () => {
        delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
        const update = {
            currentVersion: '1.0.0',
            version: '1.1.0',
            downloadAndInstall: vi.fn()
        } satisfies DesktopUpdate;

        await expect(installDesktopUpdate(update)).rejects.toThrow('当前运行环境不是 Tauri 桌面端');
    });

    it('downloads and installs an update with progress events', async () => {
        stubTauriWindow();
        const events: unknown[] = [];
        const update = {
            currentVersion: '1.0.0',
            version: '1.1.0',
            downloadAndInstall: vi.fn(async (onEvent?: (event: DesktopUpdateDownloadEvent) => void) => {
                onEvent?.({ event: 'Finished' });
            })
        } satisfies DesktopUpdate;

        await installDesktopUpdate(update, (event) => events.push(event));

        expect(update.downloadAndInstall).toHaveBeenCalledTimes(1);
        expect(events).toEqual([{ event: 'Finished' }]);
    });
});

describe('relaunchDesktopApp', () => {
    it('throws when not in Tauri desktop environment', async () => {
        delete (globalThis as Record<string, unknown>).__TAURI_INTERNALS__;
        await expect(relaunchDesktopApp()).rejects.toThrow('当前运行环境不是 Tauri 桌面端');
    });

    it('relaunches through the Tauri process plugin', async () => {
        stubTauriWindow();
        tauriMocks.relaunch.mockResolvedValueOnce(undefined);

        await relaunchDesktopApp();

        expect(tauriMocks.relaunch).toHaveBeenCalledTimes(1);
    });
});
