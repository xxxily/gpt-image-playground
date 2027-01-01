export {
    getOrCreateSyncDeviceId,
    type ImageSyncPreview,
    type S3ConnectionTestResponse,
    type S3StatusResponse
} from '@/lib/sync/client/types';

export {
    createS3StorageProvider,
    downloadLatestSnapshot,
    fetchS3Status,
    findLatestManifestKey,
    isRemoteObjectCurrent,
    listSnapshots,
    testS3Connection
} from '@/lib/sync/client/transport';

export {
    applyManifestScope,
    buildManifestBackupKey,
    buildSyncedImageObjectKey,
    createBulkDeletionPlan,
    filterManifestImagesByHistoryType,
    filterManifestImagesBySince,
    getRestorePlan,
    mergeManifestImageEntries,
    mergePreviousImageEntriesForMetadata,
    mergeRestoredImageHistory,
    normalizeRestoredImageHistoryForIndexedDb,
    normalizeRestoredVisionTextHistoryForIndexedDb
} from '@/lib/sync/client/merge';

export {
    isDownloadedImageBlobCurrent,
    isIndexedDbImageRecordCurrent,
    isIndexedDbImageRecordProbablyCurrent
} from '@/lib/sync/client/blob-sync';

export {
    deleteRemoteImages,
    previewUploadSnapshot,
    uploadSnapshot
} from '@/lib/sync/client/upload-orchestrator';

export {
    downloadAndRestoreSnapshot,
    previewRestoreSnapshot,
    restoreFromSnapshot
} from '@/lib/sync/client/restore-orchestrator';
