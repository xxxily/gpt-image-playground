import {
    createClientStore,
    resetWorkbenchClientStoresForTests,
    setSkipDeleteConfirmInStore,
    skipDeleteConfirmStore,
    updateImageHistoryStore,
    workbenchHistoryStore
} from '@/features/workbench/state/client-stores';
import {
    resetWorkbenchFormStoreForTests,
    resolveEffectiveAccountProviderAndModel,
    workbenchFormStore,
    type WorkbenchFormStoreState
} from '@/features/workbench/state/workbench-form-store';
import { ACCOUNT_MANAGED_ENDPOINT_PREFIX, type AccountWorkbenchProvider } from '@/lib/account-workbench';
import { IMAGE_HISTORY_STORAGE_KEY } from '@/lib/image-history';
import { STORAGE_KEYS } from '@/lib/storage-registry';
import type { HistoryMetadata } from '@/types/history';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createMemoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
        get length() {
            return map.size;
        },
        clear() {
            map.clear();
        },
        getItem(key: string) {
            return map.get(key) ?? null;
        },
        key(index: number) {
            return Array.from(map.keys())[index] ?? null;
        },
        removeItem(key: string) {
            map.delete(key);
        },
        setItem(key: string, value: string) {
            map.set(key, value);
        }
    };
}

describe('workbench client stores', () => {
    const originalWindow = globalThis.window;

    beforeEach(() => {
        const storage = createMemoryStorage();
        const listeners = new Map<string, Set<EventListener>>();
        const mockWindow = {
            localStorage: storage,
            innerWidth: 1440,
            addEventListener: (type: string, listener: EventListener) => {
                if (!listeners.has(type)) listeners.set(type, new Set());
                listeners.get(type)!.add(listener);
            },
            removeEventListener: (type: string, listener: EventListener) => {
                listeners.get(type)?.delete(listener);
            },
            dispatchEvent: (event: Event) => {
                listeners.get(event.type)?.forEach((listener) => listener(event));
                return true;
            }
        };
        Object.defineProperty(globalThis, 'window', { value: mockWindow, configurable: true });
        resetWorkbenchClientStoresForTests();
        resetWorkbenchFormStoreForTests();
    });

    afterEach(() => {
        resetWorkbenchClientStoresForTests();
        resetWorkbenchFormStoreForTests();
        Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    });

    it('notifies subscribers and manages external listener lifecycle in createClientStore', () => {
        const externalHook: { notify: (() => void) | null } = { notify: null };
        const detach = vi.fn();
        let sourceValue = 1;
        const store = createClientStore<number>({
            serverSnapshot: 0,
            loadClientSnapshot: () => sourceValue,
            attachExternalListeners: (onExternalChange) => {
                externalHook.notify = onExternalChange;
                return detach;
            }
        });

        expect(store.getServerSnapshot()).toBe(0);
        expect(store.getSnapshot()).toBe(1);

        const onChange = vi.fn();
        const unsubscribe = store.subscribe(onChange);
        store.setState(2);
        expect(store.getSnapshot()).toBe(2);
        expect(onChange).toHaveBeenCalledTimes(1);

        sourceValue = 9;
        externalHook.notify?.();
        expect(store.getSnapshot()).toBe(9);
        expect(onChange).toHaveBeenCalledTimes(2);

        unsubscribe();
        expect(detach).toHaveBeenCalledTimes(1);
    });

    it('supports deferred persistence for undoable history clear without touching localStorage', () => {
        const entry: HistoryMetadata = {
            timestamp: 1700000000000,
            images: [{ filename: 'img-1.png' }],
            durationMs: 1000,
            quality: 'auto',
            background: 'auto',
            moderation: 'low',
            prompt: 'test',
            mode: 'generate',
            costDetails: null
        };

        const persisted = updateImageHistoryStore([entry]);
        expect(persisted.saved).toBe(true);
        expect(workbenchHistoryStore.getSnapshot().history).toHaveLength(1);
        expect(window.localStorage.getItem(IMAGE_HISTORY_STORAGE_KEY)).toContain('img-1.png');

        // Undoable clear updates in-memory state while preserving localStorage until finalized.
        updateImageHistoryStore([], { persist: false });
        expect(workbenchHistoryStore.getSnapshot().history).toHaveLength(0);
        expect(window.localStorage.getItem(IMAGE_HISTORY_STORAGE_KEY)).toContain('img-1.png');
    });

    it('persists skipDeleteConfirmation via external store', () => {
        expect(skipDeleteConfirmStore.getSnapshot()).toBe(false);
        setSkipDeleteConfirmInStore(true);
        expect(skipDeleteConfirmStore.getSnapshot()).toBe(true);
        expect(window.localStorage.getItem(STORAGE_KEYS.skipDeleteConfirm)).toBe('true');
    });

    it('derives account-managed provider/model defaults cleanly without effects', () => {
        const baseState: WorkbenchFormStoreState = {
            ...workbenchFormStore.getSnapshot(),
            hydrated: true,
            initialProviderPreference: '',
            providerInstanceId: '',
            editModel: 'gpt-image-1',
            hasManualProviderSelection: false,
            hasManualModelSelection: false
        };
        const accountProvider = {
            endpoint: { id: `${ACCOUNT_MANAGED_ENDPOINT_PREFIX}default` },
            modelCatalog: [{ rawModelId: 'gpt-image-1.5' }]
        } as unknown as AccountWorkbenchProvider;

        expect(resolveEffectiveAccountProviderAndModel(baseState, accountProvider)).toEqual({
            providerInstanceId: `${ACCOUNT_MANAGED_ENDPOINT_PREFIX}default`,
            editModel: 'gpt-image-1.5'
        });

        // Respects explicit local preference when user has configured a non-account provider.
        expect(
            resolveEffectiveAccountProviderAndModel(
                { ...baseState, initialProviderPreference: 'openai-custom', providerInstanceId: 'openai-custom' },
                accountProvider
            )
        ).toEqual({
            providerInstanceId: 'openai-custom',
            editModel: 'gpt-image-1'
        });

        // Respects manual choice for the same account endpoint.
        expect(
            resolveEffectiveAccountProviderAndModel(
                {
                    ...baseState,
                    providerInstanceId: 'openai-local',
                    editModel: 'gpt-image-1',
                    hasManualProviderSelection: true,
                    hasManualModelSelection: true,
                    manualProviderForAccountEndpointId: `${ACCOUNT_MANAGED_ENDPOINT_PREFIX}default`,
                    manualModelForAccountEndpointId: `${ACCOUNT_MANAGED_ENDPOINT_PREFIX}default`
                },
                accountProvider
            )
        ).toEqual({
            providerInstanceId: 'openai-local',
            editModel: 'gpt-image-1'
        });
    });
});
