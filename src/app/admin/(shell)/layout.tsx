import { AdminShell } from '@/components/admin/admin-shell';
import { getAdminBootstrapState, getAdminSession } from '@/lib/server/auth';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

export default async function AdminShellLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    const requestHeaders = await headers();
    const session = await getAdminSession(requestHeaders);
    if (!session) {
        const bootstrapState = await getAdminBootstrapState();
        redirect(bootstrapState.hasOwner ? '/admin/login' : '/admin/setup');
    }

    return <AdminShell admin={{ name: session.name, email: session.email, role: session.role }}>{children}</AdminShell>;
}
