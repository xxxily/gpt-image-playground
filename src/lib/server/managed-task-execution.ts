import { formatApiError } from '@/lib/api-error';
import { CONFIGURATION_REQUIRED_MESSAGE } from '@/lib/configuration-guidance';
import {
    normalizeManagedTaskBaseUrl,
    resolveManagedTaskExecution,
    type ManagedTaskResolutionInput
} from '@/lib/managed-task-config';
import type {
    ManagedTaskEndpointDescriptor,
    ManagedTaskImportRequest,
    ManagedTaskImportResponse,
    ManagedTaskInputAssetDescriptor,
    ManagedTaskModelDescriptor,
    ManagedTaskQueryRequest,
    ManagedTaskQueryResponse,
    ManagedTaskResolveRequest,
    ManagedTaskResolveResponse,
    ManagedTaskStatusResponse,
    ManagedTaskSubmitRequest,
    ManagedTaskSubmitResponse
} from '@/lib/managed-task-types';
import type { ModelCapabilities, ProviderKind, ProviderProtocol } from '@/lib/provider-model-catalog';
import type { ProviderUsage } from '@/lib/provider-types';
import { validatePublicHttpBaseUrl } from '@/lib/server-url-safety';
import {
    getAccountDefaultTokenCredential,
    type AccountSessionContext,
    type AccountTokenCredential
} from '@/lib/server/account-session';
import { recordAuditLog } from '@/lib/server/audit';
import { deriveDomainKey } from '@/lib/server/crypto-keys';
import { getServerDatabaseReady } from '@/lib/server/db';
import {
    getManagedTaskResolutionInput,
    getManagedTaskServiceInvocationConfig,
    type ManagedTaskServiceInvocationConfig
} from '@/lib/server/managed-task-admin';
import {
    resolveTaskServiceAuthorizationHeader,
    signManagedTaskAccessToken,
    verifyManagedTaskAccessToken
} from '@/lib/server/managed-task-auth';
import { accountManagedTasks, type AccountManagedTaskStatus } from '@/lib/server/schema';
import { and, desc, eq } from 'drizzle-orm';
import crypto from 'node:crypto';

type ManagedTaskServiceAccepted = {
    taskId: string;
    status: 'accepted' | 'queued';
    createdAt: string;
    updatedAt: string;
};

type ManagedTaskServiceQueryResponse = {
    tasks?: ManagedTaskStatusResponse[];
    missingTaskIds?: string[];
    requestedAt?: string;
};

type ManagedTaskResultManifest = {
    taskId: string;
    status: 'succeeded';
    outputs?: Array<{
        id: string;
        kind: string;
        filename?: string;
        mimeType?: string;
        size?: number;
        sha256?: string;
        downloadUrl?: string;
        expiresAt?: string;
    }>;
    providerUsage?: ProviderUsage;
    completedAt?: string;
    expiresAt?: string;
};

const MANAGED_TASK_CREDENTIAL_AAD = 'managed-task-execution-credential-v1';
const TASK_SERVICE_FETCH_TIMEOUT_MS = 10_000;
const TASK_SERVICE_RESULT_TIMEOUT_MS = 15_000;
const MAX_TASK_RESULT_IMAGE_BYTES = 50 * 1024 * 1024;

function trimString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function sha256Hex(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
}

function sealExecutionCredential(apiKey: string): { keyEnvelope: string; expiresAt: string; fingerprint: string } {
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const plaintext = JSON.stringify({ apiKey, expiresAt });
    const key = deriveDomainKey('managed-task-execution', 'execution-credential');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(MANAGED_TASK_CREDENTIAL_AAD));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
        keyEnvelope: [
            'sealed-box-v1',
            iv.toString('base64url'),
            tag.toString('base64url'),
            ciphertext.toString('base64url')
        ].join(':'),
        expiresAt,
        fingerprint: sha256Hex(apiKey).slice(0, 16)
    };
}

function normalizeEndpoint(input: ManagedTaskEndpointDescriptor): ManagedTaskEndpointDescriptor {
    const id = trimString(input?.id);
    const provider = trimString(input?.provider);
    const protocol = trimString(input?.protocol);
    if (!id || !provider || !protocol) throw new Error('managed-task endpoint context is incomplete.');
    const rawBaseUrl = trimString(input?.apiBaseUrl);
    let apiBaseUrl = '';
    if (rawBaseUrl) {
        const normalized = normalizeManagedTaskBaseUrl(rawBaseUrl);
        const validation = validatePublicHttpBaseUrl(normalized);
        if (!validation.ok) throw new Error(validation.reason);
        apiBaseUrl = validation.normalizedUrl;
    }
    return {
        id,
        provider,
        protocol,
        ...(apiBaseUrl ? { apiBaseUrl } : {}),
        ...(trimString(input?.name) ? { name: trimString(input.name) } : {})
    };
}

