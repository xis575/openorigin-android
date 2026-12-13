import { FORUM_ORIGIN, forumUrl } from './native';
import { parseBoardInfo, type BoardInfo } from './extra-page-controls';

export interface Section { id: number; name: string; description: string; postCount?: number; lastUpdated?: string }
export interface Post {
  id: string; title: string; href: string; section?: string; fallbackSectionId?: number; author?: string;
  avatar?: string; time?: string; summary?: string; replies?: string; views?: string;
  locked?: string; likes?: string; receivedCoins?: string; tags: string[];
  authorLevel?: string; cover?: string;
  authorUrl?: string; tagLinks?: Array<{ name: string; href: string }>;
}
export interface TreasureItem {
  rank?: number; name: string; extension?: string; topicTitle?: string; topicPath: string;
  downloads?: number; downloadLabel?: string; accessNotice?: string;
}
export interface TreasureData { title?: string; periodLabel?: string; items: TreasureItem[] }
export interface HomeData {
  sections: Section[]; latest: Post[]; recentReplies?: Post[]; announcements: string[];
  events: Array<{ title: string; href: string }>;
  user: { name: string; avatar?: string; profileUrl: string; level?: string } | null;
  treasure?: TreasureData;
}
export interface FeedControls {
  boardInfo?: BoardInfo;
  jump?: { current: number; max: number; path: string };
  orderLinks?: Array<{ title: string; path: string; active: boolean }>;
}
export interface PostPage extends FeedControls { posts: Post[]; hasNext: boolean; nextUrl?: string }
export interface ForumSearch { author?: string; level?: string; attach?: '1' | '0'; scope?: 'topics' | 'all' }
export type ForumOrder = 'replies' | 'day' | 'hot' | 'heat' | 'featured';

export const forumRoutes = {
  login: '/login', register: '/register', notice: '/notice', create: '/add',
  events: '/events', ranks: '/?view=ranks', about: '/about', footprints: '/account',
  account: '/account', wardrobe: '/wardrobe', appeal: '/appeal',
  invites: '/account?view=invites', letters: '/notice?view=letters', staff: '/notice?view=staff',
  feedback: '/#home-feedback', treasure: '/__openorigin_app__/treasure', fullSite: '/',
};

export const knownSections: Section[] = [
  { id: 1, name: 'Agent', description: '智能体、AI 编程与工具链' },
  { id: 11, name: '本地模型', description: '开源模型、本地推理与微调' },
  { id: 3, name: '开源作品', description: '项目发布、工具与开源共建' },
  { id: 7, name: 'AI写文', description: '写作、提示词与创作工作流' },
  { id: 8, name: 'AI生视频', description: '视频生成、分镜与多模态创作' },
  { id: 10, name: '破限', description: '模型能力与提示词研究' },
  { id: 2, name: '逆向/安全', description: '逆向工程与安全技术交流' },
  { id: 4, name: '服务器', description: '部署、网络与基础设施' },
  { id: 12, name: '求助区', description: '提问与交流，一起解决问题' },
  { id: 13, name: '新手指南', description: '从零开始的教程与入门资料' },
  { id: 5, name: '账号/资源', description: '账号、订阅与资源交流' },
  { id: 6, name: '闲聊区', description: '分享日常与新鲜事' },
  { id: 9, name: '追杀令', description: '黑榜、避坑与失信行为警示' },
];

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const selectText = (node: ParentNode, selector: string) => text(node.querySelector(selector));

function safeImage(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, FORUM_ORIGIN);
    if (url.protocol === 'https:' && ['openorigin.link', 'media.openorigin.link'].includes(url.hostname) && !url.username && !url.password) return url.href;
  } catch { /* A malformed remote image must not break a post list. */ }
  return undefined;
}

function localPath(value: string | null, basePath = '/'): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, new URL(basePath, FORUM_ORIGIN));
    forumUrl(url.href);
    return url.pathname + url.search + url.hash;
  } catch { return undefined; }
}

function parseDocument(html: string): Document {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector('#challenge-running, #challenge-form') || /Just a moment/i.test(doc.title)) {
    throw new Error('网站需要完成访问验证，请从“社区全部功能”打开后重试。');
  }
  return doc;
}

