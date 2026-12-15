import { FORUM_ORIGIN, forumUrl } from './native';

export type MessageKind = 'notifications' | 'letters' | 'staff';

export interface InboxMessage {
  id: string;
  /** The server's notification ID. Never derive it from a post link or DOM position. */
  messageId?: string;
  caseUpdate?: boolean;
  /** This row has no separate, navigable details. */
  inlineOnly?: boolean;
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
  /** In memory only, scoped to the notice view that supplied it. */
  readToken?: string;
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

function inboxPath(value: string | null | undefined, sourcePath: string, fallback?: string): string | undefined {
  if (!value) return fallback;
  try {
    const url = new URL(forumUrl(new URL(value, new URL(sourcePath, FORUM_ORIGIN)).href));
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

// List filters, pagination, tracking and message-row anchors cannot identify a case.
export function caseDestination(url: URL) {
  if (url.origin !== FORUM_ORIGIN || url.username || url.password) return;
  const view = url.searchParams.get('view');
  const hasId = (...keys: string[]) => keys.some(key => {
    const values = url.searchParams.getAll(key);
    return values.length === 1 && /^[1-9]\d{0,18}$/.test(values[0]);
  });
  if (url.pathname === '/notice') {
    if (view === 'staff' && hasId('id', 'message_id', 'staff_message_id')) return 'detail';
    return;
  }
  if (url.pathname !== '/account' && url.pathname !== '/appeal') return;
  if (url.pathname === '/account' && view && !/^(cases?|appeals?|moderation|sanctions?|penalties)$/.test(view)) return;
  if (hasId('id', 'case', 'case_id', 'appeal', 'appeal_id') || /^#(?:case|appeal)[-_][1-9]\d*$/.test(url.hash)) return 'detail';
  return url.pathname === '/appeal' ? 'appeals' : 'cases';
}

// Share the row's actual destination between the compact inbox and the full notice page.
// A notification ID is a read receipt identifier, not a case or staff-message ID.
export function noticeRowTarget(row: Element, sourcePath: string) {
  const excluded = '.o-message-body,.o-content,blockquote,pre,form,[hidden],[aria-hidden="true"],[aria-disabled="true"],[disabled],.disabled,.is-disabled';
  const own = (element: Element) => !element.closest(excluded) && element.closest('.o-message-item,.o-staff-detail') === row;
  const heading = Array.from(row.querySelectorAll('h2')).find(own);
  const title = text(heading);
  const caseUpdate = /站务案件.*更新/.test(title) || undefined;
  const times = Array.from(row.querySelectorAll('time')).filter(own);
  const stamp = times.find(el => el.closest('header')) || times[0] || (!caseUpdate ? row.querySelector('time') : null);
  const time = text(stamp) || stamp?.getAttribute('datetime')?.trim() || undefined;
  const ignored: Element[] = [];
  const options = Array.from(row.querySelectorAll('a[href]')).flatMap(link => {
    if (!own(link) || link.matches('[download],[data-download-ready],[data-ob-zip-dl]')) return [];
    const value = link.getAttribute('href')?.trim();
    if (!value || value === '#') return [];
    let url: URL;
    try { url = new URL(forumUrl(new URL(value, new URL(sourcePath, FORUM_ORIGIN)).href)); }
    catch { return []; }
    const account = url.pathname === '/account' || url.pathname === '/appeal';
    const notice = url.pathname === '/notice';
    const label = text(link) || link.getAttribute('aria-label') || '';
    const action = (notice && /^查看通知\s*[→›»]?$/.test(label)) ||
      ((notice || account) && /^查看详情\s*[→›»]?$/.test(label)) ||
      (url.pathname === '/msg' && link.closest('.o-message-actions') && /^查看(?:帖子|主题|回复)\s*[→›»]?$/.test(label));
    const header = !!heading?.contains(link);
    if (account && !action && !(caseUpdate && (header || link.closest('.o-message-actions')))) return [];
    if (!account && !notice && !['/', '/msg'].includes(url.pathname)) return [];
    const href = url.pathname + url.search + url.hash;
    // Prefer a concrete detail over the generic case list, even if the list comes first.
    if (caseUpdate) {
      if ((!account && !notice) || (!action && !header && !link.closest('.o-message-actions'))) return [];
      if (notice && url.searchParams.get('view') === 'letters') return [];
      if (!action && !header && /通知偏好|账号设置|个人中心/.test(label)) return [];
      const kind = caseDestination(url);
      // Prefer the actual case/appeal over a secondary announcement. A generic
      // account link may remain as a labelled list, never a per-notice target.
      if (!kind) {
        // Suppress only misleading generic actions, not independent menu links.
        if (header || action) ignored.push(link);
        return [];
      }
      const priority = kind === 'detail' ? (account ? 20 : 10) : 0;
      return [{ link, href, priority: priority + (action ? 3 : header ? 2 : 1), action }];
    }
    return [{ link, href, priority: action ? 4 : link.closest('.o-message-actions') ? 3 : header ? 2 : 1, action }];
  });
  const selected = options.sort((a, b) => b.priority - a.priority)[0];
  return { title, time, caseUpdate, ignored, href: selected?.href, action: selected?.action ? selected.link : undefined };
}

const validId = (id: string) => /^[1-9]\d{0,18}$/.test(id);
const validToken = (value?: string): value is string =>
  Boolean(value && value.length >= 8 && value.length <= 4096 && !/[\s\0]/.test(value) && !value.includes('[REDACTED]'));

export function inboxReadToken(doc: Document, kind: MessageKind): string | undefined {
  const view = doc.querySelector('[data-notice-view]')?.getAttribute('data-notice-view');
  const staffForm = doc.querySelector<HTMLInputElement>('.o-staff-detail input[name="action"][value="staff_message_read"]')?.form;
  if (kind === 'letters' || (view !== kind && !(kind === 'staff' && !view && staffForm))) return;
  const token = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content;
  return validToken(token) ? token : undefined;
}

export function parseInboxRowState(row: Element) {
  if (row.matches('.o-staff-detail')) {
    const id = row.getAttribute('data-staff-message') || '';
    const unread = row.getAttribute('data-staff-unread') === '1';
    return { messageId: validId(id) ? id : undefined, unread, unreadLabel: unread ? '未读' : undefined };
  }
  const id = row.getAttribute('data-message-id') || '';
  const label = text(row.querySelector('.o-message-unread'));
  // community.js reuses the unread badge for “已看” after acknowledgement.
  const read = row.matches('.is-just-read, .is-read') || /^(已看|已读|已讀|已查看|read)$/i.test(label);
  const unread = !read && (row.classList.contains('is-unread') || /^(未读|未讀|未看|unread)$/i.test(label));
  return { messageId: validId(id) ? id : undefined, unread, unreadLabel: (unread && label) || undefined };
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
      const href = inboxPath(row.getAttribute('href'), sourcePath);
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
    const rows = Array.from(doc.querySelectorAll('.o-message-item')).filter(row =>
      !row.parentElement?.closest('.o-message-item, .o-message-body, .o-content, blockquote, form'));
    base.items = rows.flatMap((row, index) => {
      const { title, time, caseUpdate, href: destination } = noticeRowTarget(row, sourcePath);
      if (!title) return [];
      // An index-based fallback is only unique within one response, not across refreshes.
      const state = parseInboxRowState(row);
      if (!row.id && !state.messageId) base.hasPositionalIds = true;
      const href = destination || (caseUpdate ? '' : row.id ? sourcePath.split('#')[0] + '#' + encodeURIComponent(row.id) : sourcePath);
      const author = text(row.querySelector('header a[href^="/user"]'));
      return [{
        id: state.messageId ? `${kind}:${state.messageId}` : row.id || `${kind}:${sourcePath}:${index}:${href}`,
        title, caseUpdate,
        inlineOnly: (!destination || destination === sourcePath) || undefined,
        body: text(row.querySelector('.o-message-body')),
        href,
        author: author || undefined,
        time,
        avatar: imageUrl(row.querySelector('.o-avatar img')?.getAttribute('src') || null),
        ...state,
      }];
    });
    const empty = doc.querySelector('.o-message-empty');
    if (base.items.length || empty) {
      base.status = 'ready';
      base.readToken = inboxReadToken(doc, kind);
      base.emptyTitle = text(empty?.querySelector('h2')) || undefined;
      base.emptyDetail = text(empty?.querySelector('p')) || undefined;
    }
  }

  const paging = kind === 'letters' ? doc.querySelector('.o-dm-contacts .o-pagination') : doc.querySelector('.o-message-panel .o-pagination, .o-ui-inbox-main .o-pagination');
  const next = Array.from(paging?.querySelectorAll('a[href]') || []).find((link) => !link.closest('.disabled, [aria-disabled="true"]') && (link.getAttribute('rel') === 'next' || /下一页|下页|^next$|^[›»→]$/i.test(text(link) || link.getAttribute('aria-label') || '')));
  const nextUrl = inboxPath(next?.getAttribute('href'), sourcePath);
  if (nextUrl && new URL(nextUrl, FORUM_ORIGIN).pathname === '/notice') base.nextUrl = nextUrl;
  return base;
}

export async function loadMessageInbox(kind: MessageKind, signal?: AbortSignal, pagePath?: string): Promise<MessageInbox> {
  const sourcePath = inboxPath(pagePath, messageRoutes[kind], messageRoutes[kind])!;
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

export interface InboxReadCounts {
  unread?: number;
  notice_unread?: number;
  staff_unread?: number;
  letter_unread?: number;
  category_unread?: Record<string, number>;
}

function parseReadAck(value: unknown, kind: MessageKind): InboxReadCounts {
  const invalid = new Error('未收到有效的已读确认，请刷新消息核对。');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid;
  const result = value as Record<string, unknown>;
  if (result.error || result.ok === false || result.ok === 0 || result.success === false) throw invalid;
  const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  const counts: InboxReadCounts = {};
  for (const key of ['unread', 'notice_unread', 'staff_unread', 'letter_unread'] as const) {
    const n = result[key];
    if (n === undefined) continue;
    if (!count(n)) throw invalid;
    counts[key] = n;
  }
  const affected = kind === 'notifications' ? counts.notice_unread : counts.staff_unread;
  if (counts.unread === undefined && affected === undefined && result.ok !== true && result.success !== true) throw invalid;
  const categories = result.category_unread;
  if (categories && typeof categories === 'object' && !Array.isArray(categories)) {
    counts.category_unread = Object.fromEntries(Object.entries(categories)
      .filter((entry): entry is [string, number] => /^[a-z0-9][\w-]{0,63}$/i.test(entry[0]) && count(entry[1])));
  }
  return counts;
}

/** Only requested unread IDs from this inbox. Never use the “read all” or private message actions. */
export async function markInboxRead(inbox: MessageInbox, ids: string[], signal?: AbortSignal): Promise<InboxReadCounts> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const { kind, readToken } = inbox;
  if (inbox.status !== 'ready' || (kind !== 'notifications' && kind !== 'staff') || !validToken(readToken)) {
    throw new MessageAccessError('当前消息页无法同步已读，请刷新后重试。');
  }
  const url = new URL(forumUrl(inbox.sourcePath));
  const view = url.searchParams.get('view');
  const visible = [...new Set(ids)];
  const unread = new Set(inbox.items.filter(item => item.unread).map(item => item.messageId));
  if (url.pathname !== '/notice' || (view && view !== kind) || !visible.length || visible.length > 20 ||
      visible.some(id => !validId(id) || !unread.has(id))) {
    throw new Error('只能标记当前消息列表中的未读通知。');
  }
  const body = new FormData();
  body.set('_csrf', readToken);
  body.set('action', kind === 'staff' ? 'staff_read_visible' : 'notice_read_visible');
  for (const id of visible) body.append('visible_ids[]', id);

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(abort, 15000);
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + '/actions/community', {
      method: 'POST', body, credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error',
      keepalive: true, signal: controller.signal, headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (response.redirected || [401, 403, 419].includes(response.status)) {
      throw new MessageAccessError('登录状态已变化，请刷新消息后重试。');
    }
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) {
      throw new Error('已读状态尚未确认，请刷新消息核对。');
    }
    const raw = await response.text();
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return parseReadAck(raw.length <= 1_000_000 ? JSON.parse(raw) : null, kind);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (controller.signal.aborted) throw new Error('同步已读超时，请刷新消息核对。');
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('未能确认已读状态，请刷新消息核对。');
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
