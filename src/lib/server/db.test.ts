import {
    applyServerMigrations,
    ensureVerificationTableIdColumn,
    getAppliedDatabaseMigrations,
    getDatabaseSchemaVersion,
    getServerDatabasePath,
    isEphemeralDatabasePath,
    LATEST_DATABASE_SCHEMA_VERSION
} from '@/lib/server/db';
import Database from 'better-sqlite3';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const originalAdminDatabasePath = process.env.ADMIN_DATABASE_PATH;

describe('server database path resolution and migrations', () => {
    afterEach(() => {
        if (typeof originalAdminDatabasePath === 'string') {
            process.env.ADMIN_DATABASE_PATH = originalAdminDatabasePath;
        } else {
            delete process.env.ADMIN_DATABASE_PATH;
        }
    });

    it('defaults to persistent ./data/app.sqlite when ADMIN_DATABASE_PATH is unset', () => {
        delete process.env.ADMIN_DATABASE_PATH;

        const defaultPath = getServerDatabasePath();
        expect(defaultPath).toBe(path.join(process.cwd(), 'data', 'app.sqlite'));
        expect(isEphemeralDatabasePath(defaultPath)).toBe(false);
        expect(isEphemeralDatabasePath('/tmp/gpt-image-playground/promo-admin.sqlite')).toBe(true);
    });

    it('expands home-directory database paths from dotenv files', () => {
        process.env.ADMIN_DATABASE_PATH = '~/work/gpt-image-playground/promo-admin.sqlite';

        expect(getServerDatabasePath()).toBe(
            path.join(os.homedir(), 'work', 'gpt-image-playground', 'promo-admin.sqlite')
        );
    });

    it('tracks ordered idempotent migrations in schema_migrations on cold start', () => {
        const client = new Database(':memory:');
        try {
            expect(getDatabaseSchemaVersion(client)).toBeNull();

            const firstRun = applyServerMigrations(client);
            expect(firstRun.length).toBeGreaterThanOrEqual(3);
            expect(firstRun[firstRun.length - 1]).toBe(LATEST_DATABASE_SCHEMA_VERSION);
            expect(getDatabaseSchemaVersion(client)).toBe(LATEST_DATABASE_SCHEMA_VERSION);

            const applied = getAppliedDatabaseMigrations(client);
            expect(applied.map((row) => row.id)).toEqual(firstRun);
            for (const row of applied) {
                expect(Number.isNaN(Date.parse(row.appliedAt))).toBe(false);
            }

            // Re-running migrations must be a clean no-op.
            expect(applyServerMigrations(client)).toEqual([]);
            expect(getDatabaseSchemaVersion(client)).toBe(LATEST_DATABASE_SCHEMA_VERSION);
        } finally {
            client.close();
        }
    });

    it('migrates legacy verification tables missing the id primary key column', () => {
        const client = new Database(':memory:');
        try {
            client.exec(`
                CREATE TABLE "verification" (
                    "identifier" TEXT NOT NULL,
                    "value" TEXT NOT NULL,
                    "expiresAt" INTEGER NOT NULL,
                    "createdAt" INTEGER NOT NULL DEFAULT 1000,
                    "updatedAt" INTEGER NOT NULL DEFAULT 1000
                );
                CREATE UNIQUE INDEX "verification_identifier_idx" ON "verification" ("identifier");
                INSERT INTO "verification" ("identifier", "value", "expiresAt")
                VALUES ('verify:legacy', 'token-value', 9999999999999);
            `);

            ensureVerificationTableIdColumn(client);

            const columns = client.pragma('table_info("verification")') as Array<{ name: string; pk: number }>;
            expect(columns.find((column) => column.name === 'id')?.pk).toBe(1);

            const rows = client.prepare('SELECT id, identifier, value, expiresAt FROM "verification"').all() as Array<{
                id: string;
                identifier: string;
                value: string;
                expiresAt: number;
            }>;
            expect(rows).toHaveLength(1);
            expect(rows[0].id).toMatch(/^[0-9a-f]{32}$/);
            expect(rows[0].identifier).toBe('verify:legacy');
            expect(rows[0].value).toBe('token-value');

            // Idempotent when called again on an already-migrated table.
            ensureVerificationTableIdColumn(client);
            const rowsAfterSecondRun = client.prepare('SELECT id FROM "verification"').all() as Array<{ id: string }>;
            expect(rowsAfterSecondRun[0].id).toBe(rows[0].id);
        } finally {
            client.close();
        }
    });
});
