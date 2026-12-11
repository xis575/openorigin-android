import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { loadHome, loadPosts, type HomeData } from './lib/forum';
import { openForumPage } from './lib/native';

vi.mock('./lib/forum', async original => ({ ...await original<typeof import('./lib/forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('konsta/react', () => {
  const frame = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return { App: frame, Page: frame, Navbar: frame, Searchbar: frame, Button: frame };
});
vi.mock('./components/CommunityHeader', () => ({ default: () => null }));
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
    else await value(field('附件'), '1');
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
    expect(field('附件').value).toBe(attach);
    expect(host.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].checked).toBe(true);
    await submit();
    const filters = { author: 'someone', level: 'public', attach, scope: 'all' };
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'API', section: 13, filters, page: 1, nextUrl: undefined }), expect.any(AbortSignal));
    expect(history.state.ooFilters).toEqual(filters);
  });
});