function normalizeModel(input: ManagedTaskModelDescriptor): ManagedTaskModelDescriptor {
    const rawModelId = trimString(input?.rawModelId);
    if (!rawModelId) throw new Error('managed-task model context is incomplete.');
    return {
        rawModelId,
        ...(trimString(input?.catalogEntryId) ? { catalogEntryId: trimString(input.catalogEntryId) } : {}),
        ...(trimString(input?.providerEndpointId) ? { providerEndpointId: trimString(input.providerEndpointId) } : {}),
        ...(trimString(input?.provider) ? { provider: trimString(input.provider) } : {}),
        ...(trimString(input?.protocol) ? { protocol: trimString(input.protocol) } : {}),
        capabilities: {
            tasks: Array.isArray(input?.capabilities?.tasks)
                ? input.capabilities.tasks.filter(
                      (task): task is string => typeof task === 'string' && task.trim().length > 0
                  )
                : []
        }
    };
}

function toResolutionInput(
    request: ManagedTaskResolveRequest
): Omit<ManagedTaskResolutionInput, 'services' | 'policies'> {
    const endpoint = normalizeEndpoint(request.endpoint);
    const model = normalizeModel(request.model);
    return {
        providerEndpoint: {
            id: endpoint.id,
            apiBaseUrl: endpoint.apiBaseUrl || '',
            provider: endpoint.provider as ProviderKind,
            protocol: endpoint.protocol as ProviderProtocol
        },
        model: {
            id: model.catalogEntryId || `${endpoint.id}::${encodeURIComponent(model.rawModelId)}`,
            rawModelId: model.rawModelId,
            providerEndpointId: model.providerEndpointId || endpoint.id,
            provider: (model.provider || endpoint.provider) as ProviderKind,
            protocol: (model.protocol || endpoint.protocol) as ProviderProtocol,
            capabilities: {
                tasks: (model.capabilities?.tasks ?? []) as ModelCapabilities['tasks'],
                inputModalities: [],
                outputModalities: []
            }
        },
        taskCapability: request.taskType,
        defaultMode: request.defaultMode
    };
}

function toResolveResponse(resolution: ReturnType<typeof resolveManagedTaskExecution>): ManagedTaskResolveResponse {
    return {
        mode: resolution.mode,
        reason: resolution.reason,
        ...(resolution.policyId ? { policyId: resolution.policyId } : {}),
        ...(resolution.policyName ? { policyName: resolution.policyName } : {}),
        ...(resolution.taskServiceId ? { taskServiceId: resolution.taskServiceId } : {}),
        ...(resolution.taskServiceName ? { taskServiceName: resolution.taskServiceName } : {}),
        ...(resolution.fallbackMode ? { fallbackMode: resolution.fallbackMode } : {})
    };
}

export async function resolveManagedTaskUserRequest(
    request: ManagedTaskResolveRequest
): Promise<ManagedTaskResolveResponse> {
    const config = await getManagedTaskResolutionInput();
    const resolution = resolveManagedTaskExecution({
        ...config,
        ...toResolutionInput(request)
    });
    return toResolveResponse(resolution);
}

function serviceUrl(service: ManagedTaskServiceInvocationConfig, pathname: string): string {
    return `${service.baseUrl.replace(/\/+$/u, '')}${pathname}`;
}

async function fetchTaskServiceJson<T>(
    service: ManagedTaskServiceInvocationConfig,
    pathname: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number } = {}
): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? TASK_SERVICE_FETCH_TIMEOUT_MS);
    const authorization = resolveTaskServiceAuthorizationHeader('runtime', service.authToken);
    try {
        const response = await fetch(serviceUrl(service, pathname), {
            method: options.method ?? 'GET',
            headers: {
                ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
                ...(authorization ? { authorization } : {})
            },
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            signal: controller.signal,
            cache: 'no-store'
        });
        const payload = (await response.json().catch(() => ({}))) as unknown;
        if (!response.ok) {
            throw new Error(formatApiError(payload, `Task service request failed with status ${response.status}`));
        }
        return payload as T;
    } finally {
        clearTimeout(timer);
    }
}

function normalizeInputAssets(value: ManagedTaskInputAssetDescriptor[]): ManagedTaskInputAssetDescriptor[] {
    if (!Array.isArray(value)) return [];
    return value
        .filter((asset) => asset && typeof asset === 'object')
        .map((asset) => ({
            kind: asset.kind,
            uploadRef: trimString(asset.uploadRef),
            ...(trimString(asset.filename) ? { filename: trimString(asset.filename) } : {}),
            ...(trimString(asset.mimeType) ? { mimeType: trimString(asset.mimeType) } : {}),
            ...(typeof asset.size === 'number' && Number.isFinite(asset.size) && asset.size > 0
                ? { size: Math.floor(asset.size) }
                : {}),
            ...(trimString(asset.sha256) ? { sha256: trimString(asset.sha256) } : {})
        }))
        .filter((asset) => Boolean(asset.uploadRef) && asset.kind === 'image');
}

