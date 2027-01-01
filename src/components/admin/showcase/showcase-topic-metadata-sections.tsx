'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import { SHOWCASE_TOPIC_LOCALES, SHOWCASE_TOPIC_TEXT_FIELDS } from './helpers';
import type { ShowcaseTopicLocale, ShowcaseTopicLocalizedField, UpdateStructuredDraft } from './types';

type ShowcaseTopicMetadataSectionsProps = {
    sectionKey: string;
    parsedDraft: ShowcaseTopicDraft;
    canWrite: boolean;
    isCreating: boolean;
    onUpdateDraft: UpdateStructuredDraft;
    onUpdateTopicText: (field: ShowcaseTopicLocalizedField, locale: ShowcaseTopicLocale, value: string) => void;
};

export function ShowcaseTopicMetadataSections({
    sectionKey,
    parsedDraft,
    canWrite,
    isCreating,
    onUpdateDraft,
    onUpdateTopicText
}: ShowcaseTopicMetadataSectionsProps) {
    const { t } = useAppLanguage();

    return (
        <>
            <details key={`basics-${sectionKey}`} open className='border-border bg-panel-ghost rounded-xl border'>
                <summary className='cursor-pointer px-4 py-3'>
                    <span className='block text-sm font-semibold'>{t('admin.showcases.editor.basicsTitle')}</span>
                    <span className='text-muted-foreground mt-0.5 block text-xs'>
                        {t('admin.showcases.editor.basicsDescription')}
                    </span>
                </summary>
                <div className='border-border grid gap-3 border-t p-4 sm:grid-cols-2'>
                    <label className='space-y-1.5 text-sm'>
                        <span className='font-medium'>{t('admin.showcases.field.id')}</span>
                        <Input
                            name='showcase-topic-id'
                            autoComplete='off'
                            value={parsedDraft.topic.id}
                            disabled={!canWrite || !isCreating}
                            onChange={(event) =>
                                onUpdateDraft((draft) => ({
                                    ...draft,
                                    topic: { ...draft.topic, id: event.target.value }
                                }))
                            }
                        />
                    </label>
                    <label className='space-y-1.5 text-sm'>
                        <span className='font-medium'>{t('admin.showcases.field.slug')}</span>
                        <Input
                            name='showcase-topic-slug'
                            autoComplete='off'
                            value={parsedDraft.topic.slug}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) => ({
                                    ...draft,
                                    topic: { ...draft.topic, slug: event.target.value }
                                }))
                            }
                        />
                    </label>
                    <label className='space-y-1.5 text-sm'>
                        <span className='font-medium'>{t('admin.showcases.field.sortOrder')}</span>
                        <Input
                            name='showcase-topic-sort-order'
                            type='number'
                            min={0}
                            value={parsedDraft.topic.sortOrder}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) => ({
                                    ...draft,
                                    topic: {
                                        ...draft.topic,
                                        sortOrder: Number(event.target.value) || 0
                                    }
                                }))
                            }
                        />
                    </label>
                    <label className='border-border flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm sm:self-end'>
                        <Checkbox
                            checked={parsedDraft.topic.featured}
                            disabled={!canWrite}
                            onCheckedChange={(checked) =>
                                onUpdateDraft((draft) => ({
                                    ...draft,
                                    topic: {
                                        ...draft.topic,
                                        featured: checked === true
                                    }
                                }))
                            }
                        />
                        <span>{t('admin.showcases.field.featured')}</span>
                    </label>
                </div>
            </details>

            <details key={`content-${sectionKey}`} className='border-border bg-panel-ghost rounded-xl border'>
                <summary className='cursor-pointer px-4 py-3'>
                    <span className='block text-sm font-semibold'>{t('admin.showcases.editor.contentTitle')}</span>
                    <span className='text-muted-foreground mt-0.5 block text-xs'>
                        {t('admin.showcases.editor.contentDescription')}
                    </span>
                </summary>
                <div className='border-border grid gap-4 border-t p-4 lg:grid-cols-2'>
                    {SHOWCASE_TOPIC_LOCALES.map((locale) => (
                        <div key={locale} className='app-panel-subtle border-border space-y-3 rounded-xl border p-3'>
                            <p className='text-sm font-semibold'>{t(`admin.showcases.language.${locale}`)}</p>
                            {SHOWCASE_TOPIC_TEXT_FIELDS.map((field) => {
                                const value = parsedDraft.topic[field]?.[locale] ?? '';
                                const label = t(`admin.showcases.field.${field}`);
                                return field === 'title' ? (
                                    <label key={field} className='block space-y-1.5 text-sm'>
                                        <span className='font-medium'>{label}</span>
                                        <Input
                                            name={`showcase-${field}-${locale}`}
                                            autoComplete='off'
                                            value={value}
                                            disabled={!canWrite}
                                            onChange={(event) => onUpdateTopicText(field, locale, event.target.value)}
                                        />
                                    </label>
                                ) : (
                                    <label key={field} className='block space-y-1.5 text-sm'>
                                        <span className='font-medium'>{label}</span>
                                        <Textarea
                                            name={`showcase-${field}-${locale}`}
                                            value={value}
                                            disabled={!canWrite}
                                            onChange={(event) => onUpdateTopicText(field, locale, event.target.value)}
                                            className='min-h-20'
                                        />
                                    </label>
                                );
                            })}
                        </div>
                    ))}
                </div>
            </details>
        </>
    );
}
