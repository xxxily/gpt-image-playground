'use client';

import { getAssetLibraryFile, isAssetLibraryImage } from '@/lib/asset-library';
import { cn } from '@/lib/utils';
import type { AssetLibraryItem } from '@/types/asset-library';
import { Archive, FileImage } from 'lucide-react';
import * as React from 'react';

type AssetThumbnailProps = {
    item: AssetLibraryItem;
    selected: boolean;
};

type LoadedThumbnailState = {
    key: string;
    url: string;
};

export function AssetThumbnail({ item, selected }: AssetThumbnailProps) {
    const isImage = isAssetLibraryImage(item);
    const itemKey = `${item.id}:${item.blobKey}:${item.updatedAt}`;
    const [loaded, setLoaded] = React.useState<LoadedThumbnailState | null>(null);

    React.useEffect(() => {
        if (!isImage) return;

        let cancelled = false;
        let objectUrl: string | null = null;

        void getAssetLibraryFile(item).then((file) => {
            if (cancelled) return;
            if (!file) {
                setLoaded((prev) => (prev?.key === itemKey ? null : prev));
                return;
            }
            objectUrl = URL.createObjectURL(file);
            setLoaded({ key: itemKey, url: objectUrl });
        });

        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [isImage, item, itemKey]);

    const url = isImage && loaded?.key === itemKey ? loaded.url : null;

    if (!url) {
        return (
            <div
                className={cn(
                    'bg-muted/40 text-muted-foreground/60 border-border/40 flex aspect-square items-center justify-center rounded-xl border',
                    selected && 'border-primary'
                )}>
                {item.kind === 'archive' ? <Archive className='h-6 w-6' /> : <FileImage className='h-6 w-6' />}
            </div>
        );
    }

    return (
        <div
            className={cn(
                'bg-muted/40 border-border/40 aspect-square overflow-hidden rounded-xl border',
                selected && 'border-primary'
            )}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={url}
                alt=''
                className='h-full w-full object-cover transition-transform duration-500 group-hover:scale-105'
                draggable={false}
            />
        </div>
    );
}
