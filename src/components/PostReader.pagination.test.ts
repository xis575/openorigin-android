import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostReader from './PostReader';

vi.mock('konsta/react', async () => {
  const React = await import('react');
  return { Button: ({ children, rounded: _rounded, tonal: _tonal, inline: _inline, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean; inline?: boolean }) => React.createElement('button', { type: 'button', ...props }, children) };
});

const page = (ids: number[], next?: number, omitted = false) => `<article class="o-op-card"><header class="o-post-header"><h1>分页测试</h1></header>${omitted ? '<div class="o-op-page-banner">当前正在查看留言第 2 / 3 页（已隐藏楼主正文）<a href="?id=42">← 返回第 1 页查看楼主正文</a></div>' : '<div class="o-op-body"><div class="o-content">正文</div></div>'}</article>
  <section id="post-comments">${ids.map(id => `<article class="o-reply" id="reply-${id}"><div class="o-reply-body-col"><header class="o-reply-head"><span class="o-reply-author-name">成员${id}</span></header><div class="o-content">讨论${id}</div><button data-reply-to="${id}" data-parent="10" data-quote-type="reply" data-reply-label="回复成员${id}">回复</button></div></article>`).join('')}
  ${next ? `<nav class="o-pagination" aria-label="留言分页"><a href="?id=42&amp;reply_page=${next}#post-comments" rel="next">下一页 ›</a></nav>` : ''}</section>`;
const memberPage = (ids: number[], next?: number, omitted = false, version = '7', draft = 'fixture-paged-image-draft', operation = 'fixture-original-operation') => `<meta name="csrf-token" content="fixture-pagination-csrf"><details class="o-account"></details>${page(ids, next, omitted)}
  <form data-reply-compose data-v2-form action="/actions/community"><input name="action" value="site_reply"><input name="id" value="42"><input name="parent_id" value="0"><input name="quote_type" value=""><input name="quote_id" value="0"><input name="expected_visibility_version" value="${version}"><input name="image_draft" value="${draft}"><input name="operation_id" value="${operation}"><textarea name="reply" maxlength="500"></textarea><button type="submit">发表</button></form>`;
const response = (html: string) => new Response(html, { headers: { 'Content-Type': 'text/html' } });
const fetchMock = vi.fn<typeof fetch>();
const onLogin = vi.fn();
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  fetchMock.mockReset(); onLogin.mockReset();
  fetchMock.mockResolvedValueOnce(response(page([1], 2)));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function render(path = '/msg?id=42#post-comments', member = false, active = true, online = true) {
  await act(async () => root.render(createElement(PostReader, { path, active, online, user: member ? { name: '合成账号', profileUrl: '/user?identity=fixture' } : null, onBack: vi.fn(), onLogin })));
}
function approachTail() {
  const root = host.querySelector<HTMLElement>('.oo-reader-scroll')!;
  Object.defineProperties(root, {
    clientHeight: { value: 550, configurable: true },
    scrollHeight: { value: 1050, configurable: true },
  });
  root.scrollTop = 285;
  root.dispatchEvent(new Event('scroll'));
}
const tail = () => host.querySelector('.oo-reader-replies .oo-feed-tail');
const rows = () => Array.from(host.querySelectorAll('[data-reply-anchor]')).map(row => row.getAttribute('data-reply-anchor'));

