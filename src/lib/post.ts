import DOMPurify from 'dompurify';
import { parseReplyReaction, type ReplyReaction } from './reply-reaction';
import { replyControls, type AppPageData } from './app-page';
import { FORUM_ORIGIN, forumUrl } from './native';
import { parseTopicActionContext, type TopicActionContext } from './community-actions';
import { parseCoinContext, parseZipUnlockContexts, type CoinContext, type ZipUnlockContext } from './coins';

export interface ReaderTag { name: string; href: string }
export interface ReaderAttachment { id: string; name: string; href: string; detail?: string; requiredLevel?: string }
export interface ReaderReply {
  id: string; author: string; authorUrl?: string; avatar?: string; time?: string; floor?: string;
  html: string; notice?: string; nested: boolean; href: string; likes?: string;
  isAuthor?: boolean; pinned?: boolean;
  parentId?: string; level?: string; reaction?: ReplyReaction;
  report?: AppPageData; manage?: boolean; excerpt?: string;
  share?: { path: string; excerpt?: string; level?: number };
}
export interface ReaderPost {
  status: 'ready' | 'guest' | 'unsupported'; sourcePath: string; id: string; title: string;
  author?: string; authorUrl?: string; avatar?: string; authorLevel?: string;
  published?: string; views?: string; category?: string; categoryUrl?: string;
  followers?: ReaderTag;
  tags: ReaderTag[]; summary?: string; html: string;
  bodyOmitted?: { notice: string; href: string };
  gate?: { title: string; detail: string; loginRequired: boolean };
  replies: ReaderReply[]; repliesKnown: boolean; repliesNotice?: string; commentsNeedLogin: boolean;
  nextRepliesUrl?: string; attachments: ReaderAttachment[]; likes?: string;
  actionContext?: TopicActionContext; coinContext?: CoinContext; zipUnlocks?: ZipUnlockContext[]; readingTopicId?: string;
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';

function localPath(value: string | null | undefined, basePath = '/'): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, new URL(basePath, FORUM_ORIGIN));
    forumUrl(url.href);
    if (url.pathname.startsWith('/actions/')) return undefined;
    return url.pathname + url.search + url.hash;
  } catch { return undefined; }
}

function httpsUrl(value: string | null, basePath: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, new URL(basePath, FORUM_ORIGIN));
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    if (url.origin === FORUM_ORIGIN && url.pathname.startsWith('/actions/')) return undefined;
    return url.href;
  } catch { return undefined; }
}

function avatarUrl(value: string | null, basePath: string): string | undefined {
  const result = httpsUrl(value, basePath);
  return result && ['openorigin.link', 'media.openorigin.link'].includes(new URL(result).hostname) ? result : undefined;
}

export function readerPath(path: string): string {
  const url = new URL(forumUrl(path));
  if (url.pathname !== '/msg' || !/^\d+$/.test(url.searchParams.get('id') || '')) throw new Error('帖子链接无效。');
  return url.pathname + url.search + url.hash;
}

export function sanitizePostHtml(html: string, sourcePath: string, prefix = 'post-body'): string {
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'blockquote', 'pre', 'code', 'span', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ol', 'ul', 'li', 'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'hr', 'details', 'summary', 'figure', 'figcaption', 'sup', 'sub', 'mark', 'video', 'audio', 'source'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'start', 'reversed', 'open', 'controls', 'preload', 'type', 'width', 'height', 'class', 'id'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, FORBID_ATTR: ['style', 'srcset', 'srcdoc'],
  });
  const template = document.createElement('template');
  template.innerHTML = clean;
  const fragment = template.content;
  fragment.querySelectorAll('.o-code-bar').forEach((node) => node.remove());

  const idMap = new Map<string, string>();
  fragment.querySelectorAll('[id]').forEach((node, index) => {
    const original = node.id;
    const id = `${prefix}-${index}`;
    idMap.set(original, id);
    node.id = id;
    node.setAttribute('data-reader-anchor', original);
  });
  fragment.querySelectorAll('[class]').forEach((node) => {
    const allowed = Array.from(node.classList).filter((name) => /^(o-table-wrap|o-md-table|o-code-block|o-inline-image|o-sticker|o-quote|o-reply-images|language-[a-z0-9_-]+)$/.test(name));
    if (allowed.length) node.className = allowed.join(' ');
    else node.removeAttribute('class');
  });

  fragment.querySelectorAll('a').forEach((anchor) => {
    const raw = anchor.getAttribute('href');
    if (raw?.startsWith('#') && idMap.has(raw.slice(1))) {
      anchor.setAttribute('href', '#' + idMap.get(raw.slice(1))!);
      return;
    }
    const href = httpsUrl(raw, sourcePath);
    if (!href) { anchor.removeAttribute('href'); return; }
    const url = new URL(href);
    if (url.origin === FORUM_ORIGIN && url.pathname.startsWith('/actions/')) {
      anchor.removeAttribute('href');
    } else if (url.origin === FORUM_ORIGIN) {
      anchor.setAttribute('href', url.pathname + url.search + url.hash);
    } else {
      anchor.setAttribute('href', href);
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  });
  fragment.querySelectorAll('img, source').forEach((element) => {
    const src = httpsUrl(element.getAttribute('src'), sourcePath);
    if (!src) { element.remove(); return; }
    element.setAttribute('src', src);
    if (element.tagName === 'IMG') {
      element.setAttribute('loading', 'lazy');
      element.setAttribute('decoding', 'async');
      element.setAttribute('referrerpolicy', 'no-referrer');
    }
  });
  fragment.querySelectorAll('video, audio').forEach((element) => {
    const raw = element.getAttribute('src');
    if (raw) {
      const src = httpsUrl(raw, sourcePath);
      if (!src) { element.remove(); return; }
      element.setAttribute('src', src);
    } else if (!element.querySelector('source[src]')) { element.remove(); return; }
    element.setAttribute('controls', '');
    element.setAttribute('preload', 'metadata');
  });
  fragment.querySelectorAll('table').forEach((table) => {
    if (table.parentElement?.classList.contains('o-table-wrap')) return;
    const wrapper = document.createElement('div');
    wrapper.className = 'o-table-wrap';
    table.before(wrapper);
    wrapper.append(table);
  });
  fragment.querySelectorAll('pre').forEach((pre) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'oo-reader-code';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '复制';
    button.setAttribute('data-reader-copy', '');
    button.setAttribute('aria-label', '复制代码');
    pre.before(wrapper);
    wrapper.append(button, pre);
  });
  return template.innerHTML;
}

