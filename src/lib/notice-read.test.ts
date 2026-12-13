import { afterEach, describe, expect, it, vi } from 'vitest';
import { inboxReadToken, markInboxRead, MessageAccessError, parseInboxRowState, parseMessageInbox } from './messages';

// Local fixtures reflect community.js's notice_read_visible and staff_read_visible selectors.
const meta = '<meta name="csrf-token" content="fixture-csrf-token">';
const titles = ['你的帖子收到 O币 投币收益', '你的帖子收到喜欢', '你的讨论收到新回复', '关注作者发布了新帖子'];
function row(id: string, title = '通知', label = '未读', state = 'is-unread') {
  return `<article class="o-message-item ${state}" data-message-id="${id}">
    <header><h2>${title}</h2><span class="o-message-unread">${label}</span></header>
    <div class="o-message-body"><a href="/msg?id=1">引用帖子</a></div>
    <div class="o-message-actions"><a href="/msg?id=1067">查看帖子</a></div></article>`;
}
function page(items: string, view = 'notifications') {
  return `${meta}<main data-notice-view="${view}">${items}</main>`;
}
const list = () => parseMessageInbox(page(titles.map((s, i) => row(String(i + 1), s)).join('')), 'notifications');
function mock(body: unknown, status = 200, contentType = 'application/json; charset=UTF-8') {
  const request = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': contentType } }));
  vi.stubGlobal('fetch', request);
  return request;
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('通知和站务已读', () => {
  it('同一帖子有四种通知，使用服务端各自 ID，列表解析不提交，点击指向操作区而非摘要链接', async () => {
    const counts = { unread: 6, staff_unread: 1, notice_unread: 2, letter_unread: 3, category_unread: { like: 0, reply: 1 } };
    const request = mock({ ...counts, ok: true });
    const inbox = list();
    expect(request).not.toHaveBeenCalled();
    expect(inbox.items.map(item => item.messageId)).toEqual(['1', '2', '3', '4']);
    expect(inbox.items.every(item => item.unread && item.href === '/msg?id=1067')).toBe(true);
    expect(new Set(inbox.items.map(item => item.id)).size).toBe(4);
    expect(inbox.hasPositionalIds).not.toBe(true);
    const next = parseMessageInbox(page(row('2')), 'notifications', '/notice?url=2');
    expect(next.items[0].id).toBe(inbox.items[1].id);
    await expect(markInboxRead(inbox, ['1', '2', '2'])).resolves.toEqual(counts);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, options] = request.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/^(?:\/forum)?\/actions\/community$/);
    expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', keepalive: true });
    const body = options.body as FormData;
    expect(body.get('_csrf')).toBe('fixture-csrf-token');
    expect(body.get('action')).toBe('notice_read_visible');
    expect(body.getAll('visible_ids[]')).toEqual(['1', '2']);
    expect(body.has('id')).toBe(false);
    expect(body.has('all')).toBe(false);
  });

  it('站务与通知使用不同的 action；站务详情允许原站明确提供的站务已读表单', async () => {
    const request = mock({ staff_unread: 0 });
    const staff = parseMessageInbox(page(row('51'), 'staff'), 'staff');
    await expect(markInboxRead(staff, ['51'])).resolves.toEqual({ staff_unread: 0 });
    const body = request.mock.calls[0][1].body as FormData;
    expect(body.get('action')).toBe('staff_read_visible');
    expect(body.getAll('visible_ids[]')).toEqual(['51']);
    const detail = new DOMParser().parseFromString(meta + '<section class="o-staff-detail" data-staff-message="51" data-staff-unread="1"><form><input name="action" value="staff_message_read"></form></section>', 'text/html');
    expect(parseInboxRowState(detail.querySelector('section')!)).toMatchObject({ messageId: '51', unread: true });
    expect(inboxReadToken(detail, 'staff')).toBe('fixture-csrf-token');
    expect(inboxReadToken(detail, 'notifications')).toBeUndefined();
  });

  it('已看、已读、已读样式和无标记行不会恢复为未读', async () => {
    const request = mock({ unread: 0 });
    const inbox = parseMessageInbox(page(row('10', 'A', '已看', 'is-just-read') + row('11', 'B', '已读') +
      row('12', 'C', '未读', 'is-read') + row('13', 'D', '', '')), 'notifications');
    expect(inbox.items.every(item => !item.unread && !item.unreadLabel)).toBe(true);
    await expect(markInboxRead(inbox, ['10'])).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('不把位置、文章、旧 DOM ID 或非法 ID 当成服务端通知编号', async () => {
    const request = mock({});
    const html = ['', '-1', '0', '4.2', ' 11', '1e2', '001', 'abc', '1'.repeat(21)].map(id => row(id)).join('');
    const inbox = parseMessageInbox(page(html + '<article class="o-message-item is-unread" id="notice-17"><h2>标题</h2></article>'), 'notifications');
    expect(inbox.items.every(i => !i.messageId)).toBe(true);
    expect(inbox.hasPositionalIds).toBe(true);
    for (const ids of [['1067'], ['17'], [], ['0']]) await expect(markInboxRead(inbox, ids)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('无匹配视图或 csrf 不提交，不向私信页或混合批次发送', async () => {
    const request = mock({});
    const inbox = list();
    for (const invalid of [
      parseMessageInbox(page(row('1'), 'staff'), 'notifications'),
      parseMessageInbox(page(row('1')).replace(meta, ''), 'notifications'),
      { ...inbox, kind: 'letters' as const }, { ...inbox, status: 'guest' as const },
      { ...inbox, sourcePath: '/notice?view=letters' }, { ...inbox, sourcePath: '/msg?id=1' },
    ]) await expect(markInboxRead(invalid, ['1'])).rejects.toThrow();
    await expect(markInboxRead(inbox, ['1', '7'])).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('每批最多 20 个去重 ID，不能确认未发送的第 21 行', async () => {
    const ids = Array.from({ length: 21 }, (_, i) => String(i + 1));
    const inbox = parseMessageInbox(page(ids.map(id => row(id)).join('')), 'notifications');
    const request = mock({ notice_unread: 1 });
    await expect(markInboxRead(inbox, ids)).rejects.toThrow();
    await expect(markInboxRead(inbox, ids.slice(0, 20))).resolves.toEqual({ notice_unread: 1 });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1].body.getAll('visible_ids[]')).toEqual(ids.slice(0, 20));
  });

  it.each([401, 403, 419])('会话失效 %d 不确认成功', async status => {
    mock({ unread: 0 }, status);
    await expect(markInboxRead(list(), ['3'])).rejects.toBeInstanceOf(MessageAccessError);
  });

  it('拒绝登录页、服务端错误、缺少确认信息或无效计数', async () => {
    const inbox = list();
    for (const body of [null, {}, [], { ok: false, unread: 0 }, { error: 'error', unread: 0 }, { unread: -1 }, { unread: '1' }, { letter_unread: 0 }]) {
      mock(body);
      await expect(markInboxRead(inbox, ['3'])).rejects.toThrow();
    }
    mock({ ok: true }, 200, 'text/html');
    await expect(markInboxRead(inbox, ['3'])).rejects.toThrow();
    mock({ ok: true }, 500);
    await expect(markInboxRead(inbox, ['3'])).rejects.toThrow();
    expect(inbox.items[2].unread).toBe(true);
  });

  it('外层取消或连接超时不会误报成功', async () => {
    vi.useFakeTimers();
    const request = vi.fn((_path: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.stubGlobal('fetch', request);
    const inbox = list();
    const controller = new AbortController();
    const pending = markInboxRead(inbox, ['2'], controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(markInboxRead(inbox, ['2'], controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    const timeout = expect(markInboxRead(inbox, ['2'])).rejects.toThrow('超时');
    await vi.advanceTimersByTimeAsync(15001);
    await timeout;
    expect(request).toHaveBeenCalledTimes(2);
  });
});