function buildTaskServiceRequest(
    request: ManagedTaskSubmitRequest,
    credentialOverride?: {
        mode: ManagedTaskSubmitRequest['credential']['mode'];
        apiKey: string;
        userRef?: string;
    }
) {
    const endpoint = normalizeEndpoint(request.endpoint);
    const model = normalizeModel(request.model);
    const requestApiKey = 'apiKey' in request.credential ? request.credential.apiKey : undefined;
    const rawApiKey = trimString(credentialOverride?.apiKey || requestApiKey);
    if (!rawApiKey) throw new Error(CONFIGURATION_REQUIRED_MESSAGE);
    const sealedCredential = sealExecutionCredential(rawApiKey);
    const baseUrl = endpoint.apiBaseUrl || '';
    return {
        idempotencyKey: request.idempotencyKey,
        taskType: request.taskType,
        providerEndpointRef: {
            id: endpoint.id,
            provider: endpoint.provider,
            protocol: endpoint.protocol,
            ...(baseUrl ? { baseUrl } : {}),
            baseUrlFingerprint: sha256Hex(baseUrl || endpoint.id).slice(0, 32),
            ...(endpoint.name ? { displayName: endpoint.name } : {})
        },
        executionCredential: {
            mode: credentialOverride?.mode || request.credential.mode,
            keyEnvelope: sealedCredential.keyEnvelope,
            expiresAt: sealedCredential.expiresAt,
            fingerprint: sealedCredential.fingerprint,
            algorithm: 'sealed-box-v1' as const
        },
        model: {
            ...(model.catalogEntryId ? { catalogEntryId: model.catalogEntryId } : {}),
            rawModelId: model.rawModelId
        },
        prompt: request.prompt,
        parameters: request.parameters && typeof request.parameters === 'object' ? request.parameters : {},
        inputAssets: normalizeInputAssets(request.inputAssets),
        clientContext: {
            appInstanceId: trimString(request.clientContext.appInstanceId) || 'web',
            clientTaskId: request.clientTaskId,
            ...(trimString(request.clientContext.workspaceId)
                ? { workspaceId: trimString(request.clientContext.workspaceId) }
                : {}),
            source: request.clientContext.source,
            ...(trimString(request.clientContext.locale) ? { locale: trimString(request.clientContext.locale) } : {}),
            ...(credentialOverride?.userRef ? { userRef: credentialOverride.userRef } : {})
        }
    };
}

function assertServiceCapability(service: ManagedTaskServiceInvocationConfig, taskType: string): void {
    const taskTypes = service.capabilitiesSummary?.taskTypes ?? [];
    if (taskTypes.length > 0 && !taskTypes.includes(taskType)) {
        throw new Error(`Task service does not advertise ${taskType}.`);
    }
}

async function recordManagedTaskUserAudit(
    action: string,
    targetId: string,
    metadata: Record<string, unknown>
): Promise<void> {
    await recordAuditLog({
        actorType: 'app_user',
        action,
        targetType: 'managed_task',
        targetId,
        metadata
    });
}

type AccountManagedTaskRecord = typeof accountManagedTasks.$inferSelect;

export type AccountManagedTaskDto = {
    id: string;
    managedTaskId: string | null;
    clientTaskId: string;
    taskServiceId: string | null;
    taskServiceName: string | null;
    taskType: string;
    providerEndpointId: string;
    rawModelId: string;
    promptPreview: string;
    status: AccountManagedTaskStatus;
    retryable: boolean;
    cancellable: boolean;
    attempt: number;
    maxAttempts: number;
    progress: Record<string, unknown>;
    error: { code: string; message: string } | null;
    resultAvailable: boolean;
    createdAt: number;
    updatedAt: number;
    lastSyncedAt: number | null;
    startedAt: number | null;
    completedAt: number | null;
};

function accountTaskPreview(prompt: string): string {
    return prompt.trim().replace(/\s+/gu, ' ').slice(0, 160);
}

function accountTaskUserRef(context: AccountSessionContext): string {
    return sha256Hex(
        `${context.integration.record.id}:${context.integration.record.integrationEpoch}:${context.shadowUser.upstreamUserId}`
    ).slice(0, 32);
}

function accountManagedRequest(
    request: ManagedTaskSubmitRequest,
    context: AccountSessionContext
): ManagedTaskSubmitRequest {
    return {
        ...request,
        endpoint: {
            id: `account-managed:${context.integration.record.id}`,
            provider: 'openai-compatible',
            protocol: 'openai-images',
            apiBaseUrl: context.integration.record.publicBaseUrl,
            name: context.integration.record.name
        },
        credential: { mode: 'account-managed' }
    };
}

