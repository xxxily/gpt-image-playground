import { validatePublicHttpUrl } from '@/lib/server-url-safety';

export const MAX_IMAGE_PROXY_BYTES = 30 * 1024 * 1024;

export function parseRemoteImageUrl(rawUrl: string | null): URL | string {
    if (!rawUrl || rawUrl.length > 8192) return '缺少或无效的图片 URL。';

    const safety = validatePublicHttpUrl(rawUrl, {
        allowImplicitHttps: false,
        allowedProtocols: ['https:', 'http:'],
        allowedPorts: ['80', '443'],
        maxLength: 8192
    });
    if (!safety.ok) {
        return safety.reason;
    }

    try {
        return new URL(rawUrl);
    } catch {
        return '图片 URL 格式无效。';
    }
}
