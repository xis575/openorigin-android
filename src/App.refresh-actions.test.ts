import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { loadHome, loadPosts, type HomeData } from './lib/forum';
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
vi.mock('./components/FeedPostCard', () => ({ default: () => null }));
vi.mock('./components/ForumNavigation', () => ({ default: () => null }));
vi.mock('./components/ProfileCenter', () => ({ default: () => createElement('section', { 'aria-label': '个人中心' }, '个人中心') }));

const fixture: HomeData = { sections: [], latest: [], announcements: [], events: [], user: { name: '合成账号', profileUrl: '/user?identity=synthetic-refresh' } };
const inbox: MessageInbox = { status: 'ready', kind: 'notifications', sourcePath: '/notice', items: [{ id: 'synthetic-notice', title: '原有通知', body: '', href: '/msg?id=42', unread: false }] };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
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
  vi.unstubAllGlobals();
});

async function render() { await act(async () => root.render(createElement(App))); }
async function click(label: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  expect(button, label).not.toBeNull();
  await act(async () => button!.click());
}

describe('页面刷新入口对应实际内容', () => {
  it('消息页只保留消息刷新；点击后更新通知内容，不额外请求首页或帖子，个人中心仍可达', async () => {
    await render();
    expect(host.querySelector('[aria-label="刷新社区内容"]')).toBeNull();
    expect(host.querySelectorAll('[aria-label="刷新消息"]')).toHaveLength(1);
    expect(host.textContent).toContain('原有通知');
    expect(loadHome).toHaveBeenCalledOnce();
    expect(loadPosts).toHaveBeenCalledOnce();
    vi.mocked(loadMessageInbox).mockResolvedValue({ ...inbox, items: [{ ...inbox.items[0], title: '刷新后的通知' }] });
    await click('刷新消息');
    expect(loadMessageInbox).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('刷新后的通知');
    expect(host.textContent).not.toContain('原有通知');
    expect(loadHome).toHaveBeenCalledOnce();
    expect(loadPosts).toHaveBeenCalledOnce();
    await click('个人中心：合成账号');
    expect(location.hash).toBe('#profile');
    expect(host.querySelector('[aria-label="个人中心"]')).not.toBeNull();
  });

  it('板块页仍保留社区刷新入口并重新加载社区信息', async () => {
    history.replaceState({ ooTab: 'categories' }, '', '#categories');
    await render();
    await click('刷新社区内容');
    expect(loadHome).toHaveBeenCalledTimes(2);
    expect(loadPosts).toHaveBeenCalledTimes(2);
    expect(loadMessageInbox).not.toHaveBeenCalled();
    expect(location.hash).toBe('#categories');
  });
});
