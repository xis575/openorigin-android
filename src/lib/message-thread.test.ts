import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MessageThread from '../components/MessageThread';
import { loadMessageThread, markVisibleThreadRead, messageThreadPath, parseMessageThread, sendThreadMessage, verifyMessageRecipient } from './message-thread';

vi.mock('konsta/react', async () => {
  const React = await import('react');
  return { Button: ({ children, rounded: _rounded, tonal: _tonal, inline: _inline, ...props }: ComponentProps<'button'> & { rounded?: boolean; tonal?: boolean; inline?: boolean }) => React.createElement('button', { type: 'button', ...props }, children) };
});

// Authenticated production HTML was not available. These independent synthetic fixtures
// exercise published selectors only; they are not evidence of live authenticated parity.
const path = '/notice?view=letters&conversation_ref=opaque-test#latest';
const csrf = 'test-only-csrf-123456789';
const identity = 'test-only-identity-current';
const fixture = (options: { uid?: boolean; readBinding?: boolean; wrongIdentity?: boolean; empty?: boolean; noHistory?: boolean; action?: string } = {}) => `<meta name="csrf-token" content="${csrf}"><details class="o-account"></details><section class="o-dm-thread">
${options.uid ? '' : `<header class="o-dm-heading"><a href="/user?identity=${identity}">测试收件人</a><div class="o-dm-heading-actions"><form action="/actions/community"><input name="action" value="message_read"><input name="kind" value="letter"><input name="_csrf" value="test-only-read-form-csrf"><input name="original_read_field" value="preserve-read-context">${options.readBinding === false ? '' : `<input name="to_identity" value="${identity}">`}</form></div></header>`}
${options.noHistory ? '' : `<div data-dm-history>${options.empty ? '<p class="o-dm-first">还没有会话记录</p>' : [1, 2, 3].map((id) => `<article class="o-dm-message${id === 3 ? ' is-mine' : ''}" data-dm-id="${id}"><header><time>今天 12:00</time></header><p class="o-message-body">消息 ${id}\n第二行 &lt;内容&gt;</p>${id < 3 ? '<span class="o-dm-msg-unread">未读</span>' : ''}</article>`).join('')}<nav><a href="/notice?view=letters&amp;cursor=real-link-only">更早消息</a></nav></div>`}
<form data-v2-form data-dm-compose action="/actions/community"><input name="action" value="${options.action || 'dm_send'}"><input name="_csrf" value="old-hidden-csrf"><input name="operation_id" value="test-only-operation"><input name="original_hidden" value="keep-this-value">${options.uid ? '<input name="to" value="42">' : `<input type="hidden" name="to_identity" value="${options.wrongIdentity ? 'different-identity' : identity}">`}<textarea name="actual_message_field"></textarea><button type="submit" disabled>发送</button></form></section>`;
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extra } });
const recipient = { identity: 'test-only-verified-identity', nickname: 'UID 当前使用者', uid: 42, registered_at: 1_700_000_000, generation: 2 };
const fetchMock = vi.fn<typeof fetch>();
let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_input, options) => {
    if (options?.method === 'POST') throw new Error('A test must explicitly mock every write response');
    return new Response(fixture(), { headers: { 'Content-Type': 'text/html' } });
  });
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove(); root = null; host = null;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const writes = () => fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST');
const bodyOfWrite = (index = 0) => writes()[index][1]!.body as FormData;

