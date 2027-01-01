'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { LocalizedMessage } from '@/components/localized-message';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    getSharePasswordRequiredMessage,
    getSharePasswordWarningMessage,
    SHARE_PASSWORD_MIN_LENGTH
} from '@/lib/share-crypto';
import {
    clearThrottleState,
    getRemainingThrottleMs,
    recordFailedAttempt,
    shareThrottleKey
} from '@/lib/unlock-throttle';
import { AlertTriangle, LockKeyhole } from 'lucide-react';
import * as React from 'react';

const DEFAULT_THROTTLE_KEY = shareThrottleKey('__default__');

type SecureShareUnlockDialogProps = {
    open: boolean;
    isUnlocking: boolean;
    errorMessage: string;
    onUnlock: (password: string) => Promise<void>;
    onOpenChange: (open: boolean) => void;
    shareId?: string;
    onUnlockSuccess?: () => void;
};

export function SecureShareUnlockDialog({
    open,
    isUnlocking,
    errorMessage,
    onUnlock,
    onOpenChange,
    shareId,
    onUnlockSuccess
}: SecureShareUnlockDialogProps) {
    const throttleKey = shareId ? shareThrottleKey(shareId) : DEFAULT_THROTTLE_KEY;

    React.useEffect(() => {
        if (!open && !errorMessage) {
            clearThrottleState(throttleKey);
            onUnlockSuccess?.();
        }
    }, [open, errorMessage, throttleKey, onUnlockSuccess]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {open && (
                <SecureShareUnlockDialogBody
                    key={throttleKey}
                    throttleKey={throttleKey}
                    isUnlocking={isUnlocking}
                    errorMessage={errorMessage}
                    onUnlock={onUnlock}
                    onOpenChange={onOpenChange}
                />
            )}
        </Dialog>
    );
}

