import { FORUM_ORIGIN } from './native';

export interface FootprintAction {
  kind: 'remove' | 'clear' | 'toggle';
  label: string;
  disabled: boolean;
  reason?: string;
  enabled?: boolean; // Current recording preference, not the requested value.
}
export type FootprintNode =
  | { kind: 'footprint-entry'; title: string; href: string; time: string; remove?: FootprintAction }
  | { kind: 'footprint-action'; action: FootprintAction };

export class FootprintError extends Error {
  constructor(message: string, readonly requiresReload = false, readonly loginRequired = false) {
    super(message);
    this.name = 'FootprintError';
  }
}

interface PageState { csrf: string; pending: boolean; stale: boolean }
const actions = new WeakMap<FootprintAction, { state: PageState; id?: string }>();
const hidden = '[hidden],[aria-hidden="true"],template,script,style,noscript';
const text = (node?: Node | null) => node?.textContent?.replace(/\s+/g, ' ').trim() || '';
const validId = (id: string) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));

function topic(link: Element, source: URL) {
  try {
    const url = new URL(link.getAttribute('href') || '', source);
    if (url.origin === FORUM_ORIGIN && !url.username && !url.password && url.pathname === '/msg' &&
        url.searchParams.getAll('id').length === 1) return url;
  } catch { /* Unknown links stay in the ordinary page renderer. */ }
}

function entry(row: Element, source: URL, id: string, remove?: FootprintAction): FootprintNode | undefined {
  // Keep complex rows intact: extra operations, authors, tags and attachments
  // must remain individually reachable through the normal page walker.
  if (!validId(id) || row.querySelector('form,input,select,textarea,details,img,video,audio,[download],[data-download-ready],[data-ob-zip-dl],button:not([data-history-page-remove])')) return;
  const copy = row.cloneNode(true) as Element;
  copy.querySelectorAll(hidden + ',[data-history-page-remove],svg').forEach(item => item.remove());
  const links = Array.from(copy.querySelectorAll('a[href]'));
  const target = links.length ? topic(links[0], source) : undefined;
  if (!target || target.searchParams.get('id') !== id || links.some(link => topic(link, source)?.href !== target.href)) return;
  const heading = copy.querySelector('h1,h2,h3,h4,h5,h6,.o-history-title') ||
    links.find(link => !/^阅读帖子\s*[→›»]?$/.test(text(link)));
  const title = text(heading);
  if (!title) return;
  heading?.remove();
  links.forEach(link => link.remove());
  const time = text(copy);
  return { kind: 'footprint-entry', title, href: target.pathname + target.search + target.hash, time, remove };
}

// Public community.js binds these markers only on the personal history page.
// A button is never inferred from a label or a topic URL.
export function parseFootprints(main: Element, sourcePath: string): Map<Element, FootprintNode> {
  const result = new Map<Element, FootprintNode>();
  const source = new URL(sourcePath, FORUM_ORIGIN);
  if (source.origin !== FORUM_ORIGIN || source.username || source.password || source.pathname !== '/user' ||
      source.searchParams.getAll('view').length !== 1 || source.searchParams.get('view') !== 'history') return result;
  const csrf = main.ownerDocument.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
  const state = { csrf, pending: false, stale: false };
  function register(control: Element, kind: FootprintAction['kind'], id?: string, enabled?: boolean) {
    const label = kind === 'remove' ? '移除' : kind === 'clear' ? '清空全部足迹' : enabled ? '暂停记录足迹' : '开启记录足迹';
    const reason = control.matches(':disabled,[disabled]') || control.closest('[aria-disabled="true"],.is-disabled,.disabled')
      ? control.getAttribute('title') || '当前账户暂不可用。'
      : !csrf.trim() || csrf.length < 8 || csrf.length > 4096 || /[\r\n\0]|\[REDACTED\]/.test(csrf)
        ? '足迹操作校验信息缺失，请刷新后重试。'
        : kind === 'remove' && !id ? '未能核对足迹对应的帖子，请刷新后重试。' : undefined;
    const action = Object.freeze({ kind, label, enabled, disabled: Boolean(reason), reason });
    actions.set(action, { state, id });
    result.set(control, { kind: 'footprint-action', action });
    return action;
  }

  const toolbar = main.querySelector('[data-history-page-toolbar]');
  const clear = toolbar?.querySelector('button[data-history-page-clear]');
  if (clear && !clear.closest(hidden + ',form')) register(clear, 'clear');
  const toggle = toolbar?.querySelector<HTMLInputElement>('input[type="checkbox"][data-history-record-toggle]');
  if (toggle && !toggle.closest(hidden + ',form')) {
    const action = register(toggle, 'toggle', undefined, toggle.checked);
    const label = toggle.closest('label');
    if (label && label.querySelectorAll('input,button,a,select,textarea,img').length === 1) {
      result.delete(toggle);
      result.set(label, { kind: 'footprint-action', action });
    }
  }
  for (const row of main.querySelectorAll('[data-history-page-row]')) {
    if (row.closest(hidden + ',form')) continue;
    const id = row.getAttribute('data-history-page-row') || '';
    const buttons = Array.from(row.querySelectorAll('button[data-history-page-remove]')).filter(button => !button.closest(hidden + ',form'));
    if (buttons.length > 1) continue;
    const button = buttons[0];
    const targets = Array.from(row.querySelectorAll('a[href]'))
      .filter(link => !link.closest(hidden + ',form'))
      .map(link => topic(link, source))
      .filter((url): url is URL => url !== undefined);
    const matched = validId(id) && button?.getAttribute('data-history-page-remove') === id &&
      (!targets.length || targets.some(url => url.searchParams.get('id') === id));
    const remove = button && register(button, 'remove', matched ? id : undefined);
    const parsed = entry(row, source, id, remove);
    if (parsed) {
      result.set(row, parsed);
      if (button) result.delete(button);
    }
  }
  return result;
}

