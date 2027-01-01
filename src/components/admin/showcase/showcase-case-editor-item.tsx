'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ShowcaseExecutableCase } from '@/lib/showcase';
import {
    setShowcaseRecipeUserInstruction,
    setShowcaseRecipeUserInstructionPlaceholder
} from '@/lib/showcase-admin-draft';
import type { ShowcaseTaskMode } from '@/lib/showcase-recipe';
import { ImagePlus } from 'lucide-react';
import type * as React from 'react';
import { parseCommaSeparated, setPreferredModelIds, updateCaseInDraft } from './helpers';
import { ShowcaseCaseInputSlotsEditor } from './showcase-case-input-slots-editor';
import { ShowcaseCaseOutputEditor } from './showcase-case-output-editor';
import type { ShowcaseMediaTarget, UpdateStructuredDraft } from './types';

type ShowcaseCaseEditorItemProps = {
    showcaseCase: ShowcaseExecutableCase;
    index: number;
    canWrite: boolean;
    customSizeDrafts: Record<string, string>;
    setCustomSizeDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onOpenMediaDialog: (target: ShowcaseMediaTarget) => void;
    onUpdateDraft: UpdateStructuredDraft;
};

export function ShowcaseCaseEditorItem({
    showcaseCase,
    index,
    canWrite,
    customSizeDrafts,
    setCustomSizeDrafts,
    onOpenMediaDialog,
    onUpdateDraft
}: ShowcaseCaseEditorItemProps) {
    const { t } = useAppLanguage();
    const caseId = showcaseCase.id;

    return (
        <details className='border-border bg-panel-ghost rounded-xl border p-3'>
            <summary className='cursor-pointer text-sm font-medium'>
                {index + 1}.{' '}
                <span data-i18n-skip='true'>
                    {showcaseCase.title['zh-CN']} / {showcaseCase.slug}
                </span>
            </summary>
            <div className='mt-3 grid gap-3 sm:grid-cols-2'>
                <div className='flex flex-wrap gap-2 sm:col-span-2'>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        onClick={() => onOpenMediaDialog({ kind: 'case-cover', caseId })}>
                        <ImagePlus />
                        {t('admin.showcases.media.chooseCaseCover')}
                    </Button>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        onClick={() => onOpenMediaDialog({ kind: 'case-input', caseId })}>
                        <ImagePlus />
                        {t('admin.showcases.media.addInput')}
                    </Button>
                    <Button
                        type='button'
                        variant='outline'
                        size='sm'
                        onClick={() => onOpenMediaDialog({ kind: 'case-output', caseId })}>
                        <ImagePlus />
                        {t('admin.showcases.media.addOutput')}
                    </Button>
                </div>

                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.taskMode')}</span>
                    <select
                        value={showcaseCase.recipe.taskMode}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        taskMode: event.target.value as ShowcaseTaskMode
                                    }
                                }))
                            )
                        }
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'>
                        <option value='image-generate'>image-generate</option>
                        <option value='image-edit'>image-edit</option>
                    </select>
                </label>

                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.promptStrategy')}</span>
                    <select
                        value={showcaseCase.recipe.promptStrategy}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        promptStrategy: event.target.value as 'replace' | 'append'
                                    }
                                }))
                            )
                        }
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'>
                        <option value='replace'>replace</option>
                        <option value='append'>append</option>
                    </select>
                </label>

                <label className='space-y-1.5 text-sm sm:col-span-2'>
                    <span className='font-medium'>{t('admin.showcases.field.preferredModels')}</span>
                    <Input
                        value={showcaseCase.recipe.preferredModelIds?.join(', ') ?? ''}
                        disabled={!canWrite}
                        placeholder='gpt-image-2.6-sunburst, gemini-nano-banana-3, doubao-seedream-5-5-261028'
                        data-i18n-skip='true'
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) =>
                                    setPreferredModelIds(candidate, parseCommaSeparated(event.target.value))
                                )
                            )
                        }
                    />
                </label>

                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.titleZh')}</span>
                    <Input
                        value={showcaseCase.title['zh-CN']}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    title: {
                                        ...candidate.title,
                                        'zh-CN': event.target.value
                                    }
                                }))
                            )
                        }
                    />
                </label>

                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.titleEn')}</span>
                    <Input
                        value={showcaseCase.title['en-US']}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    title: {
                                        ...candidate.title,
                                        'en-US': event.target.value
                                    }
                                }))
                            )
                        }
                    />
                </label>

                <label className='space-y-1.5 text-sm sm:col-span-2'>
                    <span className='font-medium'>{t('admin.showcases.field.promptZh')}</span>
                    <Textarea
                        value={showcaseCase.recipe.prompt['zh-CN']}
                        disabled={!canWrite}
                        className='min-h-28'
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        prompt: {
                                            ...candidate.recipe.prompt,
                                            'zh-CN': event.target.value
                                        }
                                    }
                                }))
                            )
                        }
                    />
                </label>

                <label className='space-y-1.5 text-sm sm:col-span-2'>
                    <span className='font-medium'>{t('admin.showcases.field.promptEn')}</span>
                    <Textarea
                        value={showcaseCase.recipe.prompt['en-US']}
                        disabled={!canWrite}
                        className='min-h-28'
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        prompt: {
                                            ...candidate.recipe.prompt,
                                            'en-US': event.target.value
                                        }
                                    }
                                }))
                            )
                        }
                    />
                </label>

                <div className='app-panel-subtle border-border grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-3'>
                    <label className='flex min-h-10 items-center gap-2 text-sm'>
                        <Checkbox
                            checked={showcaseCase.recipe.userInstruction?.enabled === true}
                            disabled={!canWrite}
                            onCheckedChange={(checked) =>
                                onUpdateDraft((draft) =>
                                    updateCaseInDraft(draft, caseId, (candidate) => ({
                                        ...candidate,
                                        recipe: setShowcaseRecipeUserInstruction(candidate.recipe, checked === true)
                                    }))
                                )
                            }
                        />
                        <span>{t('admin.showcases.field.userInstruction')}</span>
                    </label>
                    <label className='space-y-1.5 text-sm'>
                        <span className='font-medium'>{t('admin.showcases.field.userInstructionMaxLength')}</span>
                        <Input
                            type='number'
                            min={1}
                            max={2000}
                            value={showcaseCase.recipe.userInstruction?.maxLength ?? 500}
                            disabled={!canWrite || showcaseCase.recipe.userInstruction?.enabled !== true}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateCaseInDraft(draft, caseId, (candidate) => ({
                                        ...candidate,
                                        recipe: setShowcaseRecipeUserInstruction(
                                            candidate.recipe,
                                            true,
                                            Number(event.target.value)
                                        )
                                    }))
                                )
                            }
                        />
                    </label>
                    <label className='flex min-h-10 items-center gap-2 text-sm sm:self-end'>
                        <Checkbox
                            checked={showcaseCase.recipe.userInstruction?.placeholderKey === 'user_instruction'}
                            disabled={!canWrite || showcaseCase.recipe.userInstruction?.enabled !== true}
                            onCheckedChange={(checked) =>
                                onUpdateDraft((draft) =>
                                    updateCaseInDraft(draft, caseId, (candidate) => ({
                                        ...candidate,
                                        recipe: setShowcaseRecipeUserInstructionPlaceholder(
                                            candidate.recipe,
                                            checked === true
                                        )
                                    }))
                                )
                            }
                        />
                        <span>{t('admin.showcases.field.userInstructionPlaceholder')}</span>
                    </label>
                </div>

                <div className='text-muted-foreground text-xs sm:col-span-2'>
                    {t('admin.showcases.cases.slotSummary', {
                        count: showcaseCase.recipe.inputSlots.length
                    })}{' '}
                    ·{' '}
                    {t('admin.showcases.cases.assetSummary', {
                        count: showcaseCase.inputAssetIds.length + showcaseCase.outputAssetIds.length
                    })}
                </div>

                <ShowcaseCaseInputSlotsEditor
                    showcaseCase={showcaseCase}
                    canWrite={canWrite}
                    onUpdateDraft={onUpdateDraft}
                />

                <ShowcaseCaseOutputEditor
                    showcaseCase={showcaseCase}
                    canWrite={canWrite}
                    customSizeDrafts={customSizeDrafts}
                    setCustomSizeDrafts={setCustomSizeDrafts}
                    onUpdateDraft={onUpdateDraft}
                />
            </div>
        </details>
    );
}
