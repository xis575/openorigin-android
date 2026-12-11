export interface ActivityTask { count: number; goal: number; earned: number; limit: number; currency?: string }
export interface ActivityState {
  ob_balance?: number; tasks?: Record<string, ActivityTask>; growth?: unknown;
  xp_done?: boolean; xp_done_date?: string; unread?: number; staff_unread?: number;
}
export class ActivityError extends Error {
  readonly code: 'login_required' | 'permission_denied' | 'network' | 'unsupported';
  constructor(message: string, code: ActivityError['code']) { super(message); this.name = 'ActivityError'; this.code = code; }
}
export interface ActivityTrackerOptions { onState: (state: ActivityState) => void; onError?: (error: ActivityError) => void; signal?: AbortSignal }
export interface ActivityTracker {
  start(): Promise<void>; stop(): void; destroy(): void;
  setReading(topicId: string | null | undefined, visible: boolean): void;
  setNativeActive(active: boolean): void;
}
interface Context { enabled: boolean; csrf: string }
const STREAM_KEY = 'openorigin-xp-stream', DONE_KEY = 'openorigin-xp-done-day';
let owner: ActivityTracker | null = null;
const object = (value: unknown): Record<string, unknown> | undefined => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const integer = (value: unknown): number | undefined => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
const endpoint = (path: string) => (import.meta.env.DEV ? '/forum' : '') + path;
function readStorage(key: string): string | null { try { return sessionStorage.getItem(key); } catch { return null; } }
function store(key: string, value: string): void { try { sessionStorage.setItem(key, value); } catch { /* A blocked session store must not create a second activity stream. */ } }
function randomStream(): string { return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join(''); }
function parseContext(html: string): Context {
  const doc = new DOMParser().parseFromString(html, 'text/html'), csrf = doc.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '';
  return { enabled: Boolean(doc.querySelector('meta[name="xp-member"]')) && csrf.length >= 8 && csrf.length <= 4096 && !/[\r\n\0]/.test(csrf) && !csrf.includes('[REDACTED]'), csrf };
}
function parseState(value: unknown): ActivityState {
  const raw = object(value);
  if (!raw) throw new ActivityError('活动状态未返回有效数据。', 'network');
  const state: ActivityState = {};
  for (const key of ['ob_balance', 'unread', 'staff_unread'] as const) { const n = integer(raw[key]); if (n !== undefined) state[key] = n; }
  if (typeof raw.xp_done === 'boolean') state.xp_done = raw.xp_done;
  if (typeof raw.xp_done_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.xp_done_date)) state.xp_done_date = raw.xp_done_date;
  if (object(raw.growth)) state.growth = raw.growth;
  const tasks = object(raw.tasks);
  if (tasks) {
    state.tasks = {};
    for (const key of ['online', 'read', 'like', 'share']) {
      const task = object(tasks[key]);
      if (!task || ['count', 'goal', 'earned', 'limit'].some(field => integer(task[field]) === undefined)) continue;
      state.tasks[key] = { count: task.count as number, goal: task.goal as number, earned: task.earned as number, limit: task.limit as number, ...(typeof task.currency === 'string' && ['ob', 'xp'].includes(task.currency) ? { currency: task.currency } : {}) };
    }
  }
  return state;
}

