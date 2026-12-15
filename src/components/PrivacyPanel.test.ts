import { act, createElement as h, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AppPanels from './AppPanels';
import { useTopicRead, VisitedTopicsProvider } from '../lib/visited';

const appInfo = vi.hoisted(() => ({ packageId: 'link.openorigin.app' }));
vi.mock('../lib/app-info', () => ({ APP_INFO: appInfo }));

let host: HTMLElement, root: Root;
const a = '/user?identity=fixture-a', b = '/user?identity=fixture-b';
const key = (guest: boolean) => 'oo_android_visited_v1:' + (guest ? 'guest' : 'member:fixture-a');
const second = 'oo_android_visited_v1:member:fixture-b';
const fetchMock = vi.fn(), leave = vi.fn();
function Indicator() { return h('span', { id: 'badge' }, useTopicRead('45') ? '已读' : '未读'); }
function button(text: string) {
  const el = Array.from(host.querySelectorAll('button')).find(n => (n.textContent || n.getAttribute('aria-label') || '').startsWith(text));
  if (!el) throw new Error('Missing: ' + text);
  return el;
}
async function click(text: string) { await act(async () => button(text).click()); }
async function back() {
  const e = new Event('openorigin:back', { cancelable: true });
  await act(async () => { window.dispatchEvent(e); });
  expect(e.defaultPrevented).toBe(true);
}
async function render(profile: string | null | undefined) {
  const children = h(Fragment, null, h(Indicator), h(AppPanels, {
    screen: 'settings', user: profile ? { profileUrl: profile, name: '演示' } : null,
    appearance: 'system', onAppearance: vi.fn(), onNavigate: vi.fn(), onBack: leave,
  }));
  await act(async () => root.render(h(VisitedTopicsProvider, { profile, children })));
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetchMock);
  vi.clearAllMocks();
  appInfo.packageId = 'link.openorigin.app';
  localStorage.clear();
  localStorage.setItem(key(true), '["45","51"]');
  localStorage.setItem(key(false), '["45"]');
  localStorage.setItem(second, '["45","47","49"]');
  localStorage.setItem('oo_android_theme', 'dark');
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear();
  expect(fetchMock).not.toHaveBeenCalled();
});

describe('数据与隐私', () => {
  it.each(['link.openorigin.app', 'link.openorigin.app.preview'])('按包名区分更新方式，阅读说明无需登录或请求权限：%s', async packageId => {
    appInfo.packageId = packageId;
    const bridgeCall = vi.fn();
    vi.stubGlobal('OpenOriginAndroid', new Proxy({}, { get: () => bridgeCall }));
    await render(null);
    await click('数据与隐私');
    const update = host.querySelector('.oo-privacy-details details:last-of-type')!;
    await act(async () => update.querySelector('summary')!.click());
    expect(update.textContent).toContain('不需要论坛或 GitHub 账号');
    if (packageId.endsWith('.preview')) {
      expect(update.textContent).toContain('预览版不自动检查正式版本，也不发送新版本通知');
      expect(update.textContent).not.toContain('每 12 小时');
      expect(update.textContent).not.toContain('分别开关');
    } else {
      expect(update.textContent).toContain('分别开关前台自动检查');
      expect(update.textContent).toContain('新版本通知默认关闭');
      expect(update.textContent).toContain('联网时约每 12 小时');
      expect(update.textContent).toContain('实际时间可能延后');
      expect(update.textContent).toContain('打开「关于 App」，不会自动下载或安装');
    }
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it.each([true, false])('只有确认才清除当前身份的帖子标记，列表立即同步，访客=%s', async guest => {
    const keep = localStorage.getItem(key(!guest));
    await render(guest ? null : a);
    await click('数据与隐私');
    expect(host.querySelector('.oo-read-count strong')?.textContent).toBe(guest ? '2' : '1');
    expect(host.querySelector('#badge')?.textContent).toBe('已读');
    await click('清除帖子已读记录');
    expect(document.activeElement).toBe(button('取消'));
    await click('取消');
    expect(localStorage.getItem(key(guest))).not.toBeNull();
    expect(document.activeElement).toBe(button('清除帖子已读记录'));
    await click('清除帖子已读记录');
    await click('确认清除');
    expect(host.querySelector('#badge')?.textContent).toBe('未读');
    expect(host.querySelector('.oo-read-count strong')?.textContent).toBe('0');
    expect(host.textContent).toContain('已清除本机帖子已读记录。');
    expect(localStorage.getItem(key(guest))).toBeNull();
    expect(localStorage.getItem(key(!guest))).toBe(keep);
    expect(localStorage.getItem(second)).toBe('["45","47","49"]');
    expect(localStorage.getItem('oo_android_theme')).toBe('dark');
    await act(async () => root.render(null));
    await render(guest ? null : a);
    expect(host.querySelector('#badge')?.textContent).toBe('未读');
  });

  it('身份变化取消旧确认；未识别身份时无法清除，说明仍可阅读', async () => {
    await render(a);
    await click('数据与隐私');
    await click('清除帖子已读记录');
    await render(b);
    expect(host.textContent).not.toContain('确认清除');
    expect(host.querySelector('.oo-read-count strong')?.textContent).toBe('3');
    await render(undefined);
    expect(host.textContent).not.toContain('清除帖子已读记录');
    expect(host.textContent).toContain('暂未确认当前身份');
    expect(host.querySelectorAll('.oo-privacy-details details')).toHaveLength(3);
    expect(host.textContent).toContain('Microsoft');
    expect(host.textContent).toContain('GitHub');
    expect(localStorage.getItem(key(false))).toBe('["45"]');
    expect(localStorage.getItem(second)).toBe('["45","47","49"]');
  });

  it.each(['toolbar', 'system'])('%s 返回先取消确认，再回设置并恢复滚动与焦点', async mode => {
    const dismiss = mode === 'toolbar' ? () => click('返回') : back;
    await render(a);
    host.querySelector<HTMLElement>('.oo-app-panel-scroll')!.scrollTop = 150;
    await click('数据与隐私');
    await click('清除帖子已读记录');
    await dismiss();
    expect(host.querySelector('.oo-read-confirm')).toBeNull();
    expect(host.querySelector('.oo-read-manager')).not.toBeNull();
    await dismiss();
    expect(leave).not.toHaveBeenCalled();
    expect(host.querySelector<HTMLElement>('.oo-app-panel-scroll')?.scrollTop).toBe(150);
    expect(document.activeElement).toBe(button('数据与隐私'));
    expect(localStorage.getItem(key(false))).toBe('["45"]');
  });

  it.each(['throw', 'unchanged'])('删除失败不误报成功并可重试：%s', async reason => {
    await render(a);
    await click('数据与隐私');
    const fail = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      if (reason === 'throw') throw new Error('blocked');
    });
    await click('清除帖子已读记录');
    await click('确认清除');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('未能确认清除');
    expect(host.querySelector('#badge')?.textContent).toBe('已读');
    fail.mockRestore();
    await click('清除帖子已读记录');
    await click('确认清除');
    expect(host.querySelector('#badge')?.textContent).toBe('未读');
  });

  it('记录损坏可清理，不把错误当作正常空状态', async () => {
    localStorage.setItem(key(true), '{broken');
    await render(null);
    await click('数据与隐私');
    expect(host.textContent).toContain('部分记录无法读取');
    await click('清除帖子已读记录');
    await click('确认清除');
    expect(host.textContent).not.toContain('部分记录无法读取');
    expect(localStorage.getItem(key(true))).toBeNull();
  });
});
