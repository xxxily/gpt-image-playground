'use client';

import {
    PROMPT_TOOLBAR_BUTTON_OPTIONS,
    batchStrategyLabelKey
} from '@/components/settings/settings-options';
import { ProviderSection, SettingsNavigationButton, statusBadge } from '@/components/settings/view-shared';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { APP_LANGUAGE_LABELS, type AppLanguage } from '@/lib/i18n/language';
import { Globe, Layers3, ScanEye, Settings, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { SettingsPanelProps } from './types';

const LANGUAGE_OPTIONS: AppLanguage[] = ['zh-CN', 'en-US'];

export function MainGeneralSection({ controller }: SettingsPanelProps) {
    const { language, t, draft, persistence } = controller;

    return (
        <>
            <SettingsNavigationButton
                title={t('settings.providersTitle')}
                description={t('settings.nav.providersDescription')}
                icon={<Globe className='h-5 w-5' />}
                badge={statusBadge(
                    t('settings.providers.endpointBadge', { count: String(draft.providerEndpoints.length) }),
                    'blue'
                )}
                onClick={() => draft.setSettingsView('providers')}
            />

            <SettingsNavigationButton
                title={t('settings.visionTextTitle')}
                description={t('settings.nav.visionTextDescription')}
                icon={<ScanEye className='h-5 w-5' />}
                onClick={() => draft.setSettingsView('vision-text')}
            />

            <SettingsNavigationButton
                title={t('settings.polishTitle')}
                description={t('settings.nav.polishDescription')}
                icon={<Sparkles className='h-5 w-5' />}
                badge={
                    draft.polishingCustomPrompts.length > 0
                        ? statusBadge(
                              t('settings.polish.customPromptBadge', {
                                  count: String(draft.polishingCustomPrompts.length)
                              }),
                              'green'
                          )
                        : statusBadge(t('settings.polish.noCustomPromptBadge'), 'amber')
                }
                onClick={() => draft.setSettingsView('polish-prompts')}
            />

            <SettingsNavigationButton
                title={t('settings.batch.title')}
                description={t('settings.nav.batchDescription')}
                icon={<Layers3 className='h-5 w-5' />}
                badge={statusBadge(t(batchStrategyLabelKey(draft.batchFeature.defaultStrategyId)), 'blue')}
                onClick={() => draft.setSettingsView('batch-config')}
            />

            <ProviderSection
                title={t('settings.general.title')}
                description={t('settings.general.description')}
                icon={<Settings className='h-4 w-4' />}>
                <div className='space-y-3'>
                    <div className='flex flex-wrap items-center gap-2'>
                        <Label htmlFor='app-language' className='flex items-center gap-2'>
                            <Globe className='text-muted-foreground h-4 w-4' />
                            {t('settings.language.label')}
                        </Label>
                        {statusBadge(t('settings.language.statusSaved'), 'green')}
                    </div>
                    <Select value={draft.appLanguage} onValueChange={persistence.handleLanguageChange}>
                        <SelectTrigger
                            id='app-language'
                            className='bg-background text-foreground h-10 w-full rounded-xl'>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {LANGUAGE_OPTIONS.map((option) => (
                                <SelectItem key={option} value={option}>
                                    {language === 'en-US'
                                        ? APP_LANGUAGE_LABELS[option].english
                                        : APP_LANGUAGE_LABELS[option].native}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <p className='text-muted-foreground text-xs'>{t('settings.language.description')}</p>
                </div>

                <div className='space-y-3'>
                    <div className='space-y-1'>
                        <Label className='flex items-center gap-2'>
                            <SlidersHorizontal className='text-muted-foreground h-4 w-4' />
                            {t('settings.promptToolbar.title')}
                        </Label>
                        <p className='text-muted-foreground text-xs leading-5'>
                            {t('settings.promptToolbar.description')}
                        </p>
                    </div>
                    <div className='grid gap-2 sm:grid-cols-2'>
                        {PROMPT_TOOLBAR_BUTTON_OPTIONS.map((option) => {
                            const checked = !draft.hiddenPromptToolbarButtons.includes(option.key);
                            return (
                                <label
                                    key={option.key}
                                    htmlFor={`prompt-toolbar-button-${option.key}`}
                                    className='border-border/70 bg-muted/20 flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-sm'>
                                    <Checkbox
                                        id={`prompt-toolbar-button-${option.key}`}
                                        checked={checked}
                                        onCheckedChange={(value) =>
                                            draft.handlePromptToolbarButtonVisibilityChange(option.key, value === true)
                                        }
                                    />
                                    <span className='text-foreground min-w-0 truncate'>{t(option.labelKey)}</span>
                                </label>
                            );
                        })}
                    </div>
                </div>
            </ProviderSection>
        </>
    );
}
