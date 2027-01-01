import { isEnabledEnvFlag } from '@/lib/connection-policy';
import { getAuditLogMaxRows, isAuditLogMaintenanceKeyConfigured } from '@/lib/server/audit';
import {
    ensureServerSchema,
    getAppliedDatabaseMigrations,
    getDatabaseSchemaVersion,
    getServerDatabasePath,
    isEphemeralDatabasePath,
    LATEST_DATABASE_SCHEMA_VERSION
} from '@/lib/server/db';
import { isManagedTasksEnabled } from '@/lib/server/managed-task-auth';
import { getConfiguredSiteOrigins, isTrustProxyHeadersEnabled } from '@/lib/server/request-origin';
import path from 'node:path';

export type ServerDatabaseStorageMode = 'default-persistent' | 'custom-persistent' | 'ephemeral-tmp';

export type ServerRuntimeWarningCode =
    | 'missing_better_auth_secret'
    | 'weak_better_auth_secret'
    | 'missing_encryption_master_key'
    | 'weak_encryption_master_key'
    | 'ephemeral_database_path'
    | 'managed_tasks_missing_auth_secret';

export type ServerRuntimeWarning = {
    code: ServerRuntimeWarningCode;
    severity: 'critical' | 'warning';
};

export type ServerSecretStatus = {
    configured: boolean;
    meetsMinLength: boolean;
};

export type ServerRuntimeSummary = {
    nodeEnv: string;
    database: {
        storageMode: ServerDatabaseStorageMode;
        displayPath: string;
        customPathConfigured: boolean;
        schemaVersion: string | null;
        latestSchemaVersion: string;
        appliedMigrationCount: number;
    };
    secrets: {
        betterAuthSecret: ServerSecretStatus;
        appEncryptionMasterKey: ServerSecretStatus;
        adminBootstrapSecretConfigured: boolean;
        auditLogMaintenanceKeyConfigured: boolean;
        taskServiceAuthSecret: ServerSecretStatus;
        shortLinkTargetSecretConfigured: boolean;
    };
    switches: {
        managedTasksEnabled: boolean;
        promoShareConfigEnabled: boolean;
        clientDirectLinkPriority: boolean;
        trustProxyHeaders: boolean;
        configuredSiteOriginCount: number;
        shortLinkEnvMode: string | null;
        auditLogMaxRows: number;
    };
    warnings: ServerRuntimeWarning[];
};

const MIN_RECOMMENDED_SECRET_BYTES = 32;

function inspectSecret(value: string | undefined): ServerSecretStatus {
    const trimmed = value?.trim() || '';
    if (!trimmed) {
        return { configured: false, meetsMinLength: false };
    }
    return {
        configured: true,
        meetsMinLength: Buffer.byteLength(trimmed, 'utf8') >= MIN_RECOMMENDED_SECRET_BYTES
    };
}

function formatSafeDatabaseDisplayPath(databasePath: string): string {
    const resolved = path.resolve(databasePath);
    const relativeToCwd = path.relative(process.cwd(), resolved);
    if (relativeToCwd && !relativeToCwd.startsWith('..') && !path.isAbsolute(relativeToCwd)) {
        return `./${relativeToCwd.split(path.sep).join('/')}`;
    }
    if (isEphemeralDatabasePath(resolved)) {
        return `<tmp>/${path.basename(resolved)}`;
    }
    return `<custom>/${path.basename(resolved)}`;
}

