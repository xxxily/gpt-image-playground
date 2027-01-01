import { serverSchema } from '@/lib/server/schema';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type ServerDatabase = BetterSQLite3Database<typeof serverSchema> & {
    $client: Database.Database;
};

type DatabaseBundle = {
    client: Database.Database;
    db: ServerDatabase;
};

function getDefaultDatabaseDir(): string {
    return path.join(process.cwd(), 'data');
}

function getDefaultDatabasePath(): string {
    return path.join(getDefaultDatabaseDir(), 'app.sqlite');
}

function resolveDatabasePath(): string {
    const configuredPath = process.env.ADMIN_DATABASE_PATH?.trim();
    if (!configuredPath) return getDefaultDatabasePath();
    const expandedPath =
        configuredPath === '~' || configuredPath.startsWith('~/')
            ? path.join(os.homedir(), configuredPath.slice(configuredPath === '~' ? 1 : 2))
            : configuredPath;
    if (path.isAbsolute(expandedPath)) return expandedPath;
    return path.join(getDefaultDatabaseDir(), expandedPath);
}

export function getServerDatabasePath(): string {
    return resolveDatabasePath();
}

export function isEphemeralDatabasePath(databasePath = getServerDatabasePath()): boolean {
    const normalized = path.resolve(/*turbopackIgnore: true*/ databasePath);
    const tmpRoots = Array.from(
        new Set(['/tmp', '/private/tmp', os.tmpdir()].map((dir) => path.resolve(/*turbopackIgnore: true*/ dir)))
    );
    return tmpRoots.some((root) => normalized === root || normalized.startsWith(`${root}${path.sep}`));
}

