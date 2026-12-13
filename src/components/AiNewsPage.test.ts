import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AiNewsPage, { type AiNewsPageProps } from './AiNewsPage';
import { newsArchive, newsArticle } from '../lib/ai-news.test-fixtures';
import { shareForumPage, showContentLink } from '../lib/native';

vi.mock('../lib/native', async original => ({ ...await original<typeof import('../lib/native')>(), shareForumPage: vi.fn(), showContentLink: vi.fn(), copyText: vi.fn() }));
let host: HTMLDivElement, root: Root;
const fetcher = vi.fn<typeof fetch>(), onNavigate = vi.fn(), onLogin = vi.fn(), onBack = vi.fn();
const response = (html: string) => new Response(html, { headers: { 'Content-Type': 'text/html' } });
async function mount(props: Partial<AiNewsPageProps> = {}) { await act(async () => root.render(createElement(AiNewsPage, { path: '/ai-news?cat=model', user: null, onNavigate, onLogin, onBack, ...props }))); }
function button(label: string): HTMLButtonElement { const found = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(element => element.textContent?.trim() === label || element.getAttribute('aria-label') === label); if (!found) throw new Error('Missing button: ' + label); return found; }
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetcher);
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  fetcher.mockReset(); fetcher.mockImplementation(async () => response(newsArchive())); onNavigate.mockReset(); onLogin.mockReset(); onBack.mockReset(); vi.mocked(showContentLink).mockClear(); vi.mocked(shareForumPage).mockClear();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('AI新闻页面流程', () => {
  it('显示语义卡片和带名数字；重复点按只触发一次真实导航', async () => {
    await mount(); expect(host.querySelectorAll('.oo-ai-news-card')).toHaveLength(1); expect(host.textContent).toContain('浏览 12'); expect(host.textContent).toContain('评论 0');
    expect(host.querySelector('.oo-ai-news-categories [aria-current="page"]')?.textContent).toBe('大模型1');
    await act(async () => { button('阅读：合成新闻').click(); button('阅读：合成新闻').click(); });
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/ai-news?id=fixture-1');
  });
  it('同源等价当前目标不发无效导航，也不能锁死后续翻页', async () => {
    const doc = new DOMParser().parseFromString(newsArchive(), 'text/html');
    const duplicate = doc.createElement('a'); duplicate.className = 'o-ainews-tab'; duplicate.href = 'https://openorigin.link/ai-news?cat=model&page=1'; duplicate.textContent = '当前分类快捷'; doc.querySelector('.o-ainews-tabs')!.append(duplicate);
    fetcher.mockImplementation(async () => response(doc.documentElement.outerHTML));
    await mount({ path: '/ai-news?page=1&cat=model' });
    await act(async () => button('当前分类快捷').click());
    expect(onNavigate).not.toHaveBeenCalled();
    await act(async () => button('下一页').click());
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/ai-news?cat=model&page=2');
  });
  it('搜索与分类使用真实链接，原单页/翻页按钮有正确状态', async () => {
    await mount(); const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'AI'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/ai-news?cat=model&q=AI');
    expect(button('上一页').disabled).toBe(true); expect(host.querySelector('.oo-ai-news-pagination [aria-current="page"]')?.textContent).toBe('1');
    await mount({ path: '/ai-news' }); await act(async () => button('下一页').click()); expect(onNavigate).toHaveBeenLastCalledWith('/ai-news?cat=model&page=2');
  });
  it('切换到新页时旧请求即使迟到也不能覆盖新结果', async () => {
    let late: (response: Response) => void = () => undefined;
    fetcher.mockReset(); fetcher.mockImplementationOnce(() => new Promise(resolve => { late = resolve; })).mockResolvedValue(response(newsArchive('新页新闻')));
    await mount({ path: '/ai-news?page=1' }); expect(host.textContent).toContain('正在读取新闻');
    await mount({ path: '/ai-news?page=2' }); expect(host.textContent).toContain('新页新闻');
    await act(async () => late(response(newsArchive('旧页新闻'))));
    expect(host.textContent).toContain('新页新闻'); expect(host.textContent).not.toContain('旧页新闻');
    expect((fetcher.mock.calls[0][1]!.signal as AbortSignal).aborted).toBe(true);
  });
  it('慢刷新不替换已有卡片，断网仍可阅读，重试成功后更新内容', async () => {
    await mount();
    const card = host.querySelector('.oo-ai-news-card'), scroll = host.querySelector('.oo-ai-news-scroll')!;
    scroll.scrollTop = 128;
    let finish!: (value: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => button('刷新新闻').click());
    expect(scroll.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('.oo-ai-news-card')).toBe(card);
    expect(button('刷新新闻').disabled).toBe(true);
    await act(async () => finish(new Response('', { status: 503 })));
    expect(host.querySelector('.oo-ai-news-card')).toBe(card);
    expect(scroll.scrollTop).toBe(128);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('503');
    fetcher.mockResolvedValueOnce(response(newsArchive('恢复后的新闻')));
    await act(async () => button('重新读取').click());
    expect(host.textContent).toContain('恢复后的新闻');
    expect(host.querySelector('[role=alert]')).toBeNull();
  });
  it('切回前台刷新保留原文和阅读位置，切换用户立即清空旧内容', async () => {
    const path = '/ai-news?id=fixture-1';
    fetcher.mockResolvedValueOnce(response(newsArticle()));
    await mount({ path, user: { name: '甲', profileUrl: '/user?identity=a' } });
    await act(async () => button('查看原文').click());
    const body = host.querySelector('.oo-ai-news-body'), scroll = host.querySelector('.oo-ai-news-scroll')!;
    scroll.scrollTop = 191;
    let finish!: (value: Response) => void;
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.oo-ai-news-body')).toBe(body);
    await act(async () => finish(response(newsArticle())));
    expect(host.querySelector('.oo-ai-news-body')).toBe(body);
    expect(body?.textContent).toContain('Original fixture body');
    expect(scroll.scrollTop).toBe(191);
    fetcher.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await mount({ path, user: { name: '乙', profileUrl: '/user?identity=b' } });
    expect(host.querySelector('.oo-ai-news-body')).toBeNull();
    await act(async () => finish(response(newsArticle())));
    expect(host.textContent).toContain('合成译文正文');
  });
  it.each([401, 403, 404])('刷新明确返回 %i 时撤下旧内容', async status => {
    await mount();
    fetcher.mockResolvedValueOnce(new Response('', { status }));
    await act(async () => button('刷新新闻').click());
    expect(host.querySelector('.oo-ai-news-card')).toBeNull();
    expect(host.querySelector('[role=alert]')).not.toBeNull();
  });
  it('真实失败显示重试，空列表保持分类和搜索可用', async () => {
    fetcher.mockRejectedValueOnce(new TypeError('offline')); await mount(); expect(host.querySelector('[role="alert"]')?.textContent).toContain('暂时无法连接');
    expect(host.querySelector('button[aria-label="刷新新闻"]')).toBeNull();
    await act(async () => button('重新读取').click()); expect(host.querySelectorAll('.oo-ai-news-card')).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(2); expect(button('刷新新闻').disabled).toBe(false);
    const doc = new DOMParser().parseFromString(newsArchive(), 'text/html'); doc.querySelector('.o-ainews-list')!.replaceChildren(); fetcher.mockResolvedValue(response(doc.documentElement.outerHTML));
    await mount({ path: '/ai-news?q=empty' }); expect(host.textContent).toContain('没有找到相关新闻'); expect(host.querySelector('input[type="search"]')).not.toBeNull();
  });
  it('登录失效时登录与刷新用途不同，均可操作', async () => {
    fetcher.mockResolvedValueOnce(new Response('', { status: 401 })); await mount();
    await act(async () => button('登录社区账号').click());
    expect(onLogin).toHaveBeenCalledOnce(); expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => button('刷新新闻').click());
    expect(fetcher).toHaveBeenCalledTimes(2); expect(host.querySelector('.oo-ai-news-card')).not.toBeNull();
  });
  it('译文原文切换无需请求；正文外链走已有链接交互，讨论与分享有真实目标', async () => {
    fetcher.mockResolvedValue(response(newsArticle())); await mount({ path: '/ai-news?id=fixture-1' });
    expect(host.textContent).toContain('合成译文正文'); const count = fetcher.mock.calls.length;
    await act(async () => button('收起正文').click());
    expect(host.querySelector<HTMLElement>('.oo-ai-news-body')?.hidden).toBe(true);
    await act(async () => button('展开正文').click());
    expect(host.querySelector<HTMLElement>('.oo-ai-news-body')?.hidden).toBe(false);
    await act(async () => button('登录后参与讨论').click()); expect(onLogin).toHaveBeenCalledExactlyOnceWith();
    await act(async () => button('查看原文').click()); expect(host.textContent).toContain('Original fixture body'); expect(fetcher).toHaveBeenCalledTimes(count);
    await act(async () => button('查看译文').click());
    await act(async () => host.querySelector<HTMLAnchorElement>('a[href="https://example.test/article"]')!.click()); expect(showContentLink).toHaveBeenCalledWith('https://example.test/article');
    await act(async () => button('分享资讯').click()); expect(shareForumPage).toHaveBeenCalledWith('合成译文标题 fixture-1', '/ai-news?id=fixture-1');
    await act(async () => button('讨论与互动').click()); expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/msg?id=501');
    expect(Array.from(host.querySelectorAll('button')).some(element => element.textContent === '喜欢' || element.textContent === '投币')).toBe(false);
  });
  it('inactive不执行动作；纯遮罩往返保留已读取的只读页面', async () => {
    await mount({ active: false }); expect(fetcher).toHaveBeenCalledTimes(1); await act(async () => button('返回').click()); expect(onBack).not.toHaveBeenCalled();
    await mount({ active: true }); expect(fetcher).toHaveBeenCalledTimes(1);
    await mount({ active: false }); await act(async () => button('阅读：合成新闻').click()); expect(onNavigate).not.toHaveBeenCalled();
    await mount({ active: true }); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('可输入真实范围页码并通过GET导航，筛选来源保持不变', async () => {
    const html = newsArchive().replace('</nav></main>', '<form method="get"><input type="number" name="page" min="1" max="4" value="1"><button type="submit">前往</button></form></nav></main>');
    fetcher.mockImplementation(async () => response(html)); await mount({ path: '/ai-news?cat=model&q=AI' });
    const input = host.querySelector<HTMLInputElement>('.oo-ai-news-jump input')!; expect(input.min).toBe('1'); expect(input.max).toBe('4'); input.value = '3';
    await act(async () => host.querySelector('.oo-ai-news-jump')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const target = new URL(onNavigate.mock.calls[0][0], 'https://openorigin.link');
    expect(target.pathname).toBe('/ai-news'); expect(target.searchParams.get('cat')).toBe('model'); expect(target.searchParams.get('q')).toBe('AI'); expect(target.searchParams.get('page')).toBe('3');
    expect(fetcher.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true);
  });
  it('站外链接覆盖往返保留新闻正文、原文选择和滚动，不重新GET', async () => {
    fetcher.mockImplementation(async () => response(newsArticle())); await mount({ path: '/ai-news?id=fixture-1' });
    await act(async () => button('查看原文').click());
    const body = host.querySelector('.oo-ai-news-body'), scroll = host.querySelector('.oo-ai-news-scroll')!; scroll.scrollTop = 173;
    fetcher.mockImplementation((_path, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })));
    await mount({ path: '/ai-news?id=fixture-1', active: false });
    await mount({ path: '/ai-news?id=fixture-1', active: true });
    expect(fetcher).toHaveBeenCalledTimes(1); expect(host.querySelector('.oo-ai-news-body')).toBe(body); expect(host.textContent).toContain('Original fixture body'); expect(scroll.scrollTop).toBe(173);
  });
});
