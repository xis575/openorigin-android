import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyText, downloadForumFile, FORUM_ORIGIN, openAppPage, openForumPage, shareForumPage, showContentLink, syncNativeTheme } from './native';

let cleanups: Array<() => void> = [];
let openWindow: ReturnType<typeof vi.spyOn>;
let network = vi.fn();
let clipboard = vi.fn();
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const originalShare = Object.getOwnPropertyDescriptor(navigator, 'share');
const originalCopy = Object.getOwnPropertyDescriptor(document, 'execCommand');

function capture(name: string, handled = false): CustomEvent[] {
  const events: CustomEvent[] = [];
  const listener = (event: Event) => { events.push(event as CustomEvent); if (handled) event.preventDefault(); };
  window.addEventListener(name, listener);
  cleanups.push(() => window.removeEventListener(name, listener));
  return events;
}
function navigatorValue(name: string, value: unknown): void { Object.defineProperty(navigator, name, { configurable: true, value }); }
function installBridge() {
  const bridge = { openPage: vi.fn(), share: vi.fn(), beginGithub: vi.fn(), setTheme: vi.fn(), download: vi.fn() };
  window.OpenOriginAndroid = bridge;
  return bridge;
}

beforeEach(() => {
  cleanups = [];
  delete window.OpenOriginAndroid;
  openWindow = vi.spyOn(window, 'open').mockReturnValue(null);
  network = vi.fn(() => { throw new Error('Navigation tests must never fetch'); });
  vi.stubGlobal('fetch', network);
  clipboard = vi.fn().mockResolvedValue(undefined);
  navigatorValue('clipboard', { writeText: clipboard });
  navigatorValue('share', undefined);
});
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  expect(network).not.toHaveBeenCalled();
  delete window.OpenOriginAndroid;
  for (const [name, descriptor] of [['clipboard', originalClipboard], ['share', originalShare]] as const) {
    if (descriptor) Object.defineProperty(navigator, name, descriptor);
    else Reflect.deleteProperty(navigator, name);
  }
  if (originalCopy) Object.defineProperty(document, 'execCommand', originalCopy);
  else Reflect.deleteProperty(document, 'execCommand');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('论坛导航只发 App 路由事件', () => {
  it.each([
    '/', '/?view=list&section=11', '/search?sosuo=Agent', '/msg?id=42#post-comments',
    '/account', '/events', '/?view=ranks', '/#home-feedback', '/unknown-forum-feature',
  ])('普通论坛按钮不调用网页桥或 window.open：%s', path => {
    const bridge = installBridge();
    const navigation = capture('openorigin:navigate', true);
    const notices = capture('openorigin:notification');
    openForumPage(path);
    expect(navigation).toHaveLength(1);
    expect(navigation[0].cancelable).toBe(true);
    expect(navigation[0].defaultPrevented).toBe(true);
    expect(navigation[0].detail).toEqual({ path: new URL(path, FORUM_ORIGIN).href });
    expect(notices).toHaveLength(0);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('page 模式和无原生桥的预览也留在 App', () => {
    const navigation = capture('openorigin:navigate', true);
    openAppPage('/msg?id=42#post-comments');
    expect(navigation[0].detail).toEqual({ path: `${FORUM_ORIGIN}/msg?id=42#post-comments`, mode: 'page' });
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('路由未接线时显示反馈，不退回原站 WebView', () => {
    const bridge = installBridge();
    const notices = capture('openorigin:notification');
    openForumPage('/unknown-feature');
    openAppPage('/about');
    expect(notices).toHaveLength(2);
    expect(notices.every(event => Boolean(event.detail.message))).toBe(true);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it.each(['http://openorigin.link/', 'https://openorigin.link.evil.example/', 'https://user:password@openorigin.link/', 'javascript:alert(1)'])('伪站/协议/凭据 URL 不触发导航：%s', value => {
    const bridge = installBridge();
    const navigation = capture('openorigin:navigate');
    expect(() => openForumPage(value)).toThrow();
    expect(() => openAppPage(value)).toThrow();
    expect(() => shareForumPage('fixture', value)).toThrow();
    expect(navigation).toHaveLength(0);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(bridge.share).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('正文论坛链接走 App，外部引用只发内容链接事件', () => {
    const bridge = installBridge();
    const navigation = capture('openorigin:navigate', true);
    const external = capture('openorigin:content-link');
    const notices = capture('openorigin:notification');
    showContentLink('/msg?id=42');
    showContentLink('https://example.com/article');
    showContentLink('javascript:alert(1)');
    showContentLink('https://user:password@example.com/article');
    expect(navigation).toHaveLength(1);
    expect(external.map(event => event.detail.url)).toEqual(['https://example.com/article']);
    expect(notices).toHaveLength(2);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});

describe('分享使用系统分享或复制反馈', () => {
  it('安卓分享交给已有原生 share，不打开帖子网页', () => {
    const bridge = installBridge();
    shareForumPage('帖子标题', '/msg?id=42');
    expect(bridge.share).toHaveBeenCalledExactlyOnceWith('帖子标题', `${FORUM_ORIGIN}/msg?id=42`);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(clipboard).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('无原生桥时优先浏览器分享 API', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    navigatorValue('share', share);
    shareForumPage('帖子标题', '/msg?id=42');
    await Promise.resolve();
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: '帖子标题', url: `${FORUM_ORIGIN}/msg?id=42` });
    expect(clipboard).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('不支持分享时复制论坛链接并提供成功反馈', async () => {
    const notices = capture('openorigin:notification');
    shareForumPage('帖子标题', '/msg?id=42');
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(clipboard).toHaveBeenCalledExactlyOnceWith(`${FORUM_ORIGIN}/msg?id=42`);
    expect(notices[0].detail.message).toBe('已复制');
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('分享失败回退复制，用户取消分享则不复制', async () => {
    const share = vi.fn().mockRejectedValueOnce(new Error('Unavailable')).mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'));
    navigatorValue('share', share);
    shareForumPage('帖子标题', '/msg?id=42');
    await vi.waitFor(() => expect(clipboard).toHaveBeenCalledTimes(1));
    shareForumPage('帖子标题', '/msg?id=43');
    await Promise.resolve();
    await Promise.resolve();
    expect(clipboard).toHaveBeenCalledTimes(1);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('旧复制 API 只使用临时文本框并清理节点', async () => {
    navigatorValue('clipboard', undefined);
    const copy = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
    await copyText(`${FORUM_ORIGIN}/about`);
    expect(copy).toHaveBeenCalledExactlyOnceWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('复制失败显示可手动复制的内容，不外跳', async () => {
    clipboard.mockRejectedValue(new Error('Denied'));
    const content = capture('openorigin:content-link');
    const notices = capture('openorigin:notification');
    await copyText(`${FORUM_ORIGIN}/about`);
    expect(content[0].detail).toEqual({ url: `${FORUM_ORIGIN}/about` });
    expect(notices[0].detail.message).toContain('复制');
    expect(openWindow).not.toHaveBeenCalled();
  });
});

describe('附件只交受限下载桥，不打开论坛页面', () => {
  it.each(['/attachment?id=93', 'https://openorigin.link:443/attachment?id=93', 'https://media.openorigin.link/files/manual.pdf'])('允许正式附件源并传递实际文件名：%s', path => {
    const bridge = installBridge();
    const navigation = capture('openorigin:navigate');
    downloadForumFile(path, '社区文档.pdf');
    expect(bridge.download).toHaveBeenCalledExactlyOnceWith(new URL(path, FORUM_ORIGIN).href, '社区文档.pdf');
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(navigation).toHaveLength(0);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('未知文件名明确传空字符串，由原生选择建议名', () => {
    const bridge = installBridge();
    downloadForumFile('/attachment?id=93');
    expect(bridge.download).toHaveBeenCalledExactlyOnceWith(`${FORUM_ORIGIN}/attachment?id=93`, '');
  });

  it.each([
    'http://openorigin.link/attachment?id=93', 'http://media.openorigin.link/manual.pdf',
    'https://openorigin.link.evil.example/manual.pdf', 'https://media.openorigin.link.evil.example/manual.pdf',
    'https://user:password@openorigin.link/attachment?id=93', 'https://user:password@media.openorigin.link/manual.pdf',
    'https://openorigin.link:8443/attachment?id=93', 'https://media.openorigin.link:8443/manual.pdf',
    '/__openorigin_android__/index.html', '/%5F%5Fopenorigin_android__%2Findex.html',
    'https://media.openorigin.link/__openorigin_android__/assets/app.js',
    'blob:https://openorigin.link/fixture', 'data:text/plain,fixture', 'file:///sdcard/manual.pdf',
  ])('拒绝伪源、非默认端口、凭据及打包资产：%s', path => {
    const bridge = installBridge();
    const notices = capture('openorigin:notification');
    downloadForumFile(path, 'manual.pdf');
    expect(bridge.download).not.toHaveBeenCalled();
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(notices).toHaveLength(1);
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('旧 APK 缺下载方法或浏览器预览均给明确提示，不回退网页', () => {
    const bridge = installBridge();
    delete window.OpenOriginAndroid!.download;
    const notices = capture('openorigin:notification');
    downloadForumFile('/attachment?id=93', 'manual.pdf');
    delete window.OpenOriginAndroid;
    downloadForumFile('/attachment?id=93', 'manual.pdf');
    expect(notices).toHaveLength(2);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('主题桥独立传递，不触发页面或下载', () => {
    const bridge = installBridge();
    for (const mode of ['light', 'dark', 'system'] as const) syncNativeTheme(mode);
    expect(bridge.setTheme.mock.calls).toEqual([['light'], ['dark'], ['system']]);
    expect(bridge.openPage).not.toHaveBeenCalled();
    expect(bridge.download).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});
