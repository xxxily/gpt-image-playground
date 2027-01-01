import { getAdminAuth } from '@/lib/server/auth';
import { toNextJsHandler } from 'better-auth/next-js';
import { NextResponse } from 'next/server';

const ALLOWED_GET_PATHS = new Set(['/api/auth/get-session', '/api/auth/ok']);
const ALLOWED_POST_PATHS = new Set(['/api/auth/sign-out']);

function normalizePathname(request: Request): string {
    try {
        return new URL(request.url).pathname.replace(/\/+$/u, '') || '/';
    } catch {
        return '';
    }
}

function endpointDisabledResponse(): NextResponse {
    return NextResponse.json(
        { error: '该认证端点已禁用，请使用管理后台认证接口。', code: 'auth_endpoint_disabled' },
        { status: 403 }
    );
}

export async function GET(request: Request) {
    if (!ALLOWED_GET_PATHS.has(normalizePathname(request))) {
        return endpointDisabledResponse();
    }
    const handler = toNextJsHandler(await getAdminAuth(request));
    return handler.GET(request);
}

export async function POST(request: Request) {
    if (!ALLOWED_POST_PATHS.has(normalizePathname(request))) {
        return endpointDisabledResponse();
    }
    const handler = toNextJsHandler(await getAdminAuth(request));
    return handler.POST(request);
}

export async function PATCH() {
    return endpointDisabledResponse();
}

export async function PUT() {
    return endpointDisabledResponse();
}

export async function DELETE() {
    return endpointDisabledResponse();
}