const createTableStatements = [
    `CREATE TABLE IF NOT EXISTS "user" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "name" TEXT NOT NULL,
        "email" TEXT NOT NULL UNIQUE,
        "emailVerified" INTEGER NOT NULL DEFAULT 0,
        "image" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "role" TEXT NOT NULL DEFAULT 'viewer',
        "status" TEXT NOT NULL DEFAULT 'active',
        "lastLoginAt" INTEGER
    );`,
    `CREATE TABLE IF NOT EXISTS "session" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "expiresAt" INTEGER NOT NULL,
        "token" TEXT NOT NULL UNIQUE,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "ipAddress" TEXT,
        "userAgent" TEXT,
        "userId" TEXT NOT NULL,
        FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "session_user_id_idx" ON "session" ("userId");`,
    `CREATE TABLE IF NOT EXISTS "account" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "accountId" TEXT NOT NULL,
        "providerId" TEXT NOT NULL,
        "userId" TEXT NOT NULL,
        "accessToken" TEXT,
        "refreshToken" TEXT,
        "idToken" TEXT,
        "accessTokenExpiresAt" INTEGER,
        "refreshTokenExpiresAt" INTEGER,
        "scope" TEXT,
        "password" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "account_provider_account_idx" ON "account" ("providerId", "accountId");`,
    `CREATE INDEX IF NOT EXISTS "account_user_id_idx" ON "account" ("userId");`,
    `CREATE TABLE IF NOT EXISTS "verification" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "identifier" TEXT NOT NULL,
        "value" TEXT NOT NULL,
        "expiresAt" INTEGER NOT NULL,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer))
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");`,
    `CREATE TABLE IF NOT EXISTS "admin_public_action_configs" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "kind" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "buttonLabel" TEXT NOT NULL,
        "targetUrl" TEXT NOT NULL,
        "enabled" INTEGER NOT NULL DEFAULT 0,
        "active" INTEGER NOT NULL DEFAULT 0,
        "description" TEXT,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedByUserId" TEXT,
        FOREIGN KEY ("updatedByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "admin_public_action_configs_kind_active_idx" ON "admin_public_action_configs" ("kind", "active");`,
    `CREATE INDEX IF NOT EXISTS "admin_public_action_configs_kind_enabled_idx" ON "admin_public_action_configs" ("kind", "enabled");`,
    `CREATE INDEX IF NOT EXISTS "admin_public_action_configs_updated_at_idx" ON "admin_public_action_configs" ("updatedAt");`,
    `CREATE TABLE IF NOT EXISTS "promo_slots" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "key" TEXT NOT NULL UNIQUE,
        "name" TEXT NOT NULL,
        "description" TEXT,
        "enabled" INTEGER NOT NULL DEFAULT 1,
        "defaultIntervalMs" INTEGER NOT NULL DEFAULT 5000,
        "defaultTransition" TEXT NOT NULL DEFAULT 'fade',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer))
    );`,
    `CREATE TABLE IF NOT EXISTS "promo_share_keys" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "name" TEXT NOT NULL,
        "note" TEXT,
        "tokenPrefix" TEXT NOT NULL,
        "tokenHash" TEXT NOT NULL UNIQUE,
        "status" TEXT NOT NULL DEFAULT 'active',
        "expiresAt" INTEGER,
        "allowedSlotsJson" TEXT NOT NULL DEFAULT '[]',
        "createdByUserId" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "lastUsedAt" INTEGER,
        FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "promo_share_keys_status_idx" ON "promo_share_keys" ("status");`,
    `CREATE INDEX IF NOT EXISTS "promo_share_keys_prefix_idx" ON "promo_share_keys" ("tokenPrefix");`,
    `CREATE TABLE IF NOT EXISTS "promo_share_profiles" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "publicId" TEXT NOT NULL UNIQUE,
        "shareKeyId" TEXT,
        "name" TEXT NOT NULL,
        "status" TEXT NOT NULL DEFAULT 'active',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "lastPublishedAt" INTEGER,
        FOREIGN KEY ("shareKeyId") REFERENCES "promo_share_keys"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "promo_share_profiles_share_key_idx" ON "promo_share_profiles" ("shareKeyId");`,
    `CREATE TABLE IF NOT EXISTS "promo_configs" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "name" TEXT NOT NULL DEFAULT '展示组',
        "note" TEXT,
        "slotId" TEXT NOT NULL,
        "scope" TEXT NOT NULL,
        "shareProfileId" TEXT,
        "enabled" INTEGER NOT NULL DEFAULT 1,
        "intervalMs" INTEGER,
        "transition" TEXT,
        "aspectRatioWidth" INTEGER,
        "aspectRatioHeight" INTEGER,
        "aspectRatioLabel" TEXT,
        "aspectRatioSource" TEXT,
        "constraintsJson" TEXT,
        "startsAt" INTEGER,
        "endsAt" INTEGER,
        "createdByUserId" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("slotId") REFERENCES "promo_slots"("id") ON DELETE CASCADE,
        FOREIGN KEY ("shareProfileId") REFERENCES "promo_share_profiles"("id") ON DELETE SET NULL,
        FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "promo_configs_slot_scope_idx" ON "promo_configs" ("slotId", "scope");`,
    `CREATE INDEX IF NOT EXISTS "promo_configs_share_profile_idx" ON "promo_configs" ("shareProfileId");`,
    `CREATE TABLE IF NOT EXISTS "promo_items" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "configId" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "alt" TEXT NOT NULL,
        "desktopImageUrl" TEXT NOT NULL,
        "mobileImageUrl" TEXT NOT NULL,
        "linkUrl" TEXT NOT NULL,
        "device" TEXT NOT NULL DEFAULT 'all',
        "enabled" INTEGER NOT NULL DEFAULT 1,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "weight" INTEGER NOT NULL DEFAULT 100,
        "startsAt" INTEGER,
        "endsAt" INTEGER,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("configId") REFERENCES "promo_configs"("id") ON DELETE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "promo_items_config_sort_idx" ON "promo_items" ("configId", "sortOrder");`,
    `CREATE INDEX IF NOT EXISTS "promo_items_config_weight_idx" ON "promo_items" ("configId", "weight");`,
    `CREATE TABLE IF NOT EXISTS "short_link_settings" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "enabled" INTEGER NOT NULL DEFAULT 0,
        "creationMode" TEXT NOT NULL DEFAULT 'disabled',
        "passphraseHash" TEXT,
        "codeLength" INTEGER NOT NULL DEFAULT 12,
        "defaultExpiresInDays" INTEGER NOT NULL DEFAULT 90,
        "maxTargetUrlLength" INTEGER NOT NULL DEFAULT 8192,
        "allowSensitiveTargets" INTEGER NOT NULL DEFAULT 0,
        "allowInlineSecurePassword" INTEGER NOT NULL DEFAULT 0,
        "allowedOriginsJson" TEXT NOT NULL DEFAULT '[]',
        "visitRetentionDays" INTEGER NOT NULL DEFAULT 90,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer))
    );`,
    `CREATE TABLE IF NOT EXISTS "short_links" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "code" TEXT NOT NULL UNIQUE,
        "targetUrl" TEXT NOT NULL,
        "targetUrlHash" TEXT NOT NULL,
        "targetSummaryJson" TEXT NOT NULL DEFAULT '{}',
        "status" TEXT NOT NULL DEFAULT 'active',
        "promoMode" TEXT NOT NULL DEFAULT 'inherit',
        "promoProfileId" TEXT,
        "note" TEXT,
        "createdByUserId" TEXT,
        "createdByType" TEXT NOT NULL DEFAULT 'passphrase',
        "creationKeyHash" TEXT,
        "expiresAt" INTEGER,
        "maxVisits" INTEGER,
        "visitCount" INTEGER NOT NULL DEFAULT 0,
        "uniqueVisitorCount" INTEGER NOT NULL DEFAULT 0,
        "lastVisitedAt" INTEGER,
        "clientRequestId" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("promoProfileId") REFERENCES "promo_share_profiles"("id") ON DELETE SET NULL,
        FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "short_links_code_idx" ON "short_links" ("code");`,
    `CREATE INDEX IF NOT EXISTS "short_links_target_hash_idx" ON "short_links" ("targetUrlHash");`,
    `CREATE INDEX IF NOT EXISTS "short_links_status_idx" ON "short_links" ("status");`,
    `CREATE INDEX IF NOT EXISTS "short_links_promo_profile_idx" ON "short_links" ("promoProfileId");`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "short_links_client_request_idx" ON "short_links" ("clientRequestId");`,
    `CREATE INDEX IF NOT EXISTS "short_links_created_at_idx" ON "short_links" ("createdAt");`,
    `CREATE INDEX IF NOT EXISTS "short_links_last_visited_at_idx" ON "short_links" ("lastVisitedAt");`,
    `CREATE TABLE IF NOT EXISTS "short_link_visits" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "shortLinkId" TEXT NOT NULL,
        "visitedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "ipHash" TEXT NOT NULL,
        "userAgentHash" TEXT,
        "refererHost" TEXT,
        "deviceType" TEXT NOT NULL DEFAULT 'unknown',
        "browser" TEXT,
        "os" TEXT,
        "method" TEXT NOT NULL DEFAULT 'GET',
        "status" TEXT NOT NULL DEFAULT 'redirected',
        FOREIGN KEY ("shortLinkId") REFERENCES "short_links"("id") ON DELETE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "short_link_visits_link_visited_idx" ON "short_link_visits" ("shortLinkId", "visitedAt");`,
    `CREATE INDEX IF NOT EXISTS "short_link_visits_visitor_idx" ON "short_link_visits" ("shortLinkId", "ipHash", "userAgentHash");`,
    `CREATE INDEX IF NOT EXISTS "short_link_visits_status_idx" ON "short_link_visits" ("status");`,
    `CREATE TABLE IF NOT EXISTS "managed_task_services" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "name" TEXT NOT NULL,
        "baseUrl" TEXT NOT NULL,
        "enabled" INTEGER NOT NULL DEFAULT 0,
        "authMode" TEXT NOT NULL DEFAULT 'none',
        "authTokenCiphertext" TEXT,
        "authTokenPrefix" TEXT,
        "healthCheckEnabled" INTEGER NOT NULL DEFAULT 1,
        "healthCheckIntervalSeconds" INTEGER NOT NULL DEFAULT 60,
        "healthStatus" TEXT NOT NULL DEFAULT 'unknown',
        "lastCheckedAt" INTEGER,
        "healthSummaryJson" TEXT NOT NULL DEFAULT '{}',
        "capabilitiesSummaryJson" TEXT NOT NULL DEFAULT '{}',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedByUserId" TEXT,
        FOREIGN KEY ("updatedByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "managed_task_services_enabled_idx" ON "managed_task_services" ("enabled");`,
    `CREATE INDEX IF NOT EXISTS "managed_task_services_updated_at_idx" ON "managed_task_services" ("updatedAt");`,
    `CREATE TABLE IF NOT EXISTS "managed_task_policies" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "name" TEXT NOT NULL,
        "enabled" INTEGER NOT NULL DEFAULT 0,
        "priority" INTEGER NOT NULL DEFAULT 0,
        "matchJson" TEXT NOT NULL DEFAULT '{}',
        "mode" TEXT NOT NULL DEFAULT 'managed-task',
        "taskServiceId" TEXT,
        "fallbackMode" TEXT NOT NULL DEFAULT 'fail-closed',
        "limitsJson" TEXT NOT NULL DEFAULT '{}',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedByUserId" TEXT,
        FOREIGN KEY ("taskServiceId") REFERENCES "managed_task_services"("id") ON DELETE SET NULL,
        FOREIGN KEY ("updatedByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "managed_task_policies_enabled_priority_idx" ON "managed_task_policies" ("enabled", "priority");`,
    `CREATE INDEX IF NOT EXISTS "managed_task_policies_service_idx" ON "managed_task_policies" ("taskServiceId");`,
    `CREATE INDEX IF NOT EXISTS "managed_task_policies_updated_at_idx" ON "managed_task_policies" ("updatedAt");`,
    `CREATE TABLE IF NOT EXISTS "new_api_integrations" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "name" TEXT NOT NULL,
        "publicBaseUrl" TEXT NOT NULL,
        "internalBaseUrl" TEXT,
        "enabled" INTEGER NOT NULL DEFAULT 0,
        "active" INTEGER NOT NULL DEFAULT 0,
        "integrationEpoch" INTEGER NOT NULL DEFAULT 1,
        "adapterProfile" TEXT NOT NULL DEFAULT 'auto',
        "callbackMode" TEXT NOT NULL DEFAULT 'disabled',
        "gatewayOrigin" TEXT,
        "adminTokenCiphertext" TEXT,
        "adminTokenPrefix" TEXT,
        "capabilitiesJson" TEXT NOT NULL DEFAULT '{}',
        "upstreamVersion" TEXT,
        "healthStatus" TEXT NOT NULL DEFAULT 'unknown',
        "lastCheckedAt" INTEGER,
        "lastError" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedByUserId" TEXT,
        FOREIGN KEY ("updatedByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "new_api_integrations_active_idx" ON "new_api_integrations" ("active");`,
    `CREATE INDEX IF NOT EXISTS "new_api_integrations_enabled_idx" ON "new_api_integrations" ("enabled");`,
    `CREATE INDEX IF NOT EXISTS "new_api_integrations_updated_at_idx" ON "new_api_integrations" ("updatedAt");`,
    `CREATE TABLE IF NOT EXISTS "account_shadow_users" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "integrationId" TEXT NOT NULL,
        "integrationEpoch" INTEGER NOT NULL,
        "upstreamUserId" TEXT NOT NULL,
        "username" TEXT NOT NULL,
        "displayName" TEXT NOT NULL,
        "email" TEXT,
        "upstreamRole" INTEGER,
        "upstreamStatus" INTEGER,
        "userGroup" TEXT,
        "snapshotJson" TEXT NOT NULL DEFAULT '{}',
        "provisionState" TEXT NOT NULL DEFAULT 'uninitialized',
        "defaultUpstreamTokenId" TEXT,
        "provisionError" TEXT,
        "lastSyncedAt" INTEGER,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("integrationId") REFERENCES "new_api_integrations"("id") ON DELETE RESTRICT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "account_shadow_users_upstream_identity_idx" ON "account_shadow_users" ("integrationId", "integrationEpoch", "upstreamUserId");`,
    `CREATE INDEX IF NOT EXISTS "account_shadow_users_integration_idx" ON "account_shadow_users" ("integrationId", "integrationEpoch");`,
    `CREATE INDEX IF NOT EXISTS "account_shadow_users_username_idx" ON "account_shadow_users" ("username");`,
    `CREATE TABLE IF NOT EXISTS "account_sessions" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "sessionTokenHash" TEXT NOT NULL UNIQUE,
        "shadowUserId" TEXT NOT NULL,
        "integrationId" TEXT NOT NULL,
        "integrationEpoch" INTEGER NOT NULL,
        "upstreamSessionId" TEXT,
        "accessTokenCiphertext" TEXT,
        "accessTokenExpiresAt" INTEGER,
        "upstreamCookieCiphertext" TEXT,
        "upstreamSessionExpiresAt" INTEGER,
        "loginMethod" TEXT NOT NULL DEFAULT 'unknown',
        "runtime" TEXT NOT NULL DEFAULT 'web',
        "status" TEXT NOT NULL DEFAULT 'active',
        "ip" TEXT,
        "userAgent" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "lastUsedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "revokedAt" INTEGER,
        "expiresAt" INTEGER NOT NULL,
        FOREIGN KEY ("shadowUserId") REFERENCES "account_shadow_users"("id") ON DELETE CASCADE,
        FOREIGN KEY ("integrationId") REFERENCES "new_api_integrations"("id") ON DELETE RESTRICT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "account_sessions_token_hash_idx" ON "account_sessions" ("sessionTokenHash");`,
    `CREATE INDEX IF NOT EXISTS "account_sessions_shadow_user_idx" ON "account_sessions" ("shadowUserId");`,
    `CREATE INDEX IF NOT EXISTS "account_sessions_integration_status_idx" ON "account_sessions" ("integrationId", "integrationEpoch", "status");`,
    `CREATE INDEX IF NOT EXISTS "account_sessions_expires_at_idx" ON "account_sessions" ("expiresAt");`,
    `CREATE TABLE IF NOT EXISTS "account_token_bindings" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "shadowUserId" TEXT NOT NULL,
        "integrationId" TEXT NOT NULL,
        "integrationEpoch" INTEGER NOT NULL,
        "upstreamTokenId" TEXT NOT NULL,
        "purpose" TEXT NOT NULL DEFAULT 'workbench-default',
        "tokenCiphertext" TEXT,
        "tokenPrefix" TEXT,
        "tokenFingerprint" TEXT,
        "state" TEXT NOT NULL DEFAULT 'active',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("shadowUserId") REFERENCES "account_shadow_users"("id") ON DELETE CASCADE,
        FOREIGN KEY ("integrationId") REFERENCES "new_api_integrations"("id") ON DELETE RESTRICT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "account_token_bindings_shadow_token_idx" ON "account_token_bindings" ("shadowUserId", "upstreamTokenId");`,
    `CREATE INDEX IF NOT EXISTS "account_token_bindings_default_idx" ON "account_token_bindings" ("shadowUserId", "purpose", "state");`,
    `CREATE INDEX IF NOT EXISTS "account_token_bindings_integration_idx" ON "account_token_bindings" ("integrationId", "integrationEpoch");`,
    `CREATE TABLE IF NOT EXISTS "account_auth_flows" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "integrationId" TEXT NOT NULL,
        "integrationEpoch" INTEGER NOT NULL,
        "purpose" TEXT NOT NULL,
        "provider" TEXT,
        "upstreamFlowCiphertext" TEXT,
        "metadataJson" TEXT NOT NULL DEFAULT '{}',
        "expiresAt" INTEGER NOT NULL,
        "consumedAt" INTEGER,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("integrationId") REFERENCES "new_api_integrations"("id") ON DELETE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "account_auth_flows_integration_purpose_idx" ON "account_auth_flows" ("integrationId", "integrationEpoch", "purpose");`,
    `CREATE INDEX IF NOT EXISTS "account_auth_flows_expires_at_idx" ON "account_auth_flows" ("expiresAt");`,
    `CREATE TABLE IF NOT EXISTS "account_managed_tasks" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "shadowUserId" TEXT NOT NULL,
        "integrationId" TEXT NOT NULL,
        "integrationEpoch" INTEGER NOT NULL,
        "upstreamTokenId" TEXT NOT NULL,
        "credentialFingerprint" TEXT NOT NULL,
        "taskServiceId" TEXT,
        "taskServiceName" TEXT,
        "managedTaskId" TEXT,
        "clientTaskId" TEXT NOT NULL,
        "idempotencyKey" TEXT NOT NULL,
        "taskType" TEXT NOT NULL,
        "providerEndpointId" TEXT NOT NULL,
        "rawModelId" TEXT NOT NULL,
        "promptPreview" TEXT NOT NULL DEFAULT '',
        "status" TEXT NOT NULL DEFAULT 'submitting',
        "retryable" INTEGER NOT NULL DEFAULT 0,
        "cancellable" INTEGER NOT NULL DEFAULT 0,
        "attempt" INTEGER NOT NULL DEFAULT 0,
        "maxAttempts" INTEGER NOT NULL DEFAULT 1,
        "progressJson" TEXT NOT NULL DEFAULT '{}',
        "errorCode" TEXT,
        "errorMessage" TEXT,
        "resultAvailable" INTEGER NOT NULL DEFAULT 0,
        "metadataJson" TEXT NOT NULL DEFAULT '{}',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "lastSyncedAt" INTEGER,
        "startedAt" INTEGER,
        "completedAt" INTEGER,
        FOREIGN KEY ("shadowUserId") REFERENCES "account_shadow_users"("id") ON DELETE CASCADE,
        FOREIGN KEY ("integrationId") REFERENCES "new_api_integrations"("id") ON DELETE RESTRICT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "account_managed_tasks_service_task_idx" ON "account_managed_tasks" ("taskServiceId", "managedTaskId");`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "account_managed_tasks_user_idempotency_idx" ON "account_managed_tasks" ("shadowUserId", "idempotencyKey");`,
    `CREATE INDEX IF NOT EXISTS "account_managed_tasks_user_created_idx" ON "account_managed_tasks" ("shadowUserId", "createdAt");`,
    `CREATE INDEX IF NOT EXISTS "account_managed_tasks_user_status_idx" ON "account_managed_tasks" ("shadowUserId", "status");`,
    `CREATE INDEX IF NOT EXISTS "account_managed_tasks_client_task_idx" ON "account_managed_tasks" ("shadowUserId", "clientTaskId");`,
    `CREATE TABLE IF NOT EXISTS "showcase_assets" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "mimeType" TEXT NOT NULL,
        "width" INTEGER NOT NULL,
        "height" INTEGER NOT NULL,
        "byteSize" INTEGER NOT NULL,
        "thumbnailWidth" INTEGER NOT NULL,
        "thumbnailHeight" INTEGER NOT NULL,
        "thumbnailByteSize" INTEGER NOT NULL,
        "checksum" TEXT NOT NULL,
        "storageKey" TEXT NOT NULL UNIQUE,
        "thumbnailStorageKey" TEXT NOT NULL UNIQUE,
        "sourceLabel" TEXT NOT NULL,
        "licenseNote" TEXT NOT NULL,
        "provenanceType" TEXT NOT NULL DEFAULT 'licensed-source',
        "generationModelId" TEXT,
        "generationRecipeVersion" INTEGER,
        "generatedAt" INTEGER,
        "candidateCount" INTEGER,
        "reviewStatus" TEXT NOT NULL DEFAULT 'not-required',
        "reviewNote" TEXT,
        "reviewedByUserId" TEXT,
        "reviewedAt" INTEGER,
        "altZhCN" TEXT NOT NULL,
        "altEnUS" TEXT NOT NULL,
        "createdByUserId" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "showcase_assets_checksum_idx" ON "showcase_assets" ("checksum");`,
    `CREATE INDEX IF NOT EXISTS "showcase_assets_created_at_idx" ON "showcase_assets" ("createdAt");`,
    `CREATE TABLE IF NOT EXISTS "showcase_topics" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "slug" TEXT NOT NULL UNIQUE,
        "status" TEXT NOT NULL DEFAULT 'draft',
        "featured" INTEGER NOT NULL DEFAULT 0,
        "sortOrder" INTEGER NOT NULL DEFAULT 0,
        "startsAt" INTEGER,
        "endsAt" INTEGER,
        "draftJson" TEXT NOT NULL,
        "draftRevision" INTEGER NOT NULL DEFAULT 1,
        "publishedPublicationId" TEXT,
        "publishedAt" INTEGER,
        "archivedAt" INTEGER,
        "createdByUserId" TEXT,
        "updatedByUserId" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("createdByUserId") REFERENCES "user"("id") ON DELETE SET NULL,
        FOREIGN KEY ("updatedByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "showcase_topics_status_sort_idx" ON "showcase_topics" ("status", "sortOrder");`,
    `CREATE INDEX IF NOT EXISTS "showcase_topics_active_publication_idx" ON "showcase_topics" ("publishedPublicationId");`,
    `CREATE INDEX IF NOT EXISTS "showcase_topics_updated_at_idx" ON "showcase_topics" ("updatedAt");`,
    `CREATE TABLE IF NOT EXISTS "showcase_publications" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "topicId" TEXT NOT NULL,
        "revision" INTEGER NOT NULL,
        "schemaVersion" INTEGER NOT NULL,
        "catalogRevision" TEXT NOT NULL UNIQUE,
        "snapshotJson" TEXT NOT NULL,
        "contentHash" TEXT NOT NULL,
        "sourcePublicationId" TEXT,
        "publishedByUserId" TEXT,
        "publishedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("topicId") REFERENCES "showcase_topics"("id") ON DELETE CASCADE,
        FOREIGN KEY ("publishedByUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "showcase_publications_topic_revision_idx" ON "showcase_publications" ("topicId", "revision");`,
    `CREATE INDEX IF NOT EXISTS "showcase_publications_topic_published_at_idx" ON "showcase_publications" ("topicId", "publishedAt");`,
    `CREATE INDEX IF NOT EXISTS "showcase_publications_content_hash_idx" ON "showcase_publications" ("contentHash");`,
    `CREATE TABLE IF NOT EXISTS "showcase_publication_assets" (
        "publicationId" TEXT NOT NULL,
        "assetId" TEXT NOT NULL,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("publicationId") REFERENCES "showcase_publications"("id") ON DELETE CASCADE,
        FOREIGN KEY ("assetId") REFERENCES "showcase_assets"("id") ON DELETE RESTRICT
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "showcase_publication_assets_publication_asset_idx" ON "showcase_publication_assets" ("publicationId", "assetId");`,
    `CREATE INDEX IF NOT EXISTS "showcase_publication_assets_asset_idx" ON "showcase_publication_assets" ("assetId");`,
    `CREATE TABLE IF NOT EXISTS "showcase_events" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "eventName" TEXT NOT NULL,
        "topicId" TEXT NOT NULL,
        "caseId" TEXT,
        "catalogRevision" TEXT,
        "position" INTEGER,
        "entryPoint" TEXT,
        "runtime" TEXT NOT NULL,
        "recipeVersion" INTEGER,
        "modelId" TEXT,
        "errorCategory" TEXT,
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer))
    );`,
    `CREATE INDEX IF NOT EXISTS "showcase_events_event_created_at_idx" ON "showcase_events" ("eventName", "createdAt");`,
    `CREATE INDEX IF NOT EXISTS "showcase_events_topic_created_at_idx" ON "showcase_events" ("topicId", "createdAt");`,
    `CREATE INDEX IF NOT EXISTS "showcase_events_case_created_at_idx" ON "showcase_events" ("caseId", "createdAt");`,
    `CREATE TABLE IF NOT EXISTS "audit_logs" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "actorUserId" TEXT,
        "actorType" TEXT NOT NULL,
        "action" TEXT NOT NULL,
        "targetType" TEXT NOT NULL,
        "targetId" TEXT NOT NULL,
        "ip" TEXT,
        "userAgent" TEXT,
        "metadataJson" TEXT NOT NULL DEFAULT '{}',
        "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
        FOREIGN KEY ("actorUserId") REFERENCES "user"("id") ON DELETE SET NULL
    );`,
    `CREATE INDEX IF NOT EXISTS "audit_logs_actor_idx" ON "audit_logs" ("actorUserId");`,
    `CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs" ("action");`,
    `CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs" ("createdAt");`
];

const migrationStatements = [
    `ALTER TABLE "promo_configs" ADD COLUMN "name" TEXT NOT NULL DEFAULT '展示组';`,
    `ALTER TABLE "promo_configs" ADD COLUMN "note" TEXT;`,
    `ALTER TABLE "promo_configs" ADD COLUMN "aspectRatioWidth" INTEGER;`,
    `ALTER TABLE "promo_configs" ADD COLUMN "aspectRatioHeight" INTEGER;`,
    `ALTER TABLE "promo_configs" ADD COLUMN "aspectRatioLabel" TEXT;`,
    `ALTER TABLE "promo_configs" ADD COLUMN "aspectRatioSource" TEXT;`,
    `ALTER TABLE "promo_configs" ADD COLUMN "constraintsJson" TEXT;`,
    `ALTER TABLE "showcase_topics" ADD COLUMN "startsAt" INTEGER;`,
    `ALTER TABLE "showcase_topics" ADD COLUMN "endsAt" INTEGER;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "provenanceType" TEXT NOT NULL DEFAULT 'licensed-source';`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "generationModelId" TEXT;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "generationRecipeVersion" INTEGER;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "generatedAt" INTEGER;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "candidateCount" INTEGER;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "reviewStatus" TEXT NOT NULL DEFAULT 'not-required';`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "reviewNote" TEXT;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "reviewedByUserId" TEXT;`,
    `ALTER TABLE "showcase_assets" ADD COLUMN "reviewedAt" INTEGER;`,
    `ALTER TABLE "account_sessions" ADD COLUMN "loginMethod" TEXT NOT NULL DEFAULT 'unknown';`
];

let bundle: DatabaseBundle | null = null;
let ensurePromise: Promise<void> | null = null;

function ensureDirectoryExists(databasePath: string): void {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
}

function openBundle(): DatabaseBundle {
    if (bundle) return bundle;

    const databasePath = resolveDatabasePath();
    ensureDirectoryExists(databasePath);
    const client = new Database(databasePath);
    client.pragma('journal_mode = WAL');
    client.pragma('foreign_keys = ON');
    client.pragma('busy_timeout = 5000');
    client.pragma('synchronous = NORMAL');

    const db = drizzle(client, { schema: serverSchema }) as ServerDatabase;
    bundle = { client, db };
    return bundle;
}

export function getServerDatabase(): ServerDatabase {
    return openBundle().db;
}

export function getSqliteClient(): Database.Database {
    return openBundle().client;
}

export function ensureVerificationTableIdColumn(client: Database.Database): void {
    const columns = client.pragma('table_info("verification")') as Array<{ name: string }>;
    if (columns.length === 0 || columns.some((column) => column.name === 'id')) {
        return;
    }

    const migrate = client.transaction(() => {
        client.exec(`
            CREATE TABLE "verification__migrated" (
                "id" TEXT PRIMARY KEY NOT NULL,
                "identifier" TEXT NOT NULL,
                "value" TEXT NOT NULL,
                "expiresAt" INTEGER NOT NULL,
                "createdAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer)),
                "updatedAt" INTEGER NOT NULL DEFAULT (cast((julianday('now') - 2440587.5) * 86400000 as integer))
            );
            INSERT INTO "verification__migrated" ("id", "identifier", "value", "expiresAt", "createdAt", "updatedAt")
            SELECT lower(hex(randomblob(16))), "identifier", "value", "expiresAt", "createdAt", "updatedAt"
            FROM "verification";
            DROP TABLE "verification";
            ALTER TABLE "verification__migrated" RENAME TO "verification";
            CREATE UNIQUE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
        `);
    });

    migrate();
}

type ServerMigration = {
    id: string;
    apply: (client: Database.Database) => void;
};

const CREATE_SCHEMA_MIGRATIONS_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS "schema_migrations" (
        "id" TEXT PRIMARY KEY NOT NULL,
        "applied_at" TEXT NOT NULL
    );
`;

const SERVER_MIGRATIONS: readonly ServerMigration[] = [
    {
        id: '0001_initial_schema',
        apply: (client) => {
            for (const statement of createTableStatements) {
                client.exec(statement);
            }
        }
    },
    {
        id: '0002_verification_primary_key_id',
        apply: (client) => {
            ensureVerificationTableIdColumn(client);
        }
    },
    {
        id: '0003_legacy_column_additions',
        apply: (client) => {
            for (const statement of migrationStatements) {
                try {
                    client.exec(statement);
                } catch (error) {
                    if (!(error instanceof Error) || !/duplicate column name/i.test(error.message)) {
                        throw error;
                    }
                }
            }
        }
    }
];

export const LATEST_DATABASE_SCHEMA_VERSION = SERVER_MIGRATIONS[SERVER_MIGRATIONS.length - 1]!.id;

export function applyServerMigrations(client: Database.Database): string[] {
    client.exec(CREATE_SCHEMA_MIGRATIONS_TABLE_SQL);

    const existingRows = client
        .prepare(`SELECT "id" FROM "schema_migrations";`)
        .all() as Array<{ id: string }>;
    const appliedIds = new Set(existingRows.map((row) => row.id));
    const newlyApplied: string[] = [];

    for (const migration of SERVER_MIGRATIONS) {
        if (appliedIds.has(migration.id)) continue;
        migration.apply(client);
        client
            .prepare(`INSERT OR IGNORE INTO "schema_migrations" ("id", "applied_at") VALUES (?, ?);`)
            .run(migration.id, new Date().toISOString());
        newlyApplied.push(migration.id);
    }

    return newlyApplied;
}

export function getAppliedDatabaseMigrations(
    client: Database.Database = getSqliteClient()
): Array<{ id: string; appliedAt: string }> {
    const table = client
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations';`)
        .get() as { name: string } | undefined;
    if (!table) return [];

    const rows = client
        .prepare(`SELECT "id", "applied_at" AS "appliedAt" FROM "schema_migrations" ORDER BY "id" ASC;`)
        .all() as Array<{ id: string; appliedAt: string }>;
    return rows;
}

export function getDatabaseSchemaVersion(client: Database.Database = getSqliteClient()): string | null {
    const applied = getAppliedDatabaseMigrations(client);
    return applied.length > 0 ? applied[applied.length - 1]!.id : null;
}

export async function ensureServerSchema(): Promise<void> {
    if (!ensurePromise) {
        ensurePromise = Promise.resolve().then(() => {
            const client = getSqliteClient();
            applyServerMigrations(client);
        });
    }

    await ensurePromise;
}

export async function getServerDatabaseReady(): Promise<ServerDatabase> {
    await ensureServerSchema();
    return getServerDatabase();
}
