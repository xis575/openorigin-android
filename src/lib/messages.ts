import { FORUM_ORIGIN, forumUrl } from './native';

export type MessageKind = 'notifications' | 'letters' | 'staff';

export interface InboxMessage {
  id: string;
  title: string;
  body: string;
  href: string;
  author?: string;
  avatar?: string;
  time?: string;
  unread: boolean;
  unreadLabel?: string;
}

export interface MessageInbox {
  kind: MessageKind;
  status: 'ready' | 'guest' | 'unsupported';
  items: InboxMessage[];
  hasPositionalIds?: boolean;
  sourcePath: string;
  nextUrl?: string;
  emptyTitle?: string;
  emptyDetail?: string;
}

export class MessageAccessError extends Error {}

export const messageRoutes: Record<MessageKind, string> = {
  notifications: '/notice',
  letters: '/notice?view=letters',
  staff: '/notice?view=staff',
};

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';

function inboxPath(value: string | null | undefined, fallback?: string): string | undefined {
  if (!value) return fallback;
  try {
    const url = new URL(forumUrl(value));
    if (!['/', '/notice', '/msg'].includes(url.pathname)) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

function imageUrl(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, FORUM_ORIGIN);
    if (url.protocol !== 'https:' || url.username || url.password || !['openorigin.link', 'media.openorigin.link'].includes(url.hostname)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function rowDestination(row: Element, sourcePath: string): string {
  const links = Array.from(row.querySelectorAll('h2 a[href], .o-message-actions a[href], a[href]'));
  for (const link of links) {
    const href = inboxPath(link.getAttribute('href'));
    if (href) return href;
  }
  const hash = row.id ? '#' + encodeURIComponent(row.id) : '';
  return sourcePath + hash;
}

/** Selectors below are present in the forum's published community.css/community.js. */
export function parseMessageInbox(html: string, kind: MessageKind, sourcePath = messageRoutes[kind]): MessageInbox {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base: MessageInbox = { kind, status: 'unsupported', items: [], sourcePath };
  if (doc.body.dataset.page === 'login' || doc.querySelector('form[action="/actions/login"]')) {
    return { ...base, status: 'guest' };
  }

  if (kind === 'letters') {
    const contacts = Array.from(doc.querySelectorAll('.o-dm-contact'));
    base.items = contacts.flatMap((row, index) => {
      const title = text(row.querySelector('strong'));
      const href = inboxPath(row.getAttribute('href'));
      if (!title || !href) return [];
      const unreadLabel = text(row.querySelector('.o-dm-unread-badge'));
      return [{
        id: row.id || `letters:${href}`,
        title,
        author: title,
        body: text(row.querySelector('p')),
        href,
        time: text(row.querySelector('time')) || undefined,
        avatar: imageUrl(row.querySelector('.o-avatar img, img')?.getAttribute('src') || null),
        unread: Boolean(unreadLabel && unreadLabel !== '0'),
        unreadLabel: unreadLabel || undefined,
      }];
    });
    const empty = doc.querySelector('.o-dm-contacts-empty, .o-message-empty');
    if (base.items.length || empty) {
      base.status = 'ready';
      base.emptyTitle = text(empty?.querySelector('h2, p')) || undefined;
      base.emptyDetail = text(empty?.querySelector('small')) || undefined;
    }
  } else {
    const rows = Array.from(doc.querySelectorAll('.o-message-item'));
    base.items = rows.flatMap((row, index) => {
      const title = text(row.querySelector('h2'));
      if (!title) return [];
      // An index-based fallback is only unique within one response, not across refreshes.
      if (!row.id) base.hasPositionalIds = true;
      const href = rowDestination(row, sourcePath);
      const unreadLabel = text(row.querySelector('.o-message-unread'));
      const author = text(row.querySelector('header a[href^="/user"]'));
      return [{
        id: row.id || `${kind}:${sourcePath}:${index}:${href}`,
        title,
        body: text(row.querySelector('.o-message-body')),
        href,
        author: author || undefined,
        time: text(row.querySelector('time')) || undefined,
        avatar: imageUrl(row.querySelector('.o-avatar img')?.getAttribute('src') || null),
        unread: row.classList.contains('is-unread') || Boolean(unreadLabel),
        unreadLabel: unreadLabel || undefined,
      }];
    });
    const empty = doc.querySelector('.o-message-empty');
    if (base.items.length || empty) {
      base.status = 'ready';
      base.emptyTitle = text(empty?.querySelector('h2')) || undefined;
      base.emptyDetail = text(empty?.querySelector('p')) || undefined;
    }
  }

  const paging = kind === 'letters' ? doc.querySelector('.o-dm-contacts .o-pagination') : doc.querySelector('.o-message-panel .o-pagination, .o-ui-inbox-main .o-pagination');
  const next = Array.from(paging?.querySelectorAll('a[href]') || []).find((link) => !link.closest('.disabled, [aria-disabled="true"]') && (link.getAttribute('rel') === 'next' || /下一页|下页|^next$|^[›»→]$/i.test(text(link) || link.getAttribute('aria-label') || '')));
  const nextUrl = inboxPath(next?.getAttribute('href'));
  if (nextUrl && new URL(nextUrl, FORUM_ORIGIN).pathname === '/notice') base.nextUrl = nextUrl;
  return base;
}

export async function loadMessageInbox(kind: MessageKind, signal?: AbortSignal, pagePath?: string): Promise<MessageInbox> {
  const sourcePath = inboxPath(pagePath, messageRoutes[kind])!;
  if (new URL(sourcePath, FORUM_ORIGIN).pathname !== '/notice') throw new Error('消息分页链接无效，请重新刷新。');
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + sourcePath, {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: { Accept: 'text/html' },
    });
    if (response.status === 401) return { kind, status: 'guest', sourcePath, items: [] };
    if ([403, 404, 410].includes(response.status)) throw new MessageAccessError('消息已不可用或当前账号没有访问权限。');
    if (!response.ok) throw new Error(`消息加载失败（${response.status}），请稍后重试。`);
    if (!response.headers.get('content-type')?.includes('text/html')) throw new Error('消息内容暂未能读取，请刷新重试。');
    const html = await response.text();
    if (html.length > 3_000_000) throw new Error('消息页面内容较多，请在完整消息中心查看。');
    return parseMessageInbox(html, kind, sourcePath);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (controller.signal.aborted) throw new Error('消息连接超时，请检查网络后重试。');
    if (error instanceof TypeError) throw new Error('暂时无法连接社区，请检查网络后重试。');
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}
