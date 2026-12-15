import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForumPage from './ForumPage';
import { appPageNoticeInbox, parseAppPage, type AppPageData } from '../lib/app-page';

const load = vi.hoisted(() => vi.fn());
vi.mock('../lib/app-page', async original => ({ ...await original<typeof import('../lib/app-page')>(), loadAppPage: load }));
vi.mock('konsta/react', () => ({ Button: ({ children, rounded: _rounded, tonal: _tonal, ...props }: ComponentProps<'button'> &
  { rounded?: boolean; tonal?: boolean }) => createElement('button', { type: 'button', ...props }, children) }));

const csrf = '<meta name="csrf-token" content="fixture-notice-csrf">';
const notifications = '<main data-notice-view="notifications"><article class="o-message-item is-unread" data-message-id="24">' +
  '<header><h2>新回复</h2><div><span class="o-message-unread">未读</span><time>昨日</time></div></header>' +
  '<div class="o-message-body">回复正文</div><div class="o-message-actions"><a href="/msg?id=305">查看帖子</a></div></article>' +
  '<article class="o-message-item is-just-read" data-message-id="25"><h2>历史回复</h2><span class="o-message-unread">已看</span></article>' +
  '<article hidden class="o-message-item is-unread" data-message-id="26"><h2>不显示</h2></article></main>';
const staff = '<main><article class="o-staff-detail" data-staff-unread="1" data-staff-message="17"><h2>站务通知</h2>' +
  '<div class="o-message-body"><p>站务正文</p><a href="/about">独立链接</a></div>' +
  '<form data-v2-form action="/actions/community" method="post"><input type="hidden" name="action" value="staff_message_read">' +
  '<input type="hidden" name="id" value="17"><button>标为已读</button></form>' +
  '<form action="/notice" method="get"><button>返回通知</button></form></article></main>';
const path = '/notice?kind=reply&read=no';
const staffPath = '/notice?view=staff&id=17';
const fetchMock = vi.fn(), navigate = vi.fn();
const ack = () => new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
const body = (index = 0) => fetchMock.mock.calls[index][1].body as FormData;
const user = { name: '模拟用户', profileUrl: '/user?identity=fixture' };
let root: Root, host: HTMLDivElement;
async function mount(page: AppPageData, active = true) {
  load.mockResolvedValue(page);
  await act(async () => root.render(createElement(ForumPage, { path: page.sourcePath, user, onBack: vi.fn(),
    onNavigate: navigate, onLogin: vi.fn(), onDownload: vi.fn(), active })));
}
async function click(selector: string) { await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()); }