async function findAccountTaskByIdempotency(
    context: AccountSessionContext,
    idempotencyKey: string
): Promise<AccountManagedTaskRecord | null> {
    const db = await getServerDatabaseReady();
    const [record] = await db
        .select()
        .from(accountManagedTasks)
        .where(
            and(
                eq(accountManagedTasks.shadowUserId, context.shadowUser.id),
                eq(accountManagedTasks.idempotencyKey, idempotencyKey)
            )
        )
        .limit(1);
    return record || null;
}

async function prepareAccountManagedTask(
    context: AccountSessionContext,
    request: ManagedTaskSubmitRequest,
    service: ManagedTaskServiceInvocationConfig,
    credential: AccountTokenCredential,
    credentialFingerprint: string
): Promise<AccountManagedTaskRecord> {
    const existing = await findAccountTaskByIdempotency(context, request.idempotencyKey);
    if (existing) return existing;
    const now = new Date();
    const db = await getServerDatabaseReady();
    await db
        .insert(accountManagedTasks)
        .values({
            id: crypto.randomUUID(),
            shadowUserId: context.shadowUser.id,
            integrationId: context.integration.record.id,
            integrationEpoch: context.integration.record.integrationEpoch,
            upstreamTokenId: credential.tokenId,
            credentialFingerprint,
            taskServiceId: service.id,
            taskServiceName: service.name,
            clientTaskId: trimString(request.clientTaskId),
            idempotencyKey: trimString(request.idempotencyKey),
            taskType: request.taskType,
            providerEndpointId: request.endpoint.id,
            rawModelId: request.model.rawModelId,
            promptPreview: accountTaskPreview(request.prompt),
            status: 'submitting',
            metadataJson: JSON.stringify({
                source: request.clientContext.source,
                workspaceId: trimString(request.clientContext.workspaceId),
                modelCatalogEntryId: trimString(request.model.catalogEntryId)
            }),
            createdAt: now,
            updatedAt: now
        })
        .onConflictDoNothing();
    const record = await findAccountTaskByIdempotency(context, request.idempotencyKey);
    if (!record) throw new Error('账户任务索引创建失败。');
    return record;
}

async function markAccountManagedTaskAccepted(recordId: string, accepted: ManagedTaskServiceAccepted): Promise<void> {
    const now = new Date();
    const db = await getServerDatabaseReady();
    await db
        .update(accountManagedTasks)
        .set({
            managedTaskId: accepted.taskId,
            status: accepted.status,
            updatedAt: new Date(accepted.updatedAt || now),
            lastSyncedAt: now,
            errorCode: null,
            errorMessage: null
        })
        .where(eq(accountManagedTasks.id, recordId));
}

async function markAccountManagedTaskSubmissionFailed(recordId: string, error: unknown): Promise<void> {
    const message = (error instanceof Error ? error.message : String(error)).replace(/[\r\n\t]+/gu, ' ').slice(0, 500);
    const db = await getServerDatabaseReady();
    await db
        .update(accountManagedTasks)
        .set({
            status: 'failed',
            retryable: true,
            errorCode: 'submission_failed',
            errorMessage: message,
            updatedAt: new Date(),
            completedAt: new Date()
        })
        .where(eq(accountManagedTasks.id, recordId));
}

