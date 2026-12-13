import DOMPurify from 'dompurify';
import { FORUM_ORIGIN } from './native';
import type { AppPageNode } from './app-page';

interface WardrobeArt {
  name: string; type: 'frame' | 'title'; image?: string; avatar?: string; tone?: string; whale?: boolean;
}
interface Item extends WardrobeArt {
  id: string; label: string; description: string; condition: string; status: string;
  selected: boolean; disabled: boolean; actions: AppPageNode[]; sizes: number[];
}
export interface WardrobeData {
  heading: string; tagline: string; category: string;
  tabs: { label: string; path: string; current: boolean; disabled: boolean }[];
  current: { name: string; info: string; summary: string; frame?: WardrobeArt; title?: WardrobeArt };
  groups: { title: string; text: string; note: string; items: Item[] }[];
  note: string; login?: string; actions: AppPageNode[];
}
const text = (node?: Node | null) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';

function imageURL(raw: string | null | undefined) {
  if (!raw) return;
  try {
    const url = new URL(raw, FORUM_ORIGIN);
    if ([FORUM_ORIGIN, 'https://media.openorigin.link'].includes(url.origin) &&
        !url.username && !url.password && !url.pathname.startsWith('/actions/')) return url.href;
  } catch { /* No thumbnail is better than an unknown asset. */ }
}

// Artwork is always an image, never imported markup. Only local SVG paint references
// are allowed. The whale illustration is a separate, first-party raster asset.
function artwork(svg: Element | null) {
  if (!svg || svg.outerHTML.length > 65000) return;
  const copy = svg.cloneNode(true) as Element;
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    for (const property of ['fill', 'stroke', 'stop-color']) {
      const paint = element.getAttribute(property);
      if (paint && !/^(?:none|white|black|#[\da-f]{3,8}|url\(#[\w-]+\))$/i.test(paint)) element.removeAttribute(property);
    }
  }
  const clean = DOMPurify.sanitize(copy.outerHTML, {
    ALLOWED_TAGS: ['svg', 'g', 'defs', 'lineargradient', 'stop', 'path', 'circle', 'rect'],
    ALLOWED_ATTR: ['xmlns', 'viewbox', 'id', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'd', 'cx', 'cy', 'r', 'width', 'height',
      'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'offset', 'stop-color', 'opacity', 'transform'],
    ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  });
  if (clean.startsWith('<svg')) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(clean);
}
function readArt(root: Element, name: string): WardrobeArt | undefined {
  const title = root.matches('.o-cosmetic-title') ? root : root.querySelector('.o-cosmetic-title');
  if (title) return {
    name, type: 'title', image: artwork(title.querySelector('svg.w-title-art')),
    tone: Array.from(title.classList).find(value => /^(w-title-[1-9]|o-title-(ink|mint|outline))$/.test(value)),
  };
  const frame = root.matches('.o-avatar') ? root : root.querySelector('.o-avatar');
  if (!frame) return;
  const avatar = imageURL(frame.querySelector('img')?.getAttribute('src'));
  const whale = frame.getAttribute('data-frame') === 'frame_whale';
  const png = whale && imageURL(frame.querySelector('svg image.w-whale-silhouette')?.getAttribute('href'));
  const image = png && /^\/assets\/frame-whale-[\w-]+\.png$/.test(new URL(png).pathname)
    ? png : artwork(frame.querySelector('svg.w-avatar-art'));
  return { name, type: 'frame', avatar, image, whale };
}

export function parseWardrobe(main: Element, walk: (node: Element) => AppPageNode[]): WardrobeData | undefined {
  const root = main.matches('[data-wardrobe]') ? main : main.querySelector('[data-wardrobe]');
  if (!root?.querySelector('[data-fitting-art]')) return;
  const tabs = Array.from(root.querySelectorAll('.w-tabs a[href]')).flatMap(a => {
    try {
      const url = new URL(a.getAttribute('href')!, FORUM_ORIGIN);
      if (url.origin !== FORUM_ORIGIN || url.pathname !== '/wardrobe' || url.username || url.password) return [];
      return [{ label: text(a), path: url.pathname + url.search + url.hash, current: a.matches('[aria-current="page"],.is-current'),
        disabled: a.matches('[aria-disabled="true"],.disabled,.is-disabled') }];
    } catch { return []; }
  });
  const profile = root.querySelector('.w-current'), frame = profile?.querySelector('.o-avatar'), title = profile?.querySelector('.o-cosmetic-title');
  const summary = Array.from(profile?.querySelector('.w-current-summary')?.childNodes ?? []).map(text).filter(Boolean).join(' · ');
  const data: WardrobeData = {
    heading: text(root.querySelector('h1')), tagline: text(root.querySelector('.w-page-heading p')),
    category: root.querySelector('.w-tabs')?.getAttribute('aria-label') || '装扮类别', tabs,
    current: { name: text(profile?.querySelector('h2')), info: text(profile?.querySelector('.w-current-meta')), summary,
      frame: frame ? readArt(frame, '') : undefined, title: title ? readArt(title, text(title)) : undefined },
    groups: [], note: text(root.querySelector('.w-note')), actions: [],
  };
  const items = new Map<Element, Item>();
  const ids = new Set<string>();
  for (const group of root.querySelectorAll('.w-section, .w-legacy')) {
    const list: Item[] = [];
    for (const card of group.querySelectorAll<HTMLElement>('[data-item]')) {
      const button = card.querySelector<HTMLElement>('[data-try-item]');
      const name = card.dataset.name || text(card.querySelector('h3'));
      const id = card.dataset.item;
      const art = button && readArt(button, name);
      if (!button || !name || !id || ids.has(id) || !art) return;
      ids.add(id);
      // Only the sizes are read from the inert template. Its HTML is never rendered.
      const samples = card.querySelector('template')?.content.querySelectorAll('.w-fit-samples small');
      const sizes = Array.from(samples ?? [], sample => Number(text(sample).match(/^(40|64|96)px$/)?.[1])).filter(Boolean);
      const item: Item = {
        ...art, id, sizes: [...new Set(sizes)], label: text(card.querySelector('.w-card-label > span:first-child')),
        description: text(card.querySelector('.w-card-desc')), condition: card.dataset.condition || '', status: text(card.querySelector('.w-card-status')),
        selected: card.dataset.selected === 'true' || button.getAttribute('aria-pressed') === 'true',
        disabled: button.matches(':disabled,[aria-disabled="true"]'), actions: [],
      };
      list.push(item); items.set(card, item);
    }
    if (list.length) data.groups.push({ title: text(group.querySelector('.w-section-header h2,summary')), text: text(group.querySelector('.w-section-header p')),
      note: text(group.querySelector('.w-special-note')), items: list });
  }
  if (!items.size || items.size !== root.querySelectorAll('[data-item]').length ||
      tabs.length !== root.querySelectorAll('.w-tabs a[href]').length) return;
  // Route the forum's actions through the existing parser and private form descriptors.
  for (const control of root.querySelectorAll('a[href],form,button:not([data-try-item])')) {
    if (control.closest('[hidden],[aria-hidden="true"],.w-tabs') || control.parentElement?.closest('form')) continue;
    const card = control.closest('[data-item]');
    if (card && control.matches('a[href="/login"]:not([download])') && (!data.login || text(control) === data.login)) {
      data.login = text(control); continue;
    }
    const actions = card && items.get(card)?.actions || data.actions;
    actions.push(...walk(control));
  }
  return data;
}
