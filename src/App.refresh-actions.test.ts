import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { loadHome, loadPosts, type HomeData, type PostPage } from './lib/forum';
import { loadMessageInbox, type MessageInbox } from './lib/messages';

vi.mock('./lib/forum', async original => ({ ...await original<typeof import('./lib/forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('./lib/messages', async original => ({ ...await original<typeof import('./lib/messages')>(), loadMessageInbox: vi.fn() }));
vi.mock('./lib/use-activity', () => ({ useForumActivity: vi.fn() }));
vi.mock('konsta/react', () => {
  const frame = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return {
    App: frame, Page: frame, Card: frame, Searchbar: frame,
    Navbar: ({ left, title, right }: { left?: ReactNode; title?: string; right?: ReactNode }) => createElement('div', null, left, title, right),
    Button: ({ children, onClick, disabled, 'aria-label': label }: { children?: ReactNode; onClick?: () => void; disabled?: boolean; 'aria-label'?: string }) => createElement('button', { onClick, disabled, 'aria-label': label }, children),
  };
});
vi.mock('./components/CommunityHeader', () => ({ default: () => null }));
vi.mock('./components/CommunityHighlights', () => ({ default: () => null }));
vi.mock('./components/PostReader', () => ({ default: ({ path, onBack }: { path: string; onBack: () => void }) =>
  createElement('button', { 'data-reader': path, onClick: onBack }, '返回帖子列表') }));
vi.mock('./components/ForumNavigation', () => ({ default: ({ onNavigate }: { onNavigate: (tab: 'profile') => void }) =>
  createElement('button', { 'data-destination': 'profile', onClick: () => onNavigate('profile') }, '我的') }));
vi.mock('./components/ProfileCenter', () => ({ default: () => createElement('section', { 'aria-label': '个人中心' }, '个人中心') }));

const fixture: HomeData = { sections: [], latest: [], announcements: [], events: [], user: { name: '合成账号', profileUrl: '/user?identity=synthetic-refresh' } };
const inbox: MessageInbox = { status: 'ready', kind: 'notifications', sourcePath: '/notice', items: [{ id: 'synthetic-notice', title: '原有通知', body: '', href: '/msg?id=42', unread: false }] };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('requestAnimationFrame', (_callback: FrameRequestCallback) => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  history.replaceState({ ooTab: 'messages' }, '', '#messages');
  localStorage.clear();
  delete window.OpenOriginAndroid;
  vi.mocked(loadHome).mockResolvedValue(fixture);
  vi.mocked(loadPosts).mockResolvedValue({ posts: [], hasNext: false });
  vi.mocked(loadMessageInbox).mockResolvedValue(inbox);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function render() { await act(async () => root.render(createElement(App))); }
async function pullDown(dx = 0, dy = 170) {
  const main = host.querySelector('main')!;
  await act(async () => {
    for (const [type, x, y] of [['touchstart', 5, 20], ['touchmove', 5 + dx, 20 + dy], ['touchend', 5, 20]] as const) {
      main.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: type === 'touchend' ? [] : [{clientX:x, clientY:y}] }));
    }
  });
}
async function click(label: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  expect(button, label).not.toBeNull();
  await act(async () => button!.click());
}

describe('页面刷新入口对应实际内容', () => {
  it('消息页下拉只刷新通知内容，不额外请求首页或帖子，个人中心仍可达', async () => {
    await render();
    expect(host.querySelector('[aria-label="刷新社区内容"]')).toBeNull();
    expect(host.querySelector('[aria-label="刷新消息"]')).toBeNull();
    expect(host.textContent).toContain('原有通知');
    expect(loadHome).toHaveBeenCalledOnce();
    expect(loadPosts).toHaveBeenCalledOnce();
    vi.mocked(loadMessageInbox).mockResolvedValue({ ...inbox, items: [{ ...inbox.items[0], title: '刷新后的通知' }] });
    await pullDown();
    expect(loadMessageInbox).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('刷新后的通知');
    expect(host.textContent).not.toContain('原有通知');
    expect(loadHome).toHaveBeenCalledOnce();
    expect(loadPosts).toHaveBeenCalledOnce();
    expect(host.querySelector('[aria-label="个人中心：合成账号"]')).toBeNull();
    await act(async () => host.querySelector<HTMLButtonElement>('[data-destination="profile"]')!.click());
    expect(location.hash).toBe('#profile');
    expect(host.querySelector('[aria-label="个人中心"]')).not.toBeNull();
  });

  it('板块 → 详情 → 顶栏返回不增加重复历史，系统返回一步回首页', async () => {
    history.replaceState({ ooTab: 'home', ooDepth: 0 }, '', '#home');
    history.pushState({ ooTab: 'categories', ooDepth: 1 }, '', '#categories');
    vi.mocked(loadHome).mockResolvedValue({ ...fixture, sections: [{ id: 13, name: '新手指南', description: '' }] });
    await render();
    await press('.oo-category-card');
    expect(history.state.ooDepth).toBe(2);
    await click('返回全部板块');
    await act(async () => { await vi.waitFor(() => expect(location.hash).toBe('#categories')); });
    expect(history.state.ooDepth).toBe(1);
    await act(async () => {
      window.dispatchEvent(new Event('openorigin:back', { cancelable: true }));
      await vi.waitFor(() => expect(location.hash).toBe('#home'));
    });
  });

  it('板块目录无刷新按钮；横滑或轻拉不请求，下拉仅重新读取板块', async () => {
    history.replaceState({ ooTab: 'categories' }, '', '#categories');
    await render();
    expect(host.querySelector('[aria-label="刷新社区内容"]')).toBeNull();
    await pullDown(225);
    await pullDown(0, 45);
    expect(loadHome).toHaveBeenCalledOnce();
    await pullDown();
    expect(loadHome).toHaveBeenCalledTimes(2);
    expect(loadPosts).toHaveBeenCalledOnce();
    expect(loadMessageInbox).not.toHaveBeenCalled();
    expect(location.hash).toBe('#categories');
  });
});

const page = (ids: number[], nextUrl?: string): PostPage => ({
  posts: ids.map(id => ({ id: String(id), title: '帖子' + id, href: '/msg?id=' + id, tags: [] })),
  hasNext: Boolean(nextUrl), nextUrl,
});
async function press(selector: string) {
  const button = host.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  await act(async () => button!.click());
}
const titles = () => Array.from(host.querySelectorAll('.oo-post-list article h2'), item => item.textContent);

async function scrollNearTail() {
  const main = host.querySelector('main')!;
  Object.defineProperties(main, {
    clientHeight: { configurable: true, value: 600 },
    scrollHeight: { configurable: true, value: 2000 },
  });
  await act(async () => {
    main.scrollTop = 1100;
    main.dispatchEvent(new Event('scroll'));
    main.scrollTop = 0;
  });
}

describe('帖子列表的恢复和分页', () => {
  const second = '/?view=list&url=2';
  beforeEach(() => history.replaceState({ ooTab: 'home' }, '', '#home'));

  it('静默拉取新帖不丢已翻页的帖子，阅读和切后台期间不在上方插卡', async () => {
    vi.useFakeTimers();
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1, 2], second)).mockResolvedValueOnce(page([3, 4]))
      .mockResolvedValueOnce(page([5, 1], second));
    await render();
    await scrollNearTail();
    const main = host.querySelector('main')!;
    const first = host.querySelector('article');
    main.scrollTop = 220;
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(loadPosts).toHaveBeenCalledTimes(2);
    main.scrollTop = 0;
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(titles()).toEqual(['帖子5','帖子1','帖子2','帖子3','帖子4']);
    expect(host.querySelectorAll('article')[1]).toBe(first);
    await act(async () => { window.dispatchEvent(new Event('openorigin:pause')); });
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(loadPosts).toHaveBeenCalledTimes(3);
  });

  it('翻页失败仅在列表尾部重试同一页，合并时跳过跨页和页内重复项', async () => {
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], second))
      .mockRejectedValueOnce(new Error('加载超时')).mockResolvedValueOnce(page([1, 2, 2, 3]));
    await render();
    await scrollNearTail();
    expect(titles()).toEqual(['帖子1']);
    expect(host.querySelector('.oo-post-list + [role="alert"]')?.textContent).toContain('加载超时');
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
    await scrollNearTail();
    expect(loadPosts).toHaveBeenCalledTimes(2);
    await press('.oo-feed [role="alert"] button');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, nextUrl: second }), expect.any(AbortSignal));
    expect(titles()).toEqual(['帖子1', '帖子2', '帖子3']);
    expect(host.querySelector('.oo-feed [role="alert"]')).toBeNull();
  });

  it('仅在列表可见且联网时预取；连续触底只取一次，循环的下一页链接会停止', async () => {
    const third = '/?view=list&url=3';
    let finish!: (page: PostPage) => void;
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], second))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(page([3], second));
    let enter!: () => void;
    const observe = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void, options: IntersectionObserverInit) {
        expect(options.root).toBe(host.querySelector('main'));
        enter = () => callback([{ isIntersecting: true }]);
      }
      observe = observe;
      disconnect() {}
    });
    await render();
    expect(host.textContent).not.toContain('加载更多帖子');
    expect(observe).toHaveBeenCalledWith(host.querySelector('.oo-feed-tail'));
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    await act(async () => enter());
    expect(loadPosts).toHaveBeenCalledOnce();
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await act(async () => { window.dispatchEvent(new Event('openorigin:pause')); });
    await act(async () => enter());
    expect(loadPosts).toHaveBeenCalledOnce();
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    const oldEnter = enter;
    await act(async () => { enter(); enter(); });
    const first = host.querySelector('article');
    expect(loadPosts).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.oo-feed-tail')?.textContent).toContain('加载中');
    await act(async () => finish(page([1, 2], third)));
    expect(host.querySelector('article')).toBe(first);
    await act(async () => oldEnter());
    expect(loadPosts).toHaveBeenCalledTimes(2);
    await act(async () => enter());
    expect(titles()).toEqual(['帖子1', '帖子2', '帖子3']);
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
    expect(loadPosts).toHaveBeenCalledTimes(3);
  });

  it('首页的下一页仅改变锚点时，不重复请求相同内容', async () => {
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], '/?view=list#top'));
    await render();
    await scrollNearTail();
    expect(loadPosts).toHaveBeenCalledOnce();
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
  });

  it('两页后刷新保留原卡片，失败时重试第一页而非续页，成功才替换', async () => {
    history.replaceState({ ooTab: 'categories', ooSection: 13 }, '', '#categories/13');
    let fail!: (error: Error) => void;
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], second)).mockResolvedValueOnce(page([2], '/?view=list&url=3'))
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
      .mockResolvedValueOnce(page([4]));
    await render();
    await scrollNearTail();
    const card = host.querySelector('article');
    await pullDown();
    await pullDown();
    await scrollNearTail();
    expect(loadPosts).toHaveBeenCalledTimes(3);
    expect(host.querySelector('article')).toBe(card);
    expect(host.querySelector('.oo-skeleton-card')).toBeNull();
    expect(host.querySelector('.oo-pull')?.textContent).toContain('正在刷新');
    await act(async () => fail(new Error('网络中断')));
    expect(titles()).toEqual(['帖子1', '帖子2']);
    expect(host.querySelector('.oo-feed [role="alert"]')?.textContent).toContain('网络中断');
    await press('.oo-feed [role="alert"] button');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, section: 13, nextUrl: undefined }), expect.any(AbortSignal));
    expect(titles()).toEqual(['帖子4']);
  });

  it('旧续页迟到不会串入新账号；新请求期间不显示上个账号的卡片', async () => {
    let finish!: (page: PostPage) => void, next!: (page: PostPage) => void;
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], second))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { next = resolve; }));
    await render();
    await scrollNearTail();
    vi.mocked(loadHome).mockResolvedValueOnce({ ...fixture, user: null });
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(vi.mocked(loadPosts).mock.calls[1][1]?.aborted).toBe(true);
    expect(titles()).toEqual([]);
    await act(async () => next(page([3])));
    await act(async () => finish(page([2])));
    expect(titles()).toEqual(['帖子3']);
  });

  it('慢刷新期间从第二页进入评论，迟到的首页不会覆盖列表，返回跟随原卡片的偏移', async () => {
    history.replaceState({ ooTab: 'categories', ooSection: 13 }, '', '#categories/13');
    let finish!: (page: PostPage) => void;
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], second)).mockResolvedValueOnce(page([2]))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render();
    await scrollNearTail();
    await pullDown();
    const main = host.querySelector('main')!;
    main.scrollTop = 900;
    const card = host.querySelectorAll('article')[1];
    let shifted = 0;
    card.getBoundingClientRect = () => ({ top: 980 + shifted - main.scrollTop } as DOMRect);
    await press('article:nth-child(2) .oo-feed-actions button');
    expect(host.querySelector('[data-reader]')?.getAttribute('data-reader')).toBe('/msg?id=2#post-comments');
    expect(vi.mocked(loadPosts).mock.calls[2][1]?.aborted).toBe(true);
    await act(async () => finish(page([99])));
    main.scrollTop = 0;
    shifted = 85;
    await press('[data-reader]');
    await act(async () => { await vi.waitFor(() => expect(location.hash).toBe('#categories/13')); });
    expect(titles()).toEqual(['帖子1', '帖子2']);
    expect(main.scrollTo).toHaveBeenLastCalledWith({ top: 985, behavior: 'instant' });
    expect(loadPosts).toHaveBeenCalledTimes(3);
  });

  it('有关键词时首屏请求失败只显示一次错误，不同时提示无结果；联网后恢复', async () => {
    history.replaceState({ ooTab: 'home', ooQuery: '模型' }, '', '#home');
    vi.mocked(loadPosts).mockRejectedValueOnce(new Error('连接失败')).mockResolvedValueOnce(page([2]));
    await render();
    expect(host.querySelector('.oo-feed [role="alert"]')?.textContent).toContain('连接失败');
    expect(host.textContent).not.toContain('还没有找到相关帖子');
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(titles()).toEqual(['帖子2']);
  });

  it('从覆盖页返回、切回前台或网络恢复不丢后续页，身份改变仍重新加载', async () => {
    const state = { ooTab: 'home', ooFilters: { author: '作者', scope: 'all' }, ooQuery: '模型' };
    history.replaceState({ ...state, ooLocal: 'settings' }, '', '#settings');
    vi.mocked(loadPosts).mockResolvedValueOnce(page([1], second)).mockResolvedValueOnce(page([2])).mockResolvedValue(page([3]));
    await render();
    await act(async () => {
      history.replaceState(structuredClone(state), '', '#home');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(loadPosts).toHaveBeenCalledOnce();
    await scrollNearTail();
    for (const name of ['openorigin:resume', 'online']) {
      await act(async () => { window.dispatchEvent(new Event(name)); });
      expect(titles()).toEqual(['帖子1', '帖子2']);
    }
    expect(loadPosts).toHaveBeenCalledTimes(2);
    vi.mocked(loadHome).mockResolvedValueOnce({ ...fixture, user: null });
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(titles()).toEqual(['帖子3']);
  });

  it('刷新后即使旧请求忽略取消并最后完成，也不能覆盖新板块和帖子', async () => {
    history.replaceState({ ooTab: 'categories', ooSection: 13 }, '', '#categories/13');
    let resolvePosts!: (page: PostPage) => void, resolveHome!: (data: HomeData) => void;
    vi.mocked(loadPosts).mockImplementationOnce(() => new Promise(r => { resolvePosts = r; })).mockResolvedValue(page([2]));
    vi.mocked(loadHome).mockImplementationOnce(() => new Promise(r => { resolveHome = r; }))
      .mockResolvedValue({ ...fixture, sections: [{ id: 13, name: '新板块', description: '' }] });
    await render();
    await pullDown();
    await act(async () => { resolvePosts(page([1])); resolveHome(fixture); });
    expect(titles()).toEqual(['帖子2']);
    expect(host.querySelector('.oo-category-intro h1')?.textContent).toBe('新板块');
  });
});

