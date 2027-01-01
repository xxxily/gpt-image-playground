'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { ShowcaseExecutableCase } from '@/lib/showcase';
import {
    formatShowcaseRecipeOutputCustomSize,
    setShowcaseRecipeOutputCustomSize,
    setShowcaseRecipeOutputEnum,
    setShowcaseRecipeOutputInteger,
    setShowcaseRecipeOutputQuality,
    setShowcaseRecipeOutputScenario,
    setShowcaseRecipeOutputSize
} from '@/lib/showcase-admin-draft';
import type * as React from 'react';
import { updateCaseInDraft } from './helpers';
import type { UpdateStructuredDraft } from './types';

const CAPABILITY_FIELDS = ['supportsEditing', 'supportsMask', 'supportsCustomSize'] as const;
const OUTPUT_QUALITIES = ['low', 'medium', 'high', 'auto'] as const;

type ShowcaseCaseOutputEditorProps = {
    showcaseCase: ShowcaseExecutableCase;
    canWrite: boolean;
    customSizeDrafts: Record<string, string>;
    setCustomSizeDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    onUpdateDraft: UpdateStructuredDraft;
};

export function ShowcaseCaseOutputEditor({
    showcaseCase,
    canWrite,
    customSizeDrafts,
    setCustomSizeDrafts,
    onUpdateDraft
}: ShowcaseCaseOutputEditorProps) {
    const { t } = useAppLanguage();
    const caseId = showcaseCase.id;

    const clearCustomSizeDraft = () => {
        setCustomSizeDrafts((current) => {
            const next = { ...current };
            delete next[caseId];
            return next;
        });
    };

    return (
        <>
            <div className='border-border grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2 lg:grid-cols-4'>
                {CAPABILITY_FIELDS.map((field) => (
                    <label key={field} className='flex min-h-10 items-center gap-2 text-sm'>
                        <Checkbox
                            checked={showcaseCase.recipe.capabilityRequirements[field] === true}
                            disabled={!canWrite}
                            onCheckedChange={(checked) =>
                                onUpdateDraft((draft) =>
                                    updateCaseInDraft(draft, caseId, (candidate) => ({
                                        ...candidate,
                                        recipe: {
                                            ...candidate.recipe,
                                            capabilityRequirements: {
                                                ...candidate.recipe.capabilityRequirements,
                                                [field]: checked === true
                                            }
                                        }
                                    }))
                                )
                            }
                        />
                        <span>{t(`admin.showcases.field.${field}`)}</span>
                    </label>
                ))}
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.minReferences')}</span>
                    <Input
                        type='number'
                        min={0}
                        max={16}
                        value={showcaseCase.recipe.capabilityRequirements.minReferenceImages ?? 0}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        capabilityRequirements: {
                                            ...candidate.recipe.capabilityRequirements,
                                            minReferenceImages: Number(event.target.value) || 0
                                        }
                                    }
                                }))
                            )
                        }
                    />
                </label>
            </div>

            <div className='border-border grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-3'>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputSize')}</span>
                    <Input
                        value={showcaseCase.recipe.output?.size ?? ''}
                        disabled={!canWrite}
                        placeholder='auto / 1024x1024'
                        onChange={(event) => {
                            clearCustomSizeDraft();
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputSize(
                                            candidate.recipe.output,
                                            event.target.value
                                        )
                                    }
                                }))
                            );
                        }}
                    />
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputScenario')}</span>
                    <Input
                        value={showcaseCase.recipe.output?.scenarioId ?? ''}
                        disabled={!canWrite}
                        data-i18n-skip='true'
                        onChange={(event) => {
                            clearCustomSizeDraft();
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputScenario(
                                            candidate.recipe.output,
                                            event.target.value
                                        )
                                    }
                                }))
                            );
                        }}
                    />
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.customSize')}</span>
                    <Input
                        inputMode='numeric'
                        value={
                            customSizeDrafts[caseId] ?? formatShowcaseRecipeOutputCustomSize(showcaseCase.recipe.output)
                        }
                        disabled={!canWrite}
                        placeholder='1200×1600'
                        aria-describedby={`showcase-custom-size-${caseId}`}
                        onChange={(event) => {
                            const rawSize = event.target.value;
                            setCustomSizeDrafts((current) => ({
                                ...current,
                                [caseId]: rawSize
                            }));
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputCustomSize(candidate.recipe.output, rawSize)
                                    }
                                }))
                            );
                        }}
                    />
                    <span id={`showcase-custom-size-${caseId}`} className='text-muted-foreground block text-xs'>
                        {t('admin.showcases.field.customSizeHint')}
                    </span>
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputQuality')}</span>
                    <select
                        value={showcaseCase.recipe.output?.quality ?? ''}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputQuality(
                                            candidate.recipe.output,
                                            event.target.value as '' | 'low' | 'medium' | 'high' | 'auto'
                                        )
                                    }
                                }))
                            )
                        }
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'>
                        <option value=''>{t('showcase.recipe.auto')}</option>
                        {OUTPUT_QUALITIES.map((value) => (
                            <option key={value} value={value}>
                                {t(`showcase.recipe.quality.${value}`)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputCount')}</span>
                    <Input
                        type='number'
                        min={1}
                        max={10}
                        value={showcaseCase.recipe.output?.n ?? 1}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputInteger(
                                            candidate.recipe.output,
                                            'n',
                                            Number(event.target.value) || 1
                                        )
                                    }
                                }))
                            )
                        }
                    />
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputFormat')}</span>
                    <select
                        value={showcaseCase.recipe.output?.outputFormat ?? ''}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputEnum(
                                            candidate.recipe.output,
                                            'outputFormat',
                                            event.target.value as '' | 'png' | 'jpeg' | 'webp'
                                        )
                                    }
                                }))
                            )
                        }
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'>
                        <option value=''>auto</option>
                        <option value='png'>png</option>
                        <option value='jpeg'>jpeg</option>
                        <option value='webp'>webp</option>
                    </select>
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputCompression')}</span>
                    <Input
                        type='number'
                        min={0}
                        max={100}
                        value={showcaseCase.recipe.output?.outputCompression ?? ''}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputInteger(
                                            candidate.recipe.output,
                                            'outputCompression',
                                            event.target.value ? Number(event.target.value) : null
                                        )
                                    }
                                }))
                            )
                        }
                    />
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputBackground')}</span>
                    <select
                        value={showcaseCase.recipe.output?.background ?? ''}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputEnum(
                                            candidate.recipe.output,
                                            'background',
                                            event.target.value as '' | 'transparent' | 'opaque' | 'auto'
                                        )
                                    }
                                }))
                            )
                        }
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'>
                        <option value=''>{t('showcase.recipe.auto')}</option>
                        <option value='auto'>auto</option>
                        <option value='opaque'>opaque</option>
                        <option value='transparent'>transparent</option>
                    </select>
                </label>
                <label className='space-y-1.5 text-sm'>
                    <span className='font-medium'>{t('admin.showcases.field.outputModeration')}</span>
                    <select
                        value={showcaseCase.recipe.output?.moderation ?? ''}
                        disabled={!canWrite}
                        onChange={(event) =>
                            onUpdateDraft((draft) =>
                                updateCaseInDraft(draft, caseId, (candidate) => ({
                                    ...candidate,
                                    recipe: {
                                        ...candidate.recipe,
                                        output: setShowcaseRecipeOutputEnum(
                                            candidate.recipe.output,
                                            'moderation',
                                            event.target.value as '' | 'low' | 'auto'
                                        )
                                    }
                                }))
                            )
                        }
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'>
                        <option value=''>{t('showcase.recipe.auto')}</option>
                        <option value='auto'>auto</option>
                        <option value='low'>low</option>
                    </select>
                </label>
            </div>
        </>
    );
}