function parseAttachments(doc: Document, sourcePath: string): ReaderAttachment[] {
  const cards = Array.from(doc.querySelectorAll('.o-attachment-list .o-attach-card'));
  if (cards.length) return cards.flatMap((card, index) => {
    const name = text(card.querySelector('.o-attach-name'));
    const href = localPath(card.querySelector('a.o-attach-dl-btn, a[href*="/attachment"], a[href^="/login"]')?.getAttribute('href'), sourcePath);
    if (!name) return [];
    const detail = text(card.querySelector('.o-attach-sub'));
    return [{ id: card.id || `attachment-${index}`, name, href: href || sourcePath, detail: detail || undefined, requiredLevel: detail.match(/Lv\s*\d+(?:\s*\+)?(?:\s*及以上)?/i)?.[0] }];
  });
  return Array.from(doc.querySelectorAll('.o-attachment-list a[href]')).flatMap((anchor, index) => {
    const href = localPath(anchor.getAttribute('href'), sourcePath);
    const name = text(anchor);
    if (!href || !name || new URL(href, FORUM_ORIGIN).pathname !== '/attachment') return [];
    return [{ id: `attachment-${index}`, name, href }];
  });
}

// Only a real floor control can authorize a permalink: reply_page and the
// reader's synthetic fallback IDs are not stable links to an individual reply.
function replyShare(header: Element | null | undefined, topicId: string, rowId: string): ReaderReply['share'] {
  const button = header?.querySelector('button[data-share-reply]');
  const path = button?.getAttribute('data-share-reply') || '';
  const match = /^\/msg\?id=([1-9]\d*)&reply_focus=([1-9]\d*)(?:&nested_for=[1-9]\d*&nested_page=[1-9]\d*)?#((reply|hui)-([1-9]\d*))$/.exec(path);
  if (!button || !match || match[1] !== topicId || match[3] !== rowId || (match[4] === 'reply' && match[2] !== match[5])) return;
  const level = button.getAttribute('data-share-level') || '';
  return {
    path, level: /^\d+$/.test(level) ? Number(level) : undefined,
    excerpt: level === '0' ? button.getAttribute('data-share-excerpt')?.trim().slice(0, 280) || undefined : undefined,
  };
}

