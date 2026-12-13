import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { CircleCheck } from 'lucide-react';
import { FORUM_ORIGIN } from './native';
import { useUiText } from './ui-language';
import './visited.css';

// Like the forum's o_visited_topics_v1, this is a local UI hint, not an XP
// claim or a server-side footprint. Never mix the shared web key with accounts.
const LIMIT = 600;
const positiveId = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d*$/.test(value);

function createVisitedStore(profile: string | null) {
  const identity = profile && new URL(profile, FORUM_ORIGIN).searchParams.get('identity');
  const key = 'oo_android_visited_v1:' + (profile === null ? 'guest' : 'member:' + (identity || profile));
  const ids = new Set<string>();
  const listeners = new Set<() => void>();
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(raw)) for (const id of raw.slice(-LIMIT)) if (positiveId(id)) ids.add(id);
  } catch { /* Corrupt or unavailable storage should never block reading. */ }

  return {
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
      try { localStorage.setItem(key, JSON.stringify([...ids])); } catch { /* Keep in-memory marks. */ }
      if (fresh) listeners.forEach(notify => notify());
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

export function ReadBadge() {
  const { t } = useUiText();
  return <span className="oo-topic-read" aria-hidden="true"><CircleCheck size={14} strokeWidth={2} />{t('已读')}</span>;
}
