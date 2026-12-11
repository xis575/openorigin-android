import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { loadHome, loadPosts, type HomeData } from './lib/forum';
import { openForumPage, openAppPage, showContentLink, notify } from './lib/native';

vi.mock('./lib/forum', async original => ({ ...await original<typeof import('./lib/forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('konsta/react', () => {
  const frame = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return { App: frame, Page: frame, Navbar: frame, Searchbar: frame, Button: frame };
});
vi.mock('./components/CommunityHeader', () => ({ default: ({ value }: { value: string }) => createElement('input', { 'aria-label': '搜索状态', value, readOnly: true }) }));
vi.mock('./components/CommunityHighlights', () => ({ default: () => null }));
vi.mock('./components/ForumNavigation', () => ({ default: () => null }));
vi.mock('./components/FeedPostCard', () => ({ default: () => null }));
vi.mock('./components/ProfileCenter', () => ({ default: () => null }));
vi.mock('./components/AuthPanel', () => ({ default: ({ onClose }: { onClose: () => void }) => createElement('button', { 'data-screen': 'login', onClick: onClose }, '关闭登录') }));
vi.mock('./components/PostReader', () => ({ default: ({ onBack }: { onBack: () => void }) => createElement('button', { 'data-screen': 'reader', onClick: onBack }, '关闭阅读') }));
vi.mock('./components/RegistrationPanel', () => ({ default: ({ path, onBack, onLogin, onOpen }: { path: string; onBack: () => void; onLogin: () => void; onOpen: (path: string) => void }) => createElement('section', { 'data-screen': 'registration', 'data-path': path }, createElement('button', { onClick: onBack, 'data-action': 'close-registration' }, '返回'), createElement('button', { onClick: onLogin, 'data-action': 'registration-login' }, '已有账号'), createElement('button', { onClick: () => onOpen(path), 'data-action': 'full-registration' }, '完整注册')) }));
vi.mock('./components/MessageThread', () => ({ default: ({ path, onLogin }: { path: string; onLogin: () => void }) => createElement('section', { 'data-screen': 'thread', 'data-path': path }, createElement('button', { onClick: onLogin }, '会话登录')) }));
vi.mock('./components/MessageCenter', () => ({ default: ({ initialKind, onOpenThread }: { initialKind: string; onOpenThread: (path: string) => void }) => createElement('section', { 'data-screen': 'inbox', 'data-kind': initialKind }, createElement('button', { onClick: () => onOpenThread('/notice?view=letters&synthetic_thread=42') }, '打开合成会话')) }));
vi.mock('./components/ForumPage', () => ({ default: ({ path, onBack }: { path: string; onBack: () => void }) => createElement('button', { 'data-screen': 'page', 'data-path': path, onClick: onBack }, '返回') }));
vi.mock('./components/PostEditor', () => ({ default: ({ path, onBack }: { path: string; onBack: () => void }) => createElement('button', { 'data-screen': 'editor', 'data-path': path, onClick: onBack }, '返回') }));
vi.mock('./components/AboutApp', () => ({ default: ({ onBack }: { onBack: () => void }) => createElement('section', { 'aria-label': '关于 App' }, createElement('button', { onClick: onBack }, '返回设置')) }));

const home: HomeData = { sections: [{ id: 13, name: '新手指南', description: '' }], latest: [], announcements: [], events: [], user: null };
let host: HTMLDivElement;
let root: Root;
let bridge: NonNullable<Window['OpenOriginAndroid']>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', (_cb: FrameRequestCallback) => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  history.replaceState({}, '', '#home');
  localStorage.clear();
  delete window.OpenOriginAndroid;
  bridge = { openPage: vi.fn(), setTheme: vi.fn(), share: vi.fn(), beginGithub: vi.fn() };
  vi.mocked(loadHome).mockResolvedValue(home);
  vi.mocked(loadPosts).mockResolvedValue({ posts: [], hasNext: false });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); delete window.OpenOriginAndroid; vi.unstubAllGlobals(); });
const render = async () => { await act(async () => root.render(createElement(App))); };
const navigate = async (path: string) => { await act(async () => openForumPage(path)); };
async function click(selector: string) { await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()); }
async function atHash(hash: string) { await act(async () => { await vi.waitFor(() => expect(location.hash).toBe(hash)); }); }

