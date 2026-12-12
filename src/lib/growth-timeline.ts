import { FORUM_ORIGIN } from './native';

export interface GrowthEntry {
  title: string;
  time: string;
  delta?: string;
  href?: string;
}

const text = (node: Node) => node.textContent?.replace(/\s+/g, ' ').trim() || '';
const datedLine = /^((?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*日(?:\s+\d{1,2}:\d{2})?)\s*·\s*(.+)$/;

function localUrl(value: string, base: string) {
  try {
    const url = new URL(value, base);
    if (url.origin === FORUM_ORIGIN && !url.username && !url.password &&
        !/^\/(?:actions|logout|__openorigin_android__)(?:\/|$)/.test(url.pathname)) return url;
  } catch { /* Leave malformed links to the regular page renderer. */ }
}

function structuredEntry(row: Element): GrowthEntry | undefined {
  const copy = row.cloneNode(true) as Element;
  const delta = copy.querySelector('.o-growth-delta');
  const description = copy.querySelector('p') || copy.querySelector('a[href]');
  const time = copy.querySelector('time');
  if (!delta || !description || !time || !text(delta) || !text(description) || !text(time)) return;
  const link = copy.querySelector('a');
  if (link && !description.contains(link)) return;
  const parts = [description, delta, time];
  if (parts.some(part => parts.some(other => part !== other && part.contains(other)))) return;
  const result = { title: text(description), time: text(time), delta: text(delta) };
  delta.remove(); description.remove(); time.remove();
  if (!text(copy)) return result;
}

// The parent heading is rendered separately. Never consume half a group: the
// ordinary walker must still see any form, extra link or unknown row content.
export function growthTimeline(node: Element, sourcePath: string): GrowthEntry[] | undefined {
  if (!node.firstElementChild || !node.matches('section,div,ul,ol,aside,main') ||
      node.closest('#ob-ledger-history,form,[hidden],[aria-hidden="true"]')) return;
  const source = localUrl(sourcePath, FORUM_ORIGIN);
  if (!(source?.pathname === '/' && source.hash === '#app-checkin') && (source?.pathname !== '/account' || source.searchParams.get('view') === 'wallet')) return;
  const rows = Array.from(node.children);
  const heading = rows[0].matches('h1,h2,h3,h4,h5,h6') ? rows.shift() : undefined;
  if (!rows.length || Array.from(node.childNodes).some(child => child.nodeType === 3 && text(child))) return;
  if (heading?.querySelector('a,button,input,select,textarea,img')) return;
  const structured = rows[0].matches('.o-growth-entry');
  if (!structured && (rows.length < 2 || !node.hasAttribute('data-growth-history') &&
      !(heading && /(?:成长|经验|XP).*(?:记录|历史|明细|日志)/i.test(text(heading))))) return;

  const entries: GrowthEntry[] = [];
  for (const row of rows) {
    if (!row.matches(structured ? '.o-growth-entry' : 'p:not(.o-growth-entry)') ||
        !row.matches('article,div,li,p') ||
        row.matches('[id],[hidden],[aria-hidden="true"],[role="button"]') ||
        row.querySelector(':not(div,p,span,strong,b,em,i,small,time,a),[id],[hidden],[aria-hidden="true"],[role="button"],[download],[data-download-ready],[data-ob-zip-dl]')) return;
    const links = row.querySelectorAll('a');
    if (links.length > 1) return;
    const match = !structured && text(row).match(datedLine);
    const item: GrowthEntry | undefined = structured ? structuredEntry(row) : match ? { time: match[1], title: match[2] } : undefined;
    if (!item) return;
    if (links.length) {
      const raw = links[0].getAttribute('href')?.trim();
      const target = raw && localUrl(raw, source.href);
      if (!target || !text(links[0]) || !item.title.includes(text(links[0]))) return;
      item.href = target.pathname + target.search + target.hash;
    }
    entries.push(item);
  }
  return entries;
}
