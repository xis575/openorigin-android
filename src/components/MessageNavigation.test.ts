import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MessageCenter from './MessageCenter';
import MessageThread, { type MessageThreadProps } from './MessageThread';
import type { MessageThreadData } from '../lib/message-thread';

const mocks = vi.hoisted(() => ({ load: vi.fn(), send: vi.fn(), read: vi.fn(), verify: vi.fn(), inbox: vi.fn() }));
vi.mock('../lib/message-thread', async importOriginal => ({ ...await importOriginal<typeof import('../lib/message-thread')>(), loadMessageThread: mocks.load, sendThreadMessage: mocks.send, markVisibleThreadRead: mocks.read, verifyMessageRecipient: mocks.verify }));
vi.mock('../lib/messages', async importOriginal => ({ ...await importOriginal<typeof import('../lib/messages')>(), loadMessageInbox: mocks.inbox }));

const path = '/notice?view=letters&conversation_ref=test-only';
const user = { name: '模拟账号', profileUrl: '/user?identity=test-only' };
let host: HTMLDivElement;
let root: Root;
let fetchMock = vi.fn();
let cleanup: Array<() => void> = [];
function context(uid = false): MessageThreadData {
  return { status: 'ready', sourcePath: path, title: '模拟会话', messages: [], historyUnavailable: false, historyLinks: [], recipient: { mode: uid ? 'uid' : 'fixed', uid: uid ? '' : '42', uidEditable: uid }, send: { enabled: true, maxLength: 2000 }, read: { enabled: false } };
}
async function mountThread(options: Partial<MessageThreadProps> = {}) {
  const props = { path, user, onBack: vi.fn(), onLogin: vi.fn(), onOpenFull: vi.fn(), ...options };
  await act(async () => root.render(createElement(MessageThread, props)));
  return props;
}
async function input(selector: string, value: string) {
  const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  await act(async () => {
    const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(text: string) {
  const button = Array.from(host.querySelectorAll('button')).find(item => item.textContent === text || item.getAttribute('aria-label') === text);
  expect(button, text).toBeDefined();
  await act(async () => button!.click());
}
async function back() {
  const event = new Event('openorigin:back', { cancelable: true }) as Event & { ooHandledByScreen?: boolean };
  await act(async () => { window.dispatchEvent(event); });
  return event;
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  fetchMock = vi.fn(() => { throw new Error('No real network in component navigation tests'); });
  vi.stubGlobal('fetch', fetchMock);
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.load.mockResolvedValue(context());
  mocks.inbox.mockResolvedValue({ status: 'ready', kind: 'letters', items: [] });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host); cleanup = [];
});
afterEach(async () => {
  for (const callback of cleanup) callback();
  await act(async () => root.unmount()); host.remove();
  expect(fetchMock).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('私信未发送内容返回保护', () => {
  it('界面返回先确认，继续编辑保留正文且不发送', async () => {
    const props = await mountThread(); await input('textarea', '未发送的正文'); await click('返回消息');
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(props.onBack).not.toHaveBeenCalled();
    await click('继续编辑');
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('未发送的正文');
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.verify).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
  });

  it('仅输入收件人也确认，明确放弃后才返回且不核验或发送', async () => {
    mocks.load.mockResolvedValue(context(true));
    const props = await mountThread(); await input('[aria-label="收件人 UID"]', '123456'); await click('返回消息');
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    await click('放弃并返回');
    expect(props.onBack).toHaveBeenCalledOnce();
    expect(mocks.verify).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
  });

  it('Android返回先于父路由处理，二次返回关闭确认并保留草稿', async () => {
    const parent = vi.fn(); window.addEventListener('openorigin:back', parent); cleanup.push(() => window.removeEventListener('openorigin:back', parent));
    const props = await mountThread(); await input('textarea', '不能丢失');
    const first = await back();
    expect(first.defaultPrevented).toBe(true); expect(first.ooHandledByScreen).toBe(true);
    expect(parent).not.toHaveBeenCalled(); expect(props.onBack).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alertdialog"]')).not.toBeNull();
    const second = await back();
    expect(second.defaultPrevented).toBe(true); expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('不能丢失');
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('active=false不抢登录覆盖层的返回', async () => {
    const props = await mountThread({ active: false }); await input('textarea', '被覆盖的草稿');
    const event = await back();
    expect(event.defaultPrevented).toBe(false); expect(event.ooHandledByScreen).toBeUndefined();
    expect(host.querySelector('[role="alertdialog"]')).toBeNull(); expect(props.onBack).not.toHaveBeenCalled();
  });

  it('祖先隐藏或inert时不抢返回', async () => {
    await mountThread(); await input('textarea', '被覆盖的草稿'); host.setAttribute('inert', '');
    const event = await back();
    expect(event.defaultPrevented).toBe(false); expect(event.ooHandledByScreen).toBeUndefined();
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('操作未结束时界面和Android返回均被阻止，不重复发送', async () => {
    let finish!: (value: { location: string; message: string }) => void;
    mocks.send.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const props = await mountThread(); await input('textarea', '等待服务器确认');
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(mocks.send).toHaveBeenCalledOnce();
    await click('返回消息'); const event = await back();
    expect(event.defaultPrevented).toBe(true); expect(event.ooHandledByScreen).toBe(true);
    expect(host.textContent).toContain('当前操作尚未确认');
    expect(props.onBack).not.toHaveBeenCalled(); expect(host.querySelector('[role="alertdialog"]')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('等待服务器确认');
    expect(mocks.send).toHaveBeenCalledOnce();
    await act(async () => finish({ location: path, message: '模拟确认' }));
  });

  it('服务端预置收件人不算草稿，正常返回不增加确认', async () => {
    const props = await mountThread(); const event = await back();
    expect(event.defaultPrevented).toBe(false);
    await click('返回消息'); expect(props.onBack).toHaveBeenCalledOnce();
    expect(host.querySelector('[role="alertdialog"]')).toBeNull(); expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe('发私信入口', () => {
  it('未传会话回调时使用内部page模式，避免再次进入inbox', async () => {
    const events: CustomEvent[] = [];
    const listener = (event: Event) => { events.push(event as CustomEvent); event.preventDefault(); };
    window.addEventListener('openorigin:navigate', listener); cleanup.push(() => window.removeEventListener('openorigin:navigate', listener));
    await act(async () => root.render(createElement(MessageCenter, { user, onLogin: vi.fn(), initialKind: 'letters' })));
    await click('发私信');
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ path: 'https://openorigin.link/notice?view=letters', mode: 'page' });
  });

  it('调用者提供会话回调时保留该会话表单入口', async () => {
    const onOpenThread = vi.fn();
    await act(async () => root.render(createElement(MessageCenter, { user, onLogin: vi.fn(), initialKind: 'letters', onOpenThread })));
    await click('发私信');
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('/notice?view=letters');
  });
});