describe('App内页面路由与返回状态', () => {
  it('安卓注册与审批查询进入App面板；其他操作使用App表单页，不打开原网页', async () => {
    window.OpenOriginAndroid = bridge;
    await render();
    await navigate('/register?status=1');
    expect(host.querySelector('[data-screen=registration]')?.getAttribute('data-path')).toBe('/register?status=1');
    expect(bridge.openPage).not.toHaveBeenCalled();
    await click('[data-action=full-registration]');
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(host.querySelector('[data-screen=page]')?.getAttribute('data-path')).toBe('/register?status=1');
    await click('[data-screen=page]');
    await atHash('#register');
    await click('[data-action=registration-login]');
    expect(location.hash).toBe('#login');
    expect(host.querySelector('[data-screen=registration]')).toBeNull();
    expect(host.querySelector('[data-screen=login]')).not.toBeNull();
  });

  it('安卓消息保留App列表，会话路径原样传递；过期账号可重新进入登录', async () => {
    window.OpenOriginAndroid = bridge;
    vi.mocked(loadHome).mockResolvedValue({ ...home, user: { name: '合成测试账号', profileUrl: '/user?identity=synthetic' } });
    await render();
    await navigate('/notice?view=letters');
    expect(host.querySelector('[data-screen=inbox]')?.getAttribute('data-kind')).toBe('letters');
    expect(bridge.openPage).not.toHaveBeenCalled();
    await click('[data-screen=inbox] button');
    expect(host.querySelector('[data-screen=thread]')?.getAttribute('data-path')).toBe('/notice?view=letters&synthetic_thread=42');
    await click('[data-screen=thread] button');
    expect(host.querySelector('[data-screen=login]')).not.toBeNull();
    expect(history.state.ooThread).toBe('/notice?view=letters&synthetic_thread=42');
  });

  it('登录→注册→已有账号登录复用原登录项，返回一次回首页', async () => {
    await render();
    await navigate('/login');
    await navigate('/register');
    await click('[data-action=registration-login]');
    await atHash('#login');
    await click('[data-screen=login]');
    await atHash('#home');
    expect(host.querySelector('[data-screen=login]')).toBeNull();
  });

  it('注册页可用已有账号入口刷新过期的缓存登录状态', async () => {
    vi.mocked(loadHome).mockResolvedValue({ ...home, user: { name: '过期缓存', profileUrl: '/user?identity=synthetic' } });
    await render();
    await navigate('/register?status=1');
    await click('[data-action=registration-login]');
    expect(host.querySelector('[data-screen=login]')).not.toBeNull();
    expect(location.hash).toBe('#login');
  });

  it('登录返回帖子、帖子返回搜索后，关键词和高级条件不丢失', async () => {
    history.replaceState({ ooQuery: 'API', ooSearchInput: 'API', ooFilters: { scope: 'all', author: '合成作者' } }, '', '#home');
    await render();
    await navigate('/msg?id=42');
    await navigate('/login');
    await click('[data-screen=login]');
    await atHash('#post/42');
    expect(host.querySelector('[data-screen=reader]')).not.toBeNull();
    await click('[data-screen=reader]');
    await atHash('#home');
    expect(host.querySelector<HTMLInputElement>('[aria-label=搜索状态]')!.value).toBe('API');
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'API', filters: { scope: 'all', author: '合成作者' } }), expect.any(AbortSignal));
  });

  it('编辑器、附件和设置均使用App页面，返回恢复原帖子', async () => {
    window.OpenOriginAndroid = bridge;
    await render();
    await navigate('/msg?id=42');
    await navigate('/edit?id=42');
    expect(host.querySelector('[data-screen=editor]')?.getAttribute('data-path')).toBe('/edit?id=42');
    await click('[data-screen=editor]'); await atHash('#post/42');
    await navigate('/attachment?id=7');
    expect(host.querySelector('[data-screen=page]')?.getAttribute('data-path')).toBe('/attachment?id=7');
    await click('[data-screen=page]'); await atHash('#post/42');
    await navigate('/__openorigin_app__/settings');
    expect(host.querySelector('[aria-label=App设置]')).not.toBeNull();
    expect(bridge.openPage).not.toHaveBeenCalled();
  });

  it('从页面进入列表保留所有服务器筛选和分页参数', async () => {
    await render();
    const path = '/search?sosuo=API&author=someone&scope=replies&url=3';
    await navigate(path);
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ nextUrl: path, query: 'API' }), expect.any(AbortSignal));
  });

  it('更多帖子操作强制进入App语义页而非重复打开阅读器', async () => {
    await render(); await navigate('/msg?id=42');
    await act(async () => openAppPage('/msg?id=42#post-comments'));
    expect(host.querySelector('[data-screen=page]')?.getAttribute('data-path')).toBe('/msg?id=42#post-comments');
    expect(host.querySelector('[data-screen=reader]')).toBeNull();
  });

  it('屏幕保护草稿的返回标记优先于根路由关闭', async () => {
    await render(); await navigate('/add');
    const protect = (event: Event) => { (event as Event & { ooHandledByScreen?: boolean }).ooHandledByScreen = true; event.preventDefault(); };
    window.addEventListener('openorigin:back', protect);
    try {
      await act(async () => window.dispatchEvent(new Event('openorigin:back', { cancelable: true })));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(host.querySelector('[data-screen=editor]')).not.toBeNull();
    } finally { window.removeEventListener('openorigin:back', protect); }
  });

  it('站外引用只显示复制面板，提示消息可见，无浏览器跳转', async () => {
    window.OpenOriginAndroid = bridge;
    const popup = vi.spyOn(window, 'open').mockImplementation(() => null);
    await render();
    await act(async () => showContentLink('https://example.com/reference'));
    expect(host.querySelector('[aria-label=链接地址]')?.textContent).toBe('https://example.com/reference');
    await act(async () => notify('测试复制提示'));
    expect(host.querySelector('[role=status]')?.textContent).toBe('测试复制提示');
    expect(popup).not.toHaveBeenCalled(); expect(bridge.openPage).not.toHaveBeenCalled();
    popup.mockRestore();
  });

  it('五个快捷入口只在板块总览显示，板块介绍、数量和更新时间完整展示', async () => {
    const description = '完整的板块介绍应全部展示，包含工具链、部署说明与交流范围，不因两行卡片而遗漏。';
    vi.mocked(loadHome).mockResolvedValue({ ...home, sections: [{ id: 1, name: 'Agent', description, postCount: 73, lastUpdated: '最近更新于 1小时前' }] });
    await render();
    expect(host.querySelector('[aria-label=板块快捷入口]')).toBeNull();
    await act(async () => { history.replaceState({}, '', '#categories'); window.dispatchEvent(new PopStateEvent('popstate')); });
    expect(Array.from(host.querySelectorAll('.oo-board-shortcuts button')).map(button => button.textContent)).toEqual(['精选', '热议', '活动', '意见箱', 'AI新闻']);
    const card = host.querySelector('.oo-category-card')!;
    expect(card.textContent).toContain(description);
    expect(card.textContent).toContain('73 篇帖子');
    expect(card.textContent).toContain('最近更新于 1小时前');
  });

  it.each([['精选', 'featured'], ['热议', 'hot']] as const)('板块页%s加载真实排序，Android返回恢复板块页', async (label, order) => {
    window.OpenOriginAndroid = bridge;
    history.replaceState({}, '', '#categories'); await render();
    const target = Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-board-shortcuts button')).find(button => button.textContent === label)!;
    await act(async () => target.click());
    expect(loadPosts).toHaveBeenLastCalledWith(expect.objectContaining({ nextUrl: `/?view=list&order=${order}`, order }), expect.any(AbortSignal));
    expect(history.state.ooFeed).toBe(order);
    expect(bridge.openPage).not.toHaveBeenCalled();
    await act(async () => window.dispatchEvent(new Event('openorigin:back', { cancelable: true })));
    await atHash('#categories');
    expect(host.querySelector('[aria-label=板块快捷入口]')).not.toBeNull();
  });

  it.each([['活动', '/events'], ['意见箱', '/#home-feedback']] as const)('板块页%s打开对应App页面', async (label, path) => {
    history.replaceState({}, '', '#categories'); await render();
    const target = Array.from(host.querySelectorAll<HTMLButtonElement>('.oo-board-shortcuts button')).find(button => button.textContent === label)!;
    await act(async () => target.click());
    expect(host.querySelector('[data-screen=page]')?.getAttribute('data-path')).toBe(path);
  });

  it('设置里的关于App为独立内部页面，返回后保留设置，关于社区仍可访问', async () => {
    window.OpenOriginAndroid = bridge;
    await render(); await navigate('/__openorigin_app__/settings');
    const about = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.startsWith('关于 App'))!;
    await act(async () => about.click());
    expect(host.querySelector('[aria-label="关于 App"]')).not.toBeNull();
    expect(location.hash).toBe('#about');
    expect(bridge.openPage).not.toHaveBeenCalled();
    await click('[aria-label="关于 App"] button'); await atHash('#settings');
    const community = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.startsWith('关于社区'))!;
    await act(async () => community.click());
    expect(host.querySelector('[data-screen=page]')?.getAttribute('data-path')).toBe('/about');
  });
});

