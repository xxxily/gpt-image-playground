'use client';

import { useAccountSession } from '@/components/account/account-session-provider';
import { useAppLanguage } from '@/components/app-language-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
    Activity,
    ArrowLeft,
    ClipboardList,
    KeyRound,
    LayoutDashboard,
    LogOut,
    ShieldCheck,
    WalletCards
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';

const navItems = [
    { href: '/account', key: 'account.nav.overview', icon: LayoutDashboard },
    { href: '/account/api-keys', key: 'account.nav.apiKeys', icon: KeyRound },
    { href: '/account/usage', key: 'account.nav.usage', icon: Activity },
    { href: '/account/wallet', key: 'account.nav.wallet', icon: WalletCards },
    { href: '/account/tasks', key: 'account.nav.tasks', icon: ClipboardList },
    { href: '/account/security', key: 'account.nav.security', icon: ShieldCheck }
] as const;

const publicAccountPaths = new Set(['/account/login', '/account/forgot-password', '/account/reset-password']);

export function AccountShell({ children }: { children: React.ReactNode }) {
    const { t } = useAppLanguage();
    const { state, user, capabilities, logout } = useAccountSession();
    const pathname = usePathname();
    const router = useRouter();
    const [isLoggingOut, setIsLoggingOut] = React.useState(false);
    const isPublicAccountPath = publicAccountPaths.has(pathname);

    React.useEffect(() => {
        if (isPublicAccountPath) return;
        if (state === 'anonymous') router.replace(`/account/login?next=${encodeURIComponent(pathname)}`);
    }, [isPublicAccountPath, pathname, router, state]);

    const handleLogout = async () => {
        setIsLoggingOut(true);
        try {
            await logout();
            router.replace('/account/login');
        } finally {
            setIsLoggingOut(false);
        }
    };

    if (isPublicAccountPath) {
        return <>{children}</>;
    }

    if (state === 'loading') {
        return (
            <main id='main-content' className='app-theme-scope flex min-h-dvh items-center justify-center px-4'>
                <p className='text-muted-foreground text-sm'>{t('account.common.loading')}</p>
            </main>
        );
    }

    if (state !== 'authenticated' || !user) return null;

    return (
        <div className='app-theme-scope bg-background min-h-dvh'>
            <header className='border-panel-divider bg-background/92 sticky top-0 z-40 border-b backdrop-blur-xl'>
                <div className='mx-auto flex h-16 w-full max-w-[1480px] items-center gap-3 px-3 sm:px-5'>
                    <Link
                        href='/'
                        className='focus-visible:ring-ring/50 flex min-w-0 items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:outline-none'>
                        <span className='ring-border flex size-9 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm ring-1 dark:bg-white/95'>
                            <Image src='/favicon.svg' alt='' aria-hidden='true' width={24} height={24} />
                        </span>
                        <span className='hidden min-w-0 sm:block'>
                            <span className='block truncate text-sm font-semibold' data-i18n-skip>
                                GPT Image Playground
                            </span>
                            <span className='text-muted-foreground block truncate text-xs'>
                                {t('account.shell.accountCenter')}
                            </span>
                        </span>
                    </Link>
                    <div className='ml-auto flex min-w-0 items-center gap-1.5'>
                        <div className='border-panel-divider bg-panel-subtle hidden min-w-0 items-center gap-2 rounded-md border px-2.5 py-1.5 md:flex'>
                            <span className='size-1.5 rounded-full bg-emerald-500' aria-hidden='true' />
                            <span className='max-w-40 truncate text-xs font-medium' data-i18n-skip>
                                {capabilities?.systemName || t('account.shell.accountCenter')}
                            </span>
                        </div>
                        <ThemeToggle />
                        <Button variant='ghost' size='icon' asChild title={t('account.shell.backWorkbench')}>
                            <Link href='/' aria-label={t('account.shell.backWorkbench')}>
                                <ArrowLeft />
                            </Link>
                        </Button>
                        <Button
                            variant='ghost'
                            size='icon'
                            onClick={handleLogout}
                            disabled={isLoggingOut}
                            title={t('account.shell.signOut')}
                            aria-label={t('account.shell.signOut')}>
                            <LogOut />
                        </Button>
                    </div>
                </div>
            </header>

            <div className='mx-auto flex w-full max-w-[1480px] items-stretch'>
                <aside className='border-panel-divider hidden min-h-[calc(100dvh-4rem)] w-56 shrink-0 border-r px-3 py-5 lg:block'>
                    <div className='mb-5 px-2'>
                        <p className='truncate text-sm font-semibold' data-i18n-skip>
                            {user.displayName || user.username}
                        </p>
                        <p className='text-muted-foreground truncate text-xs' data-i18n-skip>
                            {user.email || `@${user.username}`}
                        </p>
                    </div>
                    <nav aria-label={t('account.shell.navigation')} className='space-y-1'>
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const active = pathname === item.href;
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        'focus-visible:ring-ring/50 flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                                        active
                                            ? 'bg-foreground text-background'
                                            : 'text-muted-foreground hover:bg-panel-subtle hover:text-foreground'
                                    )}>
                                    <Icon className='size-4' />
                                    <span>{t(item.key)}</span>
                                </Link>
                            );
                        })}
                    </nav>
                </aside>

                <div className='min-w-0 flex-1'>
                    <nav
                        aria-label={t('account.shell.navigation')}
                        className='border-panel-divider bg-background/95 sticky top-16 z-30 flex gap-1 overflow-x-auto border-b px-3 py-2 lg:hidden'>
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const active = pathname === item.href;
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    aria-current={active ? 'page' : undefined}
                                    className={cn(
                                        'flex h-9 shrink-0 items-center gap-2 rounded-md px-3 text-xs font-medium',
                                        active
                                            ? 'bg-foreground text-background'
                                            : 'text-muted-foreground hover:bg-panel-subtle'
                                    )}>
                                    <Icon className='size-3.5' />
                                    {t(item.key)}
                                </Link>
                            );
                        })}
                    </nav>
                    <main id='main-content' tabIndex={-1} className='min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8'>
                        {children}
                    </main>
                </div>
            </div>
        </div>
    );
}
