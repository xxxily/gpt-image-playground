import { describe, expect, it } from 'vitest';
import {
    calculateHistoryTotals,
    formatCostPrecise,
    formatCostShort,
    formatHistoryDuration,
    getNormalizedRect,
    isBrowserAddressableImagePath,
    rectIntersects
} from './types';
import { formatVideoDuration, getVideoPosterResult, getVideoPrimaryResult } from './video-history-section';
import type { VideoHistoryMetadata } from '@/lib/video-types';
import type { HistoryMetadata } from '@/types/history';

describe('history panel pure helpers', () => {
    it('formats durations and costs consistently', () => {
        expect(formatHistoryDuration(450)).toBe('450ms');
        expect(formatHistoryDuration(2450)).toBe('2.5s');
        expect(formatCostShort(1.239)).toBe('1.24');
        expect(formatCostPrecise(0.01234)).toBe('0.0123');
        expect(formatVideoDuration(0)).toBeNull();
        expect(formatVideoDuration(undefined)).toBeNull();
        expect(formatVideoDuration(7.6)).toBe('8s');
    });

    it('normalizes drag-selection rectangles and detects intersections accurately', () => {
        const rect = getNormalizedRect(200, 180, 100, 80);
        expect(rect).toEqual({ left: 100, top: 80, width: 100, height: 100 });

        expect(rectIntersects({ left: 120, right: 160, top: 90, bottom: 140 }, rect)).toBe(true);
        expect(rectIntersects({ left: 10, right: 99, top: 80, bottom: 180 }, rect)).toBe(false);
        expect(rectIntersects({ left: 201, right: 250, top: 80, bottom: 180 }, rect)).toBe(false);
    });

    it('identifies browser-addressable image URLs and picks primary/poster video assets', () => {
        expect(isBrowserAddressableImagePath('https://cdn.example.com/a.png')).toBe(true);
        expect(isBrowserAddressableImagePath('blob:https://app.example/123')).toBe(true);
        expect(isBrowserAddressableImagePath('data:image/png;base64,AAA')).toBe(true);
        expect(isBrowserAddressableImagePath('file:///Users/demo/out.png')).toBe(false);

        const videoItem = {
            resultAssets: [
                { kind: 'thumbnail', filename: 'thumb.jpg', storageModeUsed: 'indexeddb' },
                { kind: 'video', filename: 'clip.mp4', storageModeUsed: 'indexeddb' }
            ]
        } as unknown as VideoHistoryMetadata;

        expect(getVideoPrimaryResult(videoItem)?.filename).toBe('clip.mp4');
        expect(getVideoPosterResult(videoItem)?.filename).toBe('thumb.jpg');
    });

    it('aggregates total images, total cost, and average cost accurately', () => {
        const items = [
            {
                images: [{ filename: 'a.png' }, { filename: 'b.png' }],
                costDetails: { estimated_cost_usd: 0.125 }
            },
            {
                images: [{ filename: 'c.png' }],
                costDetails: { estimated_cost_usd: 0.025 }
            }
        ] as unknown as HistoryMetadata[];

        const totals = calculateHistoryTotals(items);
        expect(totals.totalImages).toBe(3);
        expect(totals.totalCost).toBe(0.15);
        expect(totals.averageCost).toBeCloseTo(0.05, 6);
        expect(calculateHistoryTotals([])).toEqual({ totalCost: 0, totalImages: 0, averageCost: 0 });
    });
});
