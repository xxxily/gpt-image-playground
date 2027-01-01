'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ShowcaseAdminTopic, ShowcaseTopicDraft } from '@/lib/server/showcase/types';
import { setShowcaseTopicFaq, setShowcaseTopicRelatedIds } from '@/lib/showcase-admin-draft';
import { Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { parseTagLines, SHOWCASE_TOPIC_LOCALES, stringifyTagLines } from './helpers';
import type { UpdateStructuredDraft } from './types';

type ShowcaseTopicOperationsSectionProps = {
    sectionKey: string;
    parsedDraft: ShowcaseTopicDraft;
    topics: ShowcaseAdminTopic[];
    canWrite: boolean;
    onUpdateDraft: UpdateStructuredDraft;
};

export function ShowcaseTopicOperationsSection({
    sectionKey,
    parsedDraft,
    topics,
    canWrite,
    onUpdateDraft
}: ShowcaseTopicOperationsSectionProps) {
    const { t } = useAppLanguage();
    const otherTopics = topics.filter((topic) => topic.id !== parsedDraft.topic.id);

    return (
        <details key={`operations-${sectionKey}`} className='border-border bg-panel-ghost rounded-xl border'>
            <summary className='cursor-pointer px-4 py-3'>
                <span className='block text-sm font-semibold'>{t('admin.showcases.editor.operationsTitle')}</span>
                <span className='text-muted-foreground mt-0.5 block text-xs'>
                    {t('admin.showcases.editor.operationsDescription')}
                </span>
            </summary>
            <div className='border-border space-y-4 border-t p-4'>
                <label className='block space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.tags')}</span>
                    <Textarea
                        name='showcase-topic-tags'
                        value={stringifyTagLines(parsedDraft.topic.tags)}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) => ({
                                ...draft,
                                topic: {
                                    ...draft.topic,
                                    tags: parseTagLines(event.target.value)
                                }
                            }))
                        }
                        className='min-h-24 font-mono text-xs'
                    />
                    <span className='text-muted-foreground block text-xs'>{t('admin.showcases.field.tagsHint')}</span>
                </label>

                <label className='block space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.categories')}</span>
                    <Textarea
                        name='showcase-topic-categories'
                        value={stringifyTagLines(parsedDraft.topic.categories ?? [])}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) => {
                                const categories = parseTagLines(event.target.value);
                                const topic = { ...draft.topic };
                                if (categories.length > 0) topic.categories = categories;
                                else delete topic.categories;
                                return { ...draft, topic };
                            })
                        }
                        className='min-h-20 font-mono text-xs'
                    />
                    <span className='text-muted-foreground block text-xs'>
                        {t('admin.showcases.field.categoriesHint')}
                    </span>
                </label>

                <div className='grid gap-4 lg:grid-cols-2'>
                    <div className='app-panel-subtle border-border space-y-3 rounded-xl border p-3'>
                        <div>
                            <p className='text-sm font-semibold'>{t('admin.showcases.topicFaq.title')}</p>
                            <p className='text-muted-foreground text-xs'>{t('admin.showcases.topicFaq.description')}</p>
                        </div>
                        {(parsedDraft.topic.faq ?? []).map((faq, faqIndex) => (
                            <div key={faqIndex} className='border-border bg-panel-ghost space-y-2 rounded-lg border p-2'>
                                {SHOWCASE_TOPIC_LOCALES.map((locale) => (
                                    <React.Fragment key={locale}>
                                        <label className='block space-y-1 text-xs'>
                                            <span>
                                                {t('admin.showcases.topicFaq.question', {
                                                    language: t(`admin.showcases.language.${locale}`)
                                                })}
                                            </span>
                                            <Input
                                                value={faq.question[locale]}
                                                disabled={!canWrite}
                                                onChange={(event) =>
                                                    onUpdateDraft((draft) => ({
                                                        ...draft,
                                                        topic: setShowcaseTopicFaq(
                                                            draft.topic,
                                                            (draft.topic.faq ?? []).map((candidate, index) =>
                                                                index === faqIndex
                                                                    ? {
                                                                          ...candidate,
                                                                          question: {
                                                                              ...candidate.question,
                                                                              [locale]: event.target.value
                                                                          }
                                                                      }
                                                                    : candidate
                                                            )
                                                        )
                                                    }))
                                                }
                                            />
                                        </label>
                                        <label className='block space-y-1 text-xs'>
                                            <span>
                                                {t('admin.showcases.topicFaq.answer', {
                                                    language: t(`admin.showcases.language.${locale}`)
                                                })}
                                            </span>
                                            <Textarea
                                                value={faq.answer[locale]}
                                                disabled={!canWrite}
                                                className='min-h-16'
                                                onChange={(event) =>
                                                    onUpdateDraft((draft) => ({
                                                        ...draft,
                                                        topic: setShowcaseTopicFaq(
                                                            draft.topic,
                                                            (draft.topic.faq ?? []).map((candidate, index) =>
                                                                index === faqIndex
                                                                    ? {
                                                                          ...candidate,
                                                                          answer: {
                                                                              ...candidate.answer,
                                                                              [locale]: event.target.value
                                                                          }
                                                                      }
                                                                    : candidate
                                                            )
                                                        )
                                                    }))
                                                }
                                            />
                                        </label>
                                    </React.Fragment>
                                ))}
                                <Button
                                    type='button'
                                    variant='ghost'
                                    size='sm'
                                    disabled={!canWrite}
                                    onClick={() =>
                                        onUpdateDraft((draft) => ({
                                            ...draft,
                                            topic: setShowcaseTopicFaq(
                                                draft.topic,
                                                (draft.topic.faq ?? []).filter((_, index) => index !== faqIndex)
                                            )
                                        }))
                                    }>
                                    <Trash2 />
                                    {t('admin.showcases.topicFaq.remove')}
                                </Button>
                            </div>
                        ))}
                        <Button
                            type='button'
                            variant='outline'
                            size='sm'
                            disabled={!canWrite || (parsedDraft.topic.faq?.length ?? 0) >= 20}
                            onClick={() =>
                                onUpdateDraft((draft) => ({
                                    ...draft,
                                    topic: setShowcaseTopicFaq(draft.topic, [
                                        ...(draft.topic.faq ?? []),
                                        {
                                            question: { 'zh-CN': '', 'en-US': '' },
                                            answer: { 'zh-CN': '', 'en-US': '' }
                                        }
                                    ])
                                }))
                            }>
                            <Plus />
                            {t('admin.showcases.topicFaq.add')}
                        </Button>
                    </div>

                    <div className='app-panel-subtle border-border space-y-3 rounded-xl border p-3'>
                        <div>
                            <p className='text-sm font-semibold'>{t('admin.showcases.relatedTopics.title')}</p>
                            <p className='text-muted-foreground text-xs'>
                                {t('admin.showcases.relatedTopics.description')}
                            </p>
                        </div>
                        <div className='grid gap-2 sm:grid-cols-2'>
                            {otherTopics.map((topic) => {
                                const checked = parsedDraft.topic.relatedTopicIds?.includes(topic.id);
                                return (
                                    <label
                                        key={topic.id}
                                        className='border-border bg-panel-ghost flex min-h-12 items-start gap-2 rounded-lg border p-2 text-sm'>
                                        <Checkbox
                                            checked={checked === true}
                                            disabled={!canWrite}
                                            onCheckedChange={(nextChecked) =>
                                                onUpdateDraft((draft) => ({
                                                    ...draft,
                                                    topic: setShowcaseTopicRelatedIds(
                                                        draft.topic,
                                                        nextChecked === true
                                                            ? [...(draft.topic.relatedTopicIds ?? []), topic.id]
                                                            : (draft.topic.relatedTopicIds ?? []).filter(
                                                                  (id) => id !== topic.id
                                                              )
                                                    )
                                                }))
                                            }
                                        />
                                        <span className='min-w-0'>
                                            <span className='block truncate font-medium'>
                                                {topic.draft.topic.title['zh-CN']}
                                            </span>
                                            <span
                                                className='text-muted-foreground block truncate text-xs'
                                                data-i18n-skip='true'>
                                                {topic.id}
                                            </span>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                        {otherTopics.length === 0 ? (
                            <p className='text-muted-foreground text-sm'>{t('admin.showcases.relatedTopics.empty')}</p>
                        ) : null}
                    </div>
                </div>
            </div>
        </details>
    );
}