function boardPostCount(card: Element): number | undefined {
  const sources: Array<[string, boolean]> = [
    [selectText(card, '.o-board-count'), true],
    [selectText(card, '.o-board-mid'), false],
    [selectText(card, '.o-board-stats'), false],
    [selectText(card, '.o-board-foot'), false],
  ];
  for (const [source, dedicated] of sources) {
    const match = dedicated ? source.match(/^([\d,，]+)(?:\s*篇(?:帖子)?)?$/) : source.match(/(?:^|[^\d.,，])([\d,，]+)\s*篇(?:帖子)?/);
    if (!match || !/^(?:\d+|\d{1,3}(?:[,，]\d{3})+)$/.test(match[1])) continue;
    const count = Number(match[1].replaceAll(',', '').replaceAll('，', ''));
    if (Number.isSafeInteger(count) && count >= 0) return count;
  }
  return undefined;
}

function parseTreasure(doc: Document): TreasureData | undefined {
  const root = doc.querySelector('[data-treasure]');
  const list = root?.querySelector('.o-treasure-list');
  if (!root || !list) return undefined;
  const rows = Array.from(list.querySelectorAll(':scope > li'));
  const items = rows.flatMap((row): TreasureItem[] => {
    const link = row.querySelector<HTMLAnchorElement>('a.o-treasure-item[href]');
    const topicPath = localPath(link?.getAttribute('href') || null);
    const name = selectText(row, '.o-treasure-name');
    if (!topicPath || !name) return [];
    const url = new URL(topicPath, FORUM_ORIGIN);
    if (url.pathname !== '/msg' || !/^[1-9]\d*$/.test(url.searchParams.get('id') || '')) return [];
    const rankText = selectText(row, '.o-treasure-no');
    const rank = /^\d+$/.test(rankText) ? Number(rankText) : undefined;
    const detail = selectText(row, '.o-treasure-dl');
    const count = detail.match(/^([\d,，]+)\s*次(?=$|\s|[·•|｜])/);
    const downloads = count && /^(?:\d+|\d{1,3}(?:[,，]\d{3})+)$/.test(count[1]) ? Number(count[1].replaceAll(',', '').replaceAll('，', '')) : undefined;
    const hasCount = downloads !== undefined && Number.isSafeInteger(downloads) && downloads >= 0;
    const accessNotice = hasCount ? detail.slice(count![0].length).replace(/^[\s·•|｜]+/, '') : detail;
    return [{
      name, topicPath,
      ...(rank !== undefined && Number.isSafeInteger(rank) && rank > 0 ? { rank } : {}),
      ...(selectText(row, '.o-treasure-ext') ? { extension: selectText(row, '.o-treasure-ext') } : {}),
      ...(selectText(row, '.o-treasure-topic') ? { topicTitle: selectText(row, '.o-treasure-topic') } : {}),
      ...(hasCount ? { downloads, downloadLabel: count![0].trim() } : {}),
      ...(accessNotice ? { accessNotice } : {}),
    }];
  });
  if (rows.length && !items.length) return undefined;
  return {
    ...(selectText(root, '.o-treasure-head strong') ? { title: selectText(root, '.o-treasure-head strong') } : {}),
    ...(selectText(root, '.o-treasure-head span') ? { periodLabel: selectText(root, '.o-treasure-head span') } : {}),
    items,
  };
}

