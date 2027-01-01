import { afterEach, describe, expect, it } from 'vitest';

import {
    SUPPORTED_VIDEO_PROTOCOLS,
    bootstrapVideoAdapters,
    getBootstrappedVideoAdapters,
    isVideoAdapterBootstrapped,
    resetVideoAdapterBootstrapForTests
} from './bootstrap';
import { clearVideoAdapterRegistry, getVideoAdapter } from './registry';

afterEach(() => {
    clearVideoAdapterRegistry();
    resetVideoAdapterBootstrapForTests();
});

describe('bootstrapVideoAdapters', () => {
    it('registers only the two real v3 video adapters', () => {
        bootstrapVideoAdapters();
        expect(isVideoAdapterBootstrapped()).toBe(true);
        expect(SUPPORTED_VIDEO_PROTOCOLS).toEqual(['dashscope-video-generation', 'openai-videos']);
        expect(getBootstrappedVideoAdapters()).toHaveLength(2);
    });

    it('is idempotent', () => {
        bootstrapVideoAdapters();
        bootstrapVideoAdapters();
        bootstrapVideoAdapters();
        expect(getBootstrappedVideoAdapters()).toHaveLength(2);
    });

    it('registers dashscope-video-generation and generic openai-videos adapters', () => {
        bootstrapVideoAdapters();
        const openAIVideos = getVideoAdapter('openai-videos');
        const wan = getVideoAdapter('dashscope-video-generation');
        expect(openAIVideos).not.toBeNull();
        expect(wan).not.toBeNull();
        expect(openAIVideos?.displayName).toBe('OpenAI-Compatible Videos (/v1/videos)');
        expect(wan?.displayName).toBe('Aliyun Wan (DashScope)');
    });

    it('does not register removed placeholder protocols', () => {
        bootstrapVideoAdapters();
        const removedPlaceholders = [
            'gemini-generate-videos',
            'vertex-ai-veo',
            'runway-api-v1',
            'luma-dream-machine',
            'minimax-video',
            'kling-api',
            'modelark-video-generation',
            'tencent-vclm',
            'tencent-tokenhub-video',
            'fal-model-api',
            'xai-imagine-video'
        ] as const;
        for (const protocol of removedPlaceholders) {
            expect(getVideoAdapter(protocol as never)).toBeNull();
        }
    });
});
