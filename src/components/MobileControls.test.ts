import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthPanel from './AuthPanel';
import ForumTopicCard from './ForumTopicCard';
import ForumNavigation from './ForumNavigation';
import { loadLoginSession, refreshLoginCaptcha, submitPasswordLogin } from '../lib/auth';
import { shareForumPage } from '../lib/native';

vi.mock('../lib/auth', async original => ({
  ...await original<typeof import('../lib/auth')>(), loadLoginSession: vi.fn(), refreshLoginCaptcha: vi.fn(), submitPasswordLogin: vi.fn(),
}));
vi.mock('../lib/native', async original => ({
  ...await original<typeof import('../lib/native')>(), shareForumPage: vi.fn(),
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const click = async (selector: string) => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());

describe('移动端控件和触控状态', () => {
  it('登录字段使用可见标签；切换密码可见性和验证码重试都不会提交表单', async () => {
    const session = { action: '/actions/login' as const, hidden: {}, captchaUrl: '/one', captchaRefreshPath: '/captcha',
      identifierLabel: '邮箱或 UID', identifierPlaceholder: '输入 UID' };
    vi.mocked(loadLoginSession).mockResolvedValue(session);
    vi.mocked(refreshLoginCaptcha).mockReturnValue({ ...session, captchaUrl: '/two' });
    await act(async () => root.render(createElement(AuthPanel, { onSuccess: vi.fn(), onClose: vi.fn() })));
    const inputs = [...host.querySelectorAll('input')];
    expect(inputs.map(el => el.labels?.[0]?.textContent)).toEqual(['邮箱或 UID', '密码', '验证码']);
    const password = inputs[1];
    expect(password.type).toBe('password');
    await click('[aria-label="显示密码"]');
    expect(password.type).toBe('text');
    await click('[aria-label="隐藏密码"]');
    expect(password.type).toBe('password');
    await act(async () => { host.querySelector('img')!.dispatchEvent(new Event('error')); });
    expect(host.textContent).toContain('点击重试');
    expect(host.querySelector<HTMLButtonElement>('[type=submit]')?.disabled).toBe(true);
    await click('[aria-label="刷新验证码"]');
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/two');
    expect(submitPasswordLogin).not.toHaveBeenCalled();
  });

  it('帖子卡片封面失效会收起，评论与分享入口分别使用讨论锚点和帖子原链接', async () => {
    const onNavigate = vi.fn();
    const topic = { title: '测试主题', href: '/msg?id=42#reply-8', cover: '/broken.jpg', badges: [], metrics: [], tags: [] };
    await act(async () => root.render(createElement(ForumTopicCard, { topic, onNavigate })));
    await act(async () => { host.querySelector('img')!.dispatchEvent(new Event('error')); });
    expect(host.querySelector('.oo-cool-post-media')).toBeNull();
    await click('.oo-topic-shortcuts button');
    expect(onNavigate).toHaveBeenCalledWith('/msg?id=42#post-comments');
    await click('[aria-label="分享帖子"]');
    expect(shareForumPage).toHaveBeenCalledWith(topic.title, topic.href);
  });

  it('拖动手势结束后未生成 click，下一次独立发帖和键盘操作仍可触发', async () => {
    const onNavigate = vi.fn(), onCreate = vi.fn();
    await act(async () => root.render(createElement(ForumNavigation, { active: 'home', onNavigate, onCreate })));
    const nav = host.querySelector('nav')!;
    Object.assign(nav, { setPointerCapture: vi.fn(), hasPointerCapture: () => false });
    const event = (selector: string, name: string) => host.querySelector(selector)!.dispatchEvent(
      new MouseEvent(name, { bubbles: true, button: 0, detail: 1, clientX: 10 }));
    await act(async () => {
      event('[data-destination=home]', 'pointerdown');
      event('nav', 'pointerup');
      event('.oo-forum-create', 'pointerdown');
      event('.oo-forum-create', 'click');
    });
    expect(onCreate).toHaveBeenCalledTimes(1);
    await click('[data-destination=profile]');
    expect(onNavigate.mock.calls).toEqual([['home'], ['profile']]);
  });
});
