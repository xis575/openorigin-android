import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { loadHome, loadPosts, type HomeData } from './lib/forum';
import { openForumPage } from './lib/native';

vi.mock('./lib/forum', async original => ({ ...await original<typeof import('./lib/forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('konsta/react', () => {
  const frame = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return { App: frame, Page: frame, Navbar: frame, Searchbar: frame,
    Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => createElement('button', { onClick }, children) };
});
vi.mock('./components/CommunityHighlights', () => ({ default: () => null }));
vi.mock('./components/FeedPostCard', () => ({ default: () => null }));
vi.mock('./components/ForumNavigation', () => ({ default: ({ onNavigate }: { onNavigate: (tab: 'categories') => void }) => createElement('button', { 'data-action': 'categories', onClick: () => onNavigate('categories') }, '进入板块') }));

const fixture: HomeData = { sections: [{ id: 13, name: '新手指南', description: '板块介绍' }], latest: [], announcements: [], events: [], user: null };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('requestAnimationFrame', (_callback: FrameRequestCallback) => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  history.replaceState({}, '', '#home');
  localStorage.clear();
  delete window.OpenOriginAndroid;
  vi.mocked(loadHome).mockResolvedValue(fixture);
  vi.mocked(loadPosts).mockResolvedValue({ posts: [], hasNext: false });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render() { await act(async () => root.render(createElement(App))); }
async function click(selector: string) {
  const button = host.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  await act(async () => button!.click());
}
function input(placeholder: string): HTMLInputElement {
  const element = host.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
  expect(element).not.toBeNull(); return element!;
}
function field(label: string): HTMLSelectElement {
  const element = Array.from(host.querySelectorAll<HTMLLabelElement>('.oo-filter-screen label')).find(item => item.firstChild?.textContent === label)?.querySelector<HTMLSelectElement>('select');
  expect(element, label).toBeDefined(); return element!;
}
async function value(element: HTMLInputElement | HTMLSelectElement, next: string) {
  await act(async () => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, next);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
async function submit() {
  await act(async () => host.querySelector('.oo-filter-screen form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
}
async function androidBack(expectedHash: string) {
  await act(async () => {
    const event = new Event('openorigin:back', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(location.hash).toBe(expectedHash));
  });
}

describe('高级搜索条件与返回来源', () => {
  it.each(['author', 'attach'] as const)('首页无关键词的%s筛选：系统返回恢复普通首页，随后根返回可退出', async condition => {
    await render();
    await click('[aria-label="打开完整筛选"]');
    if (condition === 'author') await value(input('作者昵称或 UID'), '合成作者');
    else await click('input[name="attach"][value="1"]');
    await submit();
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ filters: expect.objectContaining(condition === 'author' ? { author: '合成作者' } : { attach: '1' }) }), expect.any(AbortSignal));
    expect(history.state.ooDepth).toBe(1);
    await click('[aria-label="打开完整筛选"]');
    await submit();
    expect(history.state.ooDepth).toBe(1);
    await androidBack('#home');
    await act(async () => { await vi.waitFor(() => expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {}, query: undefined }), expect.any(AbortSignal))); });
    expect(history.state.ooDepth).toBe(0);
    const rootBack = new Event('openorigin:back', { cancelable: true });
    window.dispatchEvent(rootBack);
    expect(rootBack.defaultPrevented).toBe(false);
  });

  it('板块内高级搜索可改为全部板块，单次系统返回恢复来源板块', async () => {
    await render();
    await click('[data-action="categories"]');
    expect(location.hash).toBe('#categories');
    await click('.oo-category-card');
    expect(location.hash).toBe('#categories/13');
    await click('[aria-label="打开完整筛选"]');
    await value(input('作者昵称或 UID'), '合成作者');
    await value(field('板块'), '');
    await submit();
    expect(location.hash).toBe('#home');
    await androidBack('#categories/13');
    expect(host.querySelector('.oo-category-intro h1')?.textContent).toBe('新手指南');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ section: 13, filters: {} }), expect.any(AbortSignal));
    await androidBack('#categories');
    expect(host.querySelector('.oo-category-card')).not.toBeNull();
  });

  it('恢复到没有历史来源的纯条件搜索时，返回清除条件而非退出应用', async () => {
    history.replaceState({ ooTab: 'home', ooDepth: 0, ooFilters: { author: '合成作者', scope: 'all' } }, '', '#home');
    await render();
    await androidBack('#home');
    await act(async () => { await vi.waitFor(() => expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {} }), expect.any(AbortSignal))); });
    expect(history.state.ooFilters).toEqual({});
  });

  it.each(['1', '0'] as const)('搜索链接的作者、等级、附件%s和评论范围完整回填，再次搜索不丢条件', async attach => {
    await render();
    const path = `/search?sosuo=API&section=13&author=someone&level=public&attach=${attach}&scope=all&url=3`;
    await act(async () => openForumPage(path));
    await click('[aria-label="打开完整筛选"]');
    expect(input('搜索帖子或讨论').value).toBe('API');
    expect(input('作者昵称或 UID').value).toBe('someone');
    expect(field('板块').value).toBe('13');
    expect(field('可见等级').value).toBe('public');
    expect(host.querySelector<HTMLInputElement>('input[name="attach"]:checked')?.value).toBe(attach);
    expect(host.querySelector<HTMLInputElement>('input[name="scope"]:checked')?.value).toBe('all');
    await submit();
    const filters = { author: 'someone', level: 'public', attach, scope: 'all' };
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'API', section: 13, filters, page: 1, nextUrl: undefined }), expect.any(AbortSignal));
    expect(history.state.ooFilters).toEqual(filters);
  });
});

