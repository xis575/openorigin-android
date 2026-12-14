import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForumPageTools from './ForumPageTools';
import { copyText, shareForumPage } from '../lib/native';

vi.mock('../lib/native', async original => ({ ...await original<typeof import('../lib/native')>(), copyText: vi.fn(), shareForumPage: vi.fn(), notify: vi.fn() }));
let host: HTMLDivElement, root: Root;
const onTop = vi.fn(), parentBack = vi.fn();
const path = '/user?identity=fixture-tools&view=replies#list';
async function mount(active = true) { await act(async () => root.render(createElement(ForumPageTools, { path, title: '合成资料页', active, onTop }))); }
const trigger = () => host.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
async function open() { await act(async () => trigger().click()); expect(host.querySelector('[role="dialog"]')).not.toBeNull(); }
function button(label: string) { const found = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(item => item.textContent?.trim() === label); expect(found).toBeDefined(); return found!; }
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No network in page-tools tests'); }));
  vi.mocked(copyText).mockReset().mockResolvedValue(); vi.mocked(shareForumPage).mockReset(); onTop.mockReset(); parentBack.mockReset();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  window.addEventListener('openorigin:back', parentBack);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); window.removeEventListener('openorigin:back', parentBack); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('社区页面明确操作按钮', () => {
  it('复制、分享及回到顶部均使用当前页面，连续旧按钮事件只执行一次', async () => {
    await mount(); await open(); const copy = button('复制页面链接');
    await act(async () => { copy.click(); copy.click(); });
    expect(copyText).toHaveBeenCalledExactlyOnceWith('https://openorigin.link' + path); expect(host.querySelector('[role="dialog"]')).toBeNull();
    await open(); await act(async () => button('系统分享').click()); expect(shareForumPage).toHaveBeenCalledExactlyOnceWith('合成资料页', path);
    await open(); await act(async () => button('回到顶部').click()); expect(onTop).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
  });
  it('快速重复返回只退出一次，收起期间不能再次执行分享', async () => {
    await mount(); await open();
    const shade = host.querySelector<HTMLElement>('.oo-forum-tools-shade')!;
    const exit = { onfinish: () => {} };
    const animate = vi.fn(() => exit);
    Object.defineProperty(shade, 'animate', { value: animate });
    await act(async () => {
      window.dispatchEvent(new Event('openorigin:back', { cancelable: true }));
      window.dispatchEvent(new Event('openorigin:back', { cancelable: true }));
      button('系统分享').click();
    });
    expect(animate).toHaveBeenCalledOnce();
    expect(parentBack).not.toHaveBeenCalled();
    expect(shareForumPage).not.toHaveBeenCalled();
    await act(async () => exit.onfinish());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('系统返回先关闭操作面板，再次返回交给原页面', async () => {
    await mount(); await open(); const first = new Event('openorigin:back', { cancelable: true });
    await act(async () => { window.dispatchEvent(first); });
    expect(first.defaultPrevented).toBe(true); expect(parentBack).not.toHaveBeenCalled(); expect(host.querySelector('[role="dialog"]')).toBeNull();
    const second = new Event('openorigin:back', { cancelable: true }); await act(async () => { window.dispatchEvent(second); });
    expect(second.defaultPrevented).toBe(false); expect(parentBack).toHaveBeenCalledOnce();
  });
  it('Escape关闭后恢复触发按钮焦点；被覆盖的页面不拦截返回', async () => {
    await mount(); await open();
    await act(async () => { host.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(trigger()); expect(host.querySelector('[role="dialog"]')).toBeNull();
    await open(); await mount(false); const event = new Event('openorigin:back', { cancelable: true }); await act(async () => { window.dispatchEvent(event); });
    expect(event.defaultPrevented).toBe(false); expect(parentBack).toHaveBeenCalledOnce(); expect(trigger().disabled).toBe(true);
  });
});
