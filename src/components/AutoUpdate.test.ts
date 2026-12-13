import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkForAppUpdate, type AppUpdateResult } from '../lib/app-update';
import { useAutoUpdate, type AutoUpdate } from '../lib/use-auto-update';
import AboutApp, { UpdateNotice } from './AboutApp';

vi.mock('../lib/app-update', () => ({ checkForAppUpdate: vi.fn() }));
const info = vi.hoisted(() => ({ name: 'openorigin', packageId: 'link.openorigin.app', version: '1.5.1', repository: 'example/example' }));
vi.mock('../lib/app-info', () => ({ APP_INFO: info }));
const latest: AppUpdateResult = {
  status: 'update',
  release: {
    version: '9.0.0', tagName: 'v9.0.0', notes: '版本说明',
    releaseUrl: 'https://github.com/example/example/releases/tag/v9.0.0',
    asset: { name: 'test.apk', url: 'https://github.com/example/example/releases/download/v9.0.0/test.apk', size: 1000 },
  },
};
const check = vi.mocked(checkForAppUpdate);
const download = vi.fn(), install = vi.fn();
let root: Root, host: HTMLDivElement, auto: AutoUpdate;
function Harness({ active, about }: { active: boolean; about: boolean }) {
  auto = useAutoUpdate(active && !about);
  if (about) return createElement(AboutApp, { automatic: auto, onBack: vi.fn() });
  return auto.notice ? createElement(UpdateNotice, { version: auto.notice, onOpen: vi.fn(), onDismiss: auto.dismiss }) : null;
}
async function render(active = true, about = false) { await act(async () => root.render(createElement(Harness, { active, about }))); }
async function wait(ms = 3100) { await act(async () => vi.advanceTimersByTimeAsync(ms)); }
async function click(selector: string) { await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()); }

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  localStorage.clear();
  check.mockReset().mockResolvedValue(latest);
  download.mockReset(); install.mockReset();
  info.packageId = 'link.openorigin.app';
  window.OpenOriginAndroid = {
    openPage: vi.fn(), share: vi.fn(), setTheme: vi.fn(), beginGithub: vi.fn(),
    getAppUpdateState: () => JSON.stringify({ state: 'idle', currentVersion: info.version }),
    downloadAppUpdate: download, installAppUpdate: install,
  };
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove(); delete window.OpenOriginAndroid; localStorage.clear();
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});

describe('前台自动检查更新', () => {
  it('默认开启，延时检查且关于页复用结果；只有用户点击才下载', async () => {
    await render(); expect(check).not.toHaveBeenCalled(); await wait();
    expect(check).toHaveBeenCalledOnce(); expect(host.textContent).toContain('发现新版本 9.0.0');
    expect(JSON.stringify(localStorage)).not.toContain('test.apk');
    await click('[aria-label="关闭本次提醒"]'); expect(host.textContent).toBe('');
    await render(true, true); await wait();
    expect(host.textContent).toContain('版本说明'); expect(check).toHaveBeenCalledOnce();
    expect(download).not.toHaveBeenCalled(); expect(install).not.toHaveBeenCalled();
    await click('.oo-about-primary'); expect(download).toHaveBeenCalledOnce(); expect(install).not.toHaveBeenCalled();
  });
  it('关掉后跨挂载不再检查，手动检查仍能使用', async () => {
    await render(true, true); await click('[role="switch"]');
    expect(host.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false');
    await act(async () => root.render(null));
    await render(); await wait(); expect(check).not.toHaveBeenCalled();
    await render(true, true); await click('.oo-about-card-heading button');
    expect(check).toHaveBeenCalledOnce(); expect(host.textContent).toContain('9.0.0');
    await render(); expect(auto.notice).toBeUndefined();
  });
  it('离线或后台不发起，前台成功后跨启动限频 12 小时，到期才重新检查', async () => {
    check.mockResolvedValue({ status: 'current' });
    await render(false); await wait(); expect(check).not.toHaveBeenCalled();
    await render(); await wait(); expect(check).toHaveBeenCalledOnce(); expect(auto.notice).toBeUndefined();
    await act(async () => root.render(null)); await render(); await wait(); expect(check).toHaveBeenCalledOnce();
    await render(false); await wait(12 * 3600 * 1000); await render(); await wait(); expect(check).toHaveBeenCalledTimes(2);
  });
  it('只支持正式安卓包，预览包和普通浏览器不会自动访问 GitHub', async () => {
    info.packageId = 'link.openorigin.app.preview'; await render(); await wait(); expect(check).not.toHaveBeenCalled();
    info.packageId = 'link.openorigin.app'; delete window.OpenOriginAndroid; await render(); await wait();
    expect(check).not.toHaveBeenCalled();
  });
  it('失败不弹窗，限流期限会被采纳', async () => {
    check.mockRejectedValueOnce({ retryAfter: 3600 });
    await render(); await wait(); expect(host.textContent).toBe('');
    await render(false); await wait(31 * 60 * 1000); await render(); await wait(); expect(check).toHaveBeenCalledOnce();
    await render(false); await wait(30 * 60 * 1000); await render(); await wait(); expect(check).toHaveBeenCalledTimes(2);
  });
  it('切换到后台或关于 App 时终止自动请求，迟到结果不覆盖手动检查', async () => {
    let resolve!: (value: AppUpdateResult) => void;
    check.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValueOnce({ status: 'current' });
    await render(); await wait(); const signal = check.mock.calls[0][0];
    await render(true, true); expect(signal?.aborted).toBe(true);
    await click('.oo-about-card-heading button'); await act(async () => resolve(latest));
    expect(host.textContent).toContain('当前已是最新版本'); await render(); expect(auto.notice).toBeUndefined();
  });
});