export async function submitManagedTaskUserRequest(
    request: ManagedTaskSubmitRequest,
    options: { accountContext?: AccountSessionContext } = {}
): Promise<ManagedTaskSubmitResponse> {
    const accountMode = request.credential.mode === 'account-managed';
    if (accountMode && !options.accountContext) throw new Error('Unauthorized: Account session is required.');
    const resolution = await resolveManagedTaskUserRequest({
        taskType: request.taskType,
        endpoint: request.endpoint,
        model: request.model,
        defaultMode: request.defaultMode
    });
    if (resolution.mode !== 'managed-task' || !resolution.taskServiceId) {
        return { accepted: false, resolution };
    }

    const service = await getManagedTaskServiceInvocationConfig(resolution.taskServiceId);
    if (!service) throw new Error('任务服务配置不存在或已禁用。');
    assertServiceCapability(service, request.taskType);
    let accountRecord: AccountManagedTaskRecord | null = null;
    let effectiveRequest = request;
    let serviceRequest;
    if (accountMode) {
        const context = options.accountContext!;
        const credential = await getAccountDefaultTokenCredential(context);
        if (!credential) throw new Error('账户默认 API Key 暂不可用。');
        effectiveRequest = accountManagedRequest(request, context);
        serviceRequest = buildTaskServiceRequest(effectiveRequest, {
            mode: 'account-managed',
            apiKey: credential.apiKey,
            userRef: accountTaskUserRef(context)
        });
        accountRecord = await prepareAccountManagedTask(
            context,
            effectiveRequest,
            service,
            credential,
            serviceRequest.executionCredential.fingerprint
        );
    } else {
        serviceRequest = buildTaskServiceRequest(request);
    }
    let accepted: ManagedTaskServiceAccepted;
    try {
        accepted = await fetchTaskServiceJson<ManagedTaskServiceAccepted>(service, '/v1/tasks', {
            method: 'POST',
            body: serviceRequest
        });
        if (accountRecord) await markAccountManagedTaskAccepted(accountRecord.id, accepted);
    } catch (error) {
        if (accountRecord) await markAccountManagedTaskSubmissionFailed(accountRecord.id, error);
        throw error;
    }
    await recordManagedTaskUserAudit('managed_task_submit', accepted.taskId, {
        ...(options.accountContext ? { accountShadowUserId: options.accountContext.shadowUser.id } : {}),
        taskServiceId: service.id,
        taskServiceName: service.name,
        policyId: resolution.policyId,
        taskType: effectiveRequest.taskType,
        model: serviceRequest.model,
        credentialFingerprint: serviceRequest.executionCredential.fingerprint,
        clientTaskId: effectiveRequest.clientTaskId,
        status: accepted.status
    });

    const accessToken = accountMode
        ? undefined
        : signManagedTaskAccessToken({
              taskServiceId: service.id,
              managedTaskId: accepted.taskId,
              appInstanceId: trimString(effectiveRequest.clientContext.appInstanceId) || 'web'
          });

    return {
        accepted: true,
        managedTaskId: accepted.taskId,
        status: accepted.status,
        createdAt: accepted.createdAt,
        updatedAt: accepted.updatedAt,
        taskServiceId: service.id,
        taskServiceName: service.name,
        ...(accessToken ? { accessToken } : {}),
        ...(resolution.policyId ? { policyId: resolution.policyId } : {}),
        ...(resolution.policyName ? { policyName: resolution.policyName } : {})
    };
}

export async function queryManagedTaskUserRequest(
    request: ManagedTaskQueryRequest,
    options: { internalAccountAuthorized?: boolean } = {}
): Promise<ManagedTaskQueryResponse> {
    const grouped = new Map<string, string[]>();
    for (const task of request.tasks) {
        const taskServiceId = trimString(task.taskServiceId);
        const managedTaskId = trimString(task.managedTaskId);
        if (!taskServiceId || !managedTaskId) continue;
        if (
            !options.internalAccountAuthorized &&
            !verifyManagedTaskAccessToken(task.accessToken, { taskServiceId, managedTaskId })
        ) {
            throw new Error('Unauthorized: Invalid or missing managed task access token.');
        }
        const group = grouped.get(taskServiceId) ?? [];
        if (!group.includes(managedTaskId)) group.push(managedTaskId);
        grouped.set(taskServiceId, group);
    }

    const tasks: ManagedTaskStatusResponse[] = [];
    const missingTaskIds: string[] = [];
    const requestedAt = new Date().toISOString();

    for (const [taskServiceId, taskIds] of grouped.entries()) {
        const service = await getManagedTaskServiceInvocationConfig(taskServiceId);
        if (!service) {
            missingTaskIds.push(...taskIds);
            continue;
        }
        for (let index = 0; index < taskIds.length; index += 100) {
            const batch = taskIds.slice(index, index + 100);
            const response = await fetchTaskServiceJson<ManagedTaskServiceQueryResponse>(service, '/v1/tasks/query', {
                method: 'POST',
                body: { taskIds: batch }
            });
            tasks.push(...(Array.isArray(response.tasks) ? response.tasks : []));
            missingTaskIds.push(...(Array.isArray(response.missingTaskIds) ? response.missingTaskIds : []));
        }
    }

    return { tasks, missingTaskIds, requestedAt };
}

