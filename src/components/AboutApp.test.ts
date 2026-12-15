import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AboutApp from './AboutApp';
import { APP_INFO } from '../lib/app-info';
import { checkForAppUpdate, type AppUpdateResult } from '../lib/app-update';
import { copyText } from '../lib/native';
import { useUpdateAlerts } from '../lib/update-alerts';
import type { AutoUpdate } from '../lib/use-auto-update';

vi.mock('../lib/app-update', () => ({ checkForAppUpdate: vi.fn() }));
vi.mock('../lib/update-alerts', () => ({ useUpdateAlerts: vi.fn() }));
vi.mock('../lib/native', () => ({ copyText: vi.fn() }));

// Every release response and Native operation is mocked. No APK is downloaded or installed.
const release = {
  version: '9.0.0', tagName: 'v9.0.0', publishedAt: '2026-12-10T08:00:00Z',
  notes: '改进应用内更新\n<img src=x onerror="alert(1)">\nhttps://example.test/notes',
  releaseUrl: 'https://github.com/xis575/openorigin-android/releases/tag/v9.0.0',
  asset: { name: 'openorigin-9.0.0.apk', url: 'https://github.com/xis575/openorigin-android/releases/download/v9.0.0/openorigin-9.0.0.apk', size: 10485760, sha256: 'a'.repeat(64) },
};
const update: AppUpdateResult = { status: 'update', release };
let root: Root | null = null, host: HTMLDivElement | null = null;
const back = vi.fn();
function alerts(status: ReturnType<typeof useUpdateAlerts>['status'], busy = false) {
  const options = { status, busy, toggle: vi.fn(), openSettings: vi.fn() };
  vi.mocked(useUpdateAlerts).mockReturnValue(options);
  return options;
}
function foreground(enabled: boolean): AutoUpdate {
  return { enabled, supported: true, latest: null, notice: undefined, toggle: vi.fn(), manual: vi.fn(), dismiss: vi.fn(), invalidate: vi.fn() };
}
async function renderSettings(notificationCheck = 0, automatic?: AutoUpdate) {
  if (!root) { host = document.createElement('div'); document.body.append(host); root = createRoot(host); }
  await act(async () => root!.render(createElement(StrictMode, null, createElement(AboutApp, { onBack: back, automatic, notificationCheck }))));
}
const notificationSwitch = () => host!.querySelector<HTMLButtonElement>('[role="switch"][aria-label="新版本通知"]');