export function buildServerRuntimeSummary(options: {
    env?: NodeJS.ProcessEnv;
    databasePath?: string;
    schemaVersion?: string | null;
    appliedMigrationCount?: number;
} = {}): ServerRuntimeSummary {
    const env = options.env ?? process.env;
    const nodeEnv = env.NODE_ENV?.trim() || 'development';
    const customPathConfigured = Boolean(env.ADMIN_DATABASE_PATH?.trim());
    const databasePath = options.databasePath ?? getServerDatabasePath();
    const ephemeral = isEphemeralDatabasePath(databasePath);
    const storageMode: ServerDatabaseStorageMode = ephemeral
        ? 'ephemeral-tmp'
        : customPathConfigured
          ? 'custom-persistent'
          : 'default-persistent';

    const betterAuthSecret = inspectSecret(env.BETTER_AUTH_SECRET);
    const appEncryptionMasterKey = inspectSecret(env.APP_ENCRYPTION_MASTER_KEY);
    const taskServiceAuthSecret = inspectSecret(env.TASK_SERVICE_AUTH_SECRET);
    const managedTasksEnabled = isManagedTasksEnabled(env);

    const warnings: ServerRuntimeWarning[] = [];
    if (!betterAuthSecret.configured) {
        warnings.push({
            code: 'missing_better_auth_secret',
            severity: nodeEnv === 'production' ? 'critical' : 'warning'
        });
    } else if (!betterAuthSecret.meetsMinLength) {
        warnings.push({
            code: 'weak_better_auth_secret',
            severity: nodeEnv === 'production' ? 'critical' : 'warning'
        });
    }

    if (!appEncryptionMasterKey.configured) {
        warnings.push({
            code: 'missing_encryption_master_key',
            severity: 'warning'
        });
    } else if (!appEncryptionMasterKey.meetsMinLength) {
        warnings.push({
            code: 'weak_encryption_master_key',
            severity: 'warning'
        });
    }

    if (ephemeral) {
        warnings.push({
            code: 'ephemeral_database_path',
            severity: 'warning'
        });
    }

    if (managedTasksEnabled && !taskServiceAuthSecret.configured && !env.TASK_SERVICE_AUTH_TOKEN?.trim()) {
        warnings.push({
            code: 'managed_tasks_missing_auth_secret',
            severity: 'critical'
        });
    }

    const auditLogMaintenanceKeyConfigured =
        env === process.env ? isAuditLogMaintenanceKeyConfigured() : Boolean(env.AUDIT_LOG_MAINTENANCE_KEY?.trim());
    const auditLogMaxRows =
        env === process.env
            ? getAuditLogMaxRows()
            : (() => {
                  const raw = env.AUDIT_LOG_MAX_ROWS?.trim();
                  if (!raw) return 5000;
                  if (raw === '0' || raw.toLowerCase() === 'off' || raw.toLowerCase() === 'false') return 0;
                  const parsed = Number(raw);
                  return Number.isFinite(parsed) ? Math.max(100, Math.min(500_000, Math.floor(parsed))) : 5000;
              })();

    return {
        nodeEnv,
        database: {
            storageMode,
            displayPath: formatSafeDatabaseDisplayPath(databasePath),
            customPathConfigured,
            schemaVersion: options.schemaVersion ?? null,
            latestSchemaVersion: LATEST_DATABASE_SCHEMA_VERSION,
            appliedMigrationCount: options.appliedMigrationCount ?? 0
        },
        secrets: {
            betterAuthSecret,
            appEncryptionMasterKey,
            adminBootstrapSecretConfigured: Boolean(env.ADMIN_BOOTSTRAP_SECRET?.trim()),
            auditLogMaintenanceKeyConfigured,
            taskServiceAuthSecret,
            shortLinkTargetSecretConfigured: Boolean(env.SHORT_LINK_TARGET_SECRET?.trim())
        },
        switches: {
            managedTasksEnabled,
            promoShareConfigEnabled: env.PROMO_SHARE_CONFIG_ENABLED !== 'false',
            clientDirectLinkPriority: isEnabledEnvFlag(
                env.CLIENT_DIRECT_LINK_PRIORITY || env.NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
            ),
            trustProxyHeaders: isTrustProxyHeadersEnabled(env),
            configuredSiteOriginCount: getConfiguredSiteOrigins(env).length,
            shortLinkEnvMode: env.SHORT_LINK_ENABLED?.trim() || null,
            auditLogMaxRows
        },
        warnings
    };
}

export async function loadServerRuntimeSummary(): Promise<ServerRuntimeSummary> {
    await ensureServerSchema();
    const appliedMigrations = getAppliedDatabaseMigrations();
    return buildServerRuntimeSummary({
        schemaVersion: getDatabaseSchemaVersion(),
        appliedMigrationCount: appliedMigrations.length
    });
}