function timestampMs(value: Date | number | null | undefined): number | null {
    if (value instanceof Date) return value.getTime();
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseProgress(value: string): Record<string, unknown> {
    try {
        const parsed = JSON.parse(value) as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

function accountManagedTaskDto(record: AccountManagedTaskRecord): AccountManagedTaskDto {
    return {
        id: record.id,
        managedTaskId: record.managedTaskId,
        clientTaskId: record.clientTaskId,
        taskServiceId: record.taskServiceId,
        taskServiceName: record.taskServiceName,
        taskType: record.taskType,
        providerEndpointId: record.providerEndpointId,
        rawModelId: record.rawModelId,
        promptPreview: record.promptPreview,
        status: record.status,
        retryable: record.retryable,
        cancellable: record.cancellable,
        attempt: record.attempt,
        maxAttempts: record.maxAttempts,
        progress: parseProgress(record.progressJson),
        error: record.errorCode ? { code: record.errorCode, message: record.errorMessage || record.errorCode } : null,
        resultAvailable: record.resultAvailable,
        createdAt: timestampMs(record.createdAt) || 0,
        updatedAt: timestampMs(record.updatedAt) || 0,
        lastSyncedAt: timestampMs(record.lastSyncedAt),
        startedAt: timestampMs(record.startedAt),
        completedAt: timestampMs(record.completedAt)
    };
}

async function accountManagedTaskRecords(context: AccountSessionContext): Promise<AccountManagedTaskRecord[]> {
    const db = await getServerDatabaseReady();
    return db
        .select()
        .from(accountManagedTasks)
        .where(
            and(
                eq(accountManagedTasks.shadowUserId, context.shadowUser.id),
                eq(accountManagedTasks.integrationId, context.integration.record.id),
                eq(accountManagedTasks.integrationEpoch, context.integration.record.integrationEpoch)
            )
        )
        .orderBy(desc(accountManagedTasks.createdAt))
        .limit(200);
}

const TERMINAL_ACCOUNT_TASK_STATUSES = new Set<AccountManagedTaskStatus>([
    'succeeded',
    'failed',
    'cancelled',
    'retained',
    'expired'
]);

function normalizedAccountTaskStatus(value: ManagedTaskStatusResponse['status']): AccountManagedTaskStatus {
    return value;
}

async function updateAccountTaskFromStatus(
    record: AccountManagedTaskRecord,
    status: ManagedTaskStatusResponse
): Promise<AccountManagedTaskRecord> {
    const db = await getServerDatabaseReady();
    const now = new Date();
    const startedAt = status.startedAt ? new Date(status.startedAt) : record.startedAt;
    const completedAt = status.completedAt ? new Date(status.completedAt) : record.completedAt;
    await db
        .update(accountManagedTasks)
        .set({
            status: normalizedAccountTaskStatus(status.status),
            retryable: status.retryable,
            cancellable: status.cancellable,
            attempt: status.attempt,
            maxAttempts: status.maxAttempts,
            progressJson: JSON.stringify(status.progress || {}),
            errorCode: status.error?.code || null,
            errorMessage: status.error?.message?.slice(0, 500) || null,
            resultAvailable: status.status === 'succeeded' && Boolean(status.resultUrl),
            updatedAt: status.updatedAt ? new Date(status.updatedAt) : now,
            lastSyncedAt: now,
            startedAt,
            completedAt
        })
        .where(eq(accountManagedTasks.id, record.id));
    return {
        ...record,
        status: normalizedAccountTaskStatus(status.status),
        retryable: status.retryable,
        cancellable: status.cancellable,
        attempt: status.attempt,
        maxAttempts: status.maxAttempts,
        progressJson: JSON.stringify(status.progress || {}),
        errorCode: status.error?.code || null,
        errorMessage: status.error?.message?.slice(0, 500) || null,
        resultAvailable: status.status === 'succeeded' && Boolean(status.resultUrl),
        updatedAt: status.updatedAt ? new Date(status.updatedAt) : now,
        lastSyncedAt: now,
        startedAt,
        completedAt
    };
}

export async function listAccountManagedTasks(
    context: AccountSessionContext,
    options: { refresh?: boolean } = {}
): Promise<AccountManagedTaskDto[]> {
    let records = await accountManagedTaskRecords(context);
    if (options.refresh !== false) {
        const refreshable = records
            .filter(
                (record) =>
                    record.taskServiceId &&
                    record.managedTaskId &&
                    !TERMINAL_ACCOUNT_TASK_STATUSES.has(record.status)
            )
            .slice(0, 100);
        if (refreshable.length > 0) {
            const response = await queryManagedTaskUserRequest(
                {
                    tasks: refreshable.map((record) => ({
                        taskServiceId: record.taskServiceId!,
                        managedTaskId: record.managedTaskId!
                    }))
                },
                { internalAccountAuthorized: true }
            );
            const statuses = new Map(response.tasks.map((task) => [task.taskId, task]));
            const refreshed = new Map<string, AccountManagedTaskRecord>();
            for (const record of refreshable) {
                const status = statuses.get(record.managedTaskId!);
                if (status) refreshed.set(record.id, await updateAccountTaskFromStatus(record, status));
            }
            records = records.map((record) => refreshed.get(record.id) || record);
        }
    }
    return records.map(accountManagedTaskDto);
}

async function accountTaskOwnedByUser(
    context: AccountSessionContext,
    taskId: string
): Promise<AccountManagedTaskRecord> {
    const db = await getServerDatabaseReady();
    const [record] = await db
        .select()
        .from(accountManagedTasks)
        .where(
            and(
                eq(accountManagedTasks.id, taskId),
                eq(accountManagedTasks.shadowUserId, context.shadowUser.id),
                eq(accountManagedTasks.integrationId, context.integration.record.id),
                eq(accountManagedTasks.integrationEpoch, context.integration.record.integrationEpoch)
            )
        )
        .limit(1);
    if (!record) throw new Error('任务不存在。');
    return record;
}

async function accountTaskOwnedByManagedRef(
    context: AccountSessionContext,
    taskServiceId: string,
    managedTaskId: string
): Promise<AccountManagedTaskRecord | null> {
    const db = await getServerDatabaseReady();
    const [record] = await db
        .select()
        .from(accountManagedTasks)
        .where(
            and(
                eq(accountManagedTasks.shadowUserId, context.shadowUser.id),
                eq(accountManagedTasks.integrationId, context.integration.record.id),
                eq(accountManagedTasks.integrationEpoch, context.integration.record.integrationEpoch),
                eq(accountManagedTasks.taskServiceId, taskServiceId),
                eq(accountManagedTasks.managedTaskId, managedTaskId)
            )
        )
        .limit(1);
    return record || null;
}

export async function queryAccountManagedTaskUserRequest(
    context: AccountSessionContext,
    request: ManagedTaskQueryRequest
): Promise<ManagedTaskQueryResponse> {
    const unique = new Map<string, { taskServiceId: string; managedTaskId: string }>();
    for (const item of request.tasks.slice(0, 100)) {
        const taskServiceId = trimString(item.taskServiceId);
        const managedTaskId = trimString(item.managedTaskId);
        if (!taskServiceId || !managedTaskId) continue;
        unique.set(`${taskServiceId}\u0000${managedTaskId}`, { taskServiceId, managedTaskId });
    }
    const owned: Array<{ taskServiceId: string; managedTaskId: string; record: AccountManagedTaskRecord }> = [];
    const missingTaskIds: string[] = [];
    for (const item of unique.values()) {
        const record = await accountTaskOwnedByManagedRef(context, item.taskServiceId, item.managedTaskId);
        if (record) owned.push({ ...item, record });
        else missingTaskIds.push(item.managedTaskId);
    }
    if (owned.length === 0) {
        return { tasks: [], missingTaskIds, requestedAt: new Date().toISOString() };
    }
    const response = await queryManagedTaskUserRequest(
        { tasks: owned.map(({ taskServiceId, managedTaskId }) => ({ taskServiceId, managedTaskId })) },
        { internalAccountAuthorized: true }
    );
    const ownedTaskIds = new Set(owned.map((item) => item.managedTaskId));
    const tasks = response.tasks.filter((status) => ownedTaskIds.has(status.taskId));
    const statuses = new Map(tasks.map((status) => [status.taskId, status]));
    for (const item of owned) {
        const status = statuses.get(item.managedTaskId);
        if (status) await updateAccountTaskFromStatus(item.record, status);
    }
    return {
        tasks,
        missingTaskIds: Array.from(
            new Set([
                ...missingTaskIds,
                ...response.missingTaskIds.filter((taskId) => ownedTaskIds.has(taskId))
            ])
        ),
        requestedAt: response.requestedAt || new Date().toISOString()
    };
}

export async function controlAccountManagedTask(
    context: AccountSessionContext,
    taskId: string,
    action: 'cancel' | 'retry'
): Promise<AccountManagedTaskDto> {
    const record = await accountTaskOwnedByUser(context, taskId);
    if (!record.taskServiceId || !record.managedTaskId) throw new Error('任务尚未获得远端任务 ID。');
    const service = await getManagedTaskServiceInvocationConfig(record.taskServiceId);
    if (!service) throw new Error('任务服务配置不存在或已禁用。');
    const status = await fetchTaskServiceJson<ManagedTaskStatusResponse>(
        service,
        `/v1/tasks/${encodeURIComponent(record.managedTaskId)}/${action}`,
        {
            method: 'POST',
            body: action === 'cancel' ? { reason: 'user_requested' } : {}
        }
    );
    const updated = await updateAccountTaskFromStatus(record, status);
    await recordManagedTaskUserAudit(`managed_task_${action}`, record.managedTaskId, {
        accountShadowUserId: context.shadowUser.id,
        taskServiceId: record.taskServiceId,
        status: status.status
    });
    return accountManagedTaskDto(updated);
}

function resolveServiceDownloadUrl(service: ManagedTaskServiceInvocationConfig, downloadUrl: string): string {
    const serviceBase = new URL(service.baseUrl);
    const resolved = new URL(downloadUrl, service.baseUrl);
    if (resolved.origin !== serviceBase.origin) {
        throw new Error('Task result download URL origin is not allowed.');
    }
    return resolved.toString();
}

function outputFormatFromMime(filename: string | undefined, mimeType: string | undefined): 'png' | 'jpeg' | 'webp' {
    const normalizedMime = trimString(mimeType).toLowerCase();
    if (normalizedMime.includes('jpeg') || normalizedMime.includes('jpg')) return 'jpeg';
    if (normalizedMime.includes('webp')) return 'webp';
    const normalizedFilename = trimString(filename).toLowerCase();
    if (normalizedFilename.endsWith('.jpg') || normalizedFilename.endsWith('.jpeg')) return 'jpeg';
    if (normalizedFilename.endsWith('.webp')) return 'webp';
    return 'png';
}

async function readResponseBufferWithinLimit(response: Response, maxBytes: number): Promise<Buffer> {
    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
        const declaredSize = Number.parseInt(contentLengthHeader, 10);
        if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
            throw new Error(`Task result image exceeds maximum allowed size (${maxBytes} bytes).`);
        }
    }

    if (!response.body) {
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.byteLength > maxBytes) {
            throw new Error(`Task result image exceeds maximum allowed size (${maxBytes} bytes).`);
        }
        return buffer;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => undefined);
                throw new Error(`Task result image exceeds maximum allowed size (${maxBytes} bytes).`);
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)));
}