function SecureShareUnlockDialogBody({
    throttleKey,
    isUnlocking,
    errorMessage,
    onUnlock,
    onOpenChange
}: {
    throttleKey: string;
    isUnlocking: boolean;
    errorMessage: string;
    onUnlock: (password: string) => Promise<void>;
    onOpenChange: (open: boolean) => void;
}) {
    const [password, setPassword] = React.useState('');
    const [remainingMs, setRemainingMs] = React.useState(() => getRemainingThrottleMs(throttleKey));
    const [failedAttempts, setFailedAttempts] = React.useState(0);
    const lastCountedErrorRef = React.useRef<string>('');
    const prevIsUnlockingRef = React.useRef(false);
    const inputRef = React.useRef<HTMLInputElement>(null);
    const { t } = useAppLanguage();
    const requiredMessage = getSharePasswordRequiredMessage(password);
    const warningMessage = getSharePasswordWarningMessage(password);
    const isThrottled = remainingMs > 0;
    const canUnlock = !requiredMessage && !isUnlocking && !isThrottled;

    React.useEffect(() => {
        const timer = window.setTimeout(() => inputRef.current?.focus(), 50);
        return () => window.clearTimeout(timer);
    }, []);

    React.useEffect(() => {
        if (!isThrottled) return;

        const interval = window.setInterval(() => {
            setRemainingMs((prev) => {
                const next = Math.max(0, prev - 1000);
                if (next === 0) {
                    window.clearInterval(interval);
                }
                return next;
            });
        }, 1000);

        return () => window.clearInterval(interval);
    }, [isThrottled]);

    React.useEffect(() => {
        const shouldRecordFailure =
            prevIsUnlockingRef.current &&
            !isUnlocking &&
            Boolean(errorMessage) &&
            errorMessage !== lastCountedErrorRef.current;
        prevIsUnlockingRef.current = isUnlocking;

        if (!shouldRecordFailure) return;
        lastCountedErrorRef.current = errorMessage;
        const timer = window.setTimeout(() => {
            const state = recordFailedAttempt(throttleKey);
            setFailedAttempts(state.failedAttempts);
            setRemainingMs(getRemainingThrottleMs(throttleKey));
        }, 0);
        return () => window.clearTimeout(timer);
    }, [errorMessage, isUnlocking, throttleKey]);

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canUnlock) return;
        await onUnlock(password);
    };

    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const throttledMessage = t('share.unlock.throttled', { count: failedAttempts, seconds: remainingSeconds });
    const waitMessage = t('share.unlock.waitSeconds', { seconds: remainingSeconds });

    return (
        <DialogContent className='border-border bg-background text-foreground shadow-2xl sm:max-w-[460px]'>
            <form onSubmit={handleSubmit} className='space-y-5'>
                <DialogHeader>
                    <div className='mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'>
                        <LockKeyhole className='h-5 w-5' aria-hidden='true' />
                    </div>
                    <DialogTitle>
                        <LocalizedMessage id='share.decryptShareLink' />
                    </DialogTitle>
                    <DialogDescription>
                        <LocalizedMessage id='share.thisLinkEncryptsThePromptModelAndOptional' />
                    </DialogDescription>
                </DialogHeader>

                {isThrottled && (
                    <div
                        className='flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300'
                        role='alert'>
                        <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0' aria-hidden='true' />
                        <span className='text-sm leading-5'>{throttledMessage}</span>
                    </div>
                )}

                <div className='space-y-2'>
                    <Label htmlFor='secure-share-password'>
                        <LocalizedMessage id='share.decryptionPassword' />
                    </Label>
                    <Input
                        ref={inputRef}
                        id='secure-share-password'
                        name='secure-share-one-time-decryption-key'
                        type='password'
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={t('share.passwordMinLengthSuggestion', {
                            count: SHARE_PASSWORD_MIN_LENGTH
                        })}
                        autoComplete='one-time-code'
                        autoCorrect='off'
                        autoCapitalize='none'
                        data-1p-ignore='true'
                        data-bwignore='true'
                        data-lpignore='true'
                        className='rounded-xl'
                        aria-describedby='secure-share-password-help'
                    />
                    <p id='secure-share-password-help' className='text-muted-foreground text-xs leading-5'>
                        <LocalizedMessage id='share.thePasswordIsNotSavedInTheBrowser' />
                    </p>
                    <p className='text-muted-foreground text-xs leading-5'>{t('share.unlock.caseSensitive')}</p>
                </div>

                {(requiredMessage || errorMessage) && !isThrottled && (
                    <p className='flex items-start gap-2 text-xs leading-5 text-red-600 dark:text-red-300' role='alert'>
                        <AlertTriangle className='mt-0.5 h-3.5 w-3.5 shrink-0' aria-hidden='true' />
                        <span>{errorMessage || requiredMessage}</span>
                    </p>
                )}
                {warningMessage && !requiredMessage && !errorMessage && !isThrottled && (
                    <p
                        className='flex items-start gap-2 text-xs leading-5 text-amber-700 dark:text-amber-300'
                        role='status'>
                        <AlertTriangle className='mt-0.5 h-3.5 w-3.5 shrink-0' aria-hidden='true' />
                        <span>
                            {warningMessage}{' '}
                            <LocalizedMessage id='share.ifTheSenderIntentionallyUsedThisPasswordYou' />
                        </span>
                    </p>
                )}

                <DialogFooter className='gap-2'>
                    <Button
                        type='button'
                        variant='outline'
                        className='rounded-xl'
                        onClick={() => onOpenChange(false)}>
                        <LocalizedMessage id='share.notNow' />
                    </Button>
                    <Button
                        type='submit'
                        disabled={!canUnlock}
                        className='rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-emerald-50 shadow-lg shadow-emerald-600/20 transition-all duration-200 hover:brightness-110 disabled:shadow-none disabled:brightness-100'>
                        <LockKeyhole className='h-4 w-4' aria-hidden='true' />
                        {isThrottled
                            ? waitMessage
                            : isUnlocking
                              ? t('share.unlock.unlocking')
                              : t('share.unlock.submit')}
                    </Button>
                </DialogFooter>
            </form>
        </DialogContent>
    );
}
