import { getAdminBootstrapState } from '@/lib/server/auth';
import { NextResponse } from 'next/server';

export async function GET() {
    const state = await getAdminBootstrapState();
    return NextResponse.json({
        initialized: state.hasOwner
    });
}
