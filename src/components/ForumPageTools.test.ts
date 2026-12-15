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

  it('设置页把菜单挂在当前页面而非工具栏，点击对应分区不提交、不分享', async () => {
    const page = document.createElement('section');
    page.className = 'oo-forum-page';
    page.dataset.settings = '';
    const bar = document.createElement('header');
    bar.className = 'oo-forum-toolbar';
    const scroll = document.createElement('div');
    scroll.className = 'oo-forum-scroll';
    scroll.innerHTML = '<form class="oo-forum-form is-profile-edit"><button>保存资料</button></form>' +
      '<section class="oo-forum-group"><details class="oo-security-row"></details></section>';
    const jump = vi.fn();
    Object.defineProperty(scroll.lastElementChild!, 'scrollIntoView', { value: jump });
    host.replaceWith(page);
    bar.append(host);
    page.append(bar, scroll);
    try {
      await mount();
      await act(async () => trigger().click());
      const sheet = page.querySelector(':scope > .oo-forum-tools-shade')!;
      expect(sheet).toBeTruthy();
      expect(bar.contains(sheet)).toBe(false);
      expect(scroll.hasAttribute('inert')).toBe(true);
      expect(bar.hasAttribute('inert')).toBe(true);
      expect(Array.from(sheet.querySelectorAll('[data-page-tool]'), node => node.textContent)).toEqual(['个人资料', '账号与安全']);
      await act(async () => sheet.querySelector<HTMLButtonElement>('[data-page-tool="security"]')!.click());
      expect(jump).toHaveBeenCalledOnce();
      expect(scroll.hasAttribute('inert')).toBe(false);
      expect(bar.hasAttribute('inert')).toBe(false);
      expect(document.activeElement).toBe(trigger());
      expect(copyText).not.toHaveBeenCalled();
      expect(shareForumPage).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    } finally { page.replaceWith(host); }
  });
});