/** One tracker owns foreground reporting. Server stream anchors, rather than client timer totals, settle rewards. */
export function createActivityTracker(options: ActivityTrackerOptions): ActivityTracker {
  let running = false, destroyed = false, nativeActive = true, pageActive = true, generation = 0;
  let context: Context | null = null, loading: AbortController | null = null, request: AbortController | null = null;
  let timer: number | undefined, reset = true, readReset = true, lastInteraction = Date.now(), topicId: string | null = null;
  let stream = '', sequence = 0, doneDay = readStorage(DONE_KEY) || '';
  function reportError(error: ActivityError) { try { options.onError?.(error); } catch { /* Consumer errors do not restart activity requests. */ } }
  function clearTimer() { window.clearTimeout(timer); timer = undefined; }
  const visible = () => running && !destroyed && nativeActive && pageActive && document.visibilityState === 'visible' && !(document as Document & { prerendering?: boolean }).prerendering;
  const foreground = () => visible() && document.hasFocus() && Date.now() - lastInteraction < 300_000;
  const doneToday = () => doneDay === day();
  function schedule(delay: number) { clearTimer(); if (visible() && context?.enabled && !request) timer = window.setTimeout(() => { void poll(); }, delay); }
  function pause() { reset = true; readReset = true; clearTimer(); request?.abort(); }
  function saveStream() { store(STREAM_KEY, JSON.stringify({ stream, seq: sequence })); }
  function restoreStream() {
    try {
      const saved = object(JSON.parse(readStorage(STREAM_KEY) || 'null'));
      if (typeof saved?.stream === 'string' && /^[a-f0-9]{32}$/.test(saved.stream) && integer(saved.seq) !== undefined) { stream = saved.stream; sequence = saved.seq as number; }
    } catch { /* Invalid session data is replaced by a new reset stream. */ }
    if (!stream) { stream = randomStream(); sequence = 0; }
  }
  async function poll() {
    clearTimer();
    if (!visible() || !context?.enabled || request) return;
    const currentGeneration = generation, current = new AbortController(); request = current;
    const timeout = window.setTimeout(() => current.abort(), 8000);
    const data = new FormData(); data.set('_csrf', context.csrf); data.set('action', 'poll_state');
    const active = foreground() && !doneToday();
    if (active) {
      if (sequence >= Number.MAX_SAFE_INTEGER) { stream = randomStream(); sequence = 0; reset = true; readReset = true; }
      data.set('stream', stream); data.set('seq', String(++sequence)); data.set('topic_id', topicId || '0');
      data.set('reset', reset ? '1' : '0'); data.set('read_reset', readReset ? '1' : '0');
      saveStream(); reset = false; readReset = false;
    } else { reset = true; readReset = true; }
    try {
      const response = await fetch(endpoint('/actions/community'), { method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: current.signal, body: data });
      if (!response.ok) throw new ActivityError(response.status === 401 ? '登录已失效，请重新登录后继续。' : response.status === 403 ? '活动校验已过期，请重新读取账号状态。' : '活动状态暂未确认。', response.status === 401 ? 'login_required' : response.status === 403 ? 'permission_denied' : 'network');
      if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) throw new ActivityError('活动状态未返回 JSON，请重新读取账号状态。', 'network');
      const raw = await response.text();
      if (raw.length > 1_000_000) throw new ActivityError('活动状态超过读取范围。', 'network');
      const payload: unknown = JSON.parse(raw), envelope = object(payload);
      if (envelope?.ok === false || typeof envelope?.error === 'string' && envelope.error.trim()) throw new ActivityError('活动请求未获确认，下次将重新锚定。', 'network');
      const state = parseState(payload);
      if (generation !== currentGeneration || current.signal.aborted || !visible()) return;
      if (state.xp_done === true) { doneDay = state.xp_done_date || day(); store(DONE_KEY, doneDay); }
      try { options.onState(state); } catch { /* UI callbacks never create automatic retry requests. */ }
    } catch (failure) {
      reset = true; readReset = true;
      if (generation !== currentGeneration || !running || current.signal.aborted && !visible()) return;
      const error = failure instanceof ActivityError ? failure : new ActivityError('活动请求中断，下次可见活动将重新锚定。', 'network');
      if (error.code === 'login_required' || error.code === 'permission_denied') tracker.stop();
      reportError(error);
    } finally {
      window.clearTimeout(timeout);
      if (request === current) request = null;
      if (generation === currentGeneration) schedule(foreground() && !doneToday() ? 25_000 : 60_000);
    }
  }
  const interaction = (event: Event) => {
    if (!event.isTrusted || !visible() || !document.hasFocus()) return;
    if (Date.now() - lastInteraction >= 300_000) { reset = true; readReset = true; }
    lastInteraction = Date.now();
  };
  const visibility = () => { if (!visible()) pause(); else { reset = true; readReset = true; lastInteraction = Date.now(); schedule(0); } };
  const blur = () => { reset = true; readReset = true; };
  const focus = () => { if (visible()) { lastInteraction = Date.now(); reset = true; readReset = true; schedule(0); } };
  const nativePause = () => tracker.setNativeActive(false), nativeResume = () => tracker.setNativeActive(true);
  const pageHide = () => { pageActive = false; pause(); }, pageShow = () => { pageActive = true; visibility(); };
  const externalAbort = () => tracker.stop();
  function listeners(add: boolean) {
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
      if (add) window.addEventListener(type, interaction, { passive: true }); else window.removeEventListener(type, interaction);
    }
    for (const [target, type, handler] of [
      [document, 'visibilitychange', visibility], [window, 'blur', blur], [window, 'focus', focus],
      [window, 'openorigin:pause', nativePause], [window, 'openorigin:resume', nativeResume],
      [window, 'pagehide', pageHide], [window, 'pageshow', pageShow],
    ] as const) {
      if (add) target.addEventListener(type, handler); else target.removeEventListener(type, handler);
    }
    if (add) options.signal?.addEventListener('abort', externalAbort, { once: true }); else options.signal?.removeEventListener('abort', externalAbort);
  }
  const tracker: ActivityTracker = {
    async start() {
      if (destroyed || running || options.signal?.aborted) return;
      owner?.stop(); owner = tracker; running = true; ++generation;
      const currentGeneration = generation;
      lastInteraction = Date.now(); reset = true; readReset = true; pageActive = true; listeners(true);
      const current = new AbortController(); loading = current;
      const timeout = window.setTimeout(() => current.abort(), 15_000);
      try {
        restoreStream();
        const response = await fetch(endpoint('/'), { credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', signal: current.signal, headers: { Accept: 'text/html' } });
        if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().includes('text/html')) throw new ActivityError('暂时无法读取账号活动上下文。', response.status === 401 ? 'login_required' : response.status === 403 ? 'permission_denied' : 'network');
        const html = await response.text();
        if (html.length > 4_000_000) throw new ActivityError('账号页面超过读取范围。', 'unsupported');
        if (generation !== currentGeneration || current.signal.aborted || !running) return;
        context = parseContext(html);
        if (!context.enabled) { tracker.stop(); return; }
        schedule(1800);
      } catch (failure) {
        if (generation !== currentGeneration || !running) return;
        tracker.stop();
        reportError(failure instanceof ActivityError ? failure : new ActivityError('暂时无法开始前台活动记录。', 'network'));
      } finally { window.clearTimeout(timeout); if (loading === current) loading = null; }
    },
    stop() {
      running = false; ++generation; pause(); loading?.abort(); loading = null; context = null; listeners(false);
      if (owner === tracker) owner = null;
    },
    destroy() { tracker.stop(); destroyed = true; topicId = null; },
    setReading(id, isVisible) {
      const next = isVisible && typeof id === 'string' && /^[1-9]\d*$/.test(id) ? id : null;
      if (next !== topicId) { topicId = next; readReset = true; }
    },
    setNativeActive(active) {
      if (nativeActive === active) return;
      nativeActive = active; reset = true; readReset = true;
      if (!active) pause(); else if (visible()) { lastInteraction = Date.now(); schedule(0); }
    },
  };
  return tracker;
}

