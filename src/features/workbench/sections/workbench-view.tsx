'use client';

import { WorkbenchShell } from '@/features/workbench/page/workbench-shell';
import { buildWorkbenchDialogsProps } from '@/features/workbench/sections/workbench-dialogs-props';
import {
    buildWorkbenchEditingFormProps,
    buildWorkbenchOutputProps,
    buildWorkbenchWorkspaceAndHistoryProps
} from '@/features/workbench/sections/workbench-main-props';
import type { useWorkbenchBatchPlan } from '@/features/workbench/hooks/use-workbench-batch-plan';
import type { WorkbenchConfigState } from '@/features/workbench/hooks/use-workbench-config';
import type { useWorkbenchHistoryMedia } from '@/features/workbench/hooks/use-workbench-history-media';
import type { WorkbenchHistoryState } from '@/features/workbench/hooks/use-workbench-history-state';
import type { useWorkbenchImageHistoryActions } from '@/features/workbench/hooks/use-workbench-image-history-actions';
import type { useWorkbenchInputMedia } from '@/features/workbench/hooks/use-workbench-input-media';
import type { useWorkbenchMultimodalHistoryActions } from '@/features/workbench/hooks/use-workbench-multimodal-history-actions';
import type { useWorkbenchShare } from '@/features/workbench/hooks/use-workbench-share';
import type { useWorkbenchShowcase } from '@/features/workbench/hooks/use-workbench-showcase';
import type { WorkbenchSubmissionState } from '@/features/workbench/hooks/use-workbench-submission';
import type { useWorkbenchSync } from '@/features/workbench/hooks/use-workbench-sync';
import type { useWorkbenchWorkspaceLayout } from '@/features/workbench/hooks/use-workbench-workspace-layout';
import type { useWorkbenchWorkspaces } from '@/features/workbench/hooks/use-workbench-workspaces';
import type { WorkbenchTranslate } from '@/features/workbench/state/workbench-types';
import * as React from 'react';

type WorkbenchViewProps = {
    t: WorkbenchTranslate;
    error: string | null;
    onDismissError: () => void;
    onOpenShowcaseAttribution: (topicSlug: string, caseSlug: string) => void;
    onClearShowcaseAttribution: () => void;
    batchDisabledByShare: boolean;
    config: WorkbenchConfigState;
    inputMedia: ReturnType<typeof useWorkbenchInputMedia>;
    layout: ReturnType<typeof useWorkbenchWorkspaceLayout>;
    historyState: WorkbenchHistoryState;
    historyMedia: ReturnType<typeof useWorkbenchHistoryMedia>;
    imageHistoryActions: ReturnType<typeof useWorkbenchImageHistoryActions>;
    multimodalHistoryActions: ReturnType<typeof useWorkbenchMultimodalHistoryActions>;
    workspaces: ReturnType<typeof useWorkbenchWorkspaces>;
    submission: WorkbenchSubmissionState;
    batchPlan: ReturnType<typeof useWorkbenchBatchPlan>;
    share: ReturnType<typeof useWorkbenchShare>;
    showcase: ReturnType<typeof useWorkbenchShowcase>;
    sync: ReturnType<typeof useWorkbenchSync>;
};

export function WorkbenchView({
    t,
    error,
    onDismissError,
    onOpenShowcaseAttribution,
    onClearShowcaseAttribution,
    batchDisabledByShare,
    config,
    inputMedia,
    layout,
    historyState,
    historyMedia,
    imageHistoryActions,
    multimodalHistoryActions,
    workspaces,
    submission,
    batchPlan,
    share,
    showcase,
    sync
}: WorkbenchViewProps) {
    const dialogs = buildWorkbenchDialogsProps({
        t,
        config,
        inputMedia,
        layout,
        share,
        batchPlan,
        sync,
        imageHistoryActions,
        multimodalHistoryActions,
        workspaces
    });

    const editingFormProps = buildWorkbenchEditingFormProps({
        config,
        inputMedia,
        share,
        batchPlan,
        submission,
        batchDisabledByShare
    });

    const outputProps = buildWorkbenchOutputProps({
        t,
        error,
        onDismissError,
        config,
        inputMedia,
        historyState,
        historyMedia,
        submission,
        batchPlan,
        showcase,
        batchDisabledByShare
    });

    const { workspace, historyPanel } = buildWorkbenchWorkspaceAndHistoryProps({
        config,
        inputMedia,
        layout,
        historyState,
        historyMedia,
        imageHistoryActions,
        multimodalHistoryActions,
        workspaces,
        submission,
        sync
    });

    const attribution = showcase.showcaseAttribution;

    return (
        <WorkbenchShell
            t={t}
            isGlobalDragOver={inputMedia.showGlobalDragOverlay}
            workspace={workspace}
            header={{
                onConfigChange: config.handleConfigChange,
                settingsOpenTarget: config.settingsOpenTarget,
                promoProfileId: share.promoProfileId
            }}
            dialogs={dialogs}
            generationAnnouncement={inputMedia.generationAnnouncement}
            editingFormRef={inputMedia.editingFormRef}
            editingFormProps={editingFormProps}
            activeWorkspaceStatus={{
                key: historyState.activeCreativeWorkspace.id,
                name: historyState.activeWorkspaceDisplayName,
                openLabel: t('creativeWorkspaces.status.open'),
                onOpen: () => layout.handleOpenCreativeWorkspacesSurface('default')
            }}
            showcaseAttribution={
                attribution
                    ? {
                          topic: attribution.topicTitle,
                          showcaseCase: attribution.caseTitle,
                          onOpen: () => onOpenShowcaseAttribution(attribution.topicSlug, attribution.caseSlug),
                          onClear: onClearShowcaseAttribution
                      }
                    : null
            }
            outputAnchorRef={inputMedia.imageOutputAnchorRef}
            errorState={outputProps.errorState}
            batchOutput={outputProps.batchOutput}
            videoOutput={outputProps.videoOutput}
            textOutput={outputProps.textOutput}
            imageOutput={outputProps.imageOutput}
            taskTracker={outputProps.taskTracker}
            promoProfileId={share.promoProfileId}
            showcaseGuide={outputProps.showcaseGuide}
            historyPanel={historyPanel}
        />
    );
}
