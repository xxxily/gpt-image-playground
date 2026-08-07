import {
    beginNewApiPasskeyLogin,
    completeNewApiOAuth,
    createNewApiToken,
    createNewApiOAuthFlow,
    confirmNewApiPasswordReset,
    getNewApiAdminUser,
    listNewApiTokens,
    listNewApiAdminUsers,
    loginNewApi,
    loginNewApiWithTelegram,
    loginNewApiWithWechat,
    manageNewApiAdminUser,
    normalizeNewApiCapabilities,
    resetNewApiAdminUserPasskey,
    resetNewApiAdminUserTwoFactor,
    sendNewApiPasswordResetEmail,
    revealNewApiToken,
    finishNewApiPasskeyLogin
} from '@/lib/server/new-api-adapter';
import { afterEach, describe, expect, it, vi } from 'vitest';

const connection = {
    publicBaseUrl: 'https://new-api.example.test',
    gatewayOrigin: 'https://app.example.test'
};

afterEach(() => {
    vi.restoreAllMocks();
});

describe('new api adapter', () => {
    it('normalizes status capabilities and custom OAuth providers', () => {
        const capabilities = normalizeNewApiCapabilities({
            success: true,
            data: {
                version: 'v1.0.0-rc.21',
                system_name: 'Test API',
                register_enabled: true,
                password_login_enabled: true,
                password_register_enabled: true,
                quota_per_unit: 500000,
                github_oauth: true,
                github_client_id: 'client-id',
                passkey_login: true,
                passkey_rp_id: 'app.example.test',
                passkey_origins: ['https://app.example.test'],
                custom_oauth_providers: [
                    { id: 1, name: 'Company SSO', slug: 'company', authorization_endpoint: 'https://sso.test' }
                ]
            }
        });

        expect(capabilities).toMatchObject({
            version: 'v1.0.0-rc.21',
            systemName: 'Test API',
            registerEnabled: true,
            quotaPerUnit: 500000,
            passkey: { enabled: true, rpId: 'app.example.test' },
            oauth: {
                github: { enabled: true, clientId: 'client-id' },
                custom: [{ id: '1', name: 'Company SSO', slug: 'company' }]
            }
        });
    });

    it('accepts the AuthBundle login contract and captures the refresh cookie', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response(
                JSON.stringify({
                    success: true,
                    data: {
                        access_token: 'access-token',
                        access_expires_at: 1_800_000_000,
                        user: { id: 12, username: 'alice', display_name: 'Alice', quota: 100 },
                        session: { sid: 'sid-1', login_method: 'password', expires_at: 1_900_000_000 }
                    }
                }),
                {
                    status: 200,
                    headers: { 'set-cookie': 'new-api-refresh=refresh-value; Path=/; HttpOnly; Secure' }
                }
            )
        );

        const result = await loginNewApi(connection, { username: 'alice', password: 'password' });
        expect(result).toMatchObject({
            kind: 'authenticated',
            auth: {
                accessToken: 'access-token',
                upstreamCookie: 'new-api-refresh=refresh-value',
                profile: 'auth-bundle',
                user: { id: '12', username: 'alice', displayName: 'Alice' },
                session: { sid: 'sid-1' }
            }
        });
    });

    it('bridges OAuth, Passkey, WeChat, and Telegram authentication contracts', async () => {
        const authBundle = {
            success: true,
            data: {
                access_token: 'external-access',
                user: { id: 17, username: 'external-user' },
                session: { sid: 'sid-external', login_method: 'oauth' }
            }
        };
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(
                Response.json({ success: true, data: { flow_token: 'oauth-state', expires_at: 1_900_000_000 } })
            )
            .mockResolvedValueOnce(Response.json(authBundle))
            .mockResolvedValueOnce(
                Response.json({
                    success: true,
                    data: {
                        options: { publicKey: { challenge: 'challenge-value' } },
                        flow_token: 'passkey-flow',
                        expires_at: 1_900_000_000
                    }
                })
            )
            .mockResolvedValueOnce(Response.json(authBundle))
            .mockResolvedValueOnce(Response.json(authBundle))
            .mockResolvedValueOnce(Response.json(authBundle));

        await expect(
            createNewApiOAuthFlow(connection, { provider: 'github', affiliateCode: 'AFF' })
        ).resolves.toEqual({ state: 'oauth-state', expiresAt: 1_900_000_000 });
        await expect(
            completeNewApiOAuth(connection, { provider: 'github', state: 'oauth-state', code: 'oauth-code' })
        ).resolves.toMatchObject({ user: { id: '17' }, accessToken: 'external-access' });
        await expect(beginNewApiPasskeyLogin(connection)).resolves.toMatchObject({
            flowToken: 'passkey-flow',
            options: { publicKey: { challenge: 'challenge-value' } }
        });
        await expect(
            finishNewApiPasskeyLogin(connection, { flowToken: 'passkey-flow', credential: { id: 'credential-id' } })
        ).resolves.toMatchObject({ user: { username: 'external-user' } });
        await expect(loginNewApiWithWechat(connection, 'wechat-code')).resolves.toMatchObject({
            session: { sid: 'sid-external' }
        });
        await expect(
            loginNewApiWithTelegram(connection, { id: 42, auth_date: 123456, hash: 'signed-hash', username: 'alice' })
        ).resolves.toMatchObject({ accessToken: 'external-access' });

        expect(fetchMock.mock.calls[0]?.[0]).toBe('https://new-api.example.test/api/oauth/state');
        expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
            provider: 'github',
            intent: 'login',
            aff: 'AFF'
        });
        expect(fetchMock.mock.calls[1]?.[0]).toBe(
            'https://new-api.example.test/api/oauth/github?state=oauth-state&code=oauth-code'
        );
        expect(fetchMock.mock.calls[2]?.[0]).toBe(
            'https://new-api.example.test/api/user/passkey/login/begin'
        );
        expect(fetchMock.mock.calls[4]?.[0]).toBe(
            'https://new-api.example.test/api/oauth/wechat?code=wechat-code'
        );
        expect(String(fetchMock.mock.calls[5]?.[0])).toContain('/api/oauth/telegram/login?');
        expect(String(fetchMock.mock.calls[5]?.[0])).toContain('hash=signed-hash');
    });

    it('normalizes paginated masked tokens and uses the protected reveal endpoint', async () => {
        vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(
                Response.json({
                    success: true,
                    data: {
                        items: [
                            {
                                id: 7,
                                name: 'Default',
                                key_prefix: 'abcd1234',
                                unlimited_quota: true,
                                remain_quota: 10
                            }
                        ],
                        page: 1,
                        page_size: 10,
                        total: 1
                    }
                })
            )
            .mockResolvedValueOnce(Response.json({ success: true, data: { key: 'secret-value' } }));

        const page = await listNewApiTokens(connection, { accessToken: 'access-token' });
        expect(page).toMatchObject({
            total: 1,
            items: [{ id: '7', name: 'Default', keyPrefix: 'abcd1234', unlimitedQuota: true }]
        });
        await expect(revealNewApiToken(connection, { accessToken: 'access-token' }, '7')).resolves.toBe(
            'sk-secret-value'
        );
    });

    it('creates a dedicated unlimited token with a flat New API token body', async () => {
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockImplementation(async () => Response.json({ success: true }));
        await createNewApiToken(connection, { accessToken: 'access-token' }, { name: 'Workbench default' });

        const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
        expect(fetchMock.mock.calls[0]?.[0]).toBe('https://new-api.example.test/api/token/');
        expect(JSON.parse(String(init.body))).toMatchObject({
            name: 'Workbench default',
            expired_time: -1,
            unlimited_quota: true,
            model_limits_enabled: false
        });
    });

    it('queries the remote user search endpoint with bounded filters and normalizes the page', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            Response.json({
                success: true,
                data: {
                    items: [
                        {
                            id: 42,
                            username: 'alice',
                            display_name: 'Alice',
                            email: 'alice@example.test',
                            role: 1,
                            status: 1,
                            group: 'default',
                            quota: 1200,
                            used_quota: 300,
                            request_count: 9
                        }
                    ],
                    page: 2,
                    page_size: 100,
                    total: 101
                }
            })
        );

        const result = await listNewApiAdminUsers(
            connection,
            { accessToken: 'management-token' },
            {
                page: 2,
                pageSize: 500,
                keyword: ' alice ',
                group: 'default',
                role: '1',
                status: '1'
            }
        );

        expect(result).toMatchObject({
            page: 2,
            pageSize: 100,
            total: 101,
            items: [
                {
                    id: '42',
                    username: 'alice',
                    displayName: 'Alice',
                    email: 'alice@example.test',
                    quota: 1200,
                    usedQuota: 300,
                    requestCount: 9
                }
            ]
        });
        const [url, init] = fetchMock.mock.calls[0] || [];
        expect(String(url)).toContain('/api/user/search?');
        expect(String(url)).toContain('page_size=100');
        expect(String(url)).toContain('keyword=alice');
        expect(new Headers((init as RequestInit).headers).get('authorization')).toBe('Bearer management-token');
    });

    it('uses the documented remote user management and security reset contracts', async () => {
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockImplementation(async () => Response.json({ success: true }));

        await manageNewApiAdminUser(
            connection,
            { accessToken: 'management-token' },
            {
                userId: 42,
                action: 'add_quota',
                mode: 'subtract',
                value: 25
            }
        );
        await resetNewApiAdminUserPasskey(connection, { accessToken: 'management-token' }, '42');
        await resetNewApiAdminUserTwoFactor(connection, { accessToken: 'management-token' }, '42');

        expect(fetchMock.mock.calls[0]?.[0]).toBe('https://new-api.example.test/api/user/manage');
        expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
            id: 42,
            action: 'add_quota',
            mode: 'subtract',
            value: 25
        });
        expect(fetchMock.mock.calls[1]?.[0]).toBe('https://new-api.example.test/api/user/42/reset_passkey');
        expect((fetchMock.mock.calls[1]?.[1] as RequestInit).method).toBe('DELETE');
        expect(fetchMock.mock.calls[2]?.[0]).toBe('https://new-api.example.test/api/user/42/2fa');
        expect((fetchMock.mock.calls[2]?.[1] as RequestInit).method).toBe('DELETE');
    });

    it('normalizes a remote user detail response without requiring a page envelope', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            Response.json({
                success: true,
                data: {
                    id: 7,
                    username: 'detail-user',
                    display_name: 'Detail User',
                    email: 'detail@example.test',
                    role: 10,
                    status: 1
                }
            })
        );

        await expect(getNewApiAdminUser(connection, { accessToken: 'management-token' }, '7')).resolves.toMatchObject({
            id: '7',
            username: 'detail-user',
            displayName: 'Detail User',
            role: 10,
            status: 1
        });
    });

    it('uses the password-reset email and random-password confirmation contracts', async () => {
        const fetchMock = vi
            .spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(Response.json({ success: true }))
            .mockResolvedValueOnce(Response.json({ success: true, data: 'random-password-123' }));

        await sendNewApiPasswordResetEmail(connection, {
            email: 'alice@example.test',
            turnstileToken: 'turnstile-token'
        });
        await expect(
            confirmNewApiPasswordReset(connection, {
                email: 'alice@example.test',
                token: 'one-time-reset-token'
            })
        ).resolves.toBe('random-password-123');

        expect(fetchMock.mock.calls[0]?.[0]).toBe(
            'https://new-api.example.test/api/reset_password?email=alice%40example.test&turnstile=turnstile-token'
        );
        expect(fetchMock.mock.calls[1]?.[0]).toBe('https://new-api.example.test/api/user/reset');
        expect(JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body))).toEqual({
            email: 'alice@example.test',
            token: 'one-time-reset-token'
        });
    });
});
