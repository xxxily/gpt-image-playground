'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { LocalizedMessage } from '@/components/localized-message';
import { useNotice } from '@/components/notice-provider';
import { usePublicRuntimeConfig } from '@/components/public-runtime-config-provider';
import { getSettingsViewMeta } from '@/components/settings/settings-view-meta';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger
} from '@/components/ui/dialog';
import { useHasLegacyConfigBackup } from '@/lib/config';
import { Settings } from 'lucide-react';
import { SettingsSubDialogs } from './panels/settings-sub-dialogs';
import type { SettingsController, SettingsDialogProps, SettingsOpenTarget } from './panels/types';
import { useSettingsCatalogActions } from './panels/use-settings-catalog-actions';
import { useSettingsDraft } from './panels/use-settings-draft';
import { useSettingsPersistence } from './panels/use-settings-persistence';
import { SettingsActiveView } from './panels/view-registry';

export type { SettingsDialogProps, SettingsOpenTarget };

export function SettingsDialog({ onConfigChange, openTarget }: SettingsDialogProps) {
    const { addNotice } = useNotice();
    const { language, setLanguage, t } = useAppLanguage();
    const { config: publicRuntimeConfig } = usePublicRuntimeConfig();
    const hasLegacyConfigBackup = useHasLegacyConfigBackup();
    const apiKeyPurchaseCta = publicRuntimeConfig.apiKeyPurchaseCta;

    const draft = useSettingsDraft(language, t);
    const catalog = useSettingsCatalogActions(draft, t);
    const persistence = useSettingsPersistence({
        draft,
        catalog,
        openTarget,
        onConfigChange,
        setLanguage,
        addNotice,
        t
    });

    const controller: SettingsController = {
        language,
        t,
        hasLegacyConfigBackup,
        apiKeyPurchaseCta,
        draft,
        catalog,
        persistence
    };

    const settingsViewMeta = getSettingsViewMeta(draft.settingsView);

    return (
        <>
            <Dialog open={draft.open} onOpenChange={persistence.handleDialogOpenChange}>
                <DialogTrigger asChild>
                    <Button
                        variant='ghost'
                        size='icon'
                        className='text-foreground/60 hover:bg-accent hover:text-foreground'
                        aria-label={t('common.settings')}>
                        <Settings className='h-4 w-4' />
                    </Button>
                </DialogTrigger>
                <DialogContent className='border-border bg-background text-foreground top-0 left-0 flex h-screen max-h-screen w-screen max-w-none translate-x-0 translate-y-0 flex-col overflow-hidden rounded-none p-0 shadow-xl supports-[height:100dvh]:h-dvh supports-[height:100dvh]:max-h-dvh sm:top-[50%] sm:left-[50%] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[min(760px,calc(100vw-2rem))] sm:max-w-[760px] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-2xl'>
                    <div className='border-border bg-card/70 shrink-0 border-b px-5 py-4 pt-[max(1rem,env(safe-area-inset-top))] pr-12 sm:px-6 sm:pt-4'>
                        <DialogHeader>
                            <DialogTitle className='text-xl font-semibold'>{t(settingsViewMeta.titleKey)}</DialogTitle>
                            <DialogDescription>{t(settingsViewMeta.descriptionKey)}</DialogDescription>
                        </DialogHeader>
                    </div>

                    <div className='min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6'>
                        <SettingsActiveView view={draft.settingsView} controller={controller} />
                    </div>

                    <DialogFooter className='border-border bg-background/95 shrink-0 border-t px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6 sm:pb-4'>
                        <div className='mr-auto space-y-1'>
                            {draft.saved && (
                                <p className='text-xs text-emerald-600 dark:text-emerald-300'>
                                    {t('settings.saveSuccess')}
                                </p>
                            )}
                            {draft.saveWarningMessage && (
                                <p className='max-w-md text-xs leading-5 text-amber-700 dark:text-amber-300'>
                                    {draft.saveWarningMessage}
                                </p>
                            )}
                        </div>
                        <Button
                            variant='outline'
                            onClick={() => persistence.handleDialogOpenChange(false)}
                            className='rounded-xl'>
                            <LocalizedMessage id='tasks.cancel' />
                        </Button>
                        <Button
                            onClick={persistence.handleSave}
                            className='bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground rounded-xl shadow-sm disabled:shadow-none'>
                            <LocalizedMessage id='settings.saveAction' />
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <SettingsSubDialogs controller={controller} />
        </>
    );
}