describe('私信原表单与身份边界', () => {
  it('原样保留实际会话参数、分页与hash，不推测peer参数', () => {
    expect(messageThreadPath(path)).toBe(path);
    const context = parseMessageThread(fixture(), path);
    expect(context).toMatchObject({ status: 'ready', title: '与测试收件人的私信', recipient: { mode: 'fixed', name: '测试收件人' }, send: { enabled: true, maxLength: 2000 }, read: { enabled: true } });
    expect(context.historyLinks[0].path).toBe('/notice?view=letters&cursor=real-link-only');
    for (const bad of ['/notice', '/notice?view=staff', '/notice?view=letters&view=staff', '/actions/community', 'https://example.test/notice?view=letters']) expect(() => messageThreadPath(bad)).toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('登录页与未知布局不能变成零消息；明确空状态才显示空会话', async () => {
    const guest = parseMessageThread('<body data-page="login"></body>', path);
    expect(guest.status).toBe('guest');
    await expect(sendThreadMessage(guest, { body: 'test' })).rejects.toMatchObject({ code: 'login_required' });
    expect(parseMessageThread('<p>新版布局</p>', path)).toMatchObject({ status: 'unsupported', historyUnavailable: true });
    expect(parseMessageThread(fixture({ empty: true }), path)).toMatchObject({ status: 'ready', emptyText: '还没有会话记录', messages: [] });
    expect(parseMessageThread(fixture({ noHistory: true }), path).status).toBe('unsupported');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('消息正文是保留换行的文本；解析不执行脚本、不请求已读或暴露表单秘密', () => {
    const context = parseMessageThread(fixture() + '<script>fetch("/should-not-run")</script>', path);
    expect(context.messages).toHaveLength(3);
    expect(context.messages[0]).toMatchObject({ id: '1', body: '消息 1\n第二行 <内容>', mine: false, unread: true });
    expect(context.messages[2].mine).toBe(true);
    expect(JSON.stringify(context)).not.toContain(csrf);
    expect(JSON.stringify(context)).not.toContain('test-only-operation');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('固定收件人只用核验一致的原身份、action与实际textarea名称，确认location后才成功', async () => {
    const context = parseMessageThread(fixture(), path);
    fetchMock.mockResolvedValue(json({ location: '/notice?view=letters&conversation_ref=server-response#new' }));
    const result = await sendThreadMessage(context, { body: '一条私信' });
    expect(result.status).toBe('confirmed');
    expect(bodyOfWrite().get('action')).toBe('dm_send');
    expect(bodyOfWrite().get('actual_message_field')).toBe('一条私信');
    expect(bodyOfWrite().get('to_identity')).toBe(identity);
    expect(bodyOfWrite().get('_csrf')).toBe(csrf);
    expect(bodyOfWrite().get('original_hidden')).toBe('keep-this-value');
    expect(bodyOfWrite().get('operation_id')).toBe('test-only-operation');
    await expect(sendThreadMessage(context, { body: '重复' })).rejects.toMatchObject({ code: 'expired' });
    expect(writes()).toHaveLength(1);
  });

  it('身份不一致和缺少原dm_send能力不发送，不能从路由或昵称补造收件人', async () => {
    for (const html of [fixture({ wrongIdentity: true }), fixture({ action: 'unknown_send' })]) {
      const context = parseMessageThread(html, path);
      expect(context.send.enabled).toBe(false);
      await expect(sendThreadMessage(context, { body: '测试' })).rejects.toBeInstanceOf(Error);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('首次UID只查询并展示当前身份；第二次确认才按原字段发送', async () => {
    const context = parseMessageThread(fixture({ uid: true, noHistory: true }), '/notice?view=letters');
    await expect(sendThreadMessage(context, { body: '你好', uid: '42' })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json(recipient));
    const confirmation = await verifyMessageRecipient(context, '42');
    expect(confirmation).toMatchObject({ uid: '42', nickname: 'UID 当前使用者', registeredAt: recipient.registered_at, generation: 2 });
    expect(bodyOfWrite().get('action')).toBe('identity_lookup');
    expect(bodyOfWrite().get('uid')).toBe('42');
    expect(bodyOfWrite().get('actual_message_field')).toBeNull();
    await expect(sendThreadMessage(context, { body: '你好', uid: '43', confirmation })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(sendThreadMessage(context, { body: '你好', uid: '42', confirmation: { ...confirmation } })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(writes()).toHaveLength(1);
    fetchMock.mockResolvedValueOnce(json({ location: '/notice?view=letters&thread_from_server=real' }));
    await sendThreadMessage(context, { body: '你好', uid: '42', confirmation });
    expect(bodyOfWrite(1).get('to_identity')).toBe(recipient.identity);
    expect(bodyOfWrite(1).get('to')).toBe('42');
    expect(bodyOfWrite(1).get('actual_message_field')).toBe('你好');
  });

  it('UID查询响应必须匹配输入并完整提供注册时间与号码代次', async () => {
    for (const response of [{ ...recipient, uid: 43 }, { ...recipient, identity: '' }, { ...recipient, generation: undefined }, { ...recipient, registered_at: undefined }]) {
      const context = parseMessageThread(fixture({ uid: true }), path);
      fetchMock.mockResolvedValueOnce(json(response));
      await expect(verifyMessageRecipient(context, '42')).rejects.toBeInstanceOf(Error);
    }
    expect(writes().every(([, request]) => (request!.body as FormData).get('action') === 'identity_lookup')).toBe(true);
  });

  it('2000字按Unicode字符计数，空白或2001字在网络前拒绝', async () => {
    const context = parseMessageThread(fixture(), path);
    await expect(sendThreadMessage(context, { body: ' ' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(sendThreadMessage(context, { body: '😀'.repeat(2001) })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(json({ location: '/notice?view=letters&real=server' }));
    await expect(sendThreadMessage(context, { body: '😀'.repeat(2000) })).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('网络不明、HTML或没有真实location的200响应不自动重发，旧状态禁止再发送', async () => {
    for (const response of ['offline', 'html', 'missing'] as const) {
      const context = parseMessageThread(fixture(), path);
      if (response === 'offline') fetchMock.mockRejectedValueOnce(new TypeError('offline'));
      else fetchMock.mockResolvedValueOnce(response === 'html' ? new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html' } }) : json({ message: 'unknown' }));
      await expect(sendThreadMessage(context, { body: '保留输入' })).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
      await expect(sendThreadMessage(context, { body: '保留输入' })).rejects.toMatchObject({ code: 'expired' });
    }
    expect(writes()).toHaveLength(3);
  });

  it('不复用别的上下文或并发请求，403与429保留错误并阻止盲目重试', async () => {
    const context = parseMessageThread(fixture(), path);
    await expect(sendThreadMessage({ ...context }, { body: 'x' })).rejects.toMatchObject({ code: 'expired' });
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const first = sendThreadMessage(context, { body: '第一条' });
    await expect(sendThreadMessage(context, { body: '第二条' })).rejects.toMatchObject({ code: 'busy' });
    finish(json({ error: '校验已过期' }, 403));
    await expect(first).rejects.toMatchObject({ requiresReload: true });
    const limited = parseMessageThread(fixture(), path);
    fetchMock.mockResolvedValueOnce(json({ error: '稍后再试' }, 429, { 'Retry-After': '12' }));
    await expect(sendThreadMessage(limited, { body: 'test' })).rejects.toMatchObject({ code: 'rate_limited', retryAfter: 12 });
    await expect(sendThreadMessage(limited, { body: 'test' })).rejects.toMatchObject({ code: 'rate_limited' });
    expect(writes()).toHaveLength(2);
  });

  it('只GET实际会话，登录重定向明确显示guest，不触发已读', async () => {
    fetchMock.mockResolvedValue(new Response('<body data-page="login"></body>', { headers: { 'Content-Type': 'text/html' } }));
    expect((await loadMessageThread(path)).status).toBe('guest');
    const [url, options] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/notice?view=letters&conversation_ref=opaque-test');
    expect(String(url)).not.toContain('#');
    expect(options?.credentials).toBe('same-origin');
    expect(writes()).toHaveLength(0);
  });
});

function rectangle(top: number, bottom: number, left = 0, right = 320) { return { top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top, toJSON() {} }; }
function visibleViewport(sourcePath = path) {
  const element = document.createElement('div'); element.dataset.threadPath = sourcePath;
  element.innerHTML = [1, 2, 3].map((id) => `<article data-thread-message-id="${id}"></article>`).join('');
  document.body.append(element);
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(rectangle(0, 400));
  element.querySelectorAll<HTMLElement>('article').forEach((row, index) => vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(rectangle(index === 1 ? 500 : 20, index === 1 ? 550 : 70)));
  return element;
}

describe('已读只对应实际可见消息', () => {
  beforeEach(() => { vi.spyOn(document, 'hasFocus').mockReturnValue(true); vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible'); });
  it('缺原身份绑定表单时能力关闭，不能补造dm_read_visible上下文', async () => {
    const context = parseMessageThread(fixture({ readBinding: false }), path);
    expect(context.read.enabled).toBe(false);
    expect(parseMessageThread(fixture().replace('<input name="_csrf" value="test-only-read-form-csrf">', ''), path).read.enabled).toBe(false);
    const view = visibleViewport();
    await expect(markVisibleThreadRead(context, view)).rejects.toBeInstanceOf(Error);
    view.remove(); expect(writes()).toHaveLength(0);
  });
  it('可见incoming标为已读，屏外及本人消息不提交，确认计数后才清除标记', async () => {
    const context = parseMessageThread(fixture(), path), view = visibleViewport();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'invalid_input' });
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    fetchMock.mockResolvedValue(json({ peer_unread: 1, letter_unread: 2 }));
    const result = await markVisibleThreadRead(context, view);
    expect(bodyOfWrite().get('action')).toBe('dm_read_visible');
    expect(bodyOfWrite().getAll('visible_ids[]')).toEqual(['1']);
    expect(bodyOfWrite().get('to_identity')).toBe(identity);
    expect(bodyOfWrite().get('original_read_field')).toBe('preserve-read-context');
    expect(bodyOfWrite().get('_csrf')).toBe('test-only-read-form-csrf');
    expect(result.context.messages[0].unread).toBe(false);
    expect(result.context.messages[1].unread).toBe(true);
    expect(context.messages[0].unread).toBe(true);
    view.remove();
  });
  it('毛玻璃标题栏遮住的私信和露出一角的气泡不提交已读', async () => {
    const context = parseMessageThread(fixture(), path), view = visibleViewport();
    const toolbar = document.createElement('header'); toolbar.className = 'oo-thread-toolbar';
    view.before(toolbar);
    vi.spyOn(toolbar, 'getBoundingClientRect').mockReturnValue(rectangle(0, 56));
    const first = view.querySelector('article')!;
    vi.mocked(first.getBoundingClientRect).mockReturnValue(rectangle(10, 55));
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'invalid_input' });
    vi.mocked(first.getBoundingClientRect).mockReturnValue(rectangle(20, 70));
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'invalid_input' });
    expect(writes()).toHaveLength(0);
    vi.mocked(first.getBoundingClientRect).mockReturnValue(rectangle(40, 90));
    fetchMock.mockResolvedValue(json({ peer_unread: 1, letter_unread: 2 }));
    await markVisibleThreadRead(context, view);
    expect(bodyOfWrite().getAll('visible_ids[]')).toEqual(['1']);
    view.remove(); toolbar.remove();
  });
  it('后台、失焦、隐藏或不相符会话不会标记；不完整响应禁止当成成功', async () => {
    const context = parseMessageThread(fixture(), path), view = visibleViewport();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'invalid_input' });
    vi.mocked(document.hasFocus).mockReturnValue(true); view.hidden = true;
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'invalid_input' });
    view.hidden = false; view.dataset.threadPath = '/notice?view=letters&other=1';
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'invalid_input' });
    expect(writes()).toHaveLength(0);
    view.dataset.threadPath = path; fetchMock.mockResolvedValue(json({ ok: true }));
    await expect(markVisibleThreadRead(context, view)).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
    expect(context.messages[0].unread).toBe(true); view.remove();
  });
});

async function renderThread(options: { guest?: boolean; html?: string } = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  if (options.html) fetchMock.mockResolvedValueOnce(new Response(options.html, { headers: { 'Content-Type': 'text/html' } }));
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  const onLogin = vi.fn(), onOpenFull = vi.fn();
  await act(async () => root!.render(createElement(MessageThread, { path, user: options.guest ? null : { name: '测试账号', profileUrl: '/user?identity=test' }, onBack: vi.fn(), onLogin, onOpenFull })));
  return { onLogin, onOpenFull };
}
async function setInput(selector: string, value: string) {
  const input = host!.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submitUi() { await act(async () => host!.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))); }

describe('私信界面关键流程', () => {
  it('游客使用onLogin；未知结构仅一个其他操作入口，不显示零消息', async () => {
    const guest = await renderThread({ guest: true });
    await act(async () => host!.querySelector<HTMLButtonElement>('.oo-thread-state button')!.click());
    expect(guest.onLogin).toHaveBeenCalledOnce(); expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => root!.unmount()); root = null; host!.remove(); host = null;
    const unknown = await renderThread({ html: '<p>无法识别的消息结构</p>' });
    expect(host!.textContent).toContain('会话暂未能读取');
    expect(Array.from(host!.querySelectorAll('button')).filter(button => button.textContent?.includes('其他可用操作'))).toHaveLength(1);
    expect(host!.querySelector('textarea')).toBeNull();
    await act(async () => host!.querySelector<HTMLButtonElement>('.oo-thread-state button')!.click());
    expect(unknown.onOpenFull).toHaveBeenCalledWith(path); expect(writes()).toHaveLength(0);
  });
  it('首次UID核验只展示收件人，再次确认发送；错误和刷新均保留草稿', async () => {
    await renderThread({ html: fixture({ uid: true, noHistory: true }) });
    await setInput('textarea', '不能丢失的私信');
    fetchMock.mockResolvedValueOnce(json(recipient));
    await submitUi();
    expect(writes()).toHaveLength(1); expect(bodyOfWrite().get('action')).toBe('identity_lookup');
    expect(host!.textContent).toContain('UID 当前使用者'); expect(host!.textContent).toContain('此号码曾重新分配');
    fetchMock.mockResolvedValueOnce(json({ error: '请刷新核对权限' }, 403));
    await submitUi();
    expect(bodyOfWrite(1).get('action')).toBe('dm_send');
    expect(host!.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('不能丢失的私信');
    expect(host!.querySelector('.oo-thread-error')!.textContent).toContain('请刷新核对权限');
    fetchMock.mockResolvedValueOnce(new Response(fixture({ uid: true, noHistory: true }), { headers: { 'Content-Type': 'text/html' } }));
    await act(async () => host!.querySelector<HTMLButtonElement>('.oo-thread-error > button')!.click());
    expect(host!.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('不能丢失的私信');
    expect(host!.querySelector('.oo-thread-recipient-confirm')).toBeNull();
    expect(writes()).toHaveLength(2);
  });
  it('发送在途不清草稿、不乐观插入消息、防重复；明确location才清空', async () => {
    await renderThread(); await setInput('textarea', '等待确认');
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await submitUi(); await submitUi();
    expect(writes()).toHaveLength(1);
    expect(host!.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('等待确认');
    expect(host!.querySelectorAll('.oo-thread-message')).toHaveLength(3);
    await act(async () => finish(json({ location: path })));
    expect(host!.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('');
    expect(host!.querySelectorAll('.oo-thread-message')).toHaveLength(3);
  });
  it('仅打开私信记录不标为已读，缺少上下文只提供一个其他操作入口', async () => {
    const callbacks = await renderThread({ html: fixture({ readBinding: false }) });
    expect(writes()).toHaveLength(0);
    const alternatives = Array.from(host!.querySelectorAll<HTMLButtonElement>('button')).filter(button => button.textContent?.includes('其他可用操作'));
    expect(alternatives).toHaveLength(1);
    expect(host!.querySelector('.oo-thread-read-tools')).toBeNull();
    await act(async () => alternatives[0].click());
    expect(callbacks.onOpenFull).toHaveBeenCalledWith(path); expect(writes()).toHaveLength(0);
  });
});