beforeEach(() => {
  vi.useFakeTimers(); load.mockReset(); fetchMock.mockReset(); navigate.mockReset();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('分类筛选页和站务详情的已读回执', () => {
  it('只保留实际渲染的站点消息 ID，令牌不进入页面数据或副本', () => {
    const page = parseAppPage(csrf + notifications, path);
    const inbox = appPageNoticeInbox(page);
    expect(inbox?.kind).toBe('notifications');
    expect(inbox?.items.map(item => [item.messageId, item.unread])).toEqual([['24', true], ['25', false]]);
    expect(inbox?.readToken).toBe('fixture-notice-csrf');
    expect(JSON.stringify(page)).not.toContain('fixture-notice-csrf');
    expect(appPageNoticeInbox({ ...page })).toBeUndefined();
    expect(appPageNoticeInbox(parseAppPage(csrf + notifications, '/notice?view=letters'))).toBeUndefined();
    expect(appPageNoticeInbox(parseAppPage(csrf + notifications, '/account'))).toBeUndefined();
  });

  it('快速打开先发送单条已读再跳转，失败保留未读，重试确认后才清除', async () => {
    fetchMock.mockRejectedValueOnce(new Error('fixture')).mockResolvedValueOnce(ack());
    await mount(parseAppPage(csrf + notifications, path));
    expect(host.querySelectorAll('[data-notice-id]')).toHaveLength(1);
    await click('button[data-notice-id="24"]');
    expect(fetchMock.mock.invocationCallOrder[0]).toBeLessThan(navigate.mock.invocationCallOrder[0]);
    expect(navigate).toHaveBeenCalledWith('/msg?id=305');
    expect(body().get('action')).toBe('notice_read_visible');
    expect(body().getAll('visible_ids[]')).toEqual(['24']);
    expect(host.textContent).toContain('已读状态未同步');
    expect(host.querySelector('.oo-inbox-unread')).not.toBeNull();
    await click('.oo-forum-error button');
    expect(body(1).getAll('visible_ids[]')).toEqual(['24']);
    expect(host.querySelector('.oo-inbox-unread, [data-notice-id], .is-unread')).toBeNull();
    expect(host.textContent).not.toContain('未读');
  });

  it('站务详情始终不显示手动已读，进入视口才同步，保留其他按钮', async () => {
    fetchMock.mockResolvedValueOnce(ack());
    const page = parseAppPage(csrf + staff, staffPath);
    await mount(page, false);
    expect(host.textContent).not.toContain('标为已读');
    expect(host.textContent).toContain('站务正文');
    for (const el of host.querySelectorAll('.oo-forum-scroll, [data-notice-id]')) {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 240));
    }
    await act(async () => vi.advanceTimersByTimeAsync(900));
    expect(fetchMock).not.toHaveBeenCalled();
    await mount(page);
    await act(async () => vi.advanceTimersByTimeAsync(900));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(body().get('action')).toBe('staff_read_visible');
    expect(body().getAll('visible_ids[]')).toEqual(['17']);
    expect(host.textContent).not.toContain('标为已读');
    expect(host.textContent).toContain('返回通知');
    expect(host.textContent).toContain('独立链接');
  });

  it('全量与逐条已读均不显示，只有可见通知自动回执，其他动作保留', async () => {
    const form = (action: string, label: string, id = '') =>
      '<form data-v2-form action="/actions/community" method="post"><input type="hidden" name="action" value="' + action + '">' +
      (id ? '<input type="hidden" name="id" value="' + id + '">' : '') + '<button>' + label + '</button></form>';
    const row = (id: string) => '<article class="o-message-item is-unread" data-message-id="' + id + '">' +
      '<h2>通知 ' + id + '</h2><p>仅本条正文</p><footer class="o-message-actions">' +
      form('message_read', '标为已读', id) + '<a href="/msg?id=305">查看帖子</a></footer></article>';
    const page = parseAppPage(csrf + '<main data-notice-view="notifications"><div class="o-message-tools">' +
      form('message_read', '全部标为已读') + form('staff_message_read', '') + form('message_preferences', '修改偏好') +
      '</div>' + row('31') + row('32') + '</main>', '/notice');
    fetchMock.mockResolvedValueOnce(ack());
    await mount(page);
    expect(host.textContent).not.toContain('标为已读');
    expect(host.textContent).toContain('修改偏好');
    expect(host.textContent).toContain('通知 31');
    expect(host.querySelectorAll('[data-notice-id]')).toHaveLength(2);
    for (const el of host.querySelectorAll<HTMLElement>('.oo-forum-scroll, [data-notice-id]')) {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, el.dataset.noticeId === '32' ? 400 : 0, 300, 240));
    }
    await act(async () => vi.advanceTimersByTimeAsync(900));
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(body().get('action')).toBe('notice_read_visible');
    expect(body().getAll('visible_ids[]')).toEqual(['31']);
    expect(host.querySelector('[data-notice-id="32"]')).not.toBeNull();
    expect(host.textContent).toContain('仅本条正文');
    expect(host.textContent).not.toContain('标为已读');
  });

  it('没有令牌也不降级到手动或整页已读，混合表单仅保留其他操作', async () => {
    const mixed = '<form method="post" action="/actions/community">' +
      '<button name="action" value="message_read">标为已读</button>' +
      '<button name="action" value="message_archive">归档</button></form>';
    await mount(parseAppPage(staff.replace('</article>', mixed + '</article>'), staffPath));
    expect(host.textContent).not.toContain('标为已读');
    expect(host.textContent).toContain('归档');
    expect(host.textContent).toContain('返回通知');
    expect(host.querySelector('[data-notice-id="17"]')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('缺令牌仅保留原操作，不向服务器发送请求', async () => {
    await mount(parseAppPage(notifications, path));
    await click('button[data-notice-id="24"]');
    expect(navigate).toHaveBeenCalledWith('/msg?id=305');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('已读状态未同步');
  });
});


describe('站务案件提醒不再误导到空列表', () => {
  const row = (href: string, id: number, time: string) =>
    '<article class="o-message-item" data-message-id="' + id + '"><header><h2>本人站务案件有更新</h2><time>' + time +
    '</time></header><div class="o-message-actions"><a href="' + href + '">查看详情 →</a></div></article>';
  it('18:04 和 18:03 只有处置列表时分别查看本条，绝不跳到全站公告', async () => {
    const first = row('/account?view=cases', 54, '12-15 18:04').replace('o-message-item', 'o-message-item is-unread');
    const second = row('/account?view=cases', 55, '12-15 18:03').replace('o-message-item', 'o-message-item is-unread');
    fetchMock.mockResolvedValue(ack());
    await mount(parseAppPage(csrf + '<main data-notice-view="notifications">' + first + second + '</main>', '/notice'));
    const cards = host.querySelectorAll('.oo-case-update');
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain('12-15 18:04');
    expect(cards[1].textContent).toContain('12-15 18:03');
    expect(host.textContent).not.toMatch(/查看详情|查看站务通知|按时间/);
    await click('.oo-case-main');
    expect(body().get('action')).toBe('notice_read_visible');
    expect(body().getAll('visible_ids[]')).toEqual(['54']);
    expect(cards[0].textContent).toContain('通知编号 #54');
    expect(cards[1].textContent).not.toContain('通知编号');
    await act(async () => cards[1].querySelector<HTMLButtonElement>('.oo-case-main')!.click());
    expect(body(1).getAll('visible_ids[]')).toEqual(['55']);
    expect(cards[1].textContent).toContain('通知编号 #55');
    expect(navigate).not.toHaveBeenCalled();
    await click('.oo-case-secondary');
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/account?view=cases');
  });

  it('具体站务详情仍可直达并保留编号', async () => {
    await mount(parseAppPage('<main data-notice-view="notifications">' +
      row('?view=staff&amp;id=701', 55, '12-15 18:03') + '</main>', '/notice'));
    await click('.oo-case-main');
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/notice?view=staff&id=701');
  });

  it('有具体案件的链接直接保留参数与锚点', async () => {
    await mount(parseAppPage('<main data-notice-view="notifications">' +
      row('/account?view=cases&amp;case=37#case-37', 82, '18:04') + '</main>', '/notice'));
    await click('.oo-case-main');
    expect(navigate).toHaveBeenCalledWith('/account?view=cases&case=37#case-37');
  });

  it('处置记录为空时仅保留论坛空态，不能引向公告页', async () => {
    await mount(parseAppPage('<main><h2>处置与申诉</h2><div class="o-account-empty"><p>目前没有处置或申诉记录</p></div></main>', '/account?view=cases'));
    expect(host.textContent).toContain('目前没有处置或申诉记录');
    expect(host.textContent).not.toMatch(/站务通知|按时间/);
  });

  it.each(['o-message-item', 'o-staff-detail'])('请求指定通知却返回 12-11 的旧公告时不展示、不标读：%s', async className => {
    const wrong = '<main data-notice-view="staff"><article class="' + className +
      '" data-staff-unread="1" data-staff-message="99" data-message-id="99"><h2>全额补偿通告</h2><time>12-11 21:56</time></article></main>';
    const page = parseAppPage(csrf + wrong, '/notice?view=staff&id=701');
    expect(appPageNoticeInbox(page)).toBeUndefined();
    await mount(page);
    expect(host.textContent).toContain('未找到这条通知的详情');
    expect(host.textContent).not.toMatch(/全额补偿通告|12-11/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