export async function submitFootprintAction(action: FootprintAction, { confirmed, signal }: { confirmed?: boolean; signal?: AbortSignal } = {}): Promise<{ message: string; enabled?: boolean }> {
  const binding = actions.get(action);
  if (!binding || binding.state.stale) throw new FootprintError('足迹信息已变化，请刷新核对。', true);
  if (action.disabled) throw new FootprintError(action.reason || '当前足迹操作不可用。');
  if (!confirmed) throw new FootprintError('请先确认足迹操作。');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const { state, id } = binding;
  if (state.pending) throw new FootprintError('上一项足迹操作尚未完成。');
  const form = new FormData();
  form.set('_csrf', state.csrf);
  form.set('action', 'history_' + action.kind);
  if (id) form.set('id', id);
  if (action.kind === 'toggle') form.set('enabled', action.enabled ? '0' : '1');

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(abort, 25000);
  const uncertain = () => new FootprintError('足迹操作结果尚未确认，请刷新核对后再操作。', true);
  state.pending = true;
  try {
    const response = await fetch((import.meta.env.DEV ? '/forum' : '') + '/actions/community', {
      method: 'POST', body: form, credentials: 'same-origin', mode: 'same-origin', redirect: 'error', signal: controller.signal,
      headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' },
    });
    if (controller.signal.aborted) throw uncertain();
    if (response.status === 401) throw new FootprintError('登录状态已失效，请重新登录。', true, true);
    if (!response.headers.get('content-type')?.includes('application/json')) throw uncertain();
    const data = await response.json();
    if (controller.signal.aborted || !data || typeof data !== 'object' || Array.isArray(data)) throw uncertain();
    const clean = (value: unknown) => typeof value === 'string' && value.length <= 500 ? value.trim().split(state.csrf).join('••••') : '';
    if (!response.ok || data.error || data.ok === false || data.success === false) {
      if (response.status >= 500) throw uncertain();
      throw new FootprintError(clean(data.error) || clean(data.message) || '足迹操作未成功，请刷新核对。', true);
    }
    if (action.kind === 'toggle') {
      if (data.enabled !== !action.enabled) throw uncertain();
      state.stale = true;
      return { enabled: data.enabled, message: clean(data.message) || (data.enabled ? '已开启足迹记录' : '已暂停足迹记录') };
    }
    if (data.ok !== true && data.success !== true) throw uncertain();
    state.stale = true;
    return { message: clean(data.message) || (action.kind === 'clear' ? '已清空全部足迹' : '已移除该条足迹') };
  } catch (error) {
    const failure = error instanceof FootprintError ? error : uncertain();
    if (failure.requiresReload) state.stale = true;
    throw failure;
  } finally {
    state.pending = false;
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
