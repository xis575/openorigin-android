import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostReader from './PostReader';
import { loadPost, type ReaderPost } from '../lib/post';
import { openAppPage } from '../lib/native';

vi.mock('../lib/post', () => ({ loadPost: vi.fn() }));
vi.mock('../lib/native', async (original) => ({ ...await original<typeof import('../lib/native')>(), openAppPage: vi.fn(), openForumPage: vi.fn(), shareForumPage: vi.fn() }));
vi.mock('konsta/react', async () => {
  const React = await import('react');
  return { Button: ({ children, rounded: _rounded, tonal: _tonal, inline: _inline, clear: _clear, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean; inline?: boolean; clear?: boolean }) => React.createElement('button', { type: 'button', ...props }, children) };
});

// These UI checks use the real action parser and submitter with synthetic HTML and mocked HTTP.
const csrf = 'test-only-csrf-123456789';
const html = `<meta name="csrf-token" content="${csrf}"><details class="o-account"></details>
<article class="o-op-card">${['react', 'bookmark'].map((action) => `<form data-v2-form action="/actions/community"><input name="action" value="${action}"><input name="id" value="42"><input name="desired_state" value="1"><input name="expected_visibility_version" value="7"><button type="submit" aria-pressed="false">操作</button></form>`).join('')}</article>
<div data-topic-rating data-mode="member" data-topic="42" data-visibility="7" data-my-score="0"><strong data-star-avg>4.0</strong><span data-star-cnt>2人评分</span><button data-star="1">1星</button></div>
<form data-v2-form data-reply-compose action="/actions/community"><input name="action" value="site_reply"><input name="id" value="42"><input name="parent_id" value="0"><input name="quote_type" value=""><input name="quote_id" value="0"><input name="operation_id" value="test-only-operation"><textarea name="reply" maxlength="500"></textarea><button type="submit" disabled>发表</button></form>
<article class="o-reply" id="reply-17"><button data-reply-to="17" data-parent="10" data-quote-type="reply" data-reply-label="回复小明">回复</button></article>`;
const post: ReaderPost = { status: 'ready', sourcePath: '/msg?id=42', id: '42', title: '测试帖子', author: '作者', html: '<p>测试正文</p>', tags: [], attachments: [], repliesKnown: true, commentsNeedLogin: false, likes: '2', replies: [{ id: 'reply-17', author: '小明', html: '<p>一条讨论</p>', nested: false, href: '/msg?id=42#reply-17' }] };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn<typeof fetch>();
const onLogin = vi.fn();
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  vi.mocked(loadPost).mockResolvedValue(post);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_input, options) => {
    if (options?.method === 'POST') throw new Error('Every write response must be explicitly mocked by its test');
    return new Response(html, { headers: { 'Content-Type': 'text/html' } });
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(guest = false) {
  await act(async () => root.render(createElement(PostReader, { path: '/msg?id=42', user: guest ? null : { name: '测试账号', profileUrl: '/user?identity=test' }, onBack: vi.fn(), onLogin })));
}
function button(label: string) {
  const found = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
async function click(target: HTMLButtonElement) { await act(async () => target.click()); }
async function draft(value: string) {
  const input = host.querySelector<HTMLTextAreaElement>('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function posts() { return fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST'); }

describe('帖子互动界面与真实协议集成', () => {
  it('游客使用应用内登录回调，不发送互动请求或跳到网页', async () => {
    await render(true);
    await click(button('点赞帖子'));
    expect(onLogin).toHaveBeenCalledOnce();
    expect(posts()).toHaveLength(0);
    expect(openAppPage).not.toHaveBeenCalled();
  });

  it('快速重复点赞只提交一次，只有明确确认后才改变选中状态和数量', async () => {
    await render();
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const like = button('点赞帖子');
    await act(async () => { like.click(); like.click(); });
    expect(posts()).toHaveLength(1);
    expect(like.getAttribute('aria-pressed')).toBe('false');
    expect(like.disabled).toBe(true);
    await act(async () => finish(json({ active: true, count: 3, message: '已点赞' })));
    expect(button('点赞帖子').getAttribute('aria-pressed')).toBe('true');
    expect(button('点赞帖子').textContent).toBe('3');
    expect(openAppPage).not.toHaveBeenCalled();
  });

  it('底栏只在撰写回复期间隐藏，收起后恢复继续编辑入口', async () => {
    await render();
    const toolbar = host.querySelector<HTMLElement>('.oo-reader-bottom')!;
    const entry = toolbar.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!;
    expect(toolbar.hidden).toBe(false);
    await click(entry);
    expect(toolbar.hidden).toBe(true);
    expect(host.querySelector('.oo-reader-compose-actions button[type=submit]')).not.toBeNull();
    await draft('保留我的草稿');
    await click(button('收起编辑区'));
    expect(toolbar.hidden).toBe(false);
    expect(entry.textContent).toBe('继续编辑');
    await click(entry);
    expect(toolbar.hidden).toBe(true);
    expect(host.querySelector('textarea')?.value).toBe('保留我的草稿');
  });

  it('回复评论、取消引用都不显示底栏，空输入返回时恢复', async () => {
    await render();
    const toolbar = host.querySelector<HTMLElement>('.oo-reader-bottom')!;
    await click(host.querySelector<HTMLButtonElement>('.oo-reply-write')!);
    expect(toolbar.hidden).toBe(true);
    expect(host.querySelector('.oo-reader-action-panel')?.textContent?.match(/回复小明/g)).toHaveLength(1);
    await click(host.querySelector<HTMLButtonElement>('.oo-reader-quote-target button')!);
    expect(document.activeElement).toBe(host.querySelector('.oo-reader-compose-fields textarea'));
    expect(host.querySelector('.oo-reader-quote-target')).toBeNull();
    expect(toolbar.hidden).toBe(true);
    await act(async () => window.dispatchEvent(new Event('openorigin:back', { cancelable: true })));
    expect(host.querySelector('.oo-reader-action-panel')).toBeNull();
    expect(toolbar.hidden).toBe(false);
  });

  it('空引用收起后不会误回上一位；有文字的引用随草稿一并保留', async () => {
    await render();
    const quote = host.querySelector<HTMLButtonElement>('.oo-reply-write')!;
    const entry = host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!;
    await click(quote);
    await click(button('收起编辑区'));
    await click(entry);
    expect(host.querySelector('.oo-reader-quote-target')).toBeNull();
    await click(button('收起编辑区'));
    await click(quote);
    await draft('这一条继续回复小明');
    await click(button('收起编辑区'));
    await click(entry);
    expect(host.querySelector('.oo-reader-quote-target')?.textContent).toContain('回复小明');
    expect(host.querySelector('textarea')?.value).toBe('这一条继续回复小明');
    expect(posts()).toHaveLength(0);
  });

  it('收起过渡中立即重开：取消退出，不丢草稿也不误发', async () => {
    await render();
    const open = host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!;
    await click(open);
    await draft('尚未发送');
    const panel = host.querySelector<HTMLElement>('.oo-reader-action-panel')!;
    const exit = { cancel: vi.fn(), onfinish: () => {} };
    Object.defineProperty(panel, 'animate', { value: () => exit });
    await click(button('收起编辑区'));
    expect(panel.inert).toBe(true);
    expect(open.closest('footer')?.hidden).toBe(true);
    await click(host.querySelector<HTMLButtonElement>('.oo-reply-write')!);
    expect(exit.cancel).toHaveBeenCalledOnce();
    await act(async () => exit.onfinish());
    expect(panel.inert).toBe(false);
    expect(host.querySelector('textarea')?.value).toBe('尚未发送');
    expect(posts()).toHaveLength(0);
  });

  it('引用回复采用页面目标；权限失败保留输入，显式刷新也不丢草稿', async () => {
    await render();
    await click(Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-reader-reply-main button')).find((item) => item.textContent === '回复')!);
    expect(host.querySelector('.oo-reader-action-panel')?.textContent).toContain('回复小明');
    await draft('保留这段回复');
    await click(button('收起编辑区'));
    await click(host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!);
    expect(host.querySelector('.oo-reader-quote-target')?.textContent).toContain('回复小明');
    fetchMock.mockResolvedValueOnce(json({ error: '页面校验已失效' }, 403));
    await act(async () => host.querySelector<HTMLFormElement>('.oo-reader-action-panel form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const data = posts()[0][1]!.body as FormData;
    expect(data.get('action')).toBe('site_reply');
    expect(data.get('reply')).toBe('保留这段回复');
    expect(data.get('parent_id')).toBe('10');
    expect(data.get('quote_type')).toBe('reply');
    expect(data.get('quote_id')).toBe('17');
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('保留这段回复');
    expect(host.querySelector('.oo-reader-action-error')?.textContent).toContain('页面校验已失效');
    expect(host.querySelector<HTMLElement>('.oo-reader-bottom')?.hidden).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    const refresh = Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-reader-action-error button')).find((item) => item.textContent === '刷新核对')!;
    await click(refresh);
    expect(posts()).toHaveLength(1);
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('保留这段回复');
  });

  it('评分选择只作为待提交值，确认响应才更新底栏评分', async () => {
    await render();
    await click(button('评分帖子'));
    expect(host.querySelector<HTMLElement>('.oo-reader-bottom')?.hidden).toBe(false);
    await click(button('5 星'));
    expect(button('评分帖子').textContent).toBe('评分');
    fetchMock.mockResolvedValueOnce(json({ summary: { my_score: 5, avg: 4.5, count: 3, dist: { 5: 2 } } }));
    await click(Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-reader-rating-actions button')).find((item) => item.textContent === '确认评分')!);
    expect((posts()[0][1]!.body as FormData).get('score')).toBe('5');
    expect(button('评分帖子').textContent).toBe('5星');
    expect(host.querySelector('.oo-reader-action-panel')).toBeNull();
  });

  it('图片按钮只在原表单开放上传时显示，回复在当前App编辑区完成', async () => {
    await render();
    await click(host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!);
    await draft('尚未发表的内容');
    expect(host.querySelector('.oo-reader-compose-actions')?.textContent).not.toContain('图文回复');
    expect(host.querySelector<HTMLInputElement>('input[type=file]')).not.toBeNull();
    expect(openAppPage).not.toHaveBeenCalled();
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('尚未发表的内容');
    expect(posts()).toHaveLength(0);
  });

  it('Android 返回先收起，再返回才询问；继续编辑会恢复原引用、文字、选区及焦点', async () => {
    const onBack = vi.fn();
    const back = () => act(async () => { window.dispatchEvent(new Event('openorigin:back', { cancelable: true })); });
    await act(async () => root.render(createElement(PostReader, { path: '/msg?id=42', user: { name: '测试账号', profileUrl: '/user?identity=test' }, onBack, onLogin })));
    await click(host.querySelector<HTMLButtonElement>('.oo-reply-write')!);
    await draft('不要丢失');
    const textarea = host.querySelector('textarea')!;
    textarea.setSelectionRange(1, 3, 'backward');
    textarea.scrollTop = 20;
    await back();
    expect(onBack).not.toHaveBeenCalled();
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(host.querySelector('textarea')).toBeNull();
    expect(host.querySelector('.oo-reader-reply-entry')?.textContent).toBe('继续编辑');
    await back();
    const dialog = host.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('离开当前帖子');
    expect(onBack).not.toHaveBeenCalled();
    await click(dialog.querySelector('button')!);
    const resumed = host.querySelector('textarea')!;
    expect(document.activeElement).toBe(resumed);
    expect(resumed.value).toBe('不要丢失');
    expect([resumed.selectionStart, resumed.selectionEnd, resumed.selectionDirection, resumed.scrollTop]).toEqual([1, 3, 'backward', 20]);
    expect(host.querySelector('.oo-reader-quote-target')?.textContent).toContain('回复小明');
    await back(); await back();
    await click(host.querySelector<HTMLButtonElement>('[role=dialog] button:last-child')!);
    expect(onBack).toHaveBeenCalledOnce();
    expect(posts()).toHaveLength(0);
  });
});
