import { convertFileSrc as tauriConvertFileSrc } from '@tauri-apps/api/core';
import type { MouseEventHandler } from 'react';

type TauriCoreApi = {
    invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
    Channel: new <T>() => { onmessage: ((value: T) => void) | null };
};

type TauriClipboardManagerApi = {
    writeText: (text: string) => Promise<void>;
    readImage: () => Promise<{
        size: () => Promise<{ width: number; height: number }>;
        rgba: () => Promise<number[] | Uint8Array>;
    }>;
};

export type DesktopUpdateDownloadEvent =
    | {
          event: 'Started';
          data: {
              contentLength?: number;
          };
      }
    | {
          event: 'Progress';
          data: {
              chunkLength: number;
          };
      }
    | {
          event: 'Finished';
      };

export type DesktopUpdate = {
    currentVersion: string;
    version: string;
    date?: string;
    body?: string;
    downloadAndInstall: (onEvent?: (event: DesktopUpdateDownloadEvent) => void) => Promise<void>;
};

type TauriUpdaterApi = {
    check: (options?: { timeout?: number }) => Promise<DesktopUpdate | null>;
};

type TauriProcessApi = {
    relaunch: () => Promise<void>;
};

type TauriWindow = Window & {
    __TAURI_INTERNALS__?: unknown;
};

export type DesktopSecretKeyPrefix = 'provider_api_key:' | 's3_secret:' | 'proxy_credential:';

export const DESKTOP_PROVIDER_API_KEY_PREFIX: DesktopSecretKeyPrefix = 'provider_api_key:';
export const DESKTOP_S3_SECRET_PREFIX: DesktopSecretKeyPrefix = 's3_secret:';
export const DESKTOP_PROXY_CREDENTIAL_PREFIX: DesktopSecretKeyPrefix = 'proxy_credential:';
export const DESKTOP_PROXY_CREDENTIAL_SECRET_KEY = `${DESKTOP_PROXY_CREDENTIAL_PREFIX}desktop`;

const MAX_EXTERNAL_URL_BYTES = 8192;
const CONTROL_OR_WHITESPACE_PATTERN = /[\u0000-\u001F\u007F\s]/;

let tauriCorePromise: Promise<TauriCoreApi> | null = null;
let tauriClipboardManagerPromise: Promise<TauriClipboardManagerApi> | null = null;
let tauriUpdaterPromise: Promise<TauriUpdaterApi> | null = null;
let tauriProcessPromise: Promise<TauriProcessApi> | null = null;

export function isTauriDesktop(): boolean {
    if (typeof window === 'undefined') return false;
    const tauriWindow: TauriWindow = window;
    return tauriWindow.__TAURI_INTERNALS__ !== undefined;
}

export function convertDesktopFileSrc(filePath: string, protocol = 'asset'): string {
    if (!isTauriDesktop()) return filePath;
    return tauriConvertFileSrc(filePath, protocol);
}

export function toDesktopSecretKeySuffix(raw: string): string {
    const sanitized = raw
        .trim()
        .replace(/\.{2,}/g, '_')
        .replace(/[^A-Za-z0-9._@:-]+/g, '_')
        .replace(/_{2,}/g, '_')
        .slice(0, 120);
    return sanitized || 'default';
}

export function buildDesktopProviderApiKeySecretKey(endpointId: string): string {
    return `${DESKTOP_PROVIDER_API_KEY_PREFIX}${toDesktopSecretKeySuffix(endpointId)}`;
}

export function buildDesktopS3SecretKey(profileId: string): string {
    return `${DESKTOP_S3_SECRET_PREFIX}${toDesktopSecretKeySuffix(profileId || 'default')}`;
}

export function validateExternalHttpUrl(rawUrl: string): string {
    if (
        typeof rawUrl !== 'string' ||
        rawUrl.length === 0 ||
        rawUrl.length > MAX_EXTERNAL_URL_BYTES ||
        rawUrl !== rawUrl.trim() ||
        CONTROL_OR_WHITESPACE_PATTERN.test(rawUrl)
    ) {
        throw new Error('open_external_url_invalid_url');
    }

    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        throw new Error('open_external_url_invalid_url');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('open_external_url_disallowed_scheme');
    }

    if (!parsed.hostname) {
        throw new Error('open_external_url_missing_host');
    }

    if (parsed.username || parsed.password) {
        throw new Error('open_external_url_credentials_disallowed');
    }

    return parsed.toString();
}

async function loadTauriCore(): Promise<TauriCoreApi> {
    if (!tauriCorePromise) {
        tauriCorePromise = import('@tauri-apps/api/core');
    }
    return tauriCorePromise;
}

async function loadTauriClipboardManager(): Promise<TauriClipboardManagerApi> {
    if (!tauriClipboardManagerPromise) {
        tauriClipboardManagerPromise = import('@tauri-apps/plugin-clipboard-manager');
    }
    return tauriClipboardManagerPromise;
}

async function loadTauriUpdater(): Promise<TauriUpdaterApi> {
    if (!tauriUpdaterPromise) {
        tauriUpdaterPromise = import('@tauri-apps/plugin-updater');
    }
    return tauriUpdaterPromise;
}