export function parseHome(html: string): HomeData {
  const doc = parseDocument(html);
  const sections = Array.from(doc.querySelectorAll<HTMLAnchorElement>('.o-board-card')).flatMap(el => {
    const href = localPath(el.getAttribute('href'));
    const id = href ? Number(new URL(href, FORUM_ORIGIN).searchParams.get('section')) : 0;
    const name = selectText(el, '.o-board-name');
    if (!id || !name) return [];
    const count = boardPostCount(el);
    const lastUpdated = selectText(el, '.o-board-updated');
    return [{ id, name, description: el.getAttribute('title') || selectText(el, '.o-board-desc'),
      ...(count !== undefined ? { postCount: count } : {}), ...(lastUpdated ? { lastUpdated } : {}) }];
  });
  if (!sections.length) throw new Error('暂时无法识别论坛首页，请重试或打开社区全部功能。');

  const latest = Array.from(doc.querySelectorAll<HTMLAnchorElement>('#home-latest .o-latest-row')).flatMap(el => {
    const href = localPath(el.getAttribute('href'));
    if (!href) return [];
    const titleNode = el.querySelector('.o-latest-title')?.cloneNode(true) as Element | undefined;
    titleNode?.querySelectorAll('.o-event-badge, .o-level').forEach(x => x.remove());
    const title = text(titleNode);
    if (!title) return [];
    const author = selectText(el, '.o-latest-author');
    const meta = selectText(el, '.o-meta-copy');
    return [{ id: new URL(href, FORUM_ORIGIN).searchParams.get('id') || href, href, title,
      author, time: meta.replace(author, '').replace(/^[\s·]+/, ''),
      avatar: safeImage(el.querySelector('img')?.getAttribute('src') || null), tags: [] }];
  });
  const recentReplies = Array.from(doc.querySelectorAll('#home-replies a.o-latest-row[href]')).flatMap(row => {
    const href = localPath(row.getAttribute('href'));
    if (!href) return [];
    const url = new URL(href, FORUM_ORIGIN), id = url.searchParams.get('id') || '';
    const title = selectText(row, '.o-latest-title');
    if (!title || url.pathname !== '/msg' || !/^[1-9]\d*$/.test(id)) return [];
    return [{ id, href, title, tags: [], author: selectText(row, '.o-latest-reply-author').replace(/[：:]$/, ''),
      time: selectText(row, '.o-latest-reply-time'), summary: selectText(row, '.o-latest-reply-text'),
      avatar: safeImage(row.querySelector('img')?.getAttribute('src') || null) }];
  });
  const account = doc.querySelector('details.o-account, .o-account');
  const profile = account?.querySelector<HTMLAnchorElement>('a[href*="/user?identity="]');
  const profileUrl = localPath(profile?.getAttribute('href') || null);
  const name = selectText(account || doc.createElement('div'), '.o-account-name, .o-account-user-name, summary .o-user-name, summary span:last-child') || text(profile);
  const loggedIn = doc.querySelector('[data-feedback-logged-in="1"]') || account;

  return {
    sections: Array.from(new Map(sections.map(x => [x.id, x])).values()), latest, recentReplies,
    announcements: Array.from(doc.querySelectorAll('.o-home-notice-text')).map(text).filter(Boolean),
    events: Array.from(doc.querySelectorAll<HTMLAnchorElement>('.o-home-event-banner')).flatMap(el => {
      const href = localPath(el.getAttribute('href'));
      const title = selectText(el, '.o-home-event-title') || text(el);
      return href && title ? [{ title, href }] : [];
    }),
    user: loggedIn && profileUrl && name ? { name, profileUrl, avatar: safeImage(account?.querySelector('img')?.getAttribute('src') || null), level: selectText(account!, '.o-level, .o-account-level') || undefined } : null,
    treasure: parseTreasure(doc),
  };
}

