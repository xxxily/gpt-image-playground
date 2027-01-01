import { LocalizedMessage } from '@/components/localized-message';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Heading } from '@/components/ui/heading';
import { loadServerRuntimeSummary } from '@/lib/server/server-runtime-summary';

export default async function AdminSettingsPage() {
    const summary = await loadServerRuntimeSummary();

    return (
        <section className='space-y-6'>
            <div>
                <Heading level={1} size='section'>
                    <LocalizedMessage id='admin.settings.systemSettings' />
                </Heading>
                <p className='text-muted-foreground mt-1 text-sm'>
                    <LocalizedMessage id='admin.settings.viewAdminRuntimeConfigurationAndKeyEnvironmentVariable' />
                </p>
            </div>
            <div className='grid gap-4 md:grid-cols-2'>
                <Card>
                    <CardHeader>
                        <CardTitle>
                            <LocalizedMessage id='admin.settings.database' />
                        </CardTitle>
                        <CardDescription>
                            <LocalizedMessage id='admin.settings.sqliteFilePath' />
                        </CardDescription>
                    </CardHeader>
                    <CardContent className='space-y-2 text-sm' data-i18n-skip>
                        <p>
                            <code>{summary.database.displayPath}</code> ({summary.database.storageMode})
                        </p>
                        <p className='text-muted-foreground'>
                            schema_migrations: <code>{summary.database.schemaVersion || 'uninitialized'}</code> (
                            {summary.database.appliedMigrationCount})
                        </p>
                        <p className='text-muted-foreground'>
                            NODE_ENV: <code>{summary.nodeEnv}</code>
                        </p>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>
                            <LocalizedMessage id='admin.settings.authenticationAndSwitches' />
                        </CardTitle>
                        <CardDescription>
                            <LocalizedMessage id='admin.settings.adminBootstrapAndPromoContentReads' />
                        </CardDescription>
                    </CardHeader>
                    <CardContent className='space-y-2 text-sm'>
                        <p>
                            <span data-i18n-skip>BETTER_AUTH_SECRET: </span>
                            <LocalizedMessage
                                id={summary.secrets.betterAuthSecret.configured ? 'common.configured' : 'common.notConfigured'}
                            />
                            {summary.secrets.betterAuthSecret.configured &&
                            !summary.secrets.betterAuthSecret.meetsMinLength ? (
                                <span className='text-destructive ml-2' data-i18n-skip>
                                    (&lt;32B)
                                </span>
                            ) : null}
                        </p>
                        <p>
                            <span data-i18n-skip>APP_ENCRYPTION_MASTER_KEY: </span>
                            <LocalizedMessage
                                id={
                                    summary.secrets.appEncryptionMasterKey.configured
                                        ? 'common.configured'
                                        : 'common.notConfigured'
                                }
                            />
                            {summary.secrets.appEncryptionMasterKey.configured &&
                            !summary.secrets.appEncryptionMasterKey.meetsMinLength ? (
                                <span className='text-destructive ml-2' data-i18n-skip>
                                    (&lt;32B)
                                </span>
                            ) : null}
                        </p>
                        <p>
                            <span data-i18n-skip>ADMIN_BOOTSTRAP_SECRET: </span>
                            <LocalizedMessage
                                id={
                                    summary.secrets.adminBootstrapSecretConfigured
                                        ? 'common.configured'
                                        : 'common.notConfigured'
                                }
                            />
                        </p>
                        <p>
                            <span data-i18n-skip>AUDIT_LOG_MAINTENANCE_KEY: </span>
                            <LocalizedMessage
                                id={
                                    summary.secrets.auditLogMaintenanceKeyConfigured
                                        ? 'common.configured'
                                        : 'common.notConfigured'
                                }
                            />
                        </p>
                        <p data-i18n-skip>AUDIT_LOG_MAX_ROWS: {summary.switches.auditLogMaxRows}</p>
                        <p>
                            <span data-i18n-skip>MANAGED_TASKS_ENABLED: </span>
                            <LocalizedMessage id={summary.switches.managedTasksEnabled ? 'common.on' : 'admin.common.off'} />
                        </p>
                        <p>
                            <span data-i18n-skip>TASK_SERVICE_AUTH_SECRET: </span>
                            <LocalizedMessage
                                id={
                                    summary.secrets.taskServiceAuthSecret.configured
                                        ? 'common.configured'
                                        : 'common.notConfigured'
                                }
                            />
                        </p>
                        <p>
                            <span data-i18n-skip>PROMO_SHARE_CONFIG_ENABLED: </span>
                            <LocalizedMessage
                                id={summary.switches.promoShareConfigEnabled ? 'common.on' : 'admin.common.off'}
                            />
                        </p>
                        <p>
                            <span data-i18n-skip>CLIENT_DIRECT_LINK_PRIORITY: </span>
                            <LocalizedMessage
                                id={summary.switches.clientDirectLinkPriority ? 'common.on' : 'admin.common.off'}
                            />
                        </p>
                        <p>
                            <span data-i18n-skip>TRUST_PROXY_HEADERS: </span>
                            <LocalizedMessage id={summary.switches.trustProxyHeaders ? 'common.on' : 'admin.common.off'} />
                        </p>
                        <p>
                            <span data-i18n-skip>SHORT_LINK_ENABLED: </span>
                            {summary.switches.shortLinkEnvMode ? (
                                <span data-i18n-skip>{summary.switches.shortLinkEnvMode}</span>
                            ) : (
                                <LocalizedMessage id='admin.settings.notConfiguredUseAdminSetting' />
                            )}
                        </p>
                        <p>
                            <span data-i18n-skip>SHORT_LINK_TARGET_SECRET: </span>
                            <LocalizedMessage
                                id={
                                    summary.secrets.shortLinkTargetSecretConfigured
                                        ? 'common.configured'
                                        : 'common.notConfigured'
                                }
                            />
                        </p>
                    </CardContent>
                </Card>
            </div>
            {summary.warnings.length > 0 ? (
                <Card>
                    <CardHeader>
                        <CardTitle data-i18n-skip>Runtime Security Advisories ({summary.warnings.length})</CardTitle>
                    </CardHeader>
                    <CardContent className='space-y-1.5 text-sm' data-i18n-skip>
                        {summary.warnings.map((warning) => (
                            <p
                                key={warning.code}
                                className={
                                    warning.severity === 'critical' ? 'text-destructive font-medium' : 'text-muted-foreground'
                                }>
                                [{warning.severity.toUpperCase()}] <code>{warning.code}</code>
                            </p>
                        ))}
                    </CardContent>
                </Card>
            ) : null}
        </section>
    );
}
