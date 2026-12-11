import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PostReader from './PostReader';
import ForumPage from './ForumPage';
import { loadPost } from '../lib/post';
import { parseAppPage } from '../lib/app-page';
import { downloadForumFile } from '../lib/native';

vi.mock('../lib/native', async original => ({ ...await original<typeof import('../lib/native')>(), downloadForumFile: vi.fn() }));

// One independently authored server response supplies body, actions, balance and ZIP permissions.
const id = 'd'.repeat(32), attachment = `/attachment?id=${id}`, source = '/msg?id=4242';
const csrf = 'synthetic-post-bundle-csrf';
const zip = `<a data-ob-zip-dl data-cost="1" data-file-name="snapshot.zip" data-file-size="2 KB" href="${attachment}">合成附件</a>`;
const markup = `<meta name="csrf-token" content="${csrf}"><details class="o-account"></details><main data-xp-reading="4242">
  <article class="o-op-card"><header class="o-post-header"><h1>同一响应的合成主题</h1></header>
    <div class="o-op-body"><div class="o-content"><p>只属于这次响应的正文</p>${zip}</div></div>
    <form data-v2-form action="/actions/community"><input name="action" value="react"><input name="id" value="4242"><input name="desired_state" value="1"><input name="expected_visibility_version" value="7"><button type="submit" aria-pressed="false">赞</button></form>
  </article><div data-topic-coin data-mode="member" data-topic="4242" data-visibility="7" data-my-coins="0" data-total-coins="8" data-tipper-count="5" data-user-balance="20"><div data-ob-bar="1"><span class="o-ob-bar-cnt">2 人</span></div><div data-ob-bar="2"><span class="o-ob-bar-cnt">3 人</span></div></div>
</main>`;
const fetchMock = vi.fn<typeof fetch>();
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; }); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  fetchMock.mockReset(); vi.mocked(downloadForumFile).mockReset();
  fetchMock.mockImplementation(async (_url, options) => {
    if (options?.method === 'POST') throw new Error('No writes authorized by post bundle test');
    return new Response(markup, { headers: { 'Content-Type': 'text/html' } });
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function click(label: string) {
  const found = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === label || button.getAttribute('aria-label') === label);
  expect(found, `Expected button ${label}`).toBeDefined(); await act(async () => found!.click());
}

describe('同一次帖子响应的一致数据与真实投币/附件组件', () => {
  it('一条GET同时提供正文、互动、阅读主题、投币与ZIP权限，不再独立读取动作上下文', async () => {
    const post = await loadPost(source);
    expect(fetchMock).toHaveBeenCalledOnce(); expect(fetchMock.mock.calls[0][0]).toBe('/forum' + source);
    expect(post).toMatchObject({ id: '4242', readingTopicId: '4242', title: '同一响应的合成主题', actionContext: { sourcePath: source }, coinContext: { sourcePath: source, topicId: '4242', balance: 20, totalCoins: 8 } });
    expect(post.html).toContain('只属于这次响应的正文');
    expect(post.actionContext!.actions.like.enabled).toBe(true);
    expect(post.zipUnlocks).toEqual([expect.objectContaining({ sourcePath: source, href: attachment, fileName: 'snapshot.zip', cost: 1, balance: 20, enabled: true })]);
  });

  it('PostReader消费真实bundle与CoinPanel；打开/取消投币和ZIP确认不增加GET、不扣币也不下载', async () => {
    await act(async () => root.render(createElement(PostReader, { path: source, user: { name: '合成账号', profileUrl: '/user?identity=fixture' }, onBack: vi.fn(), onLogin: vi.fn() })));
    expect(host.textContent).toContain('同一响应的合成主题'); expect(host.querySelector('[aria-label="帖子投币"]')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledOnce();
    await click('投币支持'); expect(host.querySelector('[role="dialog"]')!.textContent).toContain('当前余额20 O币');
    await click('取消');
    const link = Array.from(host.querySelectorAll<HTMLAnchorElement>('.oo-reader-body a[href]')).find(anchor => new URL(anchor.href).searchParams.get('id') === id)!;
    expect(link).toBeDefined();
    await act(async () => link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('snapshot.zip');
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('本次费用1 O币');
    await click('取消');
    expect(fetchMock).toHaveBeenCalledOnce(); expect(fetchMock.mock.calls[0][1]?.method).not.toBe('POST'); expect(downloadForumFile).not.toHaveBeenCalled();
  });

  it('ForumPage将data-ob-zip-dl保留为解锁节点；点击先确认而不走普通下载', async () => {
    const pageHtml = `<meta name="csrf-token" content="${csrf}"><details class="o-account"></details><span data-ob-balance>20</span><main><h1>合成附件目录</h1>${zip}</main>`;
    const parsed = parseAppPage(pageHtml, '/account?view=attachments');
    expect(JSON.stringify(parsed.nodes)).toContain('"kind":"zip"');
    fetchMock.mockResolvedValue(new Response(pageHtml, { headers: { 'Content-Type': 'text/html' } }));
    const onDownload = vi.fn();
    await act(async () => root.render(createElement(ForumPage, { path: '/account?view=attachments', user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), onDownload })));
    await click('合成附件 · 1 O币');
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('snapshot.zip');
    expect(onDownload).not.toHaveBeenCalled(); expect(downloadForumFile).not.toHaveBeenCalled(); expect(fetchMock).toHaveBeenCalledOnce();
    await click('取消'); expect(onDownload).not.toHaveBeenCalled(); expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('同一帖子内附件成功解锁后再次下载使用已核验地址，不再弹付费确认或重复POST', async () => {
    const verifiedDownload = `${attachment}&dl=1&ticket=synthetic-only`;
    fetchMock.mockImplementation(async (_url, options) => options?.method === 'POST'
      ? new Response(JSON.stringify({ ok: true, ob_balance: 19, dl_url: verifiedDownload }), { headers: { 'Content-Type': 'application/json' } })
      : new Response(markup, { headers: { 'Content-Type': 'text/html' } }));
    await act(async () => root.render(createElement(PostReader, { path: source, user: { name: '合成账号', profileUrl: '/user?identity=fixture' }, onBack: vi.fn(), onLogin: vi.fn() })));
    const openAttachment = async () => {
      const link = Array.from(host.querySelectorAll<HTMLAnchorElement>('.oo-reader-body a[href]')).find(anchor => new URL(anchor.href).searchParams.get('id') === id)!;
      await act(async () => link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    };
    await openAttachment(); await click('确认支付 1 O币');
    expect(downloadForumFile).toHaveBeenCalledExactlyOnceWith(verifiedDownload, 'snapshot.zip');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await openAttachment();
    expect(downloadForumFile).toHaveBeenCalledTimes(2);
    expect(vi.mocked(downloadForumFile).mock.calls[1]).toEqual([verifiedDownload, 'snapshot.zip']);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });

  it('服务器提供的已解锁dl=1链接直接下载，不再次打开网页或付费确认', async () => {
    const downloadPath = `${attachment}&dl=1`;
    fetchMock.mockResolvedValue(new Response(markup.replace(zip, `<a href="${downloadPath}">已解锁附件</a>`), { headers: { 'Content-Type': 'text/html' } }));
    await act(async () => root.render(createElement(PostReader, { path: source, user: { name: '合成账号', profileUrl: '/user?identity=fixture' }, onBack: vi.fn(), onLogin: vi.fn() })));
    const link = Array.from(host.querySelectorAll<HTMLAnchorElement>('.oo-reader-body a')).find(anchor => anchor.textContent === '已解锁附件')!;
    await act(async () => link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(downloadForumFile).toHaveBeenCalledWith(downloadPath);
    expect(host.querySelector('[role="dialog"]')).toBeNull(); expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(['identity', 'resume'] as const)('%s导致同一帖子重新读取时关闭旧附件确认，不留下旧余额与扣币上下文', async trigger => {
    const props = { path: source, user: { name: '合成账号', profileUrl: '/user?identity=fixture' }, onBack: vi.fn(), onLogin: vi.fn() };
    await act(async () => root.render(createElement(PostReader, props)));
    const link = Array.from(host.querySelectorAll<HTMLAnchorElement>('.oo-reader-body a[href]')).find(anchor => new URL(anchor.href).searchParams.get('id') === id)!;
    await act(async () => link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(host.querySelector('[role="dialog"]')!.textContent).toContain('snapshot.zip');
    if (trigger === 'identity') await act(async () => root.render(createElement(PostReader, { ...props, user: { name: '另一个合成账号', profileUrl: '/user?identity=refreshed' } })));
    else await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'POST')).toBe(true);
    expect(downloadForumFile).not.toHaveBeenCalled();
  });

  it('ForumPage同一附件解锁后再次点击直接使用已核验下载地址，POST总计一次', async () => {
    const pageHtml = `<meta name="csrf-token" content="${csrf}"><details class="o-account"></details><span data-ob-balance>20</span><main><h1>合成附件目录</h1>${zip}</main>`;
    const verifiedDownload = `${attachment}&dl=1&ticket=synthetic-directory`;
    fetchMock.mockImplementation(async (_url, options) => options?.method === 'POST'
      ? new Response(JSON.stringify({ ok: true, ob_balance: 19, dl_url: verifiedDownload }), { headers: { 'Content-Type': 'application/json' } })
      : new Response(pageHtml, { headers: { 'Content-Type': 'text/html' } }));
    await act(async () => root.render(createElement(ForumPage, { path: '/account?view=attachments', user: null, onBack: vi.fn(), onLogin: vi.fn(), onNavigate: vi.fn(), onDownload: downloadForumFile })));
    await click('合成附件 · 1 O币'); await click('确认支付 1 O币');
    expect(downloadForumFile).toHaveBeenCalledExactlyOnceWith(verifiedDownload, 'snapshot.zip');
    await click('合成附件 · 免费下载');
    expect(downloadForumFile).toHaveBeenCalledTimes(2); expect(vi.mocked(downloadForumFile).mock.calls[1]).toEqual([verifiedDownload, 'snapshot.zip']);
    expect(host.querySelector('[role="dialog"]')).toBeNull(); expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  });
});
