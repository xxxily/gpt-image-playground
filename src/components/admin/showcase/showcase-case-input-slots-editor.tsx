'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { ShowcaseExecutableCase } from '@/lib/showcase';
import {
    setShowcaseInputSlotCounts,
    setShowcaseInputSlotRequired,
    toggleShowcaseInputSlotMimeType
} from '@/lib/showcase-admin-draft';
import type { ShowcaseInputRole } from '@/lib/showcase-recipe';
import { SHOWCASE_ACCEPTED_MIME_TYPES, SHOWCASE_INPUT_ROLES, updateInputSlotInCase } from './helpers';
import type { UpdateStructuredDraft } from './types';

type ShowcaseCaseInputSlotsEditorProps = {
    showcaseCase: ShowcaseExecutableCase;
    canWrite: boolean;
    onUpdateDraft: UpdateStructuredDraft;
};

export function ShowcaseCaseInputSlotsEditor({
    showcaseCase,
    canWrite,
    onUpdateDraft
}: ShowcaseCaseInputSlotsEditorProps) {
    const { t } = useAppLanguage();

    return (
        <div className='space-y-2 sm:col-span-2'>
            <p className='text-sm font-medium'>{t('admin.showcases.cases.slotsTitle')}</p>
            {showcaseCase.recipe.inputSlots.map((slot) => (
                <div
                    key={slot.id}
                    className='border-border grid gap-2 rounded-lg border p-2 sm:grid-cols-2 lg:grid-cols-4'>
                    <label className='space-y-1 text-xs'>
                        <span>{t('admin.showcases.field.slotLabelZh')}</span>
                        <Input
                            value={slot.label['zh-CN']}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) => ({
                                        ...candidateSlot,
                                        label: {
                                            ...candidateSlot.label,
                                            'zh-CN': event.target.value
                                        }
                                    }))
                                )
                            }
                        />
                    </label>
                    <label className='space-y-1 text-xs'>
                        <span>{t('admin.showcases.field.slotLabelEn')}</span>
                        <Input
                            value={slot.label['en-US']}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) => ({
                                        ...candidateSlot,
                                        label: {
                                            ...candidateSlot.label,
                                            'en-US': event.target.value
                                        }
                                    }))
                                )
                            }
                        />
                    </label>
                    <label className='space-y-1 text-xs'>
                        <span>{t('admin.showcases.field.slotRole')}</span>
                        <select
                            value={slot.role}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) => ({
                                        ...candidateSlot,
                                        role: event.target.value as ShowcaseInputRole
                                    }))
                                )
                            }
                            className='border-input bg-background h-9 w-full rounded-md border px-2'>
                            {SHOWCASE_INPUT_ROLES.map((role) => (
                                <option key={role} value={role}>
                                    {role}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className='space-y-1 text-xs'>
                        <span>{t('admin.showcases.field.slotOrder')}</span>
                        <Input
                            type='number'
                            min={0}
                            max={63}
                            value={slot.workbenchOrder}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) => ({
                                        ...candidateSlot,
                                        workbenchOrder: Number(event.target.value) || 0
                                    }))
                                )
                            }
                        />
                    </label>
                    <label className='space-y-1 text-xs sm:col-span-2'>
                        <span>{t('admin.showcases.field.slotDescriptionZh')}</span>
                        <Textarea
                            value={slot.description['zh-CN']}
                            disabled={!canWrite}
                            className='min-h-16'
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) => ({
                                        ...candidateSlot,
                                        description: {
                                            ...candidateSlot.description,
                                            'zh-CN': event.target.value
                                        }
                                    }))
                                )
                            }
                        />
                    </label>
                    <label className='space-y-1 text-xs sm:col-span-2'>
                        <span>{t('admin.showcases.field.slotDescriptionEn')}</span>
                        <Textarea
                            value={slot.description['en-US']}
                            disabled={!canWrite}
                            className='min-h-16'
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) => ({
                                        ...candidateSlot,
                                        description: {
                                            ...candidateSlot.description,
                                            'en-US': event.target.value
                                        }
                                    }))
                                )
                            }
                        />
                    </label>
                    <label className='flex min-h-10 items-center gap-2 text-xs'>
                        <Checkbox
                            checked={slot.required}
                            disabled={!canWrite}
                            onCheckedChange={(checked) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) =>
                                        setShowcaseInputSlotRequired(candidateSlot, checked === true)
                                    )
                                )
                            }
                        />
                        <span>{t('admin.showcases.field.slotRequired')}</span>
                    </label>
                    <label className='space-y-1 text-xs'>
                        <span>{t('admin.showcases.field.slotMinCount')}</span>
                        <Input
                            type='number'
                            min={slot.required ? 1 : 0}
                            max={slot.maxCount}
                            value={slot.minCount}
                            disabled={!canWrite || !slot.required}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) =>
                                        setShowcaseInputSlotCounts(
                                            candidateSlot,
                                            Number(event.target.value),
                                            candidateSlot.maxCount
                                        )
                                    )
                                )
                            }
                        />
                    </label>
                    <label className='space-y-1 text-xs'>
                        <span>{t('admin.showcases.field.slotMaxCount')}</span>
                        <Input
                            type='number'
                            min={1}
                            max={16}
                            value={slot.maxCount}
                            disabled={!canWrite}
                            onChange={(event) =>
                                onUpdateDraft((draft) =>
                                    updateInputSlotInCase(draft, showcaseCase.id, slot.id, (candidateSlot) =>
                                        setShowcaseInputSlotCounts(
                                            candidateSlot,
                                            candidateSlot.minCount,
                                            Number(event.target.value)
                                        )
                                    )
                                )
                            }
                        />
                    </label>
                    <fieldset className='space-y-1 text-xs sm:col-span-2 lg:col-span-4'>
                        <legend>{t('admin.showcases.field.slotMimeTypes')}</legend>
                        <div className='flex flex-wrap gap-2'>
                            {SHOWCASE_ACCEPTED_MIME_TYPES.map((mimeType) => (
                                <label
                                    key={mimeType}
                                    className='border-border flex min-h-9 items-center gap-2 rounded-md border px-2'>
                                    <Checkbox
                                        checked={slot.acceptedMimeTypes.includes(mimeType)}
                                        disabled={!canWrite}
                                        onCheckedChange={(checked) =>
                                            onUpdateDraft((draft) =>
                                                updateInputSlotInCase(
                                                    draft,
                                                    showcaseCase.id,
                                                    slot.id,
                                                    (candidateSlot) =>
                                                        toggleShowcaseInputSlotMimeType(
                                                            candidateSlot,
                                                            mimeType,
                                                            checked === true
                                                        )
                                                )
                                            )
                                        }
                                    />
                                    <span data-i18n-skip='true'>{mimeType}</span>
                                </label>
                            ))}
                        </div>
                    </fieldset>
                </div>
            ))}
        </div>
    );
}
