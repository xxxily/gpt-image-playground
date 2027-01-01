'use client';

import { LocalizedMessage } from '@/components/localized-message';
import { ModelListManagerDialog } from '@/components/settings/model-manager';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import type { SettingsPanelProps } from './types';

export function SettingsSubDialogs({ controller }: SettingsPanelProps) {
    const { t, draft, persistence } = controller;

    return (
        <>
            <Dialog
                open={draft.pendingEndpointSaveConfirmOpen}
                onOpenChange={draft.setPendingEndpointSaveConfirmOpen}>
                <DialogContent className='border-border bg-background text-foreground sm:max-w-md'>
                    <DialogHeader>
                        <DialogTitle>
                            <LocalizedMessage id='settings.endpoints.pendingDraft.title' />
                        </DialogTitle>
                        <DialogDescription>
                            <LocalizedMessage id='settings.endpoints.pendingDraft.description' />
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className='gap-2 sm:justify-end'>
                        <DialogClose asChild>
                            <Button type='button' variant='outline'>
                                <LocalizedMessage id='settings.general.keepEditing' />
                            </Button>
                        </DialogClose>
                        <Button
                            type='button'
                            variant='secondary'
                            onClick={persistence.handleSaveWithoutPendingEndpoint}>
                            <LocalizedMessage id='settings.endpoints.pendingDraft.saveWithoutAdding' />
                        </Button>
                        <Button type='button' onClick={persistence.handleAddPendingEndpointAndSave}>
                            <LocalizedMessage id='settings.endpoints.pendingDraft.addAndSave' />
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <Dialog open={draft.discardConfirmOpen} onOpenChange={draft.setDiscardConfirmOpen}>
                <DialogContent className='border-border bg-background text-foreground sm:max-w-md'>
                    <DialogHeader>
                        <DialogTitle>
                            <LocalizedMessage id='settings.general.discardUnsavedSettings' />
                        </DialogTitle>
                        <DialogDescription>
                            <LocalizedMessage id='settings.general.currentSettingsHaveUnsavedChangesClosingWillNot' />
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter className='gap-2 sm:justify-end'>
                        <DialogClose asChild>
                            <Button type='button' variant='outline'>
                                <LocalizedMessage id='settings.general.keepEditing' />
                            </Button>
                        </DialogClose>
                        <Button type='button' variant='destructive' onClick={persistence.handleConfirmDiscardChanges}>
                            <LocalizedMessage id='settings.general.discardChanges' />
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
            <ModelListManagerDialog
                state={draft.modelManagerDialog}
                onOpenChange={(nextOpen) => {
                    if (!nextOpen) draft.setModelManagerDialog(null);
                }}
                t={t}
            />
        </>
    );
}