async function loadTauriProcess(): Promise<TauriProcessApi> {
    if (!tauriProcessPromise) {
        tauriProcessPromise = import('@tauri-apps/plugin-process');
    }
    return tauriProcessPromise;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
    if (isTauriDesktop()) {
        try {
            const { writeText } = await loadTauriClipboardManager();
            await writeText(text);
            return true;
        } catch (error) {
            console.warn('Tauri clipboard copy failed, trying web clipboard fallback.', error);
        }
    }

    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch (error) {
        console.warn('Clipboard API copy failed, trying fallback.', error);
    }

    if (typeof document === 'undefined') return false;

    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.left = '-9999px';
    textArea.style.top = '0';
    document.body.appendChild(textArea);
    textArea.select();

    try {
        return document.execCommand('copy');
    } catch (error) {
        console.error('Fallback clipboard copy failed.', error);
        return false;
    } finally {
        textArea.remove();
    }
}

export async function readDesktopClipboardImageFile(filename = 'clipboard-image.png'): Promise<File | null> {
    if (!isTauriDesktop()) return null;

    try {
        const { readImage } = await loadTauriClipboardManager();
        const clipboardImage = await readImage();
        const { width, height } = await clipboardImage.size();
        const rgba = await clipboardImage.rgba();
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext('2d');
        if (!context) return null;

        const imageData = new ImageData(new Uint8ClampedArray(rgba), width, height);
        context.putImageData(imageData, 0, 0);

        const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob((value) => resolve(value), 'image/png');
        });
        if (!blob) return null;

        return new File([blob], filename, { type: 'image/png' });
    } catch (error) {
        console.warn('Failed to read desktop clipboard image:', error);
        return null;
    }
}

export async function openExternalUrl(url: string): Promise<void> {
    const validatedUrl = validateExternalHttpUrl(url);

    if (isTauriDesktop()) {
        await invokeDesktopCommand<void>('open_external_url', { url: validatedUrl });
        return;
    }

    if (typeof window === 'undefined') return;
    window.open(validatedUrl, '_blank', 'noopener,noreferrer');
}

export function handleExternalLinkClick(url: string): MouseEventHandler<HTMLAnchorElement> {
    return (event) => {
        if (!isTauriDesktop()) return;

        event.preventDefault();
        openExternalUrl(url).catch((error) => {
            console.error('Failed to open external URL.', error);
        });
    };
}

export async function invokeDesktopCommand<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (!isTauriDesktop()) {
        throw new Error('当前运行环境不是 Tauri 桌面端。');
    }

    const { invoke } = await loadTauriCore();
    return invoke<T>(command, args);
}

export async function invokeDesktopStreamingCommand<T>(
    command: string,
    args: Record<string, unknown>,
    onEvent: (event: T) => void
): Promise<void> {
    if (!isTauriDesktop()) {
        throw new Error('当前运行环境不是 Tauri 桌面端。');
    }

    const { invoke, Channel } = await loadTauriCore();
    const channel = new Channel<T>();
    channel.onmessage = onEvent;

    await invoke<void>(command, { ...args, channel });
}

export async function desktopSecretStoreGet(key: string): Promise<string | null> {
    if (!isTauriDesktop()) return null;
    const result = await invokeDesktopCommand<string | null>('secret_store_get', { key });
    return typeof result === 'string' && result.length > 0 ? result : null;
}

export async function desktopSecretStoreSet(key: string, value: string): Promise<void> {
    if (!isTauriDesktop()) return;
    await invokeDesktopCommand<void>('secret_store_set', { key, value });
}

export async function desktopSecretStoreDelete(key: string): Promise<void> {
    if (!isTauriDesktop()) return;
    await invokeDesktopCommand<void>('secret_store_delete', { key });
}

export async function desktopSecretStoreClearPrefix(prefix: DesktopSecretKeyPrefix | string): Promise<void> {
    if (!isTauriDesktop()) return;
    await invokeDesktopCommand<void>('secret_store_clear_prefix', { prefix });
}

export async function getDefaultImageStorageDir(): Promise<string> {
    return invokeDesktopCommand<string>('get_default_image_storage_dir');
}

export async function getAuthorizedImageStorageDir(): Promise<string | null> {
    if (!isTauriDesktop()) return null;
    const result = await invokeDesktopCommand<string | null>('get_authorized_image_storage_dir');
    return typeof result === 'string' && result.trim() ? result.trim() : null;
}

export async function setAuthorizedImageStorageDir(path: string | null): Promise<string | null> {
    const trimmed = typeof path === 'string' ? path.trim() : '';
    const result = await invokeDesktopCommand<string | null>('set_authorized_image_storage_dir', {
        path: trimmed ? trimmed : null
    });
    return typeof result === 'string' && result.trim() ? result.trim() : null;
}

export async function checkDesktopUpdate(): Promise<DesktopUpdate | null> {
    if (!isTauriDesktop()) {
        throw new Error('当前运行环境不是 Tauri 桌面端。');
    }

    const { check } = await loadTauriUpdater();
    return check({ timeout: 15_000 });
}

export async function installDesktopUpdate(
    update: DesktopUpdate,
    onEvent?: (event: DesktopUpdateDownloadEvent) => void
): Promise<void> {
    if (!isTauriDesktop()) {
        throw new Error('当前运行环境不是 Tauri 桌面端。');
    }

    await update.downloadAndInstall(onEvent);
}

export async function relaunchDesktopApp(): Promise<void> {
    if (!isTauriDesktop()) {
        throw new Error('当前运行环境不是 Tauri 桌面端。');
    }

    const { relaunch } = await loadTauriProcess();
    await relaunch();
}
