import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfileCenter, { type ProfileCenterProps } from './ProfileCenter';

let host: HTMLDivElement, root: Root;
const onOpen = vi.fn(), onLogin = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
});
async function render(user: ProfileCenterProps['user']) {
  await act(async () => root.render(createElement(ProfileCenter, { user, onOpen, onLogin, appearance: 'system', onAppearance: vi.fn() })));
}
async function click(label: string) {
  const target = [...host.querySelectorAll('button')].find(button => button.textContent?.includes(label));
  expect(target).toBeDefined();
  await act(async () => target!.click());
}

describe('个人中心直达操作', () => {
  it('访客登录和注册分别处理，意见箱和版本信息不要求登录', async () => {
    await render(null); await click('注册账号'); await click('社区反馈'); await click('版本与更新');
    expect(onOpen.mock.calls).toEqual([['/register'], ['/#home-feedback'], ['/__openorigin_app__/about']]);
    expect(onLogin).not.toHaveBeenCalled();
    await click('点击登录');
    expect(onLogin).toHaveBeenCalledOnce();
  });
  it('成员主页和编辑资料互不重叠，退出后移除身份和编辑入口', async () => {
    await render({ name: '测试成员', profileUrl: '/user?identity=sandbox' });
    await click('主页与帖子'); await click('编辑资料');
    expect(onOpen.mock.calls).toEqual([['/user?identity=sandbox'], ['/setup']]);
    await render(null);
    expect(host.textContent).not.toContain('测试成员');
    expect(host.textContent).not.toContain('编辑资料');
  });
});
