import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';

export const DraftContext = createContext(null);

export function createDraftStore() {
  const drafts = new Map();
  const listeners = new Set();
  const notify = () => listeners.forEach(listener => listener());

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read(scope, field) {
      return drafts.get(scope)?.get(field);
    },
    write(scope, field, value, initialValue) {
      const current = drafts.get(scope)?.get(field);
      const next = typeof value === 'function' ? value(current === undefined ? initialValue : current) : value;
      if (Object.is(current, next)) return;
      if (!drafts.has(scope)) drafts.set(scope, new Map());
      drafts.get(scope).set(field, next);
      notify();
    },
    clear(scope) {
      if (drafts.delete(scope)) notify();
    },
  };
}

const fallbackDraftStore = createDraftStore();

export function useDraft(scope, field, initialValue) {
  const store = useContext(DraftContext) || fallbackDraftStore;
  const value = useSyncExternalStore(store.subscribe, () => store.read(scope, field), () => store.read(scope, field));
  const setValue = useCallback(next => {
    store.write(scope, field, next, initialValue);
  }, [store, scope, field, initialValue]);
  return [value === undefined ? initialValue : value, setValue];
}

export function useClearDraft(scope) {
  const store = useContext(DraftContext) || fallbackDraftStore;
  return () => store.clear(scope);
}
