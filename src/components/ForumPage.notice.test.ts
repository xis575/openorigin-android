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

  it('站务详情进入视口才同步，确认后仅隐藏对应的单项已读表单', async () => {
    fetchMock.mockResolvedValueOnce(ack());
    const page = parseAppPage(csrf + staff, staffPath);
    await mount(page, false);
    expect(host.textContent).toContain('标为已读');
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

  it('缺令牌仅保留原操作，不向服务器发送请求', async () => {
    await mount(parseAppPage(notifications, path));
    await click('button[data-notice-id="24"]');
    expect(navigate).toHaveBeenCalledWith('/msg?id=305');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain('已读状态未同步');
  });
});
