import { dashscopeVideoAdapter } from '@/lib/video-providers/dashscope-video-generation';
import { openAIVideosAdapter } from '@/lib/video-providers/openai-videos';
import {
    listRegisteredVideoAdapters,
    registerVideoAdapter
} from '@/lib/video-providers/registry';

export const SUPPORTED_VIDEO_PROTOCOLS = [
    'dashscope-video-generation',
    'openai-videos'
] as const;

export type SupportedVideoProtocol = (typeof SUPPORTED_VIDEO_PROTOCOLS)[number];

let bootstrapped = false;

export function bootstrapVideoAdapters(): void {
    if (bootstrapped) return;
    registerVideoAdapter(dashscopeVideoAdapter);
    registerVideoAdapter(openAIVideosAdapter);
    bootstrapped = true;
}

export function isVideoAdapterBootstrapped(): boolean {
    return bootstrapped;
}

export function resetVideoAdapterBootstrapForTests(): void {
    bootstrapped = false;
}

export function getBootstrappedVideoAdapters() {
    bootstrapVideoAdapters();
    return listRegisteredVideoAdapters();
}
