'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Download, RefreshCw } from 'lucide-react';

const ANALYTICS_METRICS = [
    ['showcase_impression', 'impressions'],
    ['showcase_open', 'opens'],
    ['showcase_recipe_apply', 'applies'],
    ['showcase_generation_success', 'successes']
] as const;

type ShowcaseAnalyticsCardProps = {
    canWrite: boolean;
    busyKey: string;
    eventCount: (event: string) => number;
    onRefresh: () => void;
    onExport: () => void;
};

export function ShowcaseAnalyticsCard({
    canWrite,
    busyKey,
    eventCount,
    onRefresh,
    onExport
}: ShowcaseAnalyticsCardProps) {
    const { t } = useAppLanguage();

    return (
        <Card className='gap-4 py-4'>
            <CardHeader className='px-4 sm:px-6'>
                <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
                    <div>
                        <CardTitle>{t('admin.showcases.analytics.title')}</CardTitle>
                        <CardDescription>{t('admin.showcases.analytics.description')}</CardDescription>
                    </div>
                    <Button variant='outline' size='sm' onClick={onRefresh} disabled={Boolean(busyKey)}>
                        <RefreshCw className='size-4 motion-reduce:animate-none' />
                        {t('admin.showcases.analytics.refresh')}
                    </Button>
                    <Button variant='outline' size='sm' onClick={onExport} disabled={!canWrite}>
                        <Download className='size-4' />
                        {t('admin.showcases.analytics.export')}
                    </Button>
                </div>
            </CardHeader>
            <CardContent className='grid gap-3 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4'>
                {ANALYTICS_METRICS.map(([event, label]) => (
                    <div key={event} className='app-panel-subtle rounded-xl border p-3'>
                        <p className='text-muted-foreground text-xs'>{t(`admin.showcases.analytics.${label}`)}</p>
                        <p className='mt-1 text-2xl font-semibold tabular-nums' data-i18n-skip='true'>
                            {eventCount(event)}
                        </p>
                    </div>
                ))}
            </CardContent>
        </Card>
    );
}
