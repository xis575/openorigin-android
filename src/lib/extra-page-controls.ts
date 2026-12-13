import { FORUM_ORIGIN } from './native';

type Link = { label: string; href: string };
export interface BoardInfo {
  section: string;
  moderators: Link[];
  vacancy?: string;
  notice?: { title: string; body: string; links: Link[]; hash?: string; open: boolean };
}
export interface ExtraPageControl {
  icon: 'messages' | 'account' | 'invites' | 'growth' | 'history' | 'events' | 'ranks';
  title?: string;
  text: string;
  links: Link[];
  anchor?: string;
}

const text = (node?: Node | null) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const hidden = '[hidden],[aria-hidden="true"],script,style,template,noscript';
function linkOf(anchor: Element, source: URL): Link | undefined {
  const raw = anchor.getAttribute('href')?.trim();
  const label = text(anchor) || anchor.getAttribute('aria-label')?.trim() || anchor.getAttribute('title')?.trim();
  if (!raw || !label || anchor.closest(hidden + ',[aria-disabled="true"],.disabled,.is-disabled') ||
      anchor.matches('[download],[data-download-ready],[data-ob-zip-dl],[onclick]')) return;
  try {
    const url = new URL(raw, source);
    if (url.origin === FORUM_ORIGIN && !url.username && !url.password && !url.pathname.startsWith('/actions/')) {
      return { href: url.pathname + url.search + url.hash, label };
    }
  } catch { /* A malformed destination is not an app action. */ }
}