async function downloadResultImage(
    service: ManagedTaskServiceInvocationConfig,
    output: NonNullable<ManagedTaskResultManifest['outputs']>[number]
): Promise<ManagedTaskImportResponse['images'][number]> {
    if (!output.downloadUrl) throw new Error('Task result image is missing a download URL.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TASK_SERVICE_RESULT_TIMEOUT_MS);
    const authorization = resolveTaskServiceAuthorizationHeader('runtime', service.authToken);
    try {
        const response = await fetch(resolveServiceDownloadUrl(service, output.downloadUrl), {
            headers: authorization ? { authorization } : undefined,
            signal: controller.signal,
            cache: 'no-store'
        });
        if (!response.ok) throw new Error(`Task result image download failed with status ${response.status}.`);
        const buffer = await readResponseBufferWithinLimit(response, MAX_TASK_RESULT_IMAGE_BYTES);
        const format = outputFormatFromMime(
            output.filename,
            output.mimeType || response.headers.get('content-type') || undefined
        );
        return {
            filename: output.filename || `${output.id}.${format}`,
            b64_json: buffer.toString('base64'),
            output_format: format,
            size: typeof output.size === 'number' ? output.size : buffer.byteLength
        };
    } finally {
        clearTimeout(timer);
    }
}

async function importManagedTaskResultFromService(
    taskServiceId: string,
    managedTaskId: string
): Promise<ManagedTaskImportResponse> {
    if (!taskServiceId || !managedTaskId) throw new Error('Missing managed task result context.');
    const service = await getManagedTaskServiceInvocationConfig(taskServiceId);
    if (!service) throw new Error('任务服务配置不存在或已禁用。');
    const manifest = await fetchTaskServiceJson<ManagedTaskResultManifest>(
        service,
        `/v1/tasks/${encodeURIComponent(managedTaskId)}/result`
    );
    if (manifest.taskId !== managedTaskId) {
        throw new Error('Task result manifest does not match the requested task.');
    }
    const imageOutputs = (manifest.outputs ?? []).filter((output) => output.kind === 'image' && output.downloadUrl);
    if (imageOutputs.length === 0) throw new Error('Task result manifest did not include image outputs.');
    const images = await Promise.all(imageOutputs.map((output) => downloadResultImage(service, output)));
    await recordManagedTaskUserAudit('managed_task_result_read', managedTaskId, {
        taskServiceId: service.id,
        outputCount: imageOutputs.length,
        completedAt: manifest.completedAt,
        providerUsageAvailable: Boolean(manifest.providerUsage)
    });
    return {
        managedTaskId,
        ...(manifest.completedAt ? { completedAt: manifest.completedAt } : {}),
        ...(manifest.expiresAt ? { expiresAt: manifest.expiresAt } : {}),
        ...(manifest.providerUsage ? { providerUsage: manifest.providerUsage } : {}),
        images
    };
}

export async function importManagedTaskUserResult(
    request: ManagedTaskImportRequest
): Promise<ManagedTaskImportResponse> {
    const taskServiceId = trimString(request.taskServiceId);
    const managedTaskId = trimString(request.managedTaskId);
    if (!verifyManagedTaskAccessToken(request.accessToken, { taskServiceId, managedTaskId })) {
        throw new Error('Unauthorized: Invalid or missing managed task access token.');
    }
    return importManagedTaskResultFromService(taskServiceId, managedTaskId);
}

export async function importAccountManagedTaskUserResult(
    context: AccountSessionContext,
    request: ManagedTaskImportRequest
): Promise<ManagedTaskImportResponse> {
    const taskServiceId = trimString(request.taskServiceId);
    const managedTaskId = trimString(request.managedTaskId);
    const record = await accountTaskOwnedByManagedRef(context, taskServiceId, managedTaskId);
    if (!record) throw new Error('任务不存在。');
    const result = await importManagedTaskResultFromService(taskServiceId, managedTaskId);
    const db = await getServerDatabaseReady();
    await db
        .update(accountManagedTasks)
        .set({ resultAvailable: true, updatedAt: new Date(), lastSyncedAt: new Date() })
        .where(eq(accountManagedTasks.id, record.id));
    return result;
}
