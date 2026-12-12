const text = (node: Element | null) => node?.textContent?.trim().replace(/\s+/g, ' ') || '';
const plain = (node: Element) => !node.querySelector('button,a,form,input,select,textarea,img,[hidden],[id]');

export interface CheckinSummary {
  signed: boolean;
  summary: string;
  reward: string;
  rules: string[];
  experience?: string;
}

export function checkinSummary(widget: Element, ignored: WeakSet<Element>): CheckinSummary {
  const summary = widget.querySelector('[data-checkin-summary]');
  const form = widget.querySelector('input[name="action"][value="daily_checkin"]')?.closest('form') ||
    Array.from(widget.querySelectorAll('form.o-checkin-form')).find(item => !item.querySelector('[name="action"]'));
  const submit = form?.querySelector('button[type=submit],button:not([type])') ?? null;
  const signed = widget.getAttribute('data-checkin-signed') === '1' ||
    !!submit?.matches(':disabled') && /^(今日)?已签到/.test(text(submit));
  const reward = signed && /^(今日)?已签到/.test(text(submit)) ? text(submit).replace(/^(今日)?已签到\s*/, '') : '';
  // A completed daily action is a status, not a permission error. Never discard a
  // separate makeup form or other fields/actions inside the widget.
  if (signed && form && form.querySelectorAll('button,input:not([type=hidden]),select,textarea,a').length === 1 && submit) {
    ignored.add(form);
  }
  for (const heading of widget.querySelectorAll('summary,.o-checkin-pop-head strong,.o-checkin-heading strong,strong,h2,h3')) {
    if (plain(heading) && (heading.tagName === 'SUMMARY' || /^(每日签到|今日签到|已签到)$/.test(text(heading)))) ignored.add(heading);
  }
  const rules: string[] = [];
  for (const note of widget.querySelectorAll('.o-checkin-pop-note,p')) {
    if (note === summary || !plain(note) || note.closest('form,[data-checkin-calendar],[hidden]')) continue;
    if (note.matches('.o-checkin-pop-note') || /^(连签满|连续签到满|签到奖励)/.test(text(note))) {
      if (text(note)) rules.push(text(note));
      ignored.add(note);
    }
  }
  const simple = summary && plain(summary);
  if (simple) ignored.add(summary);
  return { signed, summary: simple ? text(summary) : '', reward, rules };
}

export interface CalendarCell {
  label: string;
  day: string;
  signed: boolean;
  today: boolean;
  weekday: boolean;
}

export function calendarCells(grid: Element): CalendarCell[] | undefined {
  if (!plain(grid) || grid.children.length < 7 || grid.children.length > 49 ||
      Array.from(grid.children).some(el => !el.matches('span,.o-calendar-day,.o-calendar-week'))) return;
  return Array.from(grid.children, el => ({
    label: el.getAttribute('aria-label') || el.getAttribute('title') || '',
    day: text(el), signed: el.classList.contains('is-signed'), today: el.classList.contains('is-today'),
    weekday: el.classList.contains('o-calendar-week'),
  }));
}

export const growthFields = {
  'data-growth-total': '累计经验', 'data-growth-badge': '当前等级',
  'data-daily-login': '每日登录', 'data-daily-checkin': '每日签到',
} as const;

export function growthValue(node: Element) {
  const label = Object.entries(growthFields).find(([key]) => node.hasAttribute(key))?.[1];
  if (!label || !plain(node) || !text(node)) return;
  return { label, value: text(node) };
}

export function growthProgress(node: Element) {
  if (!node.matches('[data-growth-progress] label,.o-growth-progress label') || !plain(node)) return;
  const meter = node.querySelector('progress');
  const spans = node.querySelectorAll('span');
  if (!meter || spans.length !== 2 || !text(spans[0]) || !text(spans[1])) return;
  const max = Number(meter.getAttribute('max')), value = Number(meter.getAttribute('value'));
  if (!meter.hasAttribute('value') || !Number.isFinite(value) || !Number.isFinite(max) || max <= 0 || value < 0) return;
  return { label: text(spans[0]), value: text(spans[1]), meter: { max, value } };
}
