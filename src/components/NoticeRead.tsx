import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { markInboxRead, MessageAccessError, type MessageInbox } from '../lib/messages';

// This store belongs to the current sign-in, not to a route. Opening the target
// post must not abort the receipt. A change of account, on the other hand, must.
type State = 'sending' | 'read' | 'failed' | 'expired';
function receipts(enabled: boolean) {
  const states = new Map<string, 'sending' | 'read'>();
  // A failure belongs to the response that supplied the token. Reloading the
  // list must let a fresh page try again without carrying an expired token.
  const failures = new WeakMap<MessageInbox, Set<string>>();
  const expired = new WeakSet<MessageInbox>();
  const listeners = new Set<() => void>();
  let controller = new AbortController();
  let revision = 0;
  const notify = () => { revision++; listeners.forEach(listener => listener()); };
  const key = (page: MessageInbox, id: string) => page.kind + ':' + id;
  const state = (page: MessageInbox, id: string): State | undefined =>
    states.get(key(page, id)) || (expired.has(page) ? 'expired' : failures.get(page)?.has(id) ? 'failed' : undefined);
  return {
    enabled, state,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    snapshot: () => revision,
    connect() {
      if (controller.signal.aborted) controller = new AbortController();
      return () => { controller.abort(); states.clear(); };
    },
    async send(page: MessageInbox, ids: string[], retry: boolean) {
      const { signal } = controller;
      // A page without the automatic read protocol is not an expired login.
      if (!enabled || signal.aborted || page.kind === 'letters' || page.status !== 'ready' || !page.readToken || expired.has(page)) return;
      const fresh = [...new Set(ids)].filter(id => !state(page, id) || (retry && state(page, id) === 'failed'));
      if (!fresh.length) return;
      for (const id of fresh) states.set(key(page, id), 'sending');
      for (let start = 0; start < fresh.length; start += 20) {
        const batch = fresh.slice(start, start + 20);
        if (signal.aborted) return;
        let result: State = 'read';
        try {
          if (expired.has(page)) result = 'expired';
          else await markInboxRead(page, batch, signal);
        } catch (error) {
          result = error instanceof MessageAccessError ? 'expired' : 'failed';
        }
        if (signal.aborted) return;
        if (result === 'expired') {
          // The remaining IDs were reserved above. Free them so a fresh page
          // can acknowledge them without reusing this page's rejected token.
          expired.add(page);
          for (const id of fresh.slice(start)) states.delete(key(page, id));
          notify();
          return;
        }
        for (const id of batch) {
          if (result === 'read') {
            states.set(key(page, id), 'read');
            failures.get(page)?.delete(id);
          } else {
            states.delete(key(page, id));
            if (!failures.has(page)) failures.set(page, new Set());
            failures.get(page)!.add(id);
          }
        }
        // Bound the in-memory protection against stale page loads. The server
        // owns durable read state; no IDs or credentials go to localStorage.
        if (states.size > 1000) {
          for (const [k, value] of states) {
            if (value !== 'sending') states.delete(k);
            if (states.size <= 900) break;
          }
        }
        notify();
      }
    },
  };
}

const ReadContext = createContext<ReturnType<typeof receipts> | null>(null);
export function NoticeReadProvider({ owner, children }: { owner?: string; children: ReactNode }) {
  const store = useMemo(() => receipts(Boolean(owner)), [owner]);
  useLayoutEffect(() => store.connect(), [store]);
  return <ReadContext.Provider value={store}>{children}</ReadContext.Provider>;
}

function foreground(root: HTMLElement) {
  return root.isConnected && !document.hidden && navigator.onLine !== false &&
    !root.closest('[hidden],[inert],[aria-hidden="true"]');
}

