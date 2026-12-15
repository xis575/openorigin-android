import { act, createElement, StrictMode, useEffect, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { loadHome, loadPosts, type HomeData } from './lib/forum';
import { openAppPage, openForumPage } from './lib/native';
import type { MessageKind } from './lib/messages';
import { loadWallet, WalletError } from './lib/wallet';

vi.mock('./lib/forum', async original => ({ ...await original<typeof import('./lib/forum')>(), loadHome: vi.fn(), loadPosts: vi.fn() }));
vi.mock('./lib/wallet', async original => ({ ...await original<typeof import('./lib/wallet')>(), loadWallet: vi.fn() }));
vi.mock('konsta/react', () => {
  const frame = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return { App: frame, Page: frame, Navbar: frame, Searchbar: frame, Button: frame };
});
vi.mock('./lib/use-activity', () => ({ useForumActivity: vi.fn() }));
vi.mock('./components/CommunityHeader', () => ({ default: () => null }));
vi.mock('./components/CommunityHighlights', () => ({ default: () => null }));
vi.mock('./components/FeedPostCard', () => ({ default: () => null }));
vi.mock('./components/ForumNavigation', () => ({ default: ({ onCreate }: { onCreate: () => void }) => createElement('button', { onClick: onCreate }, '发布新帖子') }));
vi.mock('./components/MessageCenter', () => ({ default: function MessageCenterFixture({ initialKind = 'notifications', onKindChange, onOpenThread }: { initialKind?: MessageKind; onKindChange?: (kind: MessageKind) => void; onOpenThread: (path: string) => void }) {
  const [kind, setKind] = useState<MessageKind>(initialKind);
  useEffect(() => setKind(initialKind), [initialKind]);
  return createElement('section', { 'aria-label': '消息中心', 'data-kind': kind },
    ...(['notifications', 'letters', 'staff'] as const).map(next => createElement('button', { key: next, onClick: () => { setKind(next); onKindChange?.(next); } }, `切换${next}`)),
    createElement('button', { onClick: () => onOpenThread(kind === 'letters' ? '/notice?view=letters&synthetic_thread=42' : '/notice?view=staff&synthetic_message=42') }, '打开当前消息详情'));
} }));
vi.mock('./components/AuthPanel', () => ({ default: ({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) => createElement('section', { 'aria-label': '登录面板' }, createElement('button', { 'aria-label': '返回', onClick: onClose }, '关闭登录'), createElement('button', { onClick: onSuccess }, '完成登录')) }));
vi.mock('./components/RegistrationPanel', () => ({ default: ({ onSuccess }: { onSuccess: () => void }) => createElement('section', { 'aria-label': '注册面板' }, createElement('button', { onClick: onSuccess }, '完成注册')) }));
vi.mock('./components/PostEditor', () => ({ default: ({ path }: { path: string }) => createElement('section', { 'aria-label': '合成编辑器', 'data-path': path }, '编辑器') }));
vi.mock('./components/MessageThread', () => ({ default: ({ onBack }: { onBack: () => void }) => createElement('section', { 'aria-label': '合成私信详情' }, createElement('button', { 'aria-label': '返回', onClick: onBack }, '返回')) }));
vi.mock('./components/ForumPage', () => ({ default: ({ path, onBack, onNavigate, onSelectSection }: import('./components/ForumPage').ForumPageProps) =>
  createElement('section', { 'aria-label': '合成论坛页面', 'data-path': path },
    createElement('button', { 'aria-label': '返回', onClick: onBack }, '返回'),
    createElement('button', { onClick: () => onNavigate('/about') }, '打开另一论坛页面'),
    createElement('button', { onClick: () => onNavigate('/notice?view=staff&id=41') }, '查看通知'),
    ...[
      ['全部通知', '/notice'], ['站务通知', '/notice?view=staff'], ['只看未读', '/notice?view=staff&filter=unread'],
      ['下一页', '/notice?view=staff&filter=unread&url=2'], ['私信', '/notice?view=letters'],
      ['我的邀请', '/account?view=invites'], ['钱包', '/account?view=wallet'],
      ['成员回复', '/user?identity=one&view=replies'], ['其他成员', '/user?identity=two'],
    ].map(([label, href]) => createElement('button', { key: label, onClick: () => onSelectSection!(href) }, label)),
  ),
}));
vi.mock('./components/AboutApp', () => ({ default: ({ onBack, notificationCheck }: { onBack: () => void; notificationCheck?: number }) => createElement('section', { 'aria-label': '关于 App', 'data-check': notificationCheck }, createElement('button', { 'aria-label': '返回', onClick: onBack }, '返回')) }));

const fixture: HomeData = { sections: [], latest: [], announcements: [], events: [], user: null };
const walletFixture = { balance: { label: '可用O币', value: '12' }, totals: [], earn: { title: '获取', description: '', rules: [] }, spend: { title: '使用', description: '', rules: [] }, entries: [] };
let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal('requestAnimationFrame', (_callback: FrameRequestCallback) => 1);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  history.replaceState({ ooTab: 'profile' }, '', '#profile');
  localStorage.clear();
  delete window.OpenOriginAndroid;
  vi.mocked(loadHome).mockResolvedValue(fixture);
  vi.mocked(loadPosts).mockResolvedValue({ posts: [], hasNext: false });
  vi.mocked(loadWallet).mockReset();
  vi.mocked(loadWallet).mockResolvedValue(walletFixture);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(StrictMode, null, createElement(App))));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function panel(label: string): HTMLElement {
  const node = host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  expect(node, `Expected panel ${label}`).not.toBeNull();
  return node!;
}
async function clickText(text: string, parent: ParentNode = host) {
  const button = Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent === text || item.querySelector('strong')?.textContent === text);
  expect(button, `Expected button ${text}`).toBeDefined();
  await act(async () => button!.click());
}
async function traverse(action: () => void, description: string) {
  await act(async () => {
    let timer: number;
    let onPopState: () => void;
    const traversed = new Promise<void>((resolve, reject) => {
      onPopState = () => { window.clearTimeout(timer); resolve(); };
      window.addEventListener('popstate', onPopState, { once: true });
      timer = window.setTimeout(() => reject(new Error(`No history traversal after ${description}`)), 3000);
    });
    try {
      action();
      await traversed;
    } finally {
      window.clearTimeout(timer!);
      window.removeEventListener('popstate', onPopState!);
    }
  });
}
async function back(method: 'toolbar' | 'android', label: string) {
  await traverse(() => {
    if (method === 'toolbar') panel(label).querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click();
    else {
      const event = new Event('openorigin:back', { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
  }, `${method} back from ${label}`);
}

describe('真实 App 页面历史：每次返回只退出一级', () => {
  it('从通知打开版本页并核对；重复点击不叠加，手动再次进入不重复触发', async () => {
    const alert = () => act(async () => openForumPage('/__openorigin_app__/about#release-notice'));
    await alert();
    expect(location.hash).toBe('#about');
    expect(panel('关于 App').dataset.check).toBe('1');
    const before = history.length;
    await alert();
    expect(panel('关于 App').dataset.check).toBe('2');
    expect(history.length).toBe(before);
    await back('android', '关于 App');
    expect(location.hash).toBe('#profile');
    await act(async () => openForumPage('/__openorigin_app__/about'));
    expect(panel('关于 App').dataset.check).toBe('0');
  });

  it('点击通知不会打断编辑器或清空草稿所在的页面', async () => {
    await act(async () => openForumPage('/edit?id=41'));
    const editor = panel('合成编辑器');
    const before = history.length;
    await act(async () => openForumPage('/__openorigin_app__/about#release-notice'));
    expect(history.length).toBe(before);
    expect(panel('合成编辑器')).toBe(editor);
    expect(location.hash).toBe('#editor');
    expect(host.querySelector('[aria-label="关于 App"]')).toBeNull();
  });

  it.each(['profile', 'tools'] as const)('%s钱包入口：单次系统返回恢复真实父页面', async source => {
    if (source === 'tools') await clickText('更多');
    await clickText('O币钱包', panel(source === 'tools' ? '社区功能' : '个人中心'));
    expect(location.hash).toBe('#wallet'); expect(panel('钱包').textContent).toContain('12');
    await back('android', '钱包');
    expect(location.hash).toBe(source === 'tools' ? '#tools' : '#profile');
    expect(host.querySelector('[aria-label="钱包"]')).toBeNull();
    expect(panel(source === 'tools' ? '社区功能' : '个人中心')).toBeDefined();
    if (source === 'tools') { await back('android', '社区功能'); expect(location.hash).toBe('#profile'); }
  });

  it('钱包登录覆盖取消后回钱包，再一次返回直接回我的，不留下重复钱包历史', async () => {
    vi.mocked(loadWallet).mockRejectedValue(new WalletError('请先登录', 'login_required'));
    await clickText('O币钱包', panel('个人中心'));
    await clickText('登录社区账号', panel('钱包'));
    expect(location.hash).toBe('#login');
    vi.mocked(loadWallet).mockResolvedValue(walletFixture);
    await back('android', '登录面板');
    expect(location.hash).toBe('#wallet'); expect(panel('钱包').textContent).toContain('12');
    await back('toolbar', '钱包');
    expect(location.hash).toBe('#profile'); expect(host.querySelector('[aria-label="钱包"]')).toBeNull();
  });

  it.each(['toolbar', 'android'] as const)('%s：我的 → 社区功能 → 活动，连续每次返回都立即回到上一级', async method => {
    await clickText('更多'); expect(location.hash).toBe('#tools');
    await clickText('社区活动', panel('社区功能'));
    expect(panel('合成论坛页面').dataset.path).toBe('/events');
    await back(method, '合成论坛页面');
    expect(location.hash).toBe('#tools'); expect(panel('社区功能')).toBeDefined();
    expect(host.querySelector('[aria-label="合成论坛页面"]')).toBeNull();
    await back(method, '社区功能');
    expect(location.hash).toBe('#profile'); expect(panel('个人中心')).toBeDefined();
    expect(host.querySelector('[aria-label="社区功能"]')).toBeNull();
  });

  it.each(['toolbar', 'android'] as const)('%s：我的 → 社区功能 → 风云榜，单次返回恢复功能目录', async method => {
    await clickText('更多'); await clickText('风云榜', panel('社区功能'));
    expect(panel('合成论坛页面').dataset.path).toBe('/?view=ranks');
    await back(method, '合成论坛页面');
    expect(location.hash).toBe('#tools'); expect(panel('社区功能')).toBeDefined();
    expect(host.querySelector('[aria-label="合成论坛页面"]')).toBeNull();
  });

  it.each(['toolbar', 'android'] as const)('%s：设置 → 关于 App，单次返回设置，再单次返回我的', async method => {
    await act(async () => panel('个人中心').querySelector<HTMLButtonElement>('button[aria-label="设置"]')!.click());
    await clickText('关于 App', panel('App设置'));
    expect(location.hash).toBe('#about');
    await back(method, '关于 App');
    expect(location.hash).toBe('#settings'); expect(panel('App设置')).toBeDefined();
    expect(host.querySelector('[aria-label="关于 App"]')).toBeNull();
    await back(method, 'App设置');
    expect(location.hash).toBe('#profile'); expect(host.querySelector('[aria-label="App设置"]')).toBeNull();
  });

  it('同为 #page 的两个子页仍逐级恢复对应的页面内容', async () => {
    await clickText('更多'); await clickText('社区活动', panel('社区功能'));
    await clickText('打开另一论坛页面', panel('合成论坛页面'));
    expect(panel('合成论坛页面').dataset.path).toBe('/about');
    await back('toolbar', '合成论坛页面');
    expect(location.hash).toBe('#page');
    expect(panel('合成论坛页面').dataset.path).toBe('/events');
    await back('android', '合成论坛页面');
    expect(location.hash).toBe('#tools'); expect(host.querySelector('[aria-label="合成论坛页面"]')).toBeNull();
  });

  it.each([['通知', 'notifications'], ['私信', 'letters']] as const)('社区功能 → %s，系统返回恢复功能目录而不新增首页历史', async (label, kind) => {
    await clickText('更多');
    await clickText(label, panel('社区功能'));
    expect(location.hash).toBe('#messages');
    expect(panel('消息中心').dataset.kind).toBe(kind);
    await back('android', '消息中心');
    expect(location.hash).toBe('#tools');
    expect(panel('社区功能')).toBeDefined();
    expect(host.querySelector('[aria-label="消息中心"]')).toBeNull();
    await back('android', '社区功能');
    expect(location.hash).toBe('#profile');
  });

  it.each(['toolbar', 'android'] as const)('%s：消息分类、阅读状态与分页共用历史，站务详情保留父页及滚动位置', async method => {
    await act(async () => openForumPage('/notice'));
    await act(async () => openAppPage('/notice'));
    const list = panel('合成论坛页面');
    const length = history.length;
    for (const label of ['站务通知', '全部通知', '站务通知', '只看未读', '下一页']) {
      await clickText(label, list);
      expect(history.state.ooDepth).toBe(2);
      expect(history.length).toBe(length);
    }
    expect(history.state.ooPage).toBe('/notice?view=staff&filter=unread&url=2');
    list.scrollTop = 480;
    await clickText('查看通知', list);
    expect(history.state.ooDepth).toBe(3);
    expect(panel('合成论坛页面').dataset.path).toBe('/notice?view=staff&id=41');
    expect(list.closest('[inert][aria-hidden="true"]')).not.toBeNull();
    await back(method, '合成论坛页面');
    expect(panel('合成论坛页面')).toBe(list);
    expect(list.scrollTop).toBe(480);
    expect(list.closest('[inert]')).toBeNull();
    expect(history.state.ooPage).toBe('/notice?view=staff&filter=unread&url=2');
    await back(method, '合成论坛页面');
    expect(location.hash).toBe('#messages');
    expect(history.state.ooDepth).toBe(1);
    expect(host.querySelector('[aria-label="合成论坛页面"]')).toBeNull();
  });

  it('从消息分类进入私信复用底栏，返回时不会再出现消息分类', async () => {
    await act(async () => openForumPage('/notice'));
    await act(async () => openAppPage('/notice'));
    await clickText('站务通知', panel('合成论坛页面'));
    await traverse(() => {
      const button = Array.from(panel('合成论坛页面').querySelectorAll('button')).find(node => node.textContent === '私信');
      button!.click();
    }, '返回底栏私信');
    expect(panel('消息中心').dataset.kind).toBe('letters');
    expect(history.state.ooDepth).toBe(1);
    await back('android', '消息中心');
    expect(location.hash).toBe('#profile');
  });

  it('同一账户与同一成员的栏目就地切换，不合并钱包或其他成员', async () => {
    await act(async () => openAppPage('/account'));
    await clickText('我的邀请', panel('合成论坛页面'));
    expect(history.state.ooDepth).toBe(1);
    await clickText('钱包', panel('合成论坛页面'));
    expect(location.hash).toBe('#wallet');
    await back('android', '钱包');
    expect(panel('合成论坛页面').dataset.path).toBe('/account?view=invites');
    await back('toolbar', '合成论坛页面');
    await act(async () => openAppPage('/user?identity=one'));
    await clickText('成员回复', panel('合成论坛页面'));
    expect(history.state.ooDepth).toBe(1);
    await clickText('其他成员', panel('合成论坛页面'));
    expect(history.state.ooDepth).toBe(2);
    await back('android', '合成论坛页面');
    expect(panel('合成论坛页面').dataset.path).toBe('/user?identity=one&view=replies');
  });

  it('正常退出动画中同一帧收到两次系统返回只退一层', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    await clickText('更多'); await clickText('社区活动', panel('社区功能'));
    await clickText('打开另一论坛页面', panel('合成论坛页面'));
    expect(panel('合成论坛页面').dataset.path).toBe('/about');
    await act(async () => {
      window.dispatchEvent(new Event('openorigin:back', { cancelable: true }));
      window.dispatchEvent(new Event('openorigin:back', { cancelable: true }));
      await new Promise(resolve => setTimeout(resolve, 370));
    });
    expect(location.hash).toBe('#page');
    expect(panel('合成论坛页面').dataset.path).toBe('/events');
  });

  it('退出动画期间发生真实popstate后，旧计时器不能继续退出新恢复的页面', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    await clickText('更多'); await clickText('社区活动', panel('社区功能'));
    await clickText('打开另一论坛页面', panel('合成论坛页面'));
    await act(async () => {
      panel('合成论坛页面').querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click();
      await new Promise(resolve => setTimeout(resolve, 40));
    });
    await act(async () => {
      history.back();
      await new Promise(resolve => setTimeout(resolve, 40));
    });
    expect(location.hash).toBe('#page');
    expect(panel('合成论坛页面').dataset.path).toBe('/events');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
    expect(location.hash).toBe('#page');
    expect(panel('合成论坛页面').dataset.path).toBe('/events');
    expect(host.querySelector('.is-closing')).toBeNull();
  });

  it.each(['toolbar', 'browser'] as const)('%s取消带后续目标的登录后，新注册成功不会跳转旧目标', async cancel => {
    await clickText('发布新帖子');
    expect(location.hash).toBe('#login'); expect(panel('登录面板')).toBeDefined();
    if (cancel === 'toolbar') await back('toolbar', '登录面板');
    else await traverse(() => history.back(), 'browser cancellation of login');
    expect(location.hash).toBe('#profile');
    expect(host.querySelector('[aria-label="登录面板"]')).toBeNull();
    await act(async () => openForumPage('/register'));
    expect(location.hash).toBe('#register');
    await traverse(() => panel('注册面板').querySelector<HTMLButtonElement>('button')!.click(), 'fresh registration success');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(location.hash).toBe('#profile');
    expect(host.querySelector('[aria-label="合成编辑器"]')).toBeNull();
    expect(host.querySelector('[aria-label="注册面板"]')).toBeNull();
  });

  it.each(['letters', 'staff'] as const)('消息中心内部切换到%s后，详情返回保留已选标签', async kind => {
    await clickText('更多'); await clickText('通知', panel('社区功能'));
    expect(panel('消息中心').dataset.kind).toBe('notifications');
    await clickText(`切换${kind}`, panel('消息中心'));
    expect(panel('消息中心').dataset.kind).toBe(kind);
    await clickText('打开当前消息详情', panel('消息中心'));
    expect(history.state.ooMessageKind).toBe(kind);
    if (kind === 'letters') expect(panel('合成私信详情')).toBeDefined();
    else expect(panel('合成论坛页面').dataset.path).toBe('/notice?view=staff&synthetic_message=42');
    await back('android', kind === 'letters' ? '合成私信详情' : '合成论坛页面');
    expect(location.hash).toBe('#messages');
    expect(panel('消息中心').dataset.kind).toBe(kind);
    expect(host.querySelector('[aria-label="合成私信详情"]')).toBeNull();
    expect(host.querySelector('[aria-label="合成论坛页面"]')).toBeNull();
  });
});

describe('个人中心快捷入口', () => {
  const member = { name: '合成成员', profileUrl: '/user?identity=test-profile' };
  it('主页和帖子共用一个入口，签到单独打开，不自动提交', async () => {
    vi.mocked(loadHome).mockResolvedValue({ ...fixture, user: member });
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    const center = panel('个人中心');
    expect(center.querySelector('.oo-cool-profile-identity')?.textContent).toContain('主页与帖子');
    expect(center.querySelector('.oo-cool-profile-grid')?.textContent).not.toContain('我的帖子');
    await act(async () => center.querySelector<HTMLButtonElement>('.oo-cool-profile-identity')!.click());
    expect(panel('合成论坛页面').dataset.path).toBe(member.profileUrl);
    await back('android', '合成论坛页面');
    await clickText('签到与成长', panel('个人中心'));
    expect(panel('合成论坛页面').dataset.path).toBe('/#app-checkin');
  });

  it.each([['我的收藏', 'saved'], ['我的回复', 'replies']])('访客点%s，登录后按新账号定位，返回一次回个人中心', async (label, view) => {
    await clickText(label, panel('个人中心'));
    vi.mocked(loadHome).mockResolvedValue({ ...fixture, user: member });
    await traverse(() => panel('登录面板').querySelectorAll('button')[1].click(), '完成登录');
    expect(panel('合成论坛页面').dataset.path).toBe(member.profileUrl + '&view=' + view);
    await back('android', '合成论坛页面');
    expect(location.hash).toBe('#profile');
  });

  it('取消登录后不会在下次登录误开上一次的收藏', async () => {
    await clickText('我的收藏', panel('个人中心'));
    await back('toolbar', '登录面板');
    await clickText('点击登录', panel('个人中心'));
    vi.mocked(loadHome).mockResolvedValue({ ...fixture, user: member });
    await traverse(() => panel('登录面板').querySelectorAll('button')[1].click(), '另一次登录');
    expect(location.hash).toBe('#profile');
    expect(host.querySelector('[aria-label="合成论坛页面"]')).toBeNull();
  });
});
