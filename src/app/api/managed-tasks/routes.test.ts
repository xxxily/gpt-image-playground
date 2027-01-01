import { POST as postQueryRoute } from '@/app/api/managed-tasks/query/route';
import { POST as postResolveRoute } from '@/app/api/managed-tasks/resolve/route';
import { POST as postResultRoute } from '@/app/api/managed-tasks/result/route';
import { POST as postSubmitRoute } from '@/app/api/managed-tasks/submit/route';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const originalFlag = process.env.MANAGED_TASKS_ENABLED;

afterEach(() => {
    vi.restoreAllMocks();
    if (originalFlag === undefined) delete process.env.MANAGED_TASKS_ENABLED;
    else process.env.MANAGED_TASKS_ENABLED = originalFlag;
});

describe('D5 & H4 /api/managed-tasks/* default isolation and IDOR protection', () => {
    it('disables managed task routes by default when MANAGED_TASKS_ENABLED is unset', async () => {
        delete process.env.MANAGED_TASKS_ENABLED;

        const resolveRes = await postResolveRoute(
            new NextRequest('https://app.example.test/api/managed-tasks/resolve', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ defaultMode: 'direct' })
            })
        );
        expect(resolveRes.status).toBe(200);
        expect(await resolveRes.json()).toEqual({ mode: 'direct', reason: 'managed_tasks_disabled' });

        for (const [url, handler, body] of [
            ['https://app.example.test/api/managed-tasks/submit', postSubmitRoute, {}],
            [
                'https://app.example.test/api/managed-tasks/query',
                postQueryRoute,
                { tasks: [{ taskServiceId: 'svc_1', managedTaskId: 'mgt_1' }] }
            ],
            [
                'https://app.example.test/api/managed-tasks/result',
                postResultRoute,
                { taskServiceId: 'svc_1', managedTaskId: 'mgt_1' }
            ]
        ] as const) {
            const res = await handler(
                new NextRequest(url, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(body)
                })
            );
            expect(res.status, `${url} should return 403 when disabled`).toBe(403);
            expect((await res.json()).code).toBe('managed_tasks_disabled');
        }
    });

    it('rejects bare (taskServiceId, managedTaskId) query and result requests without access token or account session even when enabled', async () => {
        process.env.MANAGED_TASKS_ENABLED = 'true';
        const fetchMock = vi.spyOn(globalThis, 'fetch');

        const queryRes = await postQueryRoute(
            new NextRequest('https://app.example.test/api/managed-tasks/query', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ tasks: [{ taskServiceId: 'svc_1', managedTaskId: 'mgt_victim' }] })
            })
        );
        expect(queryRes.status).toBe(401);

        const resultRes = await postResultRoute(
            new NextRequest('https://app.example.test/api/managed-tasks/result', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ taskServiceId: 'svc_1', managedTaskId: 'mgt_victim' })
            })
        );
        expect(resultRes.status).toBe(401);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
