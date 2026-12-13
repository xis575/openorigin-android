import { act, createElement as h, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostReader from './PostReader';
import { parsePost } from '../lib/post';

vi.mock('konsta/react', () => ({ Button: ({ children }: { children: ReactNode }) => h('button', null, children) }));
const link = '/msg?id=42&reply_focus=21#reply-21';
const nested = '/msg?id=42&reply_focus=21&nested_for=21&nested_page=2#hui-50';
const row = (id: string, path: string, flags = '', level = '0') => `
  <article id="${id}" class="o-reply ${flags}"><div class="o-reply-body-col">
    <div class="o-reply-head"><a class="o-reply-author-name" href="/user?identity=${id}">合成作者</a>
      <button class="o-floor" data-share-reply="${path}" data-share-level="${level}" data-share-excerpt="服务器提供的摘要">#${id.slice(-2)}</button>
    </div><div class="o-content">合成评论</div>
  </div></article>`;
const article = (replies: string) => `<article class="o-op-card"><header class="o-post-header"><h1>标题</h1></header>
  <div class="o-op-body"><div class="o-content"><h2>第一节</h2><p>正文</p><h3>第二节</h3><a href="${link}">看原评论</a></div></div>
  </article><section id="post-comments">${replies}</section>`;
const page = article(row('reply-21', link, 'is-op-reply is-pinned') + row('hui-50', nested, '', '3'));
const request = vi.fn<typeof fetch>();
const writeText = vi.fn();
const share = vi.fn();
const scroll = vi.fn();
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('OpenOriginAndroid', { share });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { fn(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  request.mockImplementation(async () => new Response(page, { headers: { 'Content-Type': 'text/html' } }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks();
});
async function open(path = '/msg?id=42') {
  await act(async () => root.render(h(PostReader, { path, user: null, onBack: vi.fn(), onLogin: vi.fn() })));
}
async function click(label: string) {
  const target = Array.from(host.querySelectorAll<HTMLElement>('button,a')).find(item => item.getAttribute('aria-label') === label || item.textContent?.trim() === label);
  expect(target, label).toBeTruthy();
  await act(async () => target!.click());
}

describe('楼层直达、分享及长文工具', () => {
  it('只接受同帖同楼层的站点分享按钮，缺失和冲突字段不开分享', () => {
    for (const path of ['', '/msg?id=42#reply-21', link.replace('42', '43'), link.replace('focus=21', 'focus=22'), link + '&a', nested, 'https://example.org' + link]) {
      expect(parsePost(article(row('reply-21', path)), '/msg?id=42').replies[0].share).toBeUndefined();
    }
    const gated = page.replace('合成评论</div>', '合成评论</div><div class="o-locked-content">锁定</div>');
    expect(parsePost(gated, '/msg?id=42').replies[0].share).toBeUndefined();
  });

  it('点楼层复制，分享面板支持站点摘要、系统分享和嵌套定位；等级限制不泄露摘要', async () => {
    await open();
    await click('复制评论链接 #21');
    expect(writeText).toHaveBeenLastCalledWith('https://openorigin.link' + link);
    await click('分享评论 #21');
    await click('带摘要复制');
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('服务器提供的摘要'));
    await click('分享评论 #50');
    expect(host.querySelector('dialog')?.textContent).not.toContain('带摘要复制');
    await click('系统分享');
    expect(share).toHaveBeenCalledWith(expect.stringContaining('标题'), 'https://openorigin.link' + nested);
    expect(host.querySelector('dialog')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('同名回复不混淆楼主，筛选可恢复；引用和直达链接定位高亮，不重新请求', async () => {
    await open(nested);
    expect(host.querySelector('.is-reply-target')?.getAttribute('data-reply-anchor')).toBe('hui-50');
    await click('只看楼主');
    expect(host.querySelectorAll('[data-reply-anchor]')).toHaveLength(1);
    expect(host.querySelector('.oo-reply-label')?.textContent).toContain('置顶');
    await click('全部讨论');
    expect(host.querySelectorAll('[data-reply-anchor]')).toHaveLength(2);
    await click('看原评论');
    expect(host.querySelector('.is-reply-target')?.getAttribute('data-reply-anchor')).toBe('reply-21');
    await click('更多帖子操作');
    await click('复制帖子链接');
    expect(writeText).toHaveBeenCalledWith('https://openorigin.link/msg?id=42');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('正文图片可放大、换图、按系统返回收起，作者粉丝按钮仅使用对应的站点地址', async () => {
    const images = '<div class="o-inline-image"><a href="https://media.openorigin.link/first.jpg"><img src="https://media.openorigin.link/first.jpg"></a><img src="https://media.openorigin.link/second.jpg"></div>';
    const profile = '<div class="o-op-byline-name"><a href="/user?identity=author">本人</a></div><a class="o-op-follower-pill" href="/user?identity=author&view=followers">8粉丝</a>';
    request.mockResolvedValueOnce(new Response(page.replace('<h2>第一节', profile + images + '<h2>第一节'), { headers: { 'Content-Type': 'text/html' } }));
    await open();
    expect(host.querySelector('.oo-reader-followers')?.textContent).toBe('8粉丝');
    await act(async () => host.querySelector<HTMLImageElement>('.oo-reader-body img')!.click());
    await click('放大图片');
    expect(host.querySelector('.oo-gallery-view .is-zoomed')).toBeTruthy();
    await click('下一张');
    expect(host.querySelector<HTMLImageElement>('.oo-gallery-view img')!.src).toBe('https://media.openorigin.link/second.jpg');
    await act(async () => { window.dispatchEvent(new Event('openorigin:back', { cancelable: true })); });
    expect(host.querySelector('dialog')).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('长文目录定位后自动收起；折叠与展开不重载文章，讨论按钮定位评论区', async () => {
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(750);
    await open();
    await click('收起正文');
    expect(host.querySelector<HTMLElement>('.oo-reader-post .oo-reader-body')?.hidden).toBe(true);
    await click('正文目录 2');
    await click('2第二节');
    expect(scroll.mock.contexts.at(-1)).toBe(host.querySelector('.oo-reader-body h3'));
    expect(host.querySelector<HTMLElement>('.oo-reader-post .oo-reader-body')?.hidden).toBe(false);
    expect(host.querySelector('.oo-reading-tools nav')).toBeNull();
    await click('查看讨论');
    expect(scroll.mock.contexts.at(-1)).toBe(host.querySelector('.oo-reader-replies'));
    expect(request).toHaveBeenCalledTimes(1);
  });
});