// Keep intentional breaks and list markers without handing untrusted HTML to React.
function readable(source: Element) {
  const copy = source.cloneNode(true) as Element;
  copy.querySelectorAll(hidden + ',svg,iframe,object,embed').forEach(item => item.remove());
  copy.querySelectorAll('br,hr').forEach(item => item.replaceWith('\n'));
  for (const list of copy.querySelectorAll('ul,ol')) {
    let position = Number(list.getAttribute('start')) || 1;
    for (const item of list.querySelectorAll(':scope > li')) item.prepend(list.tagName === 'OL' ? String(position++) + '. ' : '• ');
  }
  copy.querySelectorAll('p,li,h2,h3,h4,blockquote,div').forEach(item => { item.prepend('\n'); item.append('\n'); });
  return (copy.textContent || '').split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

export function parseBoardInfo(doc: Document, source: URL): BoardInfo | undefined {
  const section = source.searchParams.get('section');
  if (source.origin !== FORUM_ORIGIN || source.pathname !== '/' || !section ||
      !/^[1-9]\d*$/.test(section) || source.searchParams.getAll('section').length !== 1) return;
  const mods = doc.querySelector('main .o-sec-hero .o-board-intro-mods');
  const moderators: Link[] = [];
  for (const chip of mods?.querySelectorAll('a.o-board-mod-pill[href]') || []) {
    const link = linkOf(chip, source);
    if (!link) continue;
    const target = new URL(link.href, source);
    const identities = target.searchParams.getAll('identity');
    if (target.pathname === '/user' && identities.length === 1 && identities[0].trim() &&
        !moderators.some(item => item.href === link.href)) moderators.push(link);
  }
  const vacancy = !moderators.length ? text(mods?.querySelector('.o-board-mod-empty')) : '';
  const board: BoardInfo = { section, moderators, vacancy: vacancy || undefined };
  const notice = doc.querySelector('main details[data-sec-notice="' + section + '"]');
  const body = notice?.querySelector('[data-sec-notice-body]');
  if (notice && body && !notice.closest(hidden) && !notice.closest('article,.o-content')) {
    const content = readable(body);
    const hash = notice.getAttribute('data-sec-notice-hash') || '';
    const links = Array.from(body.querySelectorAll('a[href]')).flatMap(a => linkOf(a, source) || []);
    if (content || links.length) board.notice = {
      title: text(notice.querySelector('summary strong')) || text(notice.querySelector('summary')) || '本版公告 / 版规',
      body: content, links, hash: /^[a-zA-Z0-9_-]{1,100}$/.test(hash) ? hash : undefined,
      open: notice.hasAttribute('open'),
    };
  }
  return board.notice || board.moderators.length || board.vacancy ? board : undefined;
}

// The website adds these accessible labels with interactions.js, after the
// server has returned the button. Do not infer an action if no matching form exists.
export function noticeSubmitLabel(form: HTMLFormElement, path: string): string | undefined {
  const page = new URL(path, FORUM_ORIGIN);
  if (page.origin !== FORUM_ORIGIN || page.pathname !== '/notice' ||
      !form.closest('.o-message-tools,.o-message-actions,.o-staff-detail')) return;
  const action = form.querySelector<HTMLInputElement>('input[name="action"]')?.value;
  if (action !== 'message_read' && action !== 'staff_message_read') return;
  if (form.querySelector('input[name="id"],input[name="message_id"]')) return '标为已读';
  if (action === 'staff_message_read') return '将站务通知标为已读';
  return form.querySelector<HTMLInputElement>('input[name="kind"]')?.value === 'letter' ? '将私信标为已读' : '将全部通知标为已读';
}

function emptyKind(node: Element, source: URL): ExtraPageControl['icon'] | undefined {
  switch (source.pathname) {
    case '/notice':
      if (node.matches('.o-message-empty,.o-dm-contacts-empty,.o-dm-empty-stage')) return 'messages';
      break;
    case '/account':
      if (node.matches('.o-account-empty')) return 'account';
      if (node.matches('.o-invite-empty')) return 'invites';
      if (node.matches('.o-growth-empty')) return 'growth';
      if (node.matches('.o-history-empty')) return 'history';
      break;
    case '/events': if (node.matches('.o-event-empty')) return 'events'; break;
    case '/': if (node.matches('.o-rank-empty')) return 'ranks'; break;
  }
}

// Unknown widgets and forms must fall through to the normal, permission-aware
// walker. A presentational card must never replace a working control.
export function parseExtraPageControl(node: Element, source: URL): ExtraPageControl | undefined {
  if (!node.hasAttribute('class') || source.origin !== FORUM_ORIGIN) return;
  const icon = emptyKind(node, source);
  if (!icon || node.closest('article.o-message-item,.o-content,.o-message-body,form,a,button,[hidden],[aria-hidden="true"]') ||
      node.querySelector('form,input,select,textarea,button,details,img,iframe,video,audio,[role="button"],[onclick],[contenteditable]') ||
      Array.from(node.querySelectorAll('[id]')).some(item => !item.closest('svg'))) return;
  const links: Link[] = [];
  for (const anchor of node.querySelectorAll('a')) {
    const link = linkOf(anchor, source);
    if (!link) return;
    links.push(link);
  }
  const copy = node.cloneNode(true) as Element;
  copy.querySelectorAll(hidden + ',a,.o-account-empty-icon,.o-empty-icon,svg').forEach(item => item.remove());
  const heading = copy.querySelector('h2,h3,h4');
  const title = text(heading);
  heading?.remove();
  const detail = readable(copy);
  if (!title && !detail) return;
  // Reuse a real “全部” filter in an empty unread view, including the
  // site's category and query. Never invent a URL or a write action.
  if (icon === 'messages' && source.searchParams.get('read') === 'no' && !links.length) {
    const all = new URL(source);
    all.searchParams.delete('read'); all.searchParams.delete('url'); all.searchParams.sort();
    for (const anchor of node.closest('main')?.querySelectorAll('a[href]') || []) {
      if (text(anchor) !== '全部' || anchor.closest('article,form,.o-content,.o-message-body')) continue;
      const link = linkOf(anchor, source);
      if (!link) continue;
      const url = new URL(link.href, source);
      url.searchParams.sort();
      if (url.pathname === '/notice' && !url.hash && url.search === all.search) { links.push(link); break; }
    }
  }
  return { icon, title: title || undefined, text: detail, links, anchor: node.id || undefined };
}