describe('评论分页的实际解析与交互', () => {
  it('连续滚动只加载一次，追加去重且不再跳回讨论顶部', async () => {
    await render();
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    let finish!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const firstRequests = fetchMock.mock.calls.length;
    await act(async () => { approachTail(); approachTail(); });
    expect(fetchMock.mock.calls.length - firstRequests).toBe(1);
    expect(fetchMock.mock.lastCall?.[0]).toBe('/forum/msg?id=42&reply_page=2');
    await act(async () => finish(response(page([1, 2], undefined, true))));
    expect(rows()).toEqual(['reply-1', 'reply-2']);
    expect(tail()).toBeNull();
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('切回前台保留正在加载和已追加的讨论，不重复定位；仍可主动刷新', async () => {
    await render();
    let finish!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => approachTail());
    const scroll = host.querySelector<HTMLElement>('.oo-reader-scroll')!;
    scroll.scrollTop = 560;
    const resume = () => act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    await resume();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => finish(response(page([2], undefined, true))));
    await resume();
    expect(rows()).toEqual(['reply-1', 'reply-2']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(HTMLElement.prototype.scrollTo).toHaveBeenCalledTimes(1);
    expect(scroll.scrollTop).toBe(560);
    const body = host.querySelector('.oo-reader-body');
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="更多帖子操作"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-menu button')!.click());
    expect(host.querySelector('.oo-reader-body')).toBe(body);
    expect(rows()).toEqual(['reply-1', 'reply-2']);
    expect(scroll.getAttribute('aria-busy')).toBe('true');
    expect(HTMLElement.prototype.scrollTo).toHaveBeenCalledTimes(1);
    await act(async () => finish(response(page([3]))));
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(rows()).toEqual(['reply-3']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(['过期', '拒绝'])('刷新期间冻结旧附件和追加讨论，权限%s后不再展示原帖内容', async failure => {
    const attachment = '<section class="o-attachment-list"><div class="o-attach-card"><b class="o-attach-name">notes.zip</b><a class="o-attach-dl-btn" href="/attachment?id=42">查看附件</a></div></section>';
    fetchMock.mockReset().mockResolvedValueOnce(response(memberPage([1], 2).replace('</article>', attachment + '</article>')));
    await render(undefined, true);
    const file = host.querySelector<HTMLButtonElement>('.oo-reader-attachment')!;
    expect(file.disabled).toBe(false);
    let finish!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="更多帖子操作"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-menu button')!.click());
    expect(host.textContent).toContain('正文');
    expect(file.disabled).toBe(true);
    await act(async () => approachTail());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!.disabled).toBe(true);
    await act(async () => finish(failure === '过期' ? response('<body data-page="login"></body>') : new Response('', { status: 403 })));
    expect(host.querySelector('.oo-reader-post')).toBeNull();
    expect(rows()).toHaveLength(0);
    expect(host.textContent).toContain(failure === '过期' ? '登录后继续阅读' : '403');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('同帖退出账号时不在重读期间展示之前的正文', async () => {
    fetchMock.mockReset().mockResolvedValueOnce(response(memberPage([1])));
    await render(undefined, true);
    let finish!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render();
    expect(host.querySelector('.oo-reader-post')).toBeNull();
    await act(async () => finish(response('<body data-page="login"></body>')));
    expect(host.textContent).toContain('登录后继续阅读');
  });

  it('切回前台仍可恢复网络失败的帖子，恢复后不再重复请求', async () => {
    fetchMock.mockReset().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(response(page([4])));
    await render();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('网络');
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(rows()).toEqual(['reply-4']);
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('加载失败在讨论区就地重试，保留已有讨论且不重读正文', async () => {
    await render();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await act(async () => approachTail());
    const discussion = host.querySelector<HTMLElement>('.oo-reader-replies')!;
    expect(discussion.querySelector('[role="alert"]')?.textContent).toContain('网络');
    expect(rows()).toEqual(['reply-1']);
    await act(async () => approachTail());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(response(page([2], undefined, true)));
    await act(async () => discussion.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    expect(fetchMock.mock.lastCall?.[0]).toBe('/forum/msg?id=42&reply_page=2');
    expect(rows()).toEqual(['reply-1', 'reply-2']);
    expect(discussion.querySelector('[role="alert"]')).toBeNull();
  });

  it('分页时登录过期有明确登录入口，保留已经加载的正文和讨论', async () => {
    await render();
    fetchMock.mockResolvedValueOnce(response('<body data-page="login"><form action="/actions/login"></form></body>'));
    await act(async () => approachTail());
    const discussion = host.querySelector<HTMLElement>('.oo-reader-replies')!;
    expect(discussion.querySelector('[role="alert"]')?.textContent).toContain('登录');
    const login = Array.from(discussion.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('登录后继续加载'));
    expect(login).toBeDefined();
    await act(async () => login!.click());
    expect(onLogin).toHaveBeenCalledOnce();
    expect(rows()).toEqual(['reply-1']);
    expect(host.querySelector('.oo-reader-post')?.textContent).toContain('正文');
  });

  it('换帖后旧的分页响应不会追加到新帖', async () => {
    await render();
    let finish!: (value: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => approachTail());
    fetchMock.mockResolvedValueOnce(response(page([9])));
    await render('/msg?id=43');
    await act(async () => finish(response(page([2]))));
    expect(rows()).toEqual(['reply-9']);
  });

  it('省略主楼的后续页加载后能直接引用回复，保留已有输入和原操作字段', async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(response(memberPage([1], 2)))
      .mockResolvedValueOnce(response(memberPage([2], undefined, true, '7', 'fixture-paged-image-draft', 'fixture-page-operation')));
    await render(undefined, true);
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!.click());
    const textarea = host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '已有未发表输入'); textarea.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => approachTail());
    expect(rows()).toEqual(['reply-1', 'reply-2']);
    expect(host.querySelector('.oo-reader-post')?.textContent).toContain('正文');
    expect(host.querySelector('.oo-reader-post')?.textContent).not.toContain('查看主楼正文');
    await act(async () => host.querySelector<HTMLButtonElement>('[data-reply-anchor="reply-2"] footer button')!.click());
    expect(host.querySelector('.oo-reader-quote-target')?.textContent).toContain('回复成员2');
    expect(textarea.value).toBe('已有未发表输入');
    const originalBody = host.querySelector('.oo-reader-body');
    let finish!: (value: Response) => void;
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, location: '/msg?id=42#reply-3' }), { headers: { 'Content-Type': 'application/json' } }))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => host.querySelector<HTMLFormElement>('.oo-reader-action-panel form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(host.querySelector('.oo-reader-body')).toBe(originalBody);
    await act(async () => finish(response(memberPage([1, 2, 3]))));
    expect(rows()).toEqual(['reply-1', 'reply-2', 'reply-3']);
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
    const writes = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST');
    expect(writes).toHaveLength(1);
    const fields = writes[0][1]!.body as FormData;
    expect(fields.get('parent_id')).toBe('10'); expect(fields.get('quote_type')).toBe('reply'); expect(fields.get('quote_id')).toBe('2');
    expect(fields.get('reply')).toBe('已有未发表输入'); expect(fields.get('operation_id')).toBe('fixture-original-operation');
  });

  it('分页仅重新分配图片草稿时，文字和回复按钮可用且不打扰阅读', async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(response(memberPage([1], 2)))
      .mockResolvedValueOnce(response(memberPage([2], undefined, true, '7', 'changed-draft')));
    await render(undefined, true);
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!.click());
    const textarea = host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '正在编辑'); textarea.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => approachTail());
    expect(host.querySelector('.oo-reader-action-error')).toBeNull();
    expect(textarea.value).toBe('正在编辑');
    expect(host.querySelector<HTMLButtonElement>('.oo-reader-compose-actions button[type="submit"]')!.disabled).toBe(false);
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('后续页的权限版本变化时保留输入并明确要求刷新核对', async () => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(response(memberPage([1], 2)))
      .mockResolvedValueOnce(response(memberPage([2], undefined, true, '8', 'fixture-paged-image-draft')));
    await render(undefined, true);
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!.click());
    const textarea = host.querySelector<HTMLTextAreaElement>('[aria-label="回复内容"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '必须保留'); textarea.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => approachTail());
    expect(host.querySelector('.oo-reader-action-error')?.textContent).toContain('刷新核对');
    expect(textarea.value).toBe('必须保留');
    expect(host.querySelector<HTMLButtonElement>('.oo-reader-compose-actions button[type="submit"]')!.disabled).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="收起编辑区"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="关闭互动提示"]')!.click());
    await act(async () => host.querySelector<HTMLButtonElement>('.oo-reader-reply-entry')!.click());
    expect(host.querySelector('textarea')?.value).toBe('必须保留');
    expect(host.querySelector('.oo-reader-action-error')?.textContent).toContain('刷新核对');
    expect(host.querySelector<HTMLButtonElement>('.oo-reader-compose-actions button[type="submit"]')!.disabled).toBe(true);
    expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
  });

  it('可见页尾自动续页，重复页链接或锚点变化不会产生请求循环', async () => {
    let enter = () => {};
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private cb: IntersectionObserverCallback, private opts: IntersectionObserverInit) {}
      observe(target: HTMLElement) {
        if (!target.matches('.oo-feed-tail')) return;
        expect(this.opts.root).toBe(host.querySelector('.oo-reader-scroll'));
        expect(this.opts.rootMargin).toBe('0px 0px 480px 0px');
        enter = () => this.cb([{ target, isIntersecting: true } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      disconnect() {}
    });
    await render();
    expect(host.textContent).not.toMatch(/加载更多|更多讨论/);
    fetchMock.mockResolvedValueOnce(response(page([1, 2], 2, true).replace('#post-comments', '#another')));
    await act(async () => { enter(); enter(); });
    expect(rows()).toEqual(['reply-1', 'reply-2']);
    expect(tail()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('离线、被遮挡和后台停止续页，恢复后自动填满较短的页面', async () => {
    await render(undefined, false, true, false);
    await act(async () => approachTail());
    await render(undefined, false, false, true);
    await act(async () => approachTail());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(response(page([2], undefined, true)));
    await render();
    expect(rows()).toEqual(['reply-1', 'reply-2']);
  });

  it('只在讨论末页静默合并新回复，保留首楼、引用编辑框和滚动位置', async () => {
    vi.useFakeTimers();
    fetchMock.mockReset().mockResolvedValueOnce(response(memberPage([1], 2)))
      .mockResolvedValueOnce(response(memberPage([2], undefined, true)))
      .mockResolvedValueOnce(response(memberPage([2, 3], undefined, true)));
    await render(undefined, true);
    await act(async () => approachTail());
    const first = host.querySelector('.oo-reader-reply');
    const root = host.querySelector<HTMLElement>('.oo-reader-scroll')!;
    await act(async () => host.querySelector<HTMLButtonElement>('[data-reply-anchor="reply-2"] footer button')!.click());
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '草稿'); textarea.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(rows()).toEqual(['reply-1', 'reply-2', 'reply-3']);
    expect(fetchMock.mock.lastCall?.[0]).toBe('/forum/msg?id=42&reply_page=2');
    expect(host.querySelector('.oo-reader-reply')).toBe(first);
    expect(root.scrollTop).toBe(285);
    expect(textarea.value).toBe('草稿');
    expect(host.querySelector('.oo-reader-quote-target')?.textContent).toContain('回复成员2');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('静默刷新失败不打断，自动退避；退后台后丢弃迟到响应', async () => {
    vi.useFakeTimers();
    let finish!: (value: Response) => void;
    fetchMock.mockReset().mockResolvedValueOnce(response(page([1]))).mockRejectedValueOnce(new TypeError('offline'))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await render(undefined, false, false);
    expect(fetchMock.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    await act(async () => finish(response(page([1, 2]))));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(rows()).toEqual(['reply-1']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('直接进入省略主楼的分页显示说明与真实首楼入口', async () => {
    fetchMock.mockReset(); fetchMock.mockResolvedValueOnce(response(page([2], undefined, true)));
    await render('/msg?id=42&reply_page=2#post-comments');
    expect(rows()).toEqual(['reply-2']);
    expect(host.querySelector('.oo-reader-post')?.textContent).toContain('已隐藏楼主正文');
    const button = Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-reader-post button')).find(item => item.textContent?.includes('查看主楼正文'))!;
    const listener = vi.fn((event: Event) => event.preventDefault()); window.addEventListener('openorigin:navigate', listener);
    try {
      await act(async () => button.click());
      expect(listener).toHaveBeenCalledOnce();
      expect((listener.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ path: 'https://openorigin.link/msg?id=42' });
    } finally { window.removeEventListener('openorigin:navigate', listener); }
  });
});