describe('搜索框、当前条件与快捷操作', () => {
  it('顶部不再重复底栏导航，修改后的输入能直接带入唯一的高级筛选入口', async () => {
    history.replaceState({ ooTab: 'home', ooQuery: '旧搜索', ooSearchInput: '旧搜索' }, '', '#home');
    await render();
    expect(host.querySelector('.oo-cool-header [aria-label$="全部板块"], .oo-cool-header [aria-label="消息中心"], .oo-cool-account, .oo-cool-channel-menu')).toBeNull();
    expect(host.querySelectorAll('[aria-label="打开完整筛选"]')).toHaveLength(1);
    expect(host.querySelector('.oo-cool-appbar [aria-label="打开完整筛选"]')).not.toBeNull();
    await value(host.querySelector<HTMLInputElement>('#community-search')!, '新的输入');
    await click('[aria-label="打开完整筛选"]');
    expect(input('搜索帖子或讨论').value).toBe('新的输入');
    await click('[aria-label="重置筛选"]');
    await submit();
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {}, query: undefined }), expect.any(AbortSignal));
    expect(host.querySelector('.oo-feed-heading h2')?.textContent).toBe('社区动态');
  });

  it('没有关键词时也显示已选条件，移除单项保留其他条件，清除全部恢复普通列表', async () => {
    await render();
    await act(async () => openForumPage('/search?section=13&author=作者甲&level=public&attach=0&scope=all&url=3'));
    expect(host.querySelector('.oo-feed-heading h2')?.textContent).toBe('搜索结果');
    const chips = host.querySelector('.oo-applied-filters');
    for (const label of ['新手指南', '作者甲', '公开帖子', '无附件', '正文与评论']) expect(chips?.textContent).toContain(label);
    await click('.oo-applied-filters [aria-label*="无附件"]');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({
      section: 13, filters: { author: '作者甲', level: 'public', scope: 'all' }, nextUrl: undefined,
    }), expect.any(AbortSignal));
    expect(host.textContent).not.toContain('无附件');
    await click('.oo-applied-filters [aria-label="清除筛选"]');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ section: undefined, filters: {}, query: undefined }), expect.any(AbortSignal));
    expect(host.querySelector('.oo-applied-filters')).toBeNull();
  });

  it('删除作者后仍能看到并移除独立板块，保留尚未提交的输入', async () => {
    await render();
    await act(async () => openForumPage('/search?section=13&author=A&scope=topics'));
    const field = host.querySelector<HTMLInputElement>('#community-search')!;
    await value(field, '待搜索');
    await click('.oo-applied-filters [aria-label*="作者：A"]');
    expect(field.value).toBe('待搜索');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {}, query: undefined, section: 13 }), expect.any(AbortSignal));
    await click('.oo-applied-filters [aria-label*="新手指南"]');
    expect(field.value).toBe('待搜索');
    expect(host.querySelector('.oo-applied-filters')).toBeNull();
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ section: undefined }), expect.any(AbortSignal));
  });

  it('清除关键词保留实际条件；移除最后一个条件不残留默认搜索范围', async () => {
    await render();
    await act(async () => openForumPage('/search?sosuo=API&author=A&scope=topics'));
    await click('[aria-label="清空搜索"]');
    expect(host.textContent).toContain('作者：A');
    await click('.oo-applied-filters [aria-label*="作者：A"]');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ filters: {}, query: undefined }), expect.any(AbortSignal));
    expect(host.querySelector('.oo-feed-heading h2')?.textContent).toBe('社区动态');
  });
});

describe('板块查找与搜索空状态', () => {
  it('只在本地按简介筛选板块，清空与系统返回不丢失板块总览', async () => {
    await render();
    await click('[data-action="categories"]');
    await click('.oo-board-heading button');
    const before = vi.mocked(loadPosts).mock.calls.length;
    const search = input('按板块名或简介查找');
    await value(search, '介绍');
    expect(host.querySelector('.oo-category-card')).toBeTruthy();
    await value(search, '不匹配');
    expect(host.querySelector('.oo-category-card')).toBeNull();
    expect(host.textContent).toContain('没有匹配的板块');
    await value(search, '');
    expect(host.querySelector('.oo-category-card')).toBeTruthy();
    await androidBack('#categories');
    expect(host.querySelector('.oo-board-heading input')).toBeNull();
    expect(loadPosts).toHaveBeenCalledTimes(before);
  });

  it('结果为空时可直接修改筛选，已填内容不丢失', async () => {
    await render();
    await click('[aria-label="打开完整筛选"]');
    await value(input('作者昵称或 UID'), '某个作者');
    await submit();
    expect(host.textContent).toContain('调整筛选');
    await click('.oo-empty button');
    expect(input('作者昵称或 UID').value).toBe('某个作者');
  });
});
