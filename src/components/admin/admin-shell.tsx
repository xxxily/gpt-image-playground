'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import {
    Drawer,
    DrawerBody,
    DrawerContent,
    DrawerDescription,
    DrawerHeader,
    DrawerTitle
} from '@/components/ui/drawer';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils';
import {
    ArrowLeft,
    Blocks,
    ChevronsLeft,
    ChevronsRight,
    CircleGauge,
    KeyRound,
    Languages,
    Layers3,
    Link2,
    LogOut,
    Menu,
    Network,
    ScrollText,
    Settings2,
    Sparkles,
    UserCog,
    Users,
    Workflow
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import * as React from 'react';

type AdminShellProps = {
    children: React.ReactNode;
    admin: {
        name: string;
        email: string;
        role: string;
    };
};

type AdminNavItem = {
    href: string;
    labelKey: string;
    icon: LucideIcon;
};

type AdminNavGroup = {
    key: string;
    items: AdminNavItem[];
};

const navGroups: AdminNavGroup[] = [
    {
        key: 'admin.console.group.workspace',
        items: [{ href: '/admin', labelKey: 'admin.nav.overview', icon: CircleGauge }]
    },
    {
        key: 'admin.console.group.accounts',
        items: [
            { href: '/admin/account-integrations', labelKey: 'admin.nav.accountIntegrations', icon: Network },
            { href: '/admin/account-users', labelKey: 'admin.nav.accountUsers', icon: Users },
            { href: '/admin/managed-tasks', labelKey: 'admin.nav.managedTasks', icon: Workflow }
        ]
    },
    {
        key: 'admin.console.group.content',
        items: [
            { href: '/admin/promo', labelKey: 'admin.nav.promo', icon: Sparkles },
            { href: '/admin/showcases', labelKey: 'admin.nav.showcases', icon: Layers3 },
            { href: '/admin/public-actions', labelKey: 'admin.nav.publicActions', icon: KeyRound },
            { href: '/admin/short-links', labelKey: 'admin.nav.shortLinks', icon: Link2 }
        ]
    },
    {
        key: 'admin.console.group.system',
        items: [
            { href: '/admin/users', labelKey: 'admin.nav.adminUsers', icon: UserCog },
            { href: '/admin/audit', labelKey: 'admin.nav.audit', icon: ScrollText },
            { href: '/admin/settings', labelKey: 'admin.nav.settings', icon: Settings2 }
        ]
    }
];

const allNavItems = navGroups.flatMap((group) => group.items);

function isActivePath(pathname: string, href: string): boolean {
    return pathname === href || (href !== '/admin' && pathname.startsWith(`${href}/`));
}

function Navigation({
    collapsed,
    pathname,
    onNavigate
}: {
    collapsed: boolean;
    pathname: string;
    onNavigate?: () => void;
}) {
    const { t } = useAppLanguage();
    return (
        <nav aria-label={t('admin.console.navigation')} className='space-y-5'>
            {navGroups.map((group) => (
                <div key={group.key}>
                    <p
                        className={cn(
                            'text-on-panel-faint mb-1.5 h-5 px-3 text-[11px] font-semibold uppercase transition-opacity',
                            collapsed && 'pointer-events-none opacity-0'
                        )}>
                        {t(group.key)}
                    </p>
                    <div className='space-y-1'>
                        {group.items.map((item) => {
                            const Icon = item.icon;
                            const active = isActivePath(pathname, item.href);
                            return (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    onClick={onNavigate}
                                    aria-current={active ? 'page' : undefined}
                                    title={collapsed ? t(item.labelKey) : undefined}
                                    className={cn(
                                        'focus-visible:ring-ring/50 flex h-10 items-center rounded-md text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none',
                                        collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                                        active
                                            ? 'bg-foreground text-background shadow-sm'
                                            : 'text-muted-foreground hover:bg-panel-subtle hover:text-foreground'
                                    )}>
                                    <Icon className='size-4 shrink-0' />
                                    <span className={cn('truncate', collapsed && 'sr-only')}>{t(item.labelKey)}</span>
                                </Link>
                            );
                        })}
                    </div>
                </div>
            ))}
        </nav>
    );
}

function AdminIdentity({ admin, compact = false }: { admin: AdminShellProps['admin']; compact?: boolean }) {
    const { t } = useAppLanguage();
    const roleKey = `admin.console.role.${['owner', 'admin', 'viewer'].includes(admin.role) ? admin.role : 'viewer'}`;
    const initial = (admin.name || admin.email || 'A').trim().slice(0, 1).toUpperCase();
    return (
        <div className={cn('flex min-w-0 items-center', compact ? 'justify-center' : 'gap-3')}>
            <span
                className='bg-panel-subtle border-panel-divider flex size-9 shrink-0 items-center justify-center rounded-md border text-sm font-semibold'
                data-i18n-skip>
                {initial}
            </span>
            {compact ? null : (
                <div className='min-w-0'>
                    <p className='truncate text-sm font-medium' data-i18n-skip>
                        {admin.name || admin.email}
                    </p>
                    <p className='text-muted-foreground truncate text-xs'>{t(roleKey)}</p>
                </div>
            )}
        </div>
    );
}

export function AdminShell({ children, admin }: AdminShellProps) {
    const { language, setLanguage, t } = useAppLanguage();
    const pathname = usePathname();
    const router = useRouter();
    const [collapsed, setCollapsed] = React.useState(false);
    const [mobileOpenPathname, setMobileOpenPathname] = React.useState<string | null>(null);
    const mobileOpen = mobileOpenPathname === pathname;
    const setMobileOpen = React.useCallback(
        (nextOpen: boolean) => setMobileOpenPathname(nextOpen ? pathname : null),
        [pathname]
    );
    const [isLoggingOut, setIsLoggingOut] = React.useState(false);

    const activeItem = [...allNavItems]
        .sort((left, right) => right.href.length - left.href.length)
        .find((item) => isActivePath(pathname, item.href));

    const handleLogout = async () => {
        setIsLoggingOut(true);
        try {
            await fetch('/api/admin/logout', { method: 'POST' });
            router.push('/admin/login');
            router.refresh();
        } finally {
            setIsLoggingOut(false);
        }
    };

    return (
        <div className='app-theme-scope bg-background min-h-dvh'>
            <div className='flex min-h-dvh'>
                <aside
                    className={cn(
                        'border-panel-divider bg-background sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 lg:flex',
                        collapsed ? 'w-[72px]' : 'w-64'
                    )}>
                    <div
                        className={cn(
                            'border-panel-divider flex h-16 shrink-0 items-center border-b',
                            collapsed ? 'justify-center px-2' : 'gap-3 px-4'
                        )}>
                        <span className='ring-border bg-card flex size-9 shrink-0 items-center justify-center rounded-lg shadow-sm ring-1'>
                            <Image src='/favicon.svg' alt='' aria-hidden='true' width={24} height={24} />
                        </span>
                        {collapsed ? null : (
                            <div className='min-w-0'>
                                <p className='truncate text-sm font-semibold' data-i18n-skip>
                                    {t('admin.console.product')}
                                </p>
                                <p className='text-muted-foreground truncate text-xs'>{t('admin.console.subtitle')}</p>
                            </div>
                        )}
                    </div>

                    <div className='min-h-0 flex-1 overflow-y-auto px-3 py-5'>
                        <Navigation collapsed={collapsed} pathname={pathname} />
                    </div>

                    <div className='border-panel-divider shrink-0 space-y-3 border-t p-3'>
                        <AdminIdentity admin={admin} compact={collapsed} />
                        <IconButton
                            variant='ghost'
                            size='sm'
                            className='w-full'
                            aria-label={t(collapsed ? 'admin.console.expand' : 'admin.console.collapse')}
                            tooltip={t(collapsed ? 'admin.console.expand' : 'admin.console.collapse')}
                            tooltipSide='right'
                            onClick={() => setCollapsed((value) => !value)}>
                            {collapsed ? <ChevronsRight /> : <ChevronsLeft />}
                            {collapsed ? null : <span className='ml-2'>{t('admin.console.collapse')}</span>}
                        </IconButton>
                    </div>
                </aside>

                <div className='min-w-0 flex-1'>
                    <header className='border-panel-divider bg-background/92 sticky top-0 z-40 flex h-16 items-center gap-3 border-b px-3 backdrop-blur-xl sm:px-5'>
                        <IconButton
                            className='lg:hidden'
                            aria-label={t('admin.console.menu')}
                            tooltip={t('admin.console.menu')}
                            onClick={() => setMobileOpen(true)}>
                            <Menu />
                        </IconButton>
                        <div className='min-w-0'>
                            <p className='truncate text-sm font-semibold'>
                                {t(activeItem?.labelKey || 'admin.nav.overview')}
                            </p>
                            <p className='text-muted-foreground hidden truncate text-xs sm:block'>
                                {t('admin.console.subtitle')}
                            </p>
                        </div>
                        <div className='ml-auto flex shrink-0 items-center gap-1'>
                            <IconButton
                                aria-label={t('admin.console.switchLanguage')}
                                tooltip={t('admin.console.switchLanguage')}
                                onClick={() => setLanguage(language === 'zh-CN' ? 'en-US' : 'zh-CN')}>
                                <Languages />
                            </IconButton>
                            <ThemeToggle />
                            <IconButton
                                asChild
                                aria-label={t('admin.console.backWorkbench')}
                                tooltip={t('admin.console.backWorkbench')}>
                                <Link href='/'>
                                    <ArrowLeft />
                                </Link>
                            </IconButton>
                            <IconButton
                                aria-label={t('admin.console.signOut')}
                                tooltip={t('admin.console.signOut')}
                                onClick={handleLogout}
                                disabled={isLoggingOut}>
                                <LogOut />
                            </IconButton>
                        </div>
                    </header>
                    <main id='main-content' tabIndex={-1} className='min-w-0 px-4 py-6 sm:px-6 lg:px-8 lg:py-8'>
                        <div className='mx-auto w-full max-w-[1600px]'>{children}</div>
                    </main>
                </div>
            </div>

            <Drawer open={mobileOpen} onOpenChange={setMobileOpen} side='left' preferredWidth='18rem'>
                <DrawerContent className='sm:max-w-72'>
                    <DrawerHeader>
                        <DrawerTitle className='flex items-center gap-2'>
                            <Blocks className='size-4' />
                            {t('admin.console.subtitle')}
                        </DrawerTitle>
                        <DrawerDescription data-i18n-skip>{admin.email}</DrawerDescription>
                    </DrawerHeader>
                    <DrawerBody className='px-3'>
                        <Navigation collapsed={false} pathname={pathname} onNavigate={() => setMobileOpen(false)} />
                    </DrawerBody>
                    <div className='border-panel-divider border-t p-4'>
                        <AdminIdentity admin={admin} />
                        <Button
                            variant='outline'
                            className='mt-4 w-full'
                            onClick={handleLogout}
                            disabled={isLoggingOut}>
                            <LogOut />
                            {t('admin.console.signOut')}
                        </Button>
                    </div>
                </DrawerContent>
            </Drawer>
        </div>
    );
}