describe('网络切换与请求中断', () => {
  it('断网启动不发送首页请求，恢复网络后自动恢复原筛选', async () => {
    history.replaceState({ ooTab: 'home', ooQuery: '保留查询' }, '', '#home');
    const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.mocked(loadPosts).mockResolvedValue(page([5]));
    try {
      await render();
      expect(loadPosts).not.toHaveBeenCalled();
      expect(loadHome).not.toHaveBeenCalled();
      expect(host.textContent).toContain('暂时没有网络');
      expect(host.textContent).not.toContain('还没有找到');
      network.mockReturnValue(true);
      await act(async () => { window.dispatchEvent(new Event('online')); });
      expect(loadPosts).toHaveBeenCalledTimes(1);
      expect(loadPosts).toHaveBeenCalledWith(expect.objectContaining({ query: '保留查询' }), expect.anything());
      expect(titles()).toEqual(['帖子5']);
    } finally { network.mockRestore(); }
  });

  it('请求中断网会撤销未完成读取，迟到结果不能覆盖联网后的数据', async () => {
    history.replaceState({ ooTab: 'home' }, '', '#home');
    let resolveOld!: (p: PostPage) => void;
    vi.mocked(loadPosts).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; })).mockResolvedValue(page([8]));
    await render();
    const signal = vi.mocked(loadPosts).mock.calls[0][1];
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    expect(signal?.aborted).toBe(true);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await act(async () => { resolveOld(page([1])); });
    expect(titles()).toEqual(['帖子8']);
    expect(loadPosts).toHaveBeenCalledTimes(2);
  });
});
