'use client';

import {
    accountFetch,
    clearAccountDeviceToken,
    type AccountCapabilities,
    type AccountIntegrationInfo,
    type AccountMePayload,
    type AccountModel,
    type AccountUser
} from '@/lib/account-client';
import * as React from 'react';

type AccountSessionState = 'loading' | 'unavailable' | 'anonymous' | 'authenticated';

type AccountSessionContextValue = {
    state: AccountSessionState;
    capabilities: AccountCapabilities | null;
    user: AccountUser | null;
    integration: AccountIntegrationInfo | null;
    models: AccountModel[];
    refresh: () => Promise<void>;
    setAuthenticatedUser: (user: AccountUser) => void;
    logout: () => Promise<void>;
};

const AccountSessionContext = React.createContext<AccountSessionContextValue | null>(null);

type SessionSnapshot = {
    state: AccountSessionState;
    capabilities: AccountCapabilities | null;
    user: AccountUser | null;
    integration: AccountIntegrationInfo | null;
    models: AccountModel[];
};

async function loadAccountSessionSnapshot(): Promise<SessionSnapshot> {
    try {
        const nextCapabilities = await accountFetch<AccountCapabilities>('/api/account/capabilities');
        if (!nextCapabilities.configured) {
            return {
                state: 'unavailable',
                capabilities: nextCapabilities,
                user: null,
                integration: null,
                models: []
            };
        }
        try {
            const result = await accountFetch<AccountMePayload>('/api/account/me');
            const modelResult = await accountFetch<{ models: AccountModel[] }>('/api/account/models').catch(() => ({
                models: []
            }));
            return {
                state: 'authenticated',
                capabilities: nextCapabilities,
                user: result.user,
                integration: result.integration,
                models: modelResult.models
            };
        } catch (error) {
            const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
            if (code !== 'authentication_required') throw error;
            return {
                state: 'anonymous',
                capabilities: nextCapabilities,
                user: null,
                integration: null,
                models: []
            };
        }
    } catch {
        return {
            state: 'unavailable',
            capabilities: null,
            user: null,
            integration: null,
            models: []
        };
    }
}

export function AccountSessionProvider({ children }: { children: React.ReactNode }) {
    const [state, setState] = React.useState<AccountSessionState>('loading');
    const [capabilities, setCapabilities] = React.useState<AccountCapabilities | null>(null);
    const [user, setUser] = React.useState<AccountUser | null>(null);
    const [integration, setIntegration] = React.useState<AccountIntegrationInfo | null>(null);
    const [models, setModels] = React.useState<AccountModel[]>([]);

    const applySnapshot = React.useCallback((snapshot: SessionSnapshot) => {
        setCapabilities(snapshot.capabilities);
        setUser(snapshot.user);
        setIntegration(snapshot.integration);
        setModels(snapshot.models);
        setState(snapshot.state);
    }, []);

    const refresh = React.useCallback(async () => {
        setState((current) => (current === 'authenticated' ? current : 'loading'));
        const snapshot = await loadAccountSessionSnapshot();
        applySnapshot(snapshot);
    }, [applySnapshot]);

    React.useEffect(() => {
        let cancelled = false;
        void loadAccountSessionSnapshot().then((snapshot) => {
            if (!cancelled) applySnapshot(snapshot);
        });
        return () => {
            cancelled = true;
        };
    }, [applySnapshot]);

    const setAuthenticatedUser = React.useCallback((nextUser: AccountUser) => {
        setUser(nextUser);
        setState('authenticated');
        void refresh();
    }, [refresh]);

    const logout = React.useCallback(async () => {
        try {
            await accountFetch('/api/account/auth/logout', { method: 'POST' });
        } finally {
            await clearAccountDeviceToken().catch(() => undefined);
            setUser(null);
            setIntegration(null);
            setModels([]);
            setState(capabilities?.configured ? 'anonymous' : 'unavailable');
        }
    }, [capabilities?.configured]);

    const value = React.useMemo<AccountSessionContextValue>(
        () => ({ state, capabilities, user, integration, models, refresh, setAuthenticatedUser, logout }),
        [state, capabilities, user, integration, models, refresh, setAuthenticatedUser, logout]
    );
    return <AccountSessionContext.Provider value={value}>{children}</AccountSessionContext.Provider>;
}

export function useAccountSession(): AccountSessionContextValue {
    const context = React.useContext(AccountSessionContext);
    if (!context) throw new Error('useAccountSession must be used inside AccountSessionProvider.');
    return context;
}
