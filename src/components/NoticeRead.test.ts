import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticeReadProvider, useNoticeRead } from './NoticeRead';
import { parseMessageInbox } from '../lib/messages';
import MessageCenter from './MessageCenter';

const host = document.createElement('div');
const viewport = { current: host };
let root: Root;
let requests: { ids: string[]; action: string; signal: AbortSignal }[];
let ack: () => Promise<Response>;
const ok = async () => Response.json({ notice_unread: 1, unread: 1, staff_unread: 0 });
let pageSize = 3;
let offset = 0;
let tabsHeight = 0;
let token = 'unit-only-receipt';
const rect = (y: number, height: number) => new DOMRect(0, y, 340, height);
function html(view: string) {
  return '<meta name="csrf-token" content="' + token + '"><section data-notice-view="' + view + '">' +
    Array.from({ length: pageSize }, (_, i) =>
      '<article class="o-message-item is-unread" data-message-id="' + (101 + i) + '">' +
      '<h2><a href="/msg?id=700">通知 ' + i + '</a></h2><span class="o-message-unread">未读</span></article>').join('') + '</section>';
}
async function render(active = true, owner = 'alice', revision = 0, route = 'notifications') {
  const user = { name: owner, profileUrl: '/user?identity=' + owner };
  await act(async () => root.render(h(NoticeReadProvider, { owner, children: route === 'away' ? null :
    h(MessageCenter, { user, rootRef: viewport, active, refreshRevision: revision,
      initialKind: route === 'staff' ? 'staff' : 'notifications', onLogin() {}, onOpenThread() {} }) })));
}
const badges = () => host.querySelectorAll('.oo-inbox-unread').length;
const card = (id: number) => host.querySelector<HTMLButtonElement>('[data-notice-id="' + id + '"]')!;
async function wait(ms = 550) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      const data = init.body as FormData;
      requests.push({ ids: data.getAll('visible_ids[]').map(String), action: String(data.get('action')), signal: init.signal! });
      return ack();
    }
    return new Response(html(url.includes('view=staff') ? 'staff' : 'notifications'),
      { headers: { 'Content-Type': 'text/html' } });
  }));
  pageSize = 3; offset = 0; tabsHeight = 0; token = 'unit-only-receipt'; requests = []; ack = ok;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
    if (this === host) return rect(0, 235);
    if (this.matches('.oo-inbox-tabs')) return rect(0, tabsHeight);
    return rect((Number(this.dataset.noticeId) - 101) * (pageSize > 20 ? 8 : 100) - offset, pageSize > 20 ? 8 : 100);
  });
  document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('通知已读与帖子访问是两个独立动作', () => {
  it('吸顶分类栏下的部分通知不能算已读，重新露出后才回执', async () => {
    tabsHeight = 62;
    await render();
    await wait();
    expect(requests.map(x => x.ids)).toEqual([['102']]);
    expect(badges()).toBe(2);
    offset = -30;
    host.dispatchEvent(new Event('scroll')); await wait();
    expect(requests.map(x => x.ids)).toEqual([['102'], ['101']]);
  });

  it('只发送可见卡片，不将预载、部分露出、遮挡或后台页面标为已读', async () => {
    await render(false); await wait();
    expect(requests).toHaveLength(0);
    await render(); await wait(160);
    host.setAttribute('inert', ''); await wait(); host.removeAttribute('inert');
    expect(requests).toHaveLength(0);
    host.dispatchEvent(new Event('scroll')); await wait();
    expect(requests.map(x => x.ids)).toEqual([['101','102']]);
    expect(badges()).toBe(1);
    offset = 100; host.dispatchEvent(new Event('scroll')); await wait();
    expect(requests.map(x => x.ids)).toEqual([['101','102'],['103']]);
    expect(badges()).toBe(0);
  });
  it('快速点开共用同一帖子地址的通知，离开消息中心也不会中止回执；旧响应不能恢复红点', async () => {
    let resolve!: (r: Response) => void;
    ack = () => new Promise(done => { resolve = done; });
    await render();
    await act(async () => { card(102).click(); card(102).click(); });
    expect(requests.map(x => x.ids)).toEqual([['102']]);
    expect(badges()).toBe(3);
    await render(false, 'alice', 0, 'away');
    expect(requests[0].signal.aborted).toBe(false);
    await act(async () => resolve(await ok()));
    await render();
    expect(badges()).toBe(2); expect(card(102)).toBeNull();
    await render(true,'alice',1);
    expect(badges()).toBe(2); expect(card(101)).not.toBeNull();
  });
  it('账号切换取消旧请求，迟到的成功不会串到新账号', async () => {
    let resolve!: (r: Response) => void;
    ack = () => new Promise(done => { resolve = done; });
    await render(); await act(async () => card(101).click());
    await render(true, 'bob');
    expect(requests[0].signal.aborted).toBe(true);
    await act(async () => resolve(await ok()));
    expect(badges()).toBe(3);
    ack = ok;
    await act(async () => card(101).click());
    expect(badges()).toBe(2); expect(requests).toHaveLength(2);
  });
  it('通知与站务即使编号相同也分别确认', async () => {
    await render(); await act(async () => card(101).click());
    await render(true,'alice',0,'staff');
    expect(badges()).toBe(3);
    await act(async () => card(101).click());
    expect(requests.map(x => x.action)).toEqual(['notice_read_visible','staff_read_visible']);
  });
  it('失败不清未读，不无限重发；手动重试只重发失败的行', async () => {
    ack = async () => Response.json({ok:false}, {status:503});
    await render(); await act(async () => card(101).click());
    expect(badges()).toBe(3);
    await wait(); await wait(2500);
    expect(requests.map(x => x.ids)).toEqual([['101'],['102']]);
    expect(host.textContent).toContain('已读状态未同步');
    ack = ok;
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-inbox-error button')!.click());
    expect(requests.at(-1)?.ids).toEqual(['101','102']); expect(badges()).toBe(1);
    expect(host.textContent).not.toContain('已读状态未同步');
  });
  it('单次最多 20 条，响应全部确认后才去掉各自标记', async () => {
    pageSize = 23; await render(); await wait();
    expect(requests.map(x => x.ids.length)).toEqual([20,3]); expect(badges()).toBe(0);
  });
  it('会话过期时提示刷新，取得新页面后重新确认可见行', async () => {
    ack = async () => Response.json({ok:false}, {status:403});
    await render(); await wait();
    const reload = host.querySelector<HTMLButtonElement>('.oo-inbox-error button')!;
    expect(reload.textContent).toBe('刷新'); expect(badges()).toBe(3);
    token = 'refreshed-unit-token'; ack = ok;
    await act(async () => reload.click());
    await wait();
    expect(requests.map(x => x.ids)).toEqual([['101','102'], ['101','102']]);
    expect(badges()).toBe(1); expect(host.querySelector('.oo-inbox-error')).toBeNull();
  });
  it.each(['', 'short'])('缺少有效令牌时不提交、不误报登录过期：%s', async value => {
    token = value; await render(); await wait();
    await act(async () => card(101).click());
    expect(requests).toHaveLength(0); expect(badges()).toBe(3);
    expect(host.querySelector('.oo-inbox-error')).toBeNull();
  });

  it('分页重复通知优先使用有回执能力的页面，快速点击和可见回执合并', async () => {
    const unavailable = parseMessageInbox(html('notifications').replace(token, ''), 'notifications');
    const ready = parseMessageInbox(html('notifications'), 'notifications', '/notice?url=2');
    const pages = [unavailable, ready];
    function RepeatedRow() {
      const reads = useNoticeRead(viewport, true, pages);
      return h('button', { 'data-notice-id': '101', onClick: () => reads.open('101') }, reads.isRead('101') ? '已读' : '未读');
    }
    await act(async () => root.render(h(RepeatedRow)));
    await act(async () => { card(101).click(); card(101).click(); });
    await wait();
    expect(requests.map(x => x.ids)).toEqual([['101']]);
    expect(host.textContent).toBe('已读');
  });

  it.each([401, 403, 419])('明确过期 %i 后不再发送同一页的后续批次，刷新可继续', async status => {
    pageSize = 23;
    ack = async () => Response.json({ ok: false }, { status });
    await render(); await wait();
    await act(async () => card(123).click());
    expect(requests.map(x => x.ids.length)).toEqual([20]);
    expect(badges()).toBe(23);
    const reload = host.querySelector<HTMLButtonElement>('.oo-inbox-error button')!;
    expect(reload.textContent).toBe('刷新');
    token = 'new-test-token'; ack = ok;
    await act(async () => reload.click()); await wait();
    expect(requests.map(x => x.ids.length)).toEqual([20, 20, 3]);
    expect(badges()).toBe(0);
  });
});
