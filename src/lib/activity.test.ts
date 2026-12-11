import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createActivityTracker, type ActivityTracker } from './activity';

const csrf = 'synthetic-activity-csrf-never-a-real-session';
const html = `<html><head><meta name="csrf-token" content="${csrf}"><meta name="xp-member" content="1"></head><body><details class="o-account"></details></body></html>`;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn<typeof fetch>();
let visibility: DocumentVisibilityState, focused: boolean;
const trackers: ActivityTracker[] = [];
const create = (onState = vi.fn(), onError = vi.fn()) => { const tracker = createActivityTracker({ onState, onError }); trackers.push(tracker); return { tracker, onState, onError }; };
const polls = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
const bodyAt = (index = -1) => polls().at(index)![1]!.body as FormData;
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-11T04:00:00Z'));
  sessionStorage.clear(); visibility = 'visible'; focused = true;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url, init) => init?.method === 'POST' ? json({ ob_balance: 7 }) : new Response(html, { headers: { 'Content-Type': 'text/html' } }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { trackers.splice(0).forEach(tracker => tracker.destroy()); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('正常前台活动与阅读协议', () => {
  it('只读首页取得真实member/CSRF，再延迟1800ms单路poll，余额只消费服务器值', async () => {
    const { tracker, onState } = create(); await tracker.start();
    expect(fetchMock).toHaveBeenCalledTimes(1); expect(fetchMock.mock.calls[0][0]).toBe('/forum/');
    expect(fetchMock.mock.calls[0][1]?.method).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1799); expect(polls()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    const data = bodyAt();
    expect(Object.fromEntries(data.entries())).toMatchObject({ action: 'poll_state', _csrf: csrf, seq: '1', topic_id: '0', reset: '1', read_reset: '1' });
    expect(data.get('stream')).toMatch(/^[a-f0-9]{32}$/);
    expect(data.has('seconds')).toBe(false); expect(data.has('hb_id')).toBe(false); expect(data.has('skip_unread')).toBe(false);
    expect(onState).toHaveBeenCalledWith({ ob_balance: 7 });
    expect(JSON.stringify(onState.mock.calls)).not.toContain(csrf);
  });
  it('仅实际可见正文附真实ID；切换可见性或帖子只重置阅读连续性', async () => {
    const { tracker } = create(); await tracker.start(); tracker.setReading('42', true);
    await vi.advanceTimersByTimeAsync(1800); expect(bodyAt().get('topic_id')).toBe('42');
    await vi.advanceTimersByTimeAsync(25_000); expect(bodyAt().get('read_reset')).toBe('0');
    tracker.setReading('42', false); await vi.advanceTimersByTimeAsync(25_000);
    expect(Object.fromEntries(bodyAt().entries())).toMatchObject({ topic_id: '0', read_reset: '1', reset: '0' });
    tracker.setReading('43', true); await vi.advanceTimersByTimeAsync(25_000);
    expect(Object.fromEntries(bodyAt().entries())).toMatchObject({ topic_id: '43', read_reset: '1' });
    tracker.setReading('not-an-id', true); await vi.advanceTimersByTimeAsync(25_000); expect(bodyAt().get('topic_id')).toBe('0');
  });
  it('无窗口焦点不发送活动stream，重新聚焦从reset锚定', async () => {
    focused = false; const { tracker } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    expect(bodyAt().has('stream')).toBe(false);
    focused = true; window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(0);
    expect(bodyAt().get('reset')).toBe('1'); expect(bodyAt().get('seq')).toBe('1');
  });
  it('native pause和页面hidden停止所有POST，resume不补后台时长且重置流', async () => {
    const { tracker } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    const stream = bodyAt().get('stream');
    window.dispatchEvent(new Event('openorigin:pause')); await vi.advanceTimersByTimeAsync(120_000); expect(polls()).toHaveLength(1);
    window.dispatchEvent(new Event('openorigin:resume')); await vi.advanceTimersByTimeAsync(0);
    expect(Object.fromEntries(bodyAt().entries())).toMatchObject({ stream, seq: '2', reset: '1', read_reset: '1' });
    visibility = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(120_000); expect(polls()).toHaveLength(2);
    visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0);
    expect(bodyAt().get('reset')).toBe('1'); expect(polls()).toHaveLength(3);
  });
  it('五分钟无可信交互停止附活动字段，合成DOM事件不能延长活动，可信输入重新reset', async () => {
    const add = vi.spyOn(window, 'addEventListener'), { tracker } = create(); await tracker.start();
    await vi.advanceTimersByTimeAsync(280_000);
    window.dispatchEvent(new Event('pointerdown'));
    await vi.advanceTimersByTimeAsync(60_000); expect(bodyAt().has('stream')).toBe(false);
    // Invoke the registered handler with a synthetic trusted-event record; no real browser input or HTTP runs in this unit test.
    const handler = add.mock.calls.find(([name]) => name === 'pointerdown')![1] as EventListener;
    const beforeResume = polls().length;
    handler({ isTrusted: true } as Event);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(bodyAt(beforeResume).get('reset')).toBe('1'); expect(bodyAt().has('stream')).toBe(true);
  });
  it('复用会话stream且序号严格递增，旧会话第一次仍reset', async () => {
    sessionStorage.setItem('openorigin-xp-stream', JSON.stringify({ stream: 'e'.repeat(32), seq: 41 }));
    const { tracker } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    expect(Object.fromEntries(bodyAt().entries())).toMatchObject({ stream: 'e'.repeat(32), seq: '42', reset: '1' });
    expect(JSON.parse(sessionStorage.getItem('openorigin-xp-stream')!)).toMatchObject({ seq: 42 });
  });
  it('请求未结束时不重叠发送，destroy立即abort并丢弃晚到余额', async () => {
    let finish!: (response: Response) => void;
    fetchMock.mockImplementation(async (_url, init) => init?.method === 'POST' ? new Promise(resolve => { finish = resolve; }) : new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    const { tracker, onState } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    focused = true; window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(0); expect(polls()).toHaveLength(1);
    const signal = polls()[0][1]!.signal!; tracker.destroy(); expect(signal.aborted).toBe(true);
    finish(json({ ob_balance: 999 })); await vi.advanceTimersByTimeAsync(120_000);
    expect(onState).not.toHaveBeenCalled(); expect(polls()).toHaveLength(1);
  });
  it('网络失败不立即重试，下次正常调度先reset，绝不本地增加余额', async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      if (init?.method !== 'POST') return new Response(html, { headers: { 'Content-Type': 'text/html' } });
      if (polls().length === 1) throw new TypeError('offline');
      return json({ ob_balance: 7 });
    });
    const { tracker, onState, onError } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    expect(onState).not.toHaveBeenCalled(); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'network' }));
    await vi.advanceTimersByTimeAsync(24_999); expect(polls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1); expect(bodyAt().get('reset')).toBe('1'); expect(bodyAt().get('seq')).toBe('2');
    expect(onState).toHaveBeenCalledExactlyOnceWith({ ob_balance: 7 });
  });
  it.each([[401, 'login_required'], [403, 'permission_denied']] as const)('HTTP %i停止报告直到重新初始化', async (status, code) => {
    fetchMock.mockImplementation(async (_url, init) => init?.method === 'POST' ? json({ error: 'synthetic' }, status) : new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    const { tracker, onError } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    await vi.advanceTimersByTimeAsync(120_000); window.dispatchEvent(new Event('openorigin:resume')); await vi.advanceTimersByTimeAsync(0);
    expect(polls()).toHaveLength(1); expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code }));
  });
  it('游客/无member上下文不发活动POST；预先abort不读取首页', async () => {
    fetchMock.mockResolvedValue(new Response('<form action="/actions/login"></form>', { headers: { 'Content-Type': 'text/html' } }));
    const { tracker } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(60_000); expect(polls()).toHaveLength(0);
    const controller = new AbortController(); controller.abort();
    const aborted = createActivityTracker({ onState: vi.fn(), signal: controller.signal }); trackers.push(aborted); await aborted.start();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('服务器今日满额后停止活动字段，上海跨日重新前台活动可恢复', async () => {
    fetchMock.mockImplementation(async (_url, init) => init?.method === 'POST' ? json({ xp_done: true, xp_done_date: '2026-12-11', ob_balance: 7 }) : new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    const { tracker } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    await vi.advanceTimersByTimeAsync(60_000); expect(bodyAt().has('stream')).toBe(false);
    expect(sessionStorage.getItem('openorigin-xp-done-day')).toBe('2026-12-11');
    vi.setSystemTime(new Date('2026-12-12T04:00:00Z')); window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(0);
    expect(bodyAt().has('stream')).toBe(true); expect(bodyAt().get('reset')).toBe('1');
  });
  it('余额/任务仅白名单数值，拒绝伪金额，在线秒数原样交给UI', async () => {
    fetchMock.mockImplementation(async (_url, init) => init?.method === 'POST' ? json({ ob_balance: '500', secret: csrf, tasks: { online: { count: 60, goal: 900, earned: 0, limit: 3, currency: 'ob' }, read: { count: -1, goal: 30, earned: 0, limit: 2 } } }) : new Response(html, { headers: { 'Content-Type': 'text/html' } }));
    const { tracker, onState } = create(); await tracker.start(); await vi.advanceTimersByTimeAsync(1800);
    expect(onState).toHaveBeenCalledWith({ tasks: { online: { count: 60, goal: 900, earned: 0, limit: 3, currency: 'ob' } } });
    expect(JSON.stringify(onState.mock.calls)).not.toContain(csrf);
  });
  it('模块内只允许一个tracker拥有轮询，StrictMode停止/重建不会双计时', async () => {
    const first = create(), second = create(); await first.tracker.start(); await second.tracker.start();
    await vi.advanceTimersByTimeAsync(1800); expect(polls()).toHaveLength(1);
    expect(first.onState).not.toHaveBeenCalled(); expect(second.onState).toHaveBeenCalledTimes(1);
    second.tracker.destroy(); window.dispatchEvent(new Event('openorigin:resume')); window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(60_000);
    expect(polls()).toHaveLength(1);
  });
});
