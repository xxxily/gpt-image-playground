import { LATEST_DATABASE_SCHEMA_VERSION } from '@/lib/server/db';
import { buildServerRuntimeSummary } from '@/lib/server/server-runtime-summary';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('server runtime summary', () => {
    it('summarizes healthy production configuration with zero warnings and never exposes raw secrets', () => {
        const authSecret = 'test-better-auth-secret-with-at-least-32-bytes';
        const masterKey = 'test-master-encryption-key-with-at-least-32-bytes';
        const bootstrapSecret = 'test-bootstrap-secret-value';
        const taskSecret = 'test-task-service-hmac-secret-at-least-32-bytes';

        const summary = buildServerRuntimeSummary({
            env: {
                NODE_ENV: 'production',
                BETTER_AUTH_SECRET: authSecret,
                APP_ENCRYPTION_MASTER_KEY: masterKey,
                ADMIN_BOOTSTRAP_SECRET: bootstrapSecret,
                AUDIT_LOG_MAINTENANCE_KEY: 'test-audit-maint-key',
                MANAGED_TASKS_ENABLED: 'true',
                TASK_SERVICE_AUTH_SECRET: taskSecret,
                CLIENT_DIRECT_LINK_PRIORITY: 'true',
                TRUST_PROXY_HEADERS: 'true',
                PUBLIC_ALLOWED_ORIGINS: 'https://img.example.test'
            },
            databasePath: path.join(process.cwd(), 'data', 'app.sqlite'),
            schemaVersion: LATEST_DATABASE_SCHEMA_VERSION,
            appliedMigrationCount: 3
        });

        expect(summary.database).toMatchObject({
            storageMode: 'default-persistent',
            displayPath: './data/app.sqlite',
            schemaVersion: LATEST_DATABASE_SCHEMA_VERSION,
            appliedMigrationCount: 3
        });
        expect(summary.secrets).toEqual({
            betterAuthSecret: { configured: true, meetsMinLength: true },
            appEncryptionMasterKey: { configured: true, meetsMinLength: true },
            adminBootstrapSecretConfigured: true,
            auditLogMaintenanceKeyConfigured: true,
            taskServiceAuthSecret: { configured: true, meetsMinLength: true },
            shortLinkTargetSecretConfigured: false
        });
        expect(summary.switches).toMatchObject({
            managedTasksEnabled: true,
            promoShareConfigEnabled: true,
            clientDirectLinkPriority: true,
            trustProxyHeaders: true,
            configuredSiteOriginCount: 1
        });
        expect(summary.warnings).toEqual([]);

        const serialized = JSON.stringify(summary);
        expect(serialized).not.toContain(authSecret);
        expect(serialized).not.toContain(masterKey);
        expect(serialized).not.toContain(bootstrapSecret);
        expect(serialized).not.toContain(taskSecret);
    });

    it('emits structured warnings for missing/weak secrets, ephemeral /tmp DB path, and unauthenticated managed tasks', () => {
        const summary = buildServerRuntimeSummary({
            env: {
                NODE_ENV: 'production',
                ADMIN_DATABASE_PATH: '/tmp/ephemeral.sqlite',
                BETTER_AUTH_SECRET: 'too-short',
                MANAGED_TASKS_ENABLED: 'true'
            },
            databasePath: '/tmp/ephemeral.sqlite',
            schemaVersion: null,
            appliedMigrationCount: 0
        });

        expect(summary.database.storageMode).toBe('ephemeral-tmp');
        expect(summary.database.displayPath).toBe('<tmp>/ephemeral.sqlite');
        expect(summary.warnings).toEqual(
            expect.arrayContaining([
                { code: 'weak_better_auth_secret', severity: 'critical' },
                { code: 'missing_encryption_master_key', severity: 'warning' },
                { code: 'ephemeral_database_path', severity: 'warning' },
                { code: 'managed_tasks_missing_auth_secret', severity: 'critical' }
            ])
        );
    });
});
