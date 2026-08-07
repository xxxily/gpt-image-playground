'use client';

import { useAccountSession } from '@/components/account/account-session-provider';
import { useAppLanguage } from '@/components/app-language-provider';
import { IconButton } from '@/components/ui/icon-button';
import { CloudOff, LogIn, UserRound } from 'lucide-react';
import Link from 'next/link';

function initials(value: string): string {
    const normalized = value.trim();
    if (!normalized) return '';
    return Array.from(normalized).slice(0, 2).join('').toUpperCase();
}

export function AccountStatusButton() {
    const { t } = useAppLanguage();
    const { state, user } = useAccountSession();

    if (state === 'loading') {
        return (
            <IconButton
                aria-label={t('account.common.loading')}
                tooltip={t('account.common.loading')}
                disabled
                className='animate-pulse'>
                <UserRound />
            </IconButton>
        );
    }

    if (state === 'unavailable') {
        return (
            <IconButton
                aria-label={t('account.header.serviceUnavailable')}
                tooltip={t('account.header.serviceUnavailable')}
                disabled>
                <CloudOff />
            </IconButton>
        );
    }

    if (state === 'authenticated' && user) {
        const label = t('account.header.open');
        return (
            <IconButton asChild aria-label={label} tooltip={label} variant='subtle'>
                <Link href='/account'>
                    <span className='text-[11px] font-semibold' data-i18n-skip>
                        {initials(user.displayName || user.username)}
                    </span>
                </Link>
            </IconButton>
        );
    }

    const label = t('account.header.signIn');
    return (
        <IconButton asChild aria-label={label} tooltip={label}>
            <Link href='/account/login'>
                <LogIn />
            </Link>
        </IconButton>
    );
}