// Only acknowledge rows that were actually on screen, not rows prefetched
// from the next page or sitting behind a post, drawer or bottom navigation.
function visible(root: HTMLElement, rows: HTMLElement[]) {
  const bounds = root.getBoundingClientRect();
  const nav = document.querySelector('.oo-forum-nav:not(.is-hidden):not([inert])')?.getBoundingClientRect();
  // A translucent toolbar still occludes the notification below it.
  const toolbar = root.previousElementSibling;
  const barBottom = toolbar?.matches('.oo-topbar, .oo-forum-toolbar') ? toolbar.getBoundingClientRect().bottom : 0;
  const tabs = root.querySelector('.oo-inbox-tabs')?.getBoundingClientRect();
  const top = Math.max(0, bounds.top, barBottom, tabs?.bottom || 0);
  const bottom = Math.min(bounds.bottom, window.innerHeight, nav?.height ? nav.top : Infinity);
  if (top >= bottom) return [];
  const left = Math.max(0, bounds.left), right = Math.min(bounds.right, window.innerWidth);
  return rows.filter(row => {
    if (!row.isConnected || row.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const rect = row.getBoundingClientRect();
    const amount = Math.min(bottom, rect.bottom) - Math.max(top, rect.top);
    return rect.width > 0 && rect.height > 0 && rect.right > left && rect.left < right && amount > 0 &&
      amount >= Math.min(rect.height, bottom - top) * 0.45 && getComputedStyle(row).visibility === 'visible';
  }).map(row => row.dataset.noticeId!);
}

export function useNoticeRead(rootRef: RefObject<HTMLElement | null>, active: boolean, pages: MessageInbox[], owner?: string) {
  const shared = useContext(ReadContext);
  const store = useMemo(() => shared ?? receipts(true), [shared, owner]);
  useLayoutEffect(() => { if (!shared) return store.connect(); }, [shared, store]);
  const revision = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const sources = useMemo(() => {
    const byId = new Map<string, MessageInbox>();
    for (const page of pages) {
      if (page.kind === 'letters' || page.status !== 'ready' || page.kind !== pages[0]?.kind) continue;
      for (const item of page.items) {
        if (!item.unread || !item.messageId) continue;
        const previous = byId.get(item.messageId);
        if (!previous || (!previous.readToken && page.readToken)) byId.set(item.messageId, page);
      }
    }
    return byId;
  }, [pages]);
  const lookup = (id?: string) => {
    const page = id && sources.get(id);
    return page ? store.state(page, id) : undefined;
  };
  const send = useMemo(() => (ids: string[], retry: boolean) => {
    const batches = new Map<MessageInbox, string[]>();
    for (const id of ids) {
      const page = sources.get(id);
      if (!page) continue;
      const group = batches.get(page) || [];
      group.push(id);
      batches.set(page, group);
    }
    for (const [page, group] of batches) void store.send(page, group, retry);
  }, [sources, store]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !active || !store.enabled || !sources.size) return;
    const rows = [...root.querySelectorAll<HTMLElement>('[data-notice-id]')].filter(row => {
      const id = row.dataset.noticeId!, page = sources.get(id);
      return page?.readToken && !store.state(page, id);
    });
    if (!rows.length) return;
    let timer = 0;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!foreground(root)) return;
      timer = window.setTimeout(() => {
        if (foreground(root)) send(visible(root, rows), false);
      }, 500);
    };
    const observer = typeof IntersectionObserver === 'undefined' ? undefined :
      new IntersectionObserver(schedule, { root, threshold: [0, 0.45] });
    rows.forEach(row => observer?.observe(row));
    root.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      root.removeEventListener('scroll', schedule);
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [active, rootRef, sources, store, revision, send]);

  const failed = [...sources.keys()].filter(id => lookup(id) === 'failed');
  return {
    isRead: (id?: string) => lookup(id) === 'read',
    failed: failed.length > 0,
    expired: [...sources.keys()].some(id => lookup(id) === 'expired'),
    retry() { if (active && rootRef.current && foreground(rootRef.current)) send(failed, true); },
    open(id?: string) {
      // A quick tap can precede the visibility timer. Start the request before
      // navigation; a repeated tap or the observer will reuse the pending ID.
      if (id && active && rootRef.current && foreground(rootRef.current)) send([id], true);
    },
  };
}
