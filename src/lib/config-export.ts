// Config import/export for AppConfig v3. Pure: no DOM, no fetch.

import {
    CONFIG_SCHEMA_VERSION,
    parseAppConfigV3,
    serializeConfigForStorage,
    type AppConfigV3
} from '@/lib/config-migrations';

export { CONFIG_SCHEMA_VERSION };

const SECRET_KEY_PATTERN = /(api[_-]?key|secret|password|passphrase|access[_-]?key|accesssecret|token|cookie|credential)/i;
const URL_EMBEDDED_CREDENTIALS_PATTERN = /([a-z][a-z0-9+.-]*:\/\/)([^/\s@]+)@/giu;
const MASKED_PLACEHOLDER = '<<masked>>';

export interface ExportedConfig {
    schemaVersion: number;
    exportedAt: string;
    includesSecrets: boolean;
    config: Record<string, unknown>;
}

export interface ImportValidationOk {
    ok: true;
    config: AppConfigV3;
    schemaVersion: number;
    includesSecrets: boolean;
    warnings: string[];
}

export interface ImportValidationError {
    ok: false;
    error: string;
}

export function maskUrlCredentials(value: string): string {
    if (!value || !value.includes('://') || !value.includes('@')) return value;
    try {
        const parsed = new URL(value);
        if (!parsed.username && !parsed.password) return value;
    } catch {
        // Fallback to regex redaction for non-standard proxy URLs containing credentials.
    }
    return value.replace(URL_EMBEDDED_CREDENTIALS_PATTERN, `$1${MASKED_PLACEHOLDER}@`);
}

export function maskSecrets(config: Record<string, unknown>): Record<string, unknown> {
    const masked: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config)) {
        if (SECRET_KEY_PATTERN.test(key) && typeof value === 'string' && value.length > 0) {
            masked[key] = MASKED_PLACEHOLDER;
        } else if (typeof value === 'string') {
            masked[key] = maskUrlCredentials(value);
        } else if (Array.isArray(value)) {
            masked[key] = value.map((item) => {
                if (typeof item === 'string') return maskUrlCredentials(item);
                if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
                    return maskSecrets(item as Record<string, unknown>);
                }
                return item;
            });
        } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            masked[key] = maskSecrets(value as Record<string, unknown>);
        } else {
            masked[key] = value;
        }
    }
    return masked;
}

export function buildExportedConfig(opts: {
    config: Partial<AppConfigV3> | Record<string, unknown>;
    includeSecrets: boolean;
}): ExportedConfig {
    const serialized = serializeConfigForStorage(opts.config) as unknown as Record<string, unknown>;
    return {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        includesSecrets: opts.includeSecrets,
        config: opts.includeSecrets ? serialized : maskSecrets(serialized)
    };
}

export function validateImportedConfig(raw: unknown): ImportValidationOk | ImportValidationError {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'invalidJson' };
    }
    const record = raw as Record<string, unknown>;
    const version = record.schemaVersion;
    if (typeof version !== 'number' || !Number.isInteger(version) || version !== CONFIG_SCHEMA_VERSION) {
        return { ok: false, error: 'invalidSchema' };
    }
    const config = record.config;
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
        return { ok: false, error: 'invalidSchema' };
    }

    const includesSecrets = record.includesSecrets === true;
    const stripped = stripMaskedValues(config as Record<string, unknown>);
    const normalized = parseAppConfigV3({ ...stripped, schemaVersion: CONFIG_SCHEMA_VERSION });
    return {
        ok: true,
        config: normalized,
        schemaVersion: CONFIG_SCHEMA_VERSION,
        includesSecrets,
        warnings: []
    };
}

function stripMaskedValues(config: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config)) {
        if (value === MASKED_PLACEHOLDER) continue;
        if (typeof value === 'string' && value.includes(MASKED_PLACEHOLDER)) continue;
        if (Array.isArray(value)) {
            out[key] = value.map((item) =>
                item !== null && typeof item === 'object' && !Array.isArray(item)
                    ? stripMaskedValues(item as Record<string, unknown>)
                    : item
            );
            continue;
        }
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            out[key] = stripMaskedValues(value as Record<string, unknown>);
        } else {
            out[key] = value;
        }
    }
    return out;
}

export function triggerJsonDownload(filename: string, payload: unknown): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    try {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
        console.warn('[config-export] download failed', err);
    }
}
