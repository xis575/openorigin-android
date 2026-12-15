import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { CircleCheck } from 'lucide-react';
import { FORUM_ORIGIN } from './native';
import { useUiText } from './ui-language';
import './visited.css';

// Like the forum's o_visited_topics_v1, this is a local UI hint, not an XP
// claim or a server-side footprint. Never mix the shared web key with accounts.
const LIMIT = 600;
const positiveId = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d*$/.test(value);

type StorageStatus = 'ready' | 'unavailable' | 'corrupt';
interface ReadSummary { count: number; status: StorageStatus }

function createVisitedStore(profile: string | null) {
  const identity = profile && new URL(profile, FORUM_ORIGIN).searchParams.get('identity');
  const key = 'oo_android_visited_v1:' + (profile === null ? 'guest' : 'member:' + (identity || profile));
  const ids = new Set<string>();
  const listeners = new Set<() => void>();
  let initial: StorageStatus = 'ready';
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    if (!Array.isArray(raw)) initial = 'corrupt';
    else for (const id of raw.slice(-LIMIT)) {
      if (positiveId(id)) ids.add(id);
      else initial = 'corrupt';
    }
  } catch (e) { initial = e instanceof SyntaxError ? 'corrupt' : 'unavailable'; }

  let summary: ReadSummary = { count: ids.size, status: initial };
  function publish(status: StorageStatus) {
    summary = { count: ids.size, status };
    listeners.forEach(notify => notify());
  }

  return {
    profile,
    summary: () => summary,
    clear() {
      // Keep badges and the retry option if deletion cannot be verified.
      try {
        localStorage.removeItem(key);
        if (localStorage.getItem(key) !== null) return false;
      } catch { return false; }
      ids.clear();
      publish('ready');
      return true;
    },
    has: (id: string) => ids.has(id),
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    mark(id: string) {
      if (!positiveId(id)) return;
      const fresh = !ids.delete(id);
      ids.add(id);
      if (ids.size > LIMIT) ids.delete(ids.values().next().value!);
      let status: StorageStatus = 'ready';
      try { localStorage.setItem(key, JSON.stringify([...ids])); } catch { status = 'unavailable'; }
      if (fresh || status !== summary.status) publish(status);
    },
  };
}

const Visited = createContext<ReturnType<typeof createVisitedStore> | undefined>(undefined);
const noSubscription = () => () => {};

// undefined means the account is still being resolved; null means a known guest.
export function VisitedTopicsProvider({ profile, children }: { profile?: string | null; children: ReactNode }) {
  const store = useMemo(() => profile === undefined ? undefined : createVisitedStore(profile), [profile]);
  return <Visited.Provider value={store}>{children}</Visited.Provider>;
}

export function useMarkTopicRead(id: string | undefined) {
  const store = useContext(Visited);
  useEffect(() => { if (id) store?.mark(id); }, [id, store]);
}

export function useTopicRead(id: string | null) {
  const store = useContext(Visited);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, () => Boolean(id && store?.has(id)));
}

// No identifiers or storage keys are needed in the UI. A change of store
// also changes the clear callback, so a pending request cannot cross accounts.
export function useReadSummary() {
  const store = useContext(Visited);
  const summary = useSyncExternalStore(store?.subscribe ?? noSubscription, () => store?.summary());
  return store && summary ? { ...summary, guest: store.profile === null, clear: store.clear } : undefined;
}

export function ReadBadge() {
  const { t } = useUiText();
  return <span className="oo-topic-read" aria-hidden="true"><CircleCheck size={14} strokeWidth={2} />{t('已读')}</span>;
}
