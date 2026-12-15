import { forumUrl, FORUM_ORIGIN } from './native';
import type { MessageKind } from './messages';

export type AppDestination =
  | { kind: 'home' }
  | { kind: 'login' }
  | { kind: 'register' | 'reader' | 'editor' | 'page' | 'thread'; path: string }
  | { kind: 'inbox'; inbox: MessageKind }
  | { kind: 'feed'; path: string }
  | { kind: 'local'; screen: 'settings' | 'tools' | 'about' | 'wallet' };

export function resolveAppDestination(value: string, mode?: string): AppDestination {
  const url = new URL(forumUrl(value));
  const path = url.pathname + url.search + url.hash;
  if (url.pathname === '/__openorigin_app__/settings') return { kind: 'local', screen: 'settings' };
  if (url.pathname === '/__openorigin_app__/tools') return { kind: 'local', screen: 'tools' };
  if (url.pathname === '/__openorigin_app__/about') return { kind: 'local', screen: 'about' };
  if (url.pathname === '/account' && url.searchParams.get('view') === 'wallet') return { kind: 'local', screen: 'wallet' };
  if (mode === 'page') return { kind: 'page', path };
  if (url.pathname === '/login') return { kind: 'login' };
  if (url.pathname === '/register') return { kind: 'register', path };
  if (url.pathname === '/msg' && /^[1-9]\d*$/.test(url.searchParams.get('id') || '')) return { kind: 'reader', path };
  if (url.pathname === '/add' || url.pathname === '/edit') return { kind: 'editor', path };
  if (url.pathname === '/notice') {
    const view = url.searchParams.get('view');
    if (view === 'letters' && (mode === 'thread' || Boolean(url.hash) || Array.from(url.searchParams.keys()).some(key => !['view', 'url'].includes(key)))) return { kind: 'thread', path };
    // A notification deep link must keep its target, not just the selected inbox.
    if (view !== 'letters' && (url.hash || ['id', 'message_id', 'staff_message_id', 'case_id'].some(key => url.searchParams.get(key)?.trim()))) {
      return { kind: 'page', path };
    }
    return { kind: 'inbox', inbox: view === 'letters' ? 'letters' : view === 'staff' ? 'staff' : 'notifications' };
  }
  if (url.pathname === '/search' || (url.pathname === '/' && url.searchParams.get('view') === 'list')) return { kind: 'feed', path };
  if (url.pathname === '/' && !url.search && !url.hash) return { kind: 'home' };
  return { kind: 'page', path };
}

export function localForumPath(value: string): string {
  const url = new URL(value, FORUM_ORIGIN);
  forumUrl(url.href);
  return url.pathname + url.search + url.hash;
}