export function feedSummary(raw: string | null, title: string): string | undefined {
  if (!raw?.trim()) return undefined;
  // Only the list tooltip is an excerpt. Leave code examples and ordinary Markdown alone.
  const preview = raw.trim();
  if (preview.replace(/\s+/g, ' ') === title) return undefined;
  if (/`|^\s*~~~|\\!?\[/m.test(preview)) return preview;

  const alignmentOnly = /^(?:\{(?:left|center|right)\} *)+$/;
  const lines = preview
    // Published keys may include extensions. Keep file labels but not the internal key.
    .replace(/(!?)\[([^\]\r\n]{0,180})\]\(oo-(image|file):([\w.-]{1,160})\)(\{(?:left|center|right)\})?/g,
      (token, bang, label, kind, key, alignment) => {
        if (Boolean(bang) !== (kind === 'image') || !/^[\w-]+(?:\.[\w-]+)*$/.test(key)) return token;
        return kind === 'image' ? ' ' : label + (alignment || '');
      })
    .replace(/!\[[^\]\r\n]{0,180}\]\(oo-(?:im|ima|imag|image|image:[\w.-]{0,160})(?:…|\.{3})?$/, '')
    .replace(/\[([^\]\r\n]{1,180})\]\(oo-(?:fi|fil|file|file:[\w.-]{0,160})(?:…|\.{3})?$/, '$1')
    .split(/\r?\n/)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line && !alignmentOnly.test(line));
  const first = lines[0];
  if (first === title || (first?.startsWith(title + ' ') && alignmentOnly.test(first.slice(title.length + 1)))) {
    lines.shift();
  }
  return lines.join(' ') || undefined;
}

function feedMetrics(row: Element) {
  const metrics = Array.from(row.querySelectorAll('.o-metric-item'), node => {
    const label = node.getAttribute('title')?.trim() || node.getAttribute('aria-label')?.trim();
    const counts = node.querySelectorAll('strong');
    const value = counts.length === 1 ? text(counts[0]) : counts.length ? '' : text(node);
    return { label, value: /^\d[\d,.，]*(?:\s*[万亿kKmM])?\+?$/.test(value) ? value : undefined };
  });
  // Only the legacy, completely unlabelled three-column layout is positional.
  if (metrics.length === 3 && metrics.every(item => !item.label)) {
    return { views: metrics[0].value, likes: metrics[1].value, replies: metrics[2].value };
  }
  const named = (name: string) => metrics.find(item => item.label === name)?.value;
  return {
    views: named('浏览量'), likes: named('点赞量'), replies: named('回复数'),
    receivedCoins: metrics.find(item => /^获投\s*\d[\d,]*\s*O币/.test(item.label || ''))?.value,
  };
}

export function parsePosts(html: string, path = '/?view=list'): PostPage {
  const doc = parseDocument(html);
  if (!doc.querySelector('.o-topic-panel, .o-topic-list')) throw new Error('论坛暂时不可用，请稍后重试。');
  const posts = Array.from(doc.querySelectorAll<HTMLElement>('article.o-topic-row[data-topic-id]')).flatMap(row => {
    const link = row.querySelector<HTMLAnchorElement>('[data-topic-link], h2 a');
    const href = localPath(link?.getAttribute('href') || null);
    if (!link || !href) return [];
    const titleNode = link.cloneNode(true) as HTMLElement;
    titleNode.querySelectorAll('.o-event-badge, .o-level, .o-topic-pin').forEach(x => x.remove());
    const title = text(titleNode);
    if (!title) return [];
    const sectionLink = row.querySelector<HTMLAnchorElement>('.o-topic-section, .o-topic-category, a[href*="section="]:not(.o-tag)');
    const sectionId = new URL(path, FORUM_ORIGIN).searchParams.get('section') ||
      Array.from(row.querySelectorAll<HTMLAnchorElement>('.o-post-tags a[href]')).map(el => {
        const href = localPath(el.getAttribute('href'));
        return href ? new URL(href, FORUM_ORIGIN).searchParams.get('section') : null;
      }).find(Boolean);
    const sectionName = text(sectionLink) || (sectionId && selectText(doc, `select[name="section"] option[value="${Number(sectionId)}"]`));
    const fallbackSectionId = !sectionName && sectionId && /^\d+$/.test(sectionId) ? Number(sectionId) : undefined;
    return [{ id: row.dataset.topicId || new URL(href, FORUM_ORIGIN).searchParams.get('id') || href,
      title, href, author: selectText(row, '.o-topic-byline-name'),
      authorUrl: localPath(row.querySelector('.o-topic-byline-author')?.getAttribute('href') || null),
      authorLevel: selectText(row, '.o-topic-byline .o-level') || undefined,
      avatar: safeImage(row.querySelector('img.o-avatar-image')?.getAttribute('src') || null),
      cover: safeImage(row.querySelector('.o-topic-cover img, img.o-topic-cover, .o-topic-preview img')?.getAttribute('src') || null),
      time: selectText(row, '.o-topic-meta time'), fallbackSectionId,
      section: sectionName || knownSections.find(s => s.id === fallbackSectionId)?.name,
      summary: feedSummary(link.getAttribute('title'), title),
      ...feedMetrics(row),
      locked: selectText(row, '.o-restricted-requirement, .o-topic-lock, .o-access-badge, .o-level-lock, .o-topic-level') || (row.hasAttribute('data-restricted-topic') ? '等级受限' : undefined),
      tags: Array.from(row.querySelectorAll('.o-post-tags .o-tag')).map(text).filter(Boolean),
      tagLinks: Array.from(row.querySelectorAll<HTMLAnchorElement>('.o-post-tags a.o-tag[href]')).flatMap(tag => {
        const href = localPath(tag.getAttribute('href'));
        return href && text(tag) ? [{ name: text(tag), href }] : [];
      }),
    }];
  });
  if (!posts.length && !doc.querySelector('.o-forum-empty')) throw new Error('帖子页面结构已变化，请打开社区全部功能继续访问。');
  let nextUrl = localPath(doc.querySelector('.o-pagination a[rel="next"]')?.getAttribute('href') || null, path);
  if (nextUrl && (!['/', '/search'].includes(new URL(nextUrl, FORUM_ORIGIN).pathname) || nextUrl === path)) nextUrl = undefined;
  const source = new URL(path, FORUM_ORIGIN);
  const controls: FeedControls = {};
  const board = parseBoardInfo(doc, source);
  if (board) controls.boardInfo = board;
  const pageField = doc.querySelector<HTMLInputElement>('.o-pagination .o-page-jump input[type="number"][name="url"]:not(:disabled)');
  const max = Number(pageField?.max), current = Number(pageField?.value || source.searchParams.get('url') || 1);
  if (Number.isSafeInteger(max) && max > 1 && Number.isSafeInteger(current) && current >= 1 && current <= max) {
    controls.jump = { max, current, path: source.pathname + source.search };
  }
  if (source.pathname === '/search') {
    const links = Array.from(doc.querySelectorAll('.o-topic-tabs a[href]')).flatMap(anchor => {
      const target = localPath(anchor.getAttribute('href'), path);
      const title = text(anchor);
      if (!title || !target) return [];
      const url = new URL(target, FORUM_ORIGIN);
      if (url.pathname !== '/search') return [];
      return [{ path: target, title, active: url.searchParams.get('order') === source.searchParams.get('order') }];
    });
    if (links.length) controls.orderLinks = links;
  }
  return { posts, hasNext: Boolean(nextUrl), nextUrl, ...controls };
}

async function fetchHtml(path: string, signal?: AbortSignal): Promise<string> {
  const url = new URL(forumUrl(path));
  const local = url.pathname + url.search;
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(import.meta.env.DEV ? '/forum' + local : local, {
      signal: controller.signal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'text/html' },
    });
    if (!response.ok) throw new Error(`论坛返回 ${response.status}，请稍后重试。`);
    if (!response.headers.get('content-type')?.includes('text/html')) throw new Error('论坛返回了无法识别的数据。');
    return await response.text();
  } catch (error) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (controller.signal.aborted) throw new Error('连接超时，请检查网络后重试。');
    if (error instanceof TypeError) throw new Error('无法连接 openorigin，请检查网络后重试。');
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
}

export async function loadHome(signal?: AbortSignal): Promise<HomeData> {
  return parseHome(await fetchHtml('/', signal));
}

export function postsPath(options: { section?: number; query?: string; page?: number; nextUrl?: string; order?: ForumOrder; filters?: ForumSearch } = {}): string {
  let path = options.nextUrl;
  if (!path) {
    const search = Boolean(options.query?.trim() || Object.values(options.filters || {}).some(Boolean));
    const params = new URLSearchParams(search ? { sosuo: options.query?.trim() || '' } : { view: 'list' });
    if (options.section) params.set('section', String(options.section));
    if (options.order && !search) params.set('order', options.order);
    if (search) for (const [key, value] of Object.entries(options.filters || {})) if (value) params.set(key, value);
    if (options.page && options.page > 1) params.set('url', String(options.page));
    path = (search ? '/search?' : '/?') + params.toString();
  }
  const url = new URL(forumUrl(path));
  if (!['/', '/search'].includes(url.pathname)) throw new Error('帖子列表地址无效。');
  return url.pathname + url.search;
}

export async function loadPosts(options: Parameters<typeof postsPath>[0] = {}, signal?: AbortSignal): Promise<PostPage> {
  const path = postsPath(options);
  return parsePosts(await fetchHtml(path, signal), path);
}
