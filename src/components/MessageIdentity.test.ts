import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MessageThread, { type MessageThreadProps } from './MessageThread';
import type { MessageThreadData } from '../lib/message-thread';

const mocks = vi.hoisted(() => ({ load: vi.fn(), send: vi.fn(), verify: vi.fn() }));
vi.mock('../lib/message-thread', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/message-thread')>(),
  loadMessageThread: mocks.load, sendThreadMessage: mocks.send, verifyMessageRecipient: mocks.verify,
}));
const accountA = { name: '账号 A', profileUrl: '/user?identity=account-a' };
const accountB = { name: '账号 B', profileUrl: '/user?identity=account-b' };
const path = '/notice?view=letters';
let host: HTMLDivElement;
let root: Root;
let props: MessageThreadProps;

function context(): MessageThreadData {
  return { status: 'ready', sourcePath: path, title: '合成会话', messages: [], historyLinks: [], historyUnavailable: false,
    recipient: { mode: 'uid', uid: '', uidEditable: true }, send: { enabled: true, maxLength: 2000 }, read: { enabled: false } };
}
async function render(user: MessageThreadProps['user']) {
  props = { ...props, user };
  await act(async () => root.render(createElement(MessageThread, props)));
}
async function input(selector: string, value: string) {
  const element = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  expect(element).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('No real network in account-isolation tests'); }));
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.load.mockImplementation(async () => context());
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  props = { path, user: accountA, onBack: vi.fn(), onLogin: vi.fn(), onOpenFull: vi.fn() };
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('私信草稿按确认账号隔离', () => {
  it('同账号临时掉线后重登保留正文和手工收件人，不发送请求', async () => {
    await render(accountA); await input('textarea', '账号 A 的未发送内容'); await input('[aria-label="收件人 UID"]', '123');
    await render(null);
    expect(host.querySelector('textarea')).toBeNull();
    await render(accountA);
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('账号 A 的未发送内容');
    expect(host.querySelector<HTMLInputElement>('[aria-label="收件人 UID"]')!.value).toBe('123');
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.verify).not.toHaveBeenCalled();
  });

  it('不同账号接续同一路径时清空旧正文和收件人，不自动发送或核验', async () => {
    await render(accountA); await input('textarea', '账号 A 的私密草稿'); await input('[aria-label="收件人 UID"]', '123');
    await render(null); await render(accountB);
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('');
    expect(host.querySelector<HTMLInputElement>('[aria-label="收件人 UID"]')!.value).toBe('');
    expect(host.textContent).not.toContain('账号 A 的私密草稿');
    expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.verify).not.toHaveBeenCalled();
  });

  it('换账号前迟到的核验结果不能恢复旧收件人确认', async () => {
    let finish!: (value: unknown) => void;
    mocks.verify.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await render(accountA); await input('textarea', '账号 A 草稿'); await input('[aria-label="收件人 UID"]', '123');
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const signal = mocks.verify.mock.calls[0][2] as AbortSignal;
    await render(accountB);
    expect(signal.aborted).toBe(true);
    await act(async () => finish({ uid: '123', nickname: '旧账号收件人', registeredAt: 1, generation: 1 }));
    expect(host.querySelector('.oo-thread-recipient-confirm')).toBeNull();
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('');
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
