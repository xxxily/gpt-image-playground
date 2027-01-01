'use client';

import { useAppLanguage } from '@/components/app-language-provider';
import { useNotice } from '@/components/notice-provider';
import { hasBlockingUnloadTask } from '@/features/workbench/state/runtime';
import { buildRecoveredManagedTaskSubmitParams } from '@/features/workbench/state/workbench-types';
import type { SubmitParams } from '@/hooks/useTaskManager';
import type { CategorizedError } from '@/lib/api-error-category';
import type { AppConfig } from '@/lib/config';
import { isTauriDesktop } from '@/lib/desktop-runtime';
import { queryManagedTaskStatuses } from '@/lib/managed-task-client';
import { getPendingManagedTaskClientRecords, updateManagedTaskClientRecord } from '@/lib/managed-task-records';
import type { ShowcaseAttribution } from '@/lib/showcase';
import { trackShowcaseAnalyticsEvent } from '@/lib/showcase-analytics-client';
import type { TaskStatus } from '@/lib/tasks';
import type { VideoGenerationStatus } from '@/lib/video-types';
import * as React from 'react';

type TrackedImageTask = {
    id: string;
    status: TaskStatus;
    model: string;
    managedTaskId?: string;
    showcaseAttribution?: ShowcaseAttribution;
    errorCategory?: CategorizedError;
};

type UseWorkbenchTaskRecoveryParams = {
    appConfig: AppConfig;
    isInitialLoad: boolean;
    tasks: readonly TrackedImageTask[];
    videoTasks: readonly { status: VideoGenerationStatus }[];
    submitTasks: (paramsList: SubmitParams[]) => string[];
    setSelectedTaskId: React.Dispatch<React.SetStateAction<string | null>>;
};

export function useWorkbenchTaskRecovery({
    appConfig,
    isInitialLoad,
    tasks,
    videoTasks,
    submitTasks,
    setSelectedTaskId
}: UseWorkbenchTaskRecoveryParams) {
    const { addNotice } = useNotice();
    const { t } = useAppLanguage();

    const restoredManagedTaskIdsRef = React.useRef<Set<string>>(new Set());
    const showcaseTaskAnalyticsRef = React.useRef(new Map<string, string>());

    // Track showcase analytics across task lifecycle transitions.
    React.useEffect(() => {
        tasks.forEach((task) => {
            if (!task.showcaseAttribution) return;
            const previousStatus = showcaseTaskAnalyticsRef.current.get(task.id);
            if (!previousStatus) {
                showcaseTaskAnalyticsRef.current.set(task.id, task.status);
                trackShowcaseAnalyticsEvent({
                    event: 'showcase_generation_submit',
                    topicId: task.showcaseAttribution.topicId,
                    caseId: task.showcaseAttribution.caseId,
                    catalogRevision: task.showcaseAttribution.catalogRevision,
                    recipeVersion: task.showcaseAttribution.recipeVersion,
                    modelId: task.model
                });
            } else if (previousStatus !== task.status) {
                showcaseTaskAnalyticsRef.current.set(task.id, task.status);
                if (task.status === 'done') {
                    trackShowcaseAnalyticsEvent({
                        event: 'showcase_generation_success',
                        topicId: task.showcaseAttribution.topicId,
                        caseId: task.showcaseAttribution.caseId,
                        catalogRevision: task.showcaseAttribution.catalogRevision,
                        modelId: task.model
                    });
                } else if (task.status === 'error') {
                    trackShowcaseAnalyticsEvent({
                        event: 'showcase_generation_failure',
                        topicId: task.showcaseAttribution.topicId,
                        caseId: task.showcaseAttribution.caseId,
                        catalogRevision: task.showcaseAttribution.catalogRevision,
                        modelId: task.model,
                        errorCategory: task.errorCategory?.category ?? 'unknown'
                    });
                }
            }
        });
        const liveIds = new Set(tasks.map((task) => task.id));
        for (const id of showcaseTaskAnalyticsRef.current.keys()) {
            if (!liveIds.has(id)) showcaseTaskAnalyticsRef.current.delete(id);
        }
    }, [tasks]);

    const syncPendingManagedTasks = React.useCallback(async () => {
        if (isTauriDesktop()) return;
        const pending = getPendingManagedTaskClientRecords();
        if (pending.length === 0) return;
        try {
            const response = await queryManagedTaskStatuses({
                tasks: pending.map((record) => ({
                    managedTaskId: record.managedTaskId,
                    taskServiceId: record.taskServiceId
                }))
            });
            response.tasks.forEach((task) => {
                updateManagedTaskClientRecord(task.taskId, {
                    status: task.status,
                    lastSyncedAt: Date.now(),
                    ...(task.completedAt ? { completedAt: Date.parse(task.completedAt) || Date.now() } : {})
                });
            });
            response.missingTaskIds.forEach((managedTaskId) => {
                updateManagedTaskClientRecord(managedTaskId, {
                    status: 'expired',
                    lastSyncedAt: Date.now(),
                    resultImportError: 'Task service no longer has this task.'
                });
            });
        } catch (err) {
            console.warn('Managed task pending sync failed:', err);
        }
    }, []);

    const restorePendingManagedTasks = React.useCallback(
        async (options?: { allowPreviouslyRestored?: boolean }) => {
            if (isInitialLoad || isTauriDesktop()) return;
            await syncPendingManagedTasks();
            const activeManagedTaskIds = new Set(
                tasks.map((task) => task.managedTaskId).filter((value): value is string => Boolean(value))
            );
            const pendingRecords = getPendingManagedTaskClientRecords();
            if (options?.allowPreviouslyRestored) {
                pendingRecords.forEach((record) => {
                    if (!activeManagedTaskIds.has(record.managedTaskId)) {
                        restoredManagedTaskIdsRef.current.delete(record.managedTaskId);
                    }
                });
            }
            const records = pendingRecords.filter(
                (record) =>
                    !restoredManagedTaskIdsRef.current.has(record.managedTaskId) &&
                    !activeManagedTaskIds.has(record.managedTaskId)
            );
            if (records.length === 0) return;
            const taskIds = submitTasks(
                records.map((record) => buildRecoveredManagedTaskSubmitParams(record, appConfig))
            );
            records.forEach((record) => restoredManagedTaskIdsRef.current.add(record.managedTaskId));
            if (taskIds[0]) {
                setSelectedTaskId((current) => current ?? taskIds[0] ?? null);
                addNotice(t('managedTasks.notice.restoredPending', { count: records.length }), 'info');
            }
        },
        [addNotice, appConfig, isInitialLoad, setSelectedTaskId, submitTasks, syncPendingManagedTasks, t, tasks]
    );

    React.useEffect(() => {
        void restorePendingManagedTasks();
    }, [restorePendingManagedTasks]);

    React.useEffect(() => {
        if (isTauriDesktop()) return;
        const handleResume = () => {
            void restorePendingManagedTasks({ allowPreviouslyRestored: true });
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                void restorePendingManagedTasks({ allowPreviouslyRestored: true });
            }
        };
        window.addEventListener('online', handleResume);
        window.addEventListener('focus', handleResume);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            window.removeEventListener('online', handleResume);
            window.removeEventListener('focus', handleResume);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [restorePendingManagedTasks]);

    const shouldBlockPageUnload = React.useMemo(
        () => hasBlockingUnloadTask({ imageTasks: tasks, videoTasks }),
        [tasks, videoTasks]
    );

    React.useEffect(() => {
        if (isTauriDesktop() || !shouldBlockPageUnload) return;
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [shouldBlockPageUnload]);
}