beforeEach(() => {
  alerts('unsupported');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); delete window.OpenOriginAndroid;
  vi.mocked(checkForAppUpdate).mockReset().mockResolvedValue({ status: 'no_release' }); vi.mocked(copyText).mockReset().mockResolvedValue(); back.mockReset();
});
afterEach(async () => { if (root) await act(async () => root?.unmount()); root = null; host?.remove(); host = null; delete window.OpenOriginAndroid; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function mount() { host = document.createElement('div'); document.body.append(host); root = createRoot(host); await act(async () => root!.render(createElement(AboutApp, { onBack: back }))); }
function button(text: string) { const found = Array.from(host!.querySelectorAll('button')).find(candidate => candidate.textContent?.trim() === text); if (!found) throw new Error(`Missing button ${text}`); return found; }
async function click(text: string) { await act(async () => button(text).click()); }
function native(initial: unknown = { state: 'idle', currentVersion: APP_INFO.version }) {
  let state = initial;
  const bridge = { openPage: vi.fn(), share: vi.fn(), setTheme: vi.fn(), beginGithub: vi.fn(), getAppUpdateState: vi.fn(() => JSON.stringify(state)), downloadAppUpdate: vi.fn(), cancelAppUpdate: vi.fn(), installAppUpdate: vi.fn() };
  window.OpenOriginAndroid = bridge;
  return { bridge, set: (value: unknown) => { state = value; }, emit: async (value: unknown) => { state = value; await act(async () => { window.dispatchEvent(new CustomEvent('openorigin:update', { detail: value })); }); } };
}

describe('关于App、仓库与离线许可', () => {
  it('展示版本与实际本地许可，不自动检查、下载或安装，也不生成外跳链接', async () => {
    const { bridge } = native(); await mount();
    expect(host!.querySelector('section[aria-label="关于 App"]')).not.toBeNull(); expect(host!.textContent).toContain(APP_INFO.name); expect(host!.textContent).toContain(APP_INFO.version); expect(host!.textContent).toContain(APP_INFO.packageId);
    expect(host!.textContent).toContain('xis575/openorigin-android'); expect(host!.textContent).toContain('Copyright (c) 2026 xis575'); expect(host!.textContent).toContain('Konsta UI'); expect(host!.textContent).toContain('Vladimir Kharlampidi'); expect(host!.textContent).toContain('Meta Platforms'); expect(host!.textContent).toContain('Lucide'); expect(host!.textContent).toContain('Mozilla Public License');
    expect(host!.querySelector('a[href],iframe')).toBeNull(); expect(checkForAppUpdate).not.toHaveBeenCalled(); expect(bridge.downloadAppUpdate).not.toHaveBeenCalled(); expect(bridge.installAppUpdate).not.toHaveBeenCalled();
  });
  it('显示原生构建号，复制安装和界面版本供核对不同安装包', async () => {
    const { bridge } = native({ state: 'idle', currentVersion: APP_INFO.version, currentVersionCode: 10 }); await mount();
    expect(host!.querySelector('.oo-about-brand')!.textContent).toContain(`版本 ${APP_INFO.version} · 构建 10`);
    await click('复制版本信息');
    const copied = vi.mocked(copyText).mock.calls[0][0];
    expect(copied).toContain(`安装版本：${APP_INFO.version}（构建 10）`); expect(copied).toContain(`界面版本：${APP_INFO.version}`); expect(copied).toContain(APP_INFO.packageId);
    expect(bridge.downloadAppUpdate).not.toHaveBeenCalled(); expect(bridge.installAppUpdate).not.toHaveBeenCalled();
  });
  it('安装版本和界面版本不一致时明确提示，复制信息同时保留二者', async () => {
    native({ state: 'idle', currentVersion: '0.0.1', currentVersionCode: 1 }); await mount();
    expect(host!.querySelector('[role="alert"]')!.textContent).toContain(`安装版本与界面版本不一致：界面为 ${APP_INFO.version}`);
    await click('复制版本信息');
    const copied = vi.mocked(copyText).mock.calls[0][0]; expect(copied).toContain('安装版本：0.0.1（构建 1）'); expect(copied).toContain(`界面版本：${APP_INFO.version}`);
  });
  it('复制和系统分享使用开源仓库地址，不调用打开网页接口', async () => {
    const { bridge } = native(); await mount(); await click('复制地址'); await click('系统分享');
    expect(copyText).toHaveBeenCalledWith(APP_INFO.repositoryUrl); expect(bridge.share).toHaveBeenCalledWith(`${APP_INFO.name} 开源仓库`, APP_INFO.repositoryUrl); expect(bridge.openPage).not.toHaveBeenCalled();
  });
  it('没有Release时真实显示暂无发布，不能伪装新版本或开始下载', async () => {
    const { bridge } = native(); await mount(); await click('检查更新');
    expect(checkForAppUpdate).toHaveBeenCalledTimes(1); expect(host!.textContent).toContain('暂无已发布版本'); expect(bridge.downloadAppUpdate).not.toHaveBeenCalled(); expect(Array.from(host!.querySelectorAll('button')).some(candidate => candidate.textContent === '下载更新')).toBe(false);
  });
  it('手动检查当前版本及网络失败，显示服务真实结论', async () => {
    await mount(); vi.mocked(checkForAppUpdate).mockResolvedValueOnce({ status: 'current', release: { ...release, version: APP_INFO.version } }); await click('检查更新'); expect(host!.textContent).toContain('当前已是最新版本');
    vi.mocked(checkForAppUpdate).mockRejectedValueOnce(new Error('GitHub请求已限流，请稍后再试。')); await click('检查更新'); expect(host!.querySelector('[role="alert"]')?.textContent).toContain('GitHub请求已限流');
  });
  it('更新记录按纯文本呈现；浏览器只能检查，下载有明确禁用原因', async () => {
    vi.mocked(checkForAppUpdate).mockResolvedValue(update); await mount(); await click('检查更新');
    expect(host!.textContent).toContain('发现新版本 9.0.0'); expect(host!.textContent).toContain('<img src=x'); expect(host!.querySelector('img')).toBeNull(); expect(host!.querySelector('a[href]')).toBeNull(); expect(button('下载更新').disabled).toBe(true); expect(host!.textContent).toContain('下载安装更新需在安卓 App 中运行');
  });
});

describe('更新页主操作与反馈', () => {
  it('更新请求失败不再把旧结果当成最新，也不保留上次下载入口', async () => {
    const { bridge } = native();
    vi.mocked(checkForAppUpdate).mockResolvedValueOnce(update).mockRejectedValueOnce(new Error('连接中断'));
    await mount(); await click('检查更新');
    expect(button('下载更新').disabled).toBe(false);
    await click('检查更新');
    expect(host!.textContent).toContain('连接中断');
    expect(host!.textContent).not.toContain('发现新版本');
    expect(host!.querySelector('.oo-about-primary')).toBeNull();
    expect(bridge.downloadAppUpdate).not.toHaveBeenCalled();
  });
  it('原生下载接管后保留取消，不再并排显示第二个下载按钮', async () => {
    const { emit } = native(); vi.mocked(checkForAppUpdate).mockResolvedValueOnce(update);
    await mount(); await click('检查更新'); await click('下载更新');
    await emit({ state: 'downloading', downloadedBytes: 1, totalBytes: 100 });
    expect(host!.querySelector('.oo-about-primary')).toBeNull();
    expect(button('取消下载').disabled).toBe(false);
    await emit({ state: 'cancelled' });
    expect(button('重新下载更新').disabled).toBe(false);
  });
  it('分享失败就地提示，不覆盖更新检查错误', async () => {
    const { bridge } = native();
    bridge.share.mockImplementation(() => { throw new Error('share unavailable'); });
    vi.mocked(checkForAppUpdate).mockRejectedValueOnce(new Error('检查失败'));
    await mount(); await click('检查更新'); await click('系统分享');
    expect(host!.querySelector('[aria-label="开源仓库"] [role=alert]')?.textContent).toContain('系统分享暂不可用');
    expect(host!.querySelector('[aria-label="应用更新"] [role=alert]')?.textContent).toBe('检查失败');
  });
});

describe('显式Native更新操作与状态恢复', () => {
  it('重新校验阶段不宣称安装界面已打开，保留原生实际步骤', async () => {
    const { emit } = native({ state: 'installing', message: '正在重新校验更新包…', currentVersion: APP_INFO.version });
    await mount(); expect(host!.textContent).toContain('正在处理安装请求'); expect(host!.textContent).toContain('正在重新校验更新包…'); expect(host!.textContent).not.toContain('安装界面已打开');
    await emit({ state: 'installing', message: '请在系统安装界面确认更新。', currentVersion: APP_INFO.version }); expect(host!.textContent).toContain('请在系统安装界面确认更新。');
  });
  it('权限设置无法打开时显示原生提供的手动设置指引', async () => {
    const message = '请在系统的安装未知应用设置中允许 openorigin，返回后再点击安装。';
    native({ state: 'permission_required', message, currentVersion: APP_INFO.version }); await mount(); expect(host!.textContent).toContain(message); expect(button('打开安装权限设置').disabled).toBe(false);
  });
  it('只有点击下载才传入服务确认的URL、SHA256和大小；取消须等Native确认', async () => {
    const { bridge, emit } = native(); vi.mocked(checkForAppUpdate).mockResolvedValue(update); await mount(); await click('检查更新'); expect(bridge.downloadAppUpdate).not.toHaveBeenCalled();
    await click('下载更新'); expect(bridge.downloadAppUpdate).toHaveBeenCalledTimes(1); expect(bridge.downloadAppUpdate).toHaveBeenCalledWith(release.asset.url, release.asset.sha256, release.asset.size); expect(button('下载更新').disabled).toBe(true);
    await emit({ state: 'downloading', downloadedBytes: 4096, totalBytes: 10240, currentVersion: APP_INFO.version }); expect(host!.querySelector<HTMLProgressElement>('progress')?.value).toBe(40); await click('取消下载'); expect(bridge.cancelAppUpdate).toHaveBeenCalledTimes(1); expect(host!.textContent).not.toContain('下载已取消');
    await emit({ state: 'cancelled', currentVersion: APP_INFO.version }); expect(host!.textContent).toContain('下载已取消'); expect(bridge.installAppUpdate).not.toHaveBeenCalled();
  });
  it('下载到字节总量仍不假报完成；ready确认后才展示安装按钮', async () => {
    const { bridge, emit } = native({ state: 'downloading', downloadedBytes: 10, totalBytes: 10, currentVersion: APP_INFO.version }); await mount();
    expect(host!.querySelector<HTMLProgressElement>('progress')?.value).toBe(99); expect(host!.textContent).not.toContain('安装包已准备好');
    await emit({ state: 'ready', downloadedBytes: 10, totalBytes: 10, message: '已校验包名、版本与签名', currentVersion: APP_INFO.version }); expect(host!.textContent).toContain('安装包已准备好'); expect(bridge.installAppUpdate).not.toHaveBeenCalled(); await click('安装更新'); expect(bridge.installAppUpdate).toHaveBeenCalledTimes(1);
  });
  it('允许忙碌时返回，卸载不取消Native下载；再次进入读取并恢复ready', async () => {
    const updater = native({ state: 'downloading', downloadedBytes: 100, totalBytes: 1000, currentVersion: APP_INFO.version }); await mount();
    await act(async () => host!.querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click()); expect(back).toHaveBeenCalledTimes(1); expect(updater.bridge.cancelAppUpdate).not.toHaveBeenCalled();
    await act(async () => root!.unmount()); root = null; host!.remove(); host = null; updater.set({ state: 'ready', currentVersion: APP_INFO.version }); await mount();
    expect(host!.textContent).toContain('安装包已准备好'); expect(updater.bridge.getAppUpdateState).toHaveBeenCalled(); expect(updater.bridge.downloadAppUpdate).not.toHaveBeenCalled(); expect(updater.bridge.installAppUpdate).not.toHaveBeenCalled();
  });
  it('权限页返回只读状态，安装仍需再次明确点击', async () => {
    const updater = native({ state: 'permission_required', currentVersion: APP_INFO.version }); await mount(); expect(host!.textContent).toContain('此权限只用于安装你手动下载的更新'); expect(updater.bridge.installAppUpdate).not.toHaveBeenCalled();
    await click('打开安装权限设置'); expect(updater.bridge.installAppUpdate).toHaveBeenCalledTimes(1); updater.set({ state: 'ready', currentVersion: APP_INFO.version }); await act(async () => window.dispatchEvent(new Event('openorigin:resume'))); expect(updater.bridge.installAppUpdate).toHaveBeenCalledTimes(1); await click('安装更新'); expect(updater.bridge.installAppUpdate).toHaveBeenCalledTimes(2);
  });
  it('未知进度保持不定进度，忽略无效Native消息', async () => {
    const { emit } = native({ state: 'downloading', downloadedBytes: 0, totalBytes: 0, currentVersion: APP_INFO.version }); await mount(); expect(host!.querySelector('progress')?.hasAttribute('value')).toBe(false);
    await emit({ state: 'made-up', downloadedBytes: 999999999 }); expect(host!.textContent).toContain('正在下载更新'); expect(host!.querySelector('progress')?.hasAttribute('value')).toBe(false);
  });
  it('增量Native事件省略版本或总字节时保留已读取的可信信息', async () => {
    const { emit } = native({ state: 'downloading', downloadedBytes: 10, totalBytes: 100, currentVersion: '8.0.0' }); await mount(); await emit({ state: 'downloading', downloadedBytes: 45 });
    expect(host!.textContent).toContain('版本 8.0.0'); expect(host!.querySelector<HTMLProgressElement>('progress')?.value).toBe(45);
  });
  it('安装后的实际版本变化会丢弃旧检查结果，避免再提示下载旧版本', async () => {
    const { emit } = native({ state: 'idle', currentVersion: APP_INFO.version }); vi.mocked(checkForAppUpdate).mockResolvedValue(update); await mount(); await click('检查更新'); expect(host!.textContent).toContain('发现新版本 9.0.0'); await emit({ state: 'idle', currentVersion: '9.0.0' }); expect(host!.textContent).toContain('版本 9.0.0'); expect(host!.textContent).not.toContain('发现新版本 9.0.0'); expect(checkForAppUpdate).toHaveBeenCalledTimes(1);
  });
  it('离开时取消检查请求，但不发出Native取消下载命令', async () => {
    const { bridge } = native(); let signal: AbortSignal | undefined; vi.mocked(checkForAppUpdate).mockImplementationOnce(async value => { signal = value; return await new Promise<AppUpdateResult>(() => {}); }); await mount(); await click('检查更新'); expect(signal?.aborted).toBe(false); await act(async () => root!.unmount()); root = null; expect(signal?.aborted).toBe(true); expect(bridge.cancelAppUpdate).not.toHaveBeenCalled();
  });
});

describe('后台新版本通知与前台检查互相独立', () => {
  it('旧版没有通知接口时隐藏开关，不影响原有自动检查', async () => {
    const automatic = foreground(true);
    await renderSettings(0, automatic);
    expect(notificationSwitch()).toBeNull();
    await act(async () => host!.querySelector<HTMLButtonElement>('[aria-label="自动检查更新"]')!.click());
    expect(automatic.toggle).toHaveBeenCalledOnce();
  });
  it.each(['off', 'on'] as const)('通知 %s 时可独立切换，展示频率、系统延迟及安装说明', async status => {
    const automatic = foreground(false);
    const preference = alerts(status);
    await renderSettings(0, automatic);
    const control = notificationSwitch()!;
    expect(control.getAttribute('aria-checked')).toBe(String(status === 'on'));
    const id = control.getAttribute('aria-describedby')!.split(' ')[0];
    expect(document.getElementById(id)?.textContent).toMatch(/12 小时.*联网.*延迟.*不自动安装/);
    expect(preference.toggle).not.toHaveBeenCalled();
    await act(async () => control.click());
    expect(preference.toggle).toHaveBeenCalledOnce();
    expect(automatic.toggle).not.toHaveBeenCalled();
    expect(checkForAppUpdate).not.toHaveBeenCalled();
  });
  it('请求权限时防重复操作，系统拦截后可直接打开设置，亦可独立关闭', async () => {
    const asking = alerts('off', true);
    await renderSettings();
    expect(notificationSwitch()!.disabled).toBe(true);
    expect(host!.textContent).toContain('正在处理…');
    await act(async () => notificationSwitch()!.click());
    expect(asking.toggle).not.toHaveBeenCalled();

    const blocked = alerts('blocked');
    await renderSettings();
    expect(notificationSwitch()!.getAttribute('aria-checked')).toBe('true');
    expect(host!.textContent).toContain('系统未允许通知');
    await click('打开系统设置');
    expect(blocked.openSettings).toHaveBeenCalledOnce();
    expect(blocked.toggle).not.toHaveBeenCalled();
    await act(async () => notificationSwitch()!.click());
    expect(blocked.toggle).toHaveBeenCalledOnce();
    alerts('off'); await renderSettings();
    expect(host!.textContent).not.toContain('打开系统设置');
  });
  it('服务不可用时可重试，不伪装为已开启', async () => {
    const failed = alerts('failed');
    await renderSettings();
    expect(notificationSwitch()!.getAttribute('aria-checked')).toBe('false');
    expect(host!.textContent).toContain('通知服务暂不可用');
    await click('重试');
    expect(failed.toggle).toHaveBeenCalledOnce();
  });
});

describe('点击更新通知后重新核对', () => {
  it('冷启动和新通知各检查一次，StrictMode 重放或同一通知不会重复，绝不自动下载或安装', async () => {
    const { bridge } = native();
    const automatic = foreground(false);
    automatic.latest = { result: update, installed: APP_INFO.version, checkedAt: '旧时间' };
    vi.mocked(checkForAppUpdate).mockRejectedValueOnce(new Error('暂时离线')).mockResolvedValueOnce(update);
    await renderSettings(1, automatic);
    expect(host!.textContent).toContain('暂时离线');
    expect(host!.textContent).not.toContain('旧时间');
    expect(host!.textContent).not.toContain('下载更新');
    await renderSettings(1, automatic);
    expect(checkForAppUpdate).toHaveBeenCalledOnce();
    await renderSettings(2, automatic);
    expect(checkForAppUpdate).toHaveBeenCalledTimes(2);
    expect(automatic.manual).toHaveBeenCalledOnce();
    expect(button('下载更新').disabled).toBe(false);
    expect(bridge.downloadAppUpdate).not.toHaveBeenCalled();
    expect(bridge.installAppUpdate).not.toHaveBeenCalled();
  });
  it.each(['downloading', 'ready', 'permission_required', 'installing'])('原生 %s 时忽略本次通知，不排队也不干预传输', async state => {
    const { bridge, emit } = native({ state });
    await renderSettings(1);
    await emit({ state: 'idle' });
    expect(checkForAppUpdate).not.toHaveBeenCalled();
    expect(bridge.cancelAppUpdate).not.toHaveBeenCalled();
    expect(bridge.installAppUpdate).not.toHaveBeenCalled();
    await renderSettings(2);
    expect(checkForAppUpdate).toHaveBeenCalledOnce();
  });
  it('已在核对时收到通知，不重复发请求也不取消原请求', async () => {
    native();
    let resolve!: (value: AppUpdateResult) => void;
    vi.mocked(checkForAppUpdate).mockReturnValueOnce(new Promise(done => { resolve = done; }));
    await renderSettings();
    await click('检查更新');
    await renderSettings(1);
    await act(async () => resolve(update));
    expect(checkForAppUpdate).toHaveBeenCalledOnce();
    expect(button('下载更新').disabled).toBe(false);
  });
});
