import { FORUM_ORIGIN, forumUrl } from './native';
import { sanitizePostHtml } from './post';

export class AiNewsError extends Error {
  readonly code: 'network' | 'unsupported' | 'login_required' | 'permission_denied' | 'not_found' | 'invalid_input';
  constructor(message: string, code: AiNewsError['code'] = 'unsupported') { super(message); this.name = 'AiNewsError'; this.code = code; }
}
export interface AiNewsLink { label: string; href?: string; count?: string; current?: boolean; disabled?: boolean; direction?: 'previous' | 'next' }
export interface AiNewsItem {
  id: string; href: string; title: string; summary: string; category: string; published: string; datetime?: string;
  origin: string; tags: string[]; views?: string; comments?: string; cover?: string;
}
export interface AiNewsArchive {
  kind: 'archive'; sourcePath: string; title: string; description: string; summary: string;
  categories: AiNewsLink[]; items: AiNewsItem[]; pagination: AiNewsLink[]; paginationSummary: string;
  search: { action: string; field: string; query: string; maxLength: number; hidden: Array<[string, string]> };
  jump?: { action: string; field: string; min?: string; max?: string; value: string; hidden: Array<[string, string]>; label: string };
}
export interface AiNewsArticle {
  kind: 'article'; sourcePath: string; id: string; title: string; summary: string; html: string; metadata: string;
  category: string; datetime?: string; tags: AiNewsLink[]; translationNotice: string; original?: { title: string; summary: string; html: string };
  discussionPath?: string; commentsNotice: string;
}
export type AiNewsData = AiNewsArchive | AiNewsArticle;
const text = (node: Node | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const invalid = () => new AiNewsError('新闻页面结构已变化，请刷新后重试。');

export function aiNewsPath(value: string): string {
  let url: URL;
  try { url = new URL(forumUrl(value)); } catch { throw new AiNewsError('新闻链接无效。', 'invalid_input'); }
  if (url.pathname !== '/ai-news' || url.searchParams.getAll('id').length > 1 || url.searchParams.has('id') && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(url.searchParams.get('id') || '')) throw new AiNewsError('新闻链接无效。', 'invalid_input');
  return url.pathname + url.search + url.hash;
}
export function isAiNewsPath(value: string): boolean { try { aiNewsPath(value); return true; } catch { return false; } }
function newsTarget(value: string | null | undefined, sourcePath: string): string | undefined {
  if (!value) return;
  try { return aiNewsPath(new URL(value, new URL(sourcePath, FORUM_ORIGIN)).href); } catch { return; }
}
function image(value: string | null | undefined, sourcePath: string): string | undefined {
  if (!value) return;
  try { const url = new URL(value, new URL(sourcePath, FORUM_ORIGIN)); return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined; } catch { return; }
}
function navigation(element: Element, sourcePath: string): AiNewsLink {
  const anchor = element.matches('a[href]') ? element : element.querySelector('a[href]');
  const raw = element.getAttribute('aria-label') || text(element);
  const direction = anchor?.getAttribute('rel')?.split(/\s+/).includes('prev') || /上一页/.test(raw) ? 'previous' : anchor?.getAttribute('rel')?.split(/\s+/).includes('next') || /下一页/.test(raw) ? 'next' : undefined;
  const label = direction === 'previous' ? '上一页' : direction === 'next' ? '下一页' : raw;
  return { label, href: newsTarget(anchor?.getAttribute('href'), sourcePath), current: element.getAttribute('aria-current') === 'page' || element.classList.contains('is-current'), disabled: element.getAttribute('aria-disabled') === 'true' || element.classList.contains('is-disabled'), direction };
}
export function aiNewsTargetKey(path: string): string {
  const url = new URL(path, FORUM_ORIGIN);
  url.searchParams.sort();
  return url.href;
}

function paginationLinks(pager: Element | null, sourcePath: string): AiNewsLink[] {
  const links = Array.from(pager?.querySelectorAll('.o-pager-m-btn,.o-pager-m-num') || [], element => navigation(element, sourcePath));
  // Keep the direction control in its original position, even when the
  // equivalent numbered link appears first. Status labels are not actions.
  const actions = new Map<string, AiNewsLink>();
  for (const link of links) {
    if (!link.href || link.current || link.disabled) continue;
    const key = aiNewsTargetKey(link.href);
    const previous = actions.get(key);
    if (!previous || (link.direction && !previous.direction)) actions.set(key, link);
  }
  const kept = new Set(actions.values());
  return links.filter(link => !link.href || link.current || link.disabled || kept.has(link));
}

export function parseAiNews(html: string, path: string): AiNewsData {
  const sourcePath = aiNewsPath(path);
  if (html.length > 3_000_000) throw new AiNewsError('新闻内容过大，请稍后重试。');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.body.dataset.page === 'login' || doc.querySelector('form[action="/actions/login"]')) throw new AiNewsError('登录状态已变化，请重新登录。', 'login_required');
  const article = doc.querySelector<HTMLElement>('main.o-ainews-detail-page [data-ainews-article]');
  if (article) {
    const requestedId = new URL(sourcePath, FORUM_ORIGIN).searchParams.get('id'), id = article.dataset.ainewsSlug;
    const title = text(article.querySelector('.o-post-header h1')), body = article.querySelector('[data-ainews-part="body"]');
    if (!id || id !== requestedId || !title || !body) throw invalid();
    const original = article.querySelector<HTMLTemplateElement>('template[data-ainews-original]')?.content;
    const originalTitle = text(original?.querySelector('[data-part="title"]')), originalBody = original?.querySelector('[data-part="body"]');
    const coin = article.querySelector<HTMLElement>('[data-topic-coin]'), topic = coin?.dataset.topic;
    const prefix = `news-${id}`;
    return { kind: 'article', sourcePath, id, title, summary: text(article.querySelector('[data-ainews-part="summary"]')), html: sanitizePostHtml(body.innerHTML, sourcePath, prefix),
      metadata: text(article.querySelector('.o-op-byline-meta')), category: text(article.querySelector('.o-ainews-cat-badge')), datetime: article.querySelector('time')?.getAttribute('datetime') || undefined,
      tags: Array.from(article.querySelectorAll('.o-ainews-tag-chip[href]')).flatMap(link => { const href = newsTarget(link.getAttribute('href'), sourcePath); return href && text(link) ? [{ label: text(link), href }] : []; }),
      translationNotice: text(article.querySelector('[data-ainews-i18n-label]')),
      ...(originalTitle && originalBody && article.dataset.ainewsShown !== article.dataset.ainewsSrcLang ? { original: { title: originalTitle, summary: text(original?.querySelector('[data-part="summary"]')), html: sanitizePostHtml(originalBody.innerHTML, sourcePath, prefix + '-original') } } : {}),
      ...(topic && /^[1-9]\d*$/.test(topic) ? { discussionPath: `/msg?id=${topic}` } : {}), commentsNotice: text(doc.querySelector('[data-guest-comments-gate]')) };
  }
  if (new URL(sourcePath, FORUM_ORIGIN).searchParams.has('id')) throw new AiNewsError('这篇新闻暂时找不到了。', 'not_found');
  const main = doc.querySelector('main.o-ainews-page'), search = main?.querySelector<HTMLFormElement>('form.o-ainews-search'), input = search?.querySelector<HTMLInputElement>('input[type="search"][name]');
  if (!main?.querySelector('.o-ainews-list') || !search || !input || search.method.toLowerCase() !== 'get') throw invalid();
  const action = newsTarget(search.getAttribute('action') || sourcePath, sourcePath);
  if (!action) throw invalid();
  const categories = Array.from(main.querySelectorAll('.o-ainews-tab[href]')).flatMap(link => {
    const href = newsTarget(link.getAttribute('href'), sourcePath), clone = link.cloneNode(true) as Element, count = text(clone.querySelector('span'));
    clone.querySelectorAll('span').forEach(node => node.remove());
    return href && text(clone) ? [{ label: text(clone), href, count: count || undefined, current: link.getAttribute('aria-current') === 'page' || link.classList.contains('is-active') }] : [];
  });
  if (!categories.length) throw invalid();
  const items: AiNewsItem[] = [], seen = new Set<string>();
  for (const card of main.querySelectorAll('.o-ainews-card')) {
    const link = card.querySelector('.o-ainews-card-title a[href]'), href = newsTarget(link?.getAttribute('href'), sourcePath), id = href && new URL(href, FORUM_ORIGIN).searchParams.get('id');
    if (!id || !href || !text(link)) throw invalid();
    if (seen.has(id)) continue;
    seen.add(id);
    const date = card.querySelector('time'), metrics = new Map(Array.from(card.querySelectorAll('.o-ainews-card-metrics > span[title]'), metric => [metric.getAttribute('title'), text(metric)]));
    items.push({ id, href, title: text(link), summary: text(card.querySelector('.o-ainews-excerpt')), category: text(card.querySelector('.o-ainews-cat-badge')), published: text(date), datetime: date?.getAttribute('datetime') || undefined, origin: text(card.querySelector('.o-ainews-origin')), tags: Array.from(card.querySelectorAll('.o-ainews-mini-tag'), tag => text(tag).replace(/^#\s*/, '')).filter(Boolean), views: metrics.get('浏览'), comments: metrics.get('评论'), cover: image(card.querySelector('.o-ainews-cover img')?.getAttribute('src'), sourcePath) });
  }
  const pager = main.querySelector('.o-pagination');
  const pagination = paginationLinks(pager, sourcePath);
  const summary = text(pager?.querySelector('.o-pager-m-meta,.o-pagination-info,.o-pager-summary'));
  const jumpInput = pager?.querySelector<HTMLInputElement>('form input[type="number"][name]'), jumpForm = jumpInput?.closest('form');
  const jumpAction = jumpForm?.method.toLowerCase() === 'get' ? newsTarget(jumpForm.getAttribute('action') || sourcePath, sourcePath) : undefined;
  const jump = jumpInput && jumpForm && jumpAction ? { action: jumpAction, field: jumpInput.name, min: jumpInput.getAttribute('min') || undefined, max: jumpInput.getAttribute('max') || undefined, value: jumpInput.value, hidden: Array.from(jumpForm.querySelectorAll<HTMLInputElement>('input[type="hidden"][name]'), field => [field.name, field.value] as [string, string]), label: text(jumpForm.querySelector('button[type="submit"],button:not([type])')) || '前往' } : undefined;
  return { kind: 'archive', sourcePath, title: text(main.querySelector('h1')) || 'AI 新闻', description: text(main.querySelector('.o-ainews-hero-main p')), summary: text(main.querySelector('.o-ainews-hero-stats')), categories, items, pagination, paginationSummary: summary,
    search: { action, field: input.name, query: input.value, maxLength: input.maxLength > 0 ? Math.min(input.maxLength, 1000) : 80, hidden: Array.from(search.querySelectorAll<HTMLInputElement>('input[type="hidden"][name]'), field => [field.name, field.value]) }, ...(jump ? { jump } : {}) };
}
export function aiNewsSearchPath(page: AiNewsArchive, query: string): string {
  if (query.length > page.search.maxLength) throw new AiNewsError(`搜索词最多 ${page.search.maxLength} 个字符。`, 'invalid_input');
  const url = new URL(page.search.action, FORUM_ORIGIN);
  url.search = '';
  for (const [name, value] of page.search.hidden) url.searchParams.append(name, value);
  if (query.trim()) url.searchParams.set(page.search.field, query.trim());
  return aiNewsPath(url.href);
}
export function aiNewsJumpPath(page: AiNewsArchive, value: string): string {
  if (!page.jump) throw new AiNewsError('当前页面没有提供跳页表单。', 'invalid_input');
  const raw = value.trim(), number = Number(raw), minimum = page.jump.min === undefined ? undefined : Number(page.jump.min), maximum = page.jump.max === undefined ? undefined : Number(page.jump.max);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number < 1 || minimum !== undefined && (!Number.isFinite(minimum) || number < minimum) || maximum !== undefined && (!Number.isFinite(maximum) || number > maximum)) throw new AiNewsError('请输入原页面允许范围内的整数页码。', 'invalid_input');
  const url = new URL(page.jump.action, FORUM_ORIGIN), current = new URL(page.sourcePath, FORUM_ORIGIN);
  url.search = '';
  for (const [name, field] of page.jump.hidden) url.searchParams.append(name, field);
  for (const filter of ['q', 'cat']) if (!url.searchParams.has(filter) && current.searchParams.has(filter)) url.searchParams.set(filter, current.searchParams.get(filter)!);
  url.searchParams.set(page.jump.field, String(number));
  return aiNewsPath(url.href);
}
export async function loadAiNews(path: string, signal?: AbortSignal): Promise<AiNewsData> {
  const sourcePath = aiNewsPath(path);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const controller = new AbortController(), abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  let timeout = false;
  const timer = window.setTimeout(() => { timeout = true; controller.abort(); }, 20000);
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + sourcePath.split('#')[0], { method: 'GET', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', signal: controller.signal, headers: { Accept: 'text/html' } });
    if (response.status === 401) throw new AiNewsError('请重新登录后读取新闻。', 'login_required');
    if (response.status === 403) throw new AiNewsError('当前账号或网络暂不能访问此页，请稍后重试。', 'permission_denied');
    if (!response.ok) throw new AiNewsError(response.status === 404 ? '这篇新闻暂时找不到了。' : `新闻读取失败（${response.status}），请稍后重试。`, response.status === 404 ? 'not_found' : 'network');
    if (!response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw invalid();
    const html = await response.text();
    if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return parseAiNews(html, sourcePath);
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (timeout) throw new AiNewsError('新闻读取超时，请检查网络后重试。', 'network');
    if (error instanceof AiNewsError) throw error;
    throw new AiNewsError('暂时无法连接新闻，请检查网络后重试。', 'network');
  } finally { window.clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
