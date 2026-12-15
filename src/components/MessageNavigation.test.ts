import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MessageCenter from './MessageCenter';
import { parseMessageInbox } from '../lib/messages';
import MessageThread, { type MessageThreadProps } from './MessageThread';
import { MessageThreadError, type MessageThreadData } from '../lib/message-thread';

const mocks = vi.hoisted(() => ({ load: vi.fn(), send: vi.fn(), read: vi.fn(), verify: vi.fn(), inbox: vi.fn() }));
vi.mock('../lib/message-thread', async importOriginal => ({ ...await importOriginal<typeof import('../lib/message-thread')>(), loadMessageThread: mocks.load, sendThreadMessage: mocks.send, markVisibleThreadRead: mocks.read, verifyMessageRecipient: mocks.verify }));
vi.mock('../lib/messages', async importOriginal => ({ ...await importOriginal<typeof import('../lib/messages')>(), loadMessageInbox: mocks.inbox }));

const path = '/notice?view=letters&conversation_ref=test-only';
const user = { name: '模拟账号', profileUrl: '/user?identity=test-only' };
let host: HTMLDivElement;
let rootRef: { current: HTMLDivElement };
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
  host = document.createElement('div'); document.body.append(host); root = createRoot(host); rootRef = { current: host }; cleanup = [];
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

  it('发送结果不确定时只在错误提示中提供核对，刷新恢复草稿且不重发', async () => {
    mocks.send.mockRejectedValueOnce(new MessageThreadError('发送结果未确认', 'uncertain', true));
    await mountThread();
    await input('textarea', '需要核对');
    await click('发送');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('刷新核对结果');
    expect(host.querySelector('[aria-label="刷新会话"]')).toBeNull();
    await click('刷新核对结果');
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('需要核对');
    expect(host.querySelector('[aria-label="刷新会话"]')).toBeNull();
  });

  it('恢复前台时保留会话和草稿，失败可重试且不能使用旧表单发送', async () => {
    const loaded = { ...context(), messages: [{ id: 'a', body: '保留历史', mine: false, unread: true }] };
    let fail!: (error: Error) => void;
    mocks.load.mockResolvedValueOnce(loaded)
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
      .mockResolvedValueOnce(loaded);
    await mountThread();
    await input('textarea', '保留内容');
    const editor = host.querySelector('textarea');
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(host.textContent).toContain('保留历史');
    expect(host.querySelector('textarea')).toBe(editor);
    await act(async () => fail(new Error('离线')));
    expect(host.textContent).toContain('保留历史');
    expect(host.textContent).toContain('未读');
    await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(mocks.send).not.toHaveBeenCalled();
    await click('重试');
    expect(host.querySelector('textarea')?.value).toBe('保留内容');
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('在会话顶部下拉只重读一次，不发送也不改未读状态', async () => {
    const message = { id: 'm1', body: '之前的内容', mine: false, unread: true };
    mocks.load.mockResolvedValueOnce({ ...context(), messages: [message] })
      .mockResolvedValueOnce({ ...context(), messages: [{ ...message, body: '更新内容' }] });
    await mountThread();
    const viewport = host.querySelector<HTMLElement>('.oo-thread-history')!;
    const pull = () => act(async () => {
      for (const [type, y] of [['touchstart', 10], ['touchmove', 195], ['touchend', 195]] as const) {
        viewport.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: [{ clientX: 10, clientY: y }] }));
      }
    });
    viewport.scrollTop = 42;
    await pull();
    expect(mocks.load).toHaveBeenCalledOnce();
    viewport.scrollTop = 0;
    await pull();
    expect(mocks.load).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('更新内容');
    expect(host.textContent).toContain('未读');
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it('初次打开失败与空会话可重新读取，其他操作仍可达', async () => {
    mocks.load.mockRejectedValueOnce(new Error('网络异常')).mockResolvedValueOnce({ ...context(), emptyText: '暂无私信' });
    const props = await mountThread();
    await click('其他可用操作');
    expect(props.onOpenFull).toHaveBeenCalledWith(path);
    await click('重试');
    expect(host.textContent).toContain('暂无私信');
    await click('重新加载');
    expect(mocks.load).toHaveBeenCalledTimes(3);
  });

  it('核验收件人后移除重复的输入，重新选择必须再次核验且正文不丢失', async () => {
    mocks.load.mockResolvedValue({ ...context(true), historyUnavailable: true });
    mocks.verify.mockResolvedValue({ nickname: '示例用户', uid: '123', registeredAt: 1700000000, generation: 2 });
    await mountThread();
    await input('input', '123'); await input('textarea', '保留文本');
    await click('核验 UID');
    expect(host.querySelector('input')).toBeNull();
    expect(host.textContent).not.toContain('填写对方 UID');
    expect(host.textContent).toContain('请核对收件人信息');
    expect(host.querySelector('.oo-thread-recipient-confirm')?.textContent).toContain('此号码曾重新分配');
    expect(host.querySelector('button[type=submit]')?.textContent).toBe('确认并发送');
    await click('更改收件人');
    expect(host.querySelector('input')?.value).toBe('123');
    expect(host.querySelector('textarea')?.value).toBe('保留文本');
    expect(host.querySelector('button[type=submit]')?.textContent).toBe('核验 UID');
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('UID 核验失效后编辑输入仍能看见唯一刷新入口', async () => {
    mocks.load.mockResolvedValue(context(true));
    mocks.verify.mockRejectedValueOnce(new MessageThreadError('身份已过期', 'expired', true));
    await mountThread(); await input('input', '123'); await click('核验 UID');
    await input('input', '456');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
    await click('刷新核对结果');
    expect(host.querySelector('input')?.value).toBe('456');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(false);
    expect(mocks.verify).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('超字数或显示返回确认时，键盘提交不能绕过禁用按钮', async () => {
    mocks.load.mockResolvedValue({ ...context(), send: { enabled: true, maxLength: 2 } });
    await mountThread(); await input('textarea', '😀你好');
    const submit = () => act(async () => {
      host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(host.querySelector('.oo-thread-count')?.textContent).toContain('超出 1 字');
    await submit();
    await input('textarea', '😀好');
    expect(host.querySelector('.oo-thread-count')?.textContent).toContain('2 / 2');
    await click('返回消息'); await submit();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('未读在屏外时先定位，不提交回执；标完后不留灰色操作栏', async () => {
    const loaded = { ...context(), read: { enabled: true }, messages: [{ id: '1', body: '未读私信', mine: false, unread: true }] };
    mocks.load.mockResolvedValue(loaded);
    mocks.read.mockResolvedValue({ context: { ...loaded, messages: [{ ...loaded.messages[0], unread: false }] } });
    await mountThread();
    const pane = host.querySelector<HTMLElement>('.oo-thread-history')!;
    const row = host.querySelector<HTMLElement>('[data-thread-unread]')!;
    row.scrollIntoView = vi.fn();
    await click('查看未读');
    expect(row.scrollIntoView).toHaveBeenCalledOnce();
    expect(mocks.read).not.toHaveBeenCalled();
    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 350));
    vi.spyOn(row.querySelector('p')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 65, 200, 60));
    await act(async () => { pane.dispatchEvent(new Event('scroll')); });
    await click('标为已读');
    expect(mocks.read).toHaveBeenCalledOnce();
    expect(host.querySelector('.oo-thread-read-tools')).toBeNull();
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
    await act(async () => root.render(createElement(MessageCenter, { rootRef, user, onLogin: vi.fn(), initialKind: 'letters' })));
    await click('发私信');
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ path: 'https://openorigin.link/notice?view=letters', mode: 'page' });
  });

  it('调用者提供会话回调时保留该会话表单入口', async () => {
    const onOpenThread = vi.fn();
    await act(async () => root.render(createElement(MessageCenter, { rootRef, user, onLogin: vi.fn(), initialKind: 'letters', onOpenThread })));
    await click('发私信');
    expect(onOpenThread).toHaveBeenCalledExactlyOnceWith('/notice?view=letters');
  });
});

describe('消息列表请求隔离与分页重试', () => {
  let enter: () => void;
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void, options: IntersectionObserverInit) {
        expect(options.root).toBe(host);
        enter = () => callback([{ isIntersecting: true }]);
      }
      observe(target: Element) { expect(target).toBe(host.querySelector('.oo-feed-tail')); }
      disconnect() {}
    });
  });
  const nextPage = () => act(async () => {
    expect(host.querySelector('.oo-feed-tail')).not.toBeNull();
    enter();
  });
  const mount = async (profile = user, refreshRevision = 0, active = true) => {
    await act(async () => root.render(createElement(MessageCenter, { rootRef, active, user: profile, onLogin: vi.fn(), refreshRevision })));
  };
  const page = (title: string, nextUrl?: string, id = title) => ({
    kind: 'notifications', status: 'ready', sourcePath: '/notice', nextUrl,
    items: [{ id, title, body: '', href: '/msg?id=42', unread: false }],
  });

  it('首屏失败时重试首页，恢复后页尾连续触发只请求一次', async () => {
    mocks.inbox.mockRejectedValueOnce(new Error('暂时离线'))
      .mockResolvedValueOnce(page('首屏通知', '/notice?page=2'))
      .mockResolvedValueOnce(page('下一页通知'));
    await mount();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('暂时离线');
    expect(host.querySelector('[aria-label="刷新消息"]')).toBeNull();
    await click('重试');
    expect(host.textContent).not.toContain('加载更多');
    await act(async () => { enter(); enter(); });
    expect(mocks.inbox.mock.calls.map(args => args[2])).toEqual([undefined, undefined, '/notice?page=2']);
    expect(host.textContent).toContain('下一页通知');
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(mocks.inbox).toHaveBeenCalledTimes(3);
    expect(host.textContent).toContain('下一页通知');
    expect(host.querySelector('[aria-label="刷新消息"]')).toBeNull();
  });

  it('离线、切后台或被覆盖时停止分页，恢复后重读同一游标，不接收迟到结果', async () => {
    let finish!: (value: unknown) => void;
    mocks.inbox.mockResolvedValueOnce(page('第一页', '/notice?page=2'))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(page('有效第二页'));
    await mount();
    const pendingEnter = enter;
    await nextPage();
    expect(host.querySelector('.oo-feed-tail')?.textContent).toContain('加载中');
    await mount(user, 0, false);
    expect(mocks.inbox.mock.calls[1][1].aborted).toBe(true);
    await act(async () => pendingEnter());
    expect(mocks.inbox).toHaveBeenCalledTimes(2);
    await mount();
    await nextPage();
    await act(async () => finish(page('失效第二页')));
    expect(mocks.inbox.mock.calls.map(args => args[2])).toEqual([undefined, '/notice?page=2', '/notice?page=2']);
    expect(host.textContent).toContain('有效第二页');
    expect(host.textContent).not.toContain('失效第二页');
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
  });

  it('旧 WebView 通过滚动容器自动填充短列表；切换分区后取消旧请求', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    Object.defineProperty(host, 'clientHeight', { value: 640 });
    Object.defineProperty(host, 'scrollHeight', { value: 520 });
    let finish!: (value: unknown) => void;
    mocks.inbox.mockResolvedValueOnce(page('通知', '/notice?page=2'))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce({ ...page('新站务'), kind: 'staff' });
    await mount();
    expect(mocks.inbox.mock.calls[1][2]).toBe('/notice?page=2');
    await click('站务');
    expect(mocks.inbox.mock.calls[1][1].aborted).toBe(true);
    await act(async () => finish(page('过期通知')));
    expect(host.textContent).toContain('新站务');
    expect(host.textContent).not.toContain('过期通知');
    expect(mocks.inbox).toHaveBeenCalledTimes(3);
  });

  it('旧 WebView 恢复前台并刷新时，不用刷新前的游标填充短列表', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    Object.defineProperty(host, 'clientHeight', { value: 640 });
    mocks.inbox.mockResolvedValueOnce(page('旧首页', '/notice?page=2'))
      .mockResolvedValueOnce(page('新首页'));
    await mount(user, 0, false);
    await act(async () => {
      window.dispatchEvent(new Event('openorigin:resume'));
      root.render(createElement(MessageCenter, { rootRef, active: true, user, onLogin: vi.fn() }));
    });
    expect(mocks.inbox.mock.calls.map(args => args[2])).toEqual([undefined, undefined]);
    expect(host.textContent).toContain('新首页');
  });

  it('首页消息 ID 与分页链接不变时复用后续页；刷新报错重试首页而非下一页', async () => {
    const complete = vi.fn();
    const render = async (refreshRevision: number) => {
      await act(async () => root.render(createElement(MessageCenter, { rootRef, user, onLogin: vi.fn(), refreshRevision, onRefreshComplete: complete })));
    };
    let finish!: (value: unknown) => void;
    mocks.inbox.mockResolvedValueOnce(page('原首屏', '/notice?page=2'))
      .mockResolvedValueOnce(page('第二页', '/notice?page=3'))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockRejectedValueOnce(new Error('刷新失败'))
      .mockResolvedValueOnce(page('更新', '/notice?page=2', '原首屏'))
      .mockResolvedValueOnce(page('第三页'));
    await render(0);
    await nextPage();
    const previousEnter = enter;
    await render(1);
    await act(async () => previousEnter());
    expect(mocks.inbox).toHaveBeenCalledTimes(3);
    expect(complete).not.toHaveBeenCalled();
    expect(host.textContent).toContain('第二页');
    await act(async () => finish(page('更新', '/notice?page=2', '原首屏')));
    expect(host.textContent).toContain('更新');
    expect(host.textContent).toContain('第二页');
    await render(2);
    expect(complete.mock.calls).toEqual([[1], [2]]);
    expect(host.textContent).toContain('刷新失败');
    expect(host.textContent).toContain('第二页');
    await click('重试');
    await nextPage();
    expect(mocks.inbox.mock.calls.map(args => args[2])).toEqual([undefined, '/notice?page=2', undefined, undefined, undefined, '/notice?page=3']);
    expect(host.textContent).toContain('第三页');
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('新消息推移首页边界后，从新第二页续读，不漏项或沿用旧游标', async () => {
    const items = (...ids: string[]) => ids.map(id => page(id).items[0]);
    mocks.inbox.mockResolvedValueOnce({ ...page('A', '/notice?page=2'), items: items('A', 'B') })
      .mockResolvedValueOnce({ ...page('C', '/notice?page=3'), items: items('C', 'D') })
      .mockResolvedValueOnce({ ...page('X', '/notice?page=2'), items: items('X', 'A') })
      .mockResolvedValueOnce({ ...page('B', '/notice?page=3'), items: items('B', 'C') });
    await mount();
    await nextPage();
    await mount(user, 1);
    const titles = () => Array.from(host.querySelectorAll('.oo-inbox-row .oo-activity-title'), row => row.textContent);
    expect(titles()).toEqual(['X', 'A']);
    await nextPage();
    expect(mocks.inbox.mock.calls.at(-1)?.[2]).toBe('/notice?page=2');
    expect(titles()).toEqual(['X', 'A', 'B', 'C']);
  });

  it.each([
    ['明确空列表', { ...page(''), items: [] }],
    ['不再提供下一页', page('首条')],
    ['游标变动', page('首条', '/notice?cursor=new')],
  ] as const)('刷新后%s不再展示旧页，可恢复前台更新', async (_, first) => {
    mocks.inbox.mockResolvedValueOnce(page('首条', '/notice?cursor=old'))
      .mockResolvedValueOnce(page('旧的第二页', '/notice?cursor=third'))
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(page('恢复前台'));
    await mount();
    await nextPage();
    await mount(user, 1);
    expect(host.textContent).not.toContain('旧的第二页');
    expect(Boolean(host.querySelector('.oo-feed-tail'))).toBe(Boolean(first.nextUrl));
    await act(async () => { window.dispatchEvent(new Event('openorigin:resume')); });
    expect(host.textContent).toContain('恢复前台');
  });

  it('无独立 ID 的通知即使下标和目标相同，也不能误用旧分页', async () => {
    const feed = (title: string) => parseMessageInbox(`<section class="o-message-panel">
      <article class="o-message-item"><h2><a href="/msg?id=42">${title}</a></h2></article>
      <nav class="o-pagination"><a href="/notice?page=2" rel="next">下一页</a></nav></section>`, 'notifications');
    mocks.inbox.mockResolvedValueOnce(feed('同一帖子上的旧提醒'))
      .mockResolvedValueOnce(page('旧第二页'))
      .mockResolvedValueOnce(feed('同一帖子上的新提醒'));
    await mount();
    await nextPage();
    await mount(user, 1);
    expect(host.textContent).toContain('同一帖子上的新提醒');
    expect(host.textContent).not.toContain('旧第二页');
    expect(host.querySelector('.oo-feed-tail')).not.toBeNull();
  });

  it('忽略自身和已加载页面的后继链接，跳过锚点和参数顺序差异', async () => {
    const second = '/notice?cursor=abc&page=2';
    mocks.inbox.mockResolvedValueOnce(page('无效后继', '/notice#list'))
      .mockResolvedValueOnce(page('第一条', second))
      .mockResolvedValueOnce({ ...page('第二条', '/notice?page=3'), sourcePath: second })
      .mockResolvedValueOnce({ ...page('第三条', '/notice?page=2&cursor=abc#bottom'), sourcePath: '/notice?page=3' });
    await mount();
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
    await mount(user, 1);
    await nextPage();
    await nextPage();
    expect(host.textContent).toContain('第三条');
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
    expect(mocks.inbox).toHaveBeenCalledTimes(4);
  });

  it('网络中断后在列表末尾重试失败页，保留前两页且不重复提供加载按钮', async () => {
    mocks.inbox.mockResolvedValueOnce(page('第一条', '/notice?page=2'))
      .mockResolvedValueOnce(page('第二条', '/notice?page=3'))
      .mockRejectedValueOnce(new Error('网络中断'))
      .mockResolvedValueOnce(page('第三条'));
    await mount();
    await nextPage();
    const previousEnter = enter;
    await nextPage();
    expect(host.querySelector('.oo-feed-tail')).toBeNull();
    await act(async () => previousEnter());
    expect(mocks.inbox).toHaveBeenCalledTimes(3);
    expect(host.querySelector('[role=alert]')?.textContent).toContain('网络中断');
    expect(host.querySelector('[aria-label="刷新消息"]')).toBeNull();
    const list = host.querySelector('.oo-inbox-list')!;
    expect(list.compareDocumentPosition(host.querySelector('[role=alert]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(host.textContent).not.toContain('加载更多');
    await click('重试');
    expect(mocks.inbox.mock.calls.map(args => args[2])).toEqual([undefined, '/notice?page=2', '/notice?page=3', '/notice?page=3']);
    expect(Array.from(host.querySelectorAll('.oo-inbox-row .oo-activity-title'), row => row.textContent)).toEqual(['第一条', '第二条', '第三条']);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('下一页布局未知时可原地重试，登录过期则隐藏先前消息', async () => {
    mocks.inbox.mockResolvedValueOnce(page('已有通知', '/notice?page=2'))
      .mockResolvedValueOnce({ status: 'unsupported', items: [] })
      .mockResolvedValueOnce({ status: 'guest', items: [] });
    await mount();
    await nextPage();
    expect(host.textContent).toContain('已有通知');
    const navigate = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener('openorigin:navigate', navigate, { once: true });
    cleanup.push(() => window.removeEventListener('openorigin:navigate', navigate));
    await click('查看该页');
    expect((navigate.mock.calls[0][0] as CustomEvent).detail).toEqual({ path: 'https://openorigin.link/notice?page=2', mode: 'page' });
    await click('重试');
    expect(host.textContent).not.toContain('已有通知');
    expect(host.textContent).toContain('请重新登录后查看消息');
  });

  it('空列表、未知结构保留明确恢复入口，登录失效后不可发私信', async () => {
    mocks.inbox.mockResolvedValueOnce({ status: 'ready', items: [], emptyTitle: '暂无会话' })
      .mockResolvedValueOnce({ status: 'unsupported', items: [] })
      .mockResolvedValueOnce({ status: 'guest', items: [] });
    await act(async () => root.render(createElement(MessageCenter, { rootRef, user, onLogin: vi.fn(), initialKind: 'letters' })));
    expect(host.textContent).toContain('暂无会话');
    expect(host.querySelector('.oo-inbox-heading')?.textContent).toContain('发私信');
    await click('重新加载');
    expect(host.textContent).toContain('其他可用操作');
    await click('重试');
    expect(host.textContent).toContain('登录账号');
    expect(host.textContent).not.toContain('发私信');
  });

  it('账号切换后忽略已经取消但迟到的首屏成功响应', async () => {
    let finish!: (value: unknown) => void;
    mocks.inbox.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(page('新账号通知'));
    await mount();
    await mount({ name: '另一个账号', profileUrl: '/user?identity=another' });
    expect(mocks.inbox.mock.calls[0][1].aborted).toBe(true);
    await act(async () => finish(page('旧账号通知')));
    expect(host.textContent).not.toContain('旧账号通知');
    expect(host.textContent).toContain('新账号通知');
  });
});