export function parsePost(html: string, path: string): ReaderPost {
  const sourcePath = readerPath(path);
  const id = new URL(sourcePath, FORUM_ORIGIN).searchParams.get('id')!;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const result: ReaderPost = { status: 'unsupported', sourcePath, id, title: '', html: '', tags: [], replies: [], repliesKnown: false, commentsNeedLogin: false, attachments: [] };
  if (doc.body.dataset.page === 'login' || doc.querySelector('form[action="/actions/login"]')) return { ...result, status: 'guest' };
  const card = doc.querySelector('.o-op-card, .o-ui-post-card');
  const title = text(card?.querySelector('.o-post-header h1'));
  if (!card || !title) return result;
  result.title = title;
  const readingId = doc.querySelector('[data-xp-reading]')?.getAttribute('data-xp-reading');
  if (readingId === id) result.readingTopicId = id;

  const byline = card.querySelector('.o-op-byline-name a[href], .o-op-author-bar .o-topic-meta > a[href]');
  result.author = text(byline) || undefined;
  result.authorUrl = localPath(byline?.getAttribute('href'), sourcePath);
  result.avatar = avatarUrl(card.querySelector('.o-op-byline-avatar img, .o-op-author-bar .o-topic-meta img.o-avatar-image')?.getAttribute('src') || null, sourcePath);
  const followers = card.querySelector('.o-op-follower-pill');
  const followerPath = localPath(followers?.getAttribute('href'), sourcePath);
  if (followerPath && result.authorUrl && text(followers)) {
    const url = new URL(followerPath, FORUM_ORIGIN);
    const authorId = new URL(result.authorUrl, FORUM_ORIGIN).searchParams.get('identity');
    if (authorId && url.pathname === '/user' && url.searchParams.get('identity') === authorId && url.searchParams.get('view') === 'followers') {
      result.followers = { name: text(followers), href: followerPath };
    }
  }
  result.authorLevel = text(card.querySelector('.o-op-byline-name .o-level, .o-op-author-bar .o-level')) || undefined;
  result.published = text(card.querySelector('.o-op-byline-meta time')) || undefined;
  const meta = text(card.querySelector('.o-op-byline-meta, .o-post-submeta'));
  result.views = meta.match(/[\d,]+\s*浏览/)?.[0];
  if (!result.published) result.published = meta.match(/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/)?.[0];

  const board = Array.from(doc.querySelectorAll('.o-breadcrumb a[href]')).find((anchor) => new URL(anchor.getAttribute('href')!, FORUM_ORIGIN).searchParams.has('section'));
  result.category = text(board) || undefined;
  result.categoryUrl = localPath(board?.getAttribute('href'), sourcePath);
  result.tags = Array.from(card.querySelectorAll('.o-post-header .o-post-tags a[href]')).flatMap((anchor) => {
    const href = localPath(anchor.getAttribute('href'), sourcePath);
    const name = text(anchor);
    return href && name ? [{ name, href }] : [];
  });
  result.summary = text(card.querySelector('.o-post-summary')) || undefined;
  const gate = card.querySelector('.o-locked-content, .o-guest-gate');
  if (gate) result.gate = {
    title: text(gate.querySelector('h2')) || '此内容暂不可查看',
    detail: Array.from(gate.querySelectorAll('p')).map(text).join('\n'),
    loginRequired: Boolean(gate.querySelector('a[href^="/login"]')),
  };
  const body = card.querySelector('.o-op-body > .o-content, .o-op-body .o-content, .o-guest-preview .o-content');
  if (body) result.html = sanitizePostHtml(body.innerHTML, sourcePath, `post-${id}`);
  const discussion = doc.querySelector('#post-comments, .o-discussion');
  if (!body && !gate) {
    const params = new URL(sourcePath, FORUM_ORIGIN).searchParams;
    const replyPage = params.get('reply_page') || '';
    const replyFocus = params.get('reply_focus') || '';
    const paged = (/^[1-9]\d*$/.test(replyPage) && Number(replyPage) > 1) || /^[1-9]\d*$/.test(replyFocus);
    const banner = card.querySelector('.o-op-page-banner');
    const firstPage = Array.from(banner?.querySelectorAll('a[href]') || []).find(anchor => {
      const href = localPath(anchor.getAttribute('href'), sourcePath);
      if (!href) return false;
      const url = new URL(href, FORUM_ORIGIN);
      return url.pathname === '/msg' && url.searchParams.get('id') === id && !url.searchParams.has('reply_focus') && (!url.searchParams.has('reply_page') || url.searchParams.get('reply_page') === '1');
    });
    if (!paged || !discussion || !banner || !firstPage) return result;
    result.bodyOmitted = { notice: text(banner).replace(text(firstPage), '').trim() || '当前页仅展示讨论。', href: localPath(firstPage.getAttribute('href'), sourcePath)! };
  }
  result.status = 'ready';
  result.attachments = parseAttachments(doc, sourcePath);
  const likeCount = card.querySelector('[data-like-total]')?.getAttribute('data-like-total') || text(card.querySelector('.o-like-count'));
  if (likeCount && /^\d+$/.test(likeCount)) result.likes = likeCount;

  const replies = Array.from(discussion?.querySelectorAll('.o-reply, .o-reply-child') || []);
  result.replies = replies.flatMap((row, index) => {
    const bodyColumn = row.querySelector(':scope > .o-reply-body-col');
    const authorRow = bodyColumn?.querySelector(':scope > .o-reply-head') || row.querySelector(':scope > .o-topic-meta');
    const author = authorRow?.querySelector('.o-reply-author-name, a[href^="/user"]');
    const content = bodyColumn?.querySelector(':scope > .o-content') || row.querySelector(':scope > .o-content');
    const notice = bodyColumn?.querySelector(':scope > .o-reply-deleted, :scope > .o-locked-content') || row.querySelector(':scope > .o-reply-deleted');
    if (!content && !notice) return [];
    const parent = row.parentElement?.closest('.o-reply, .o-reply-child');
    const replyId = row.id || `reply-${index}`;
    const images = bodyColumn?.querySelector(':scope > .o-reply-images') || row.querySelector(':scope > .o-reply-images');
    const quote = bodyColumn?.querySelector(':scope > .o-quote');
    const authorUrl = localPath(author?.getAttribute('href'), sourcePath);
    return [{
      id: replyId, author: text(author) || '社区成员', authorUrl,
      isAuthor: row.classList.contains('is-op-reply') || Boolean(authorUrl && authorUrl === result.authorUrl),
      pinned: row.classList.contains('is-pinned'),
      ...(!notice && !gate ? replyControls(row, sourcePath) : {}),
      excerpt: !notice && !gate ? text(content).slice(0, 110) : undefined,
      share: !notice && !gate ? replyShare(authorRow, id, row.id) : undefined,
      avatar: avatarUrl(row.querySelector(':scope > .o-reply-avatar-col img, :scope > .o-topic-meta img')?.getAttribute('src') || null, sourcePath),
      time: text(authorRow?.querySelector('time') || row.querySelector(':scope > .o-topic-meta time')) || undefined,
      floor: text(authorRow?.querySelector('.o-floor')) || undefined,
      html: sanitizePostHtml((quote?.outerHTML || '') + (content?.innerHTML || '') + (images?.outerHTML || ''), sourcePath, `reply-${id}-${index}`),
      notice: text(notice) || undefined,
      nested: Boolean(parent),
      parentId: parent?.id || undefined,
      level: text(authorRow?.querySelector('.o-level')) || undefined,
      reaction: notice || gate ? undefined : parseReplyReaction(row, id),
      href: sourcePath.split('#')[0] + '#' + encodeURIComponent(replyId),
      likes: text(bodyColumn?.querySelector(':scope > .o-reply-footer .o-reply-like-count')) || undefined,
    }];
  });
  const commentsGate = discussion?.querySelector('.o-guest-comments-gate');
  result.commentsNeedLogin = Boolean(commentsGate?.querySelector('a[href^="/login"]'));
  result.repliesNotice = text(commentsGate) || undefined;
  result.repliesKnown = result.replies.length > 0 || Boolean(commentsGate);
  const next = Array.from(discussion?.querySelectorAll('.o-pagination a[href]') || []).find((anchor) => !anchor.closest('.disabled, [aria-disabled="true"]') && (anchor.getAttribute('rel') === 'next' || /下一页|下页|^next$/i.test(text(anchor))));
  const nextPath = localPath(next?.getAttribute('href'), sourcePath);
  if (nextPath) {
    const nextUrl = new URL(nextPath, FORUM_ORIGIN);
    // Follow only forward discussion pages. A hash, a reordered query, or
    // a link back to the main post must never create a prefetch loop.
    const current = Number(new URL(sourcePath, FORUM_ORIGIN).searchParams.get('reply_page') || '1');
    const page = Number(nextUrl.searchParams.get('reply_page'));
    if (nextUrl.pathname === '/msg' && nextUrl.searchParams.get('id') === id &&
        nextUrl.searchParams.getAll('reply_page').length === 1 && Number.isSafeInteger(page) && page > current) {
      result.nextRepliesUrl = nextPath;
    }
  }
  return result;
}

export async function loadPost(path: string, signal?: AbortSignal): Promise<ReaderPost> {
  const sourcePath = readerPath(path);
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + sourcePath.split('#')[0], {
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal, headers: { Accept: 'text/html' },
    });
    if (!response.ok) throw new Error(response.status === 404 ? '这个帖子暂时找不到了。' : `帖子加载失败（${response.status}），请稍后重试。`);
    if (!response.headers.get('content-type')?.includes('text/html')) throw new Error('帖子内容暂未能读取。');
    const html = await response.text();
    if (html.length > 3_000_000) throw new Error('帖子内容较多，可以在应用内完整打开。');
    const post = parsePost(html, sourcePath);
    post.actionContext = parseTopicActionContext(html, sourcePath);
    post.coinContext = parseCoinContext(html, sourcePath);
    post.zipUnlocks = parseZipUnlockContexts(html, sourcePath);
    return post;
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (controller.signal.aborted) throw new Error('帖子连接超时，请检查网络后重试。');
    if (error instanceof TypeError) throw new Error('暂时无法连接社区，请检查网络后重试。');
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}
