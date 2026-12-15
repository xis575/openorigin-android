import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markVisibleThreadRead, parseMessageThread, sendThreadMessage, visibleThreadUnread } from './message-thread';

const path = '/notice?view=letters&conversation_ref=dm-test';
const html = '<meta name="csrf-token" content="synthetic-meta-token">' +
  '<header class="o-dm-heading"><a href="/user?identity=peer">测试联系人</a>' +
  '<div class="o-dm-heading-actions"><form action="/actions/community">' +
  '<input name="action" value="message_read"><input name="kind" value="letter">' +
  '<input name="to_identity" value="peer"><input name="_csrf" value="synthetic-form-token"></form></div></header>' +
  '<section data-dm-history>' + [1, 2].map(id => '<article class="o-dm-message" data-dm-id="' + id + '">' +
    '<p class="o-message-body">测试内容</p><span class="o-dm-msg-unread">未读</span></article>').join('') + '</section>' +
  '<form data-v2-form data-dm-compose action="/actions/community"><input name="action" value="dm_send">' +
  '<input name="operation_id" value="synthetic-operation"><input name="to_identity" value="peer"><textarea name="body"></textarea></form>';
const request = vi.fn<typeof fetch>();
const data = (index: number) => request.mock.calls[index][1]?.body as FormData;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' },
});
const ack = () => json({ peer_unread: 1, letter_unread: 3 });
const rectangle = (top: number, height: number) => new DOMRect(0, top, 320, height);
let pane: HTMLElement;
beforeEach(() => {
  request.mockReset();
  vi.stubGlobal('fetch', request);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  pane = document.createElement('div');
  pane.dataset.threadPath = path;
  pane.innerHTML = '<article data-thread-message-id="1"><p data-thread-message-body></p></article><article data-thread-message-id="2" hidden></article>';
  document.body.append(pane);
  vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue(rectangle(0, 400));
  vi.spyOn(pane.querySelector('p')!, 'getBoundingClientRect').mockReturnValue(rectangle(-400, 1500));
  vi.spyOn(pane.lastElementChild!, 'getBoundingClientRect').mockReturnValue(rectangle(200, 60));
});
afterEach(() => { pane.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('私信可见回执与发送互不干扰', () => {
  it('长气泡按视口比例标记，发送不用等待回执；重复观察不会再提交回执', async () => {
    const context = parseMessageThread(html, path);
    let finish!: (result: Response) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(json({ location: path }));
    const pending = markVisibleThreadRead(context, pane);
    expect(data(0).getAll('visible_ids[]')).toEqual(['1']);
    await expect(markVisibleThreadRead(context, pane)).rejects.toMatchObject({ code: 'busy' });
    await expect(sendThreadMessage(context, { body: '正在发送' })).resolves.toMatchObject({ status: 'confirmed' });
    expect(data(1).get('action')).toBe('dm_send');
    expect(data(1).get('operation_id')).toBe('synthetic-operation');
    expect(request).toHaveBeenCalledTimes(2);
    finish(ack());
    const refreshed = await pending;
    await expect(sendThreadMessage(refreshed.context, { body: '重复发送' })).rejects.toMatchObject({ code: 'expired' });
  });

  it.each([429, 500, 200])('回执 HTTP %s 或缺确认计数不污染发送状态', async status => {
    const context = parseMessageThread(html, path);
    request.mockResolvedValueOnce(json({}, status)).mockResolvedValueOnce(json({ location: path }));
    await expect(markVisibleThreadRead(context, pane)).rejects.toThrow();
    expect(context.messages[0].unread).toBe(true);
    await expect(sendThreadMessage(context, { body: '草稿保留' })).resolves.toMatchObject({ status: 'confirmed' });
    expect(data(1).get('body')).toBe('草稿保留');
  });

  it('来自旧渲染的重复测量只提交新增的可见编号，旧标记不会复活', async () => {
    const context = parseMessageThread(html, path);
    request.mockResolvedValueOnce(ack()).mockResolvedValueOnce(json({ peer_unread: 0, letter_unread: 2 }));
    await markVisibleThreadRead(context, pane);
    expect(visibleThreadUnread(context, pane)).toEqual([]);
    pane.lastElementChild!.removeAttribute('hidden');
    const result = await markVisibleThreadRead(context, pane);
    expect(data(1).getAll('visible_ids[]')).toEqual(['2']);
    expect(result.context.messages.map(message => message.unread)).toEqual([false, false]);
    expect(context.messages.map(message => message.unread)).toEqual([true, true]);
  });

  it('仅原表单缺少令牌字段时可使用同页元信息，不替代错误身份、损坏的令牌或缺失的表单', async () => {
    const omitted = html.replace('<input name="_csrf" value="synthetic-form-token">', '');
    for (const invalid of [omitted.replace('synthetic-meta-token', ''), omitted.replace('o-dm-heading-actions', 'other'),
      omitted.replace('value="peer"', 'value="other"'), html.replace('synthetic-form-token', '')]) {
      expect(parseMessageThread(invalid, path).read.enabled).toBe(false);
    }
    request.mockResolvedValueOnce(ack());
    await markVisibleThreadRead(parseMessageThread(omitted, path), pane);
    expect(data(0).get('_csrf')).toBe('synthetic-meta-token');
    expect(data(0).get('to_identity')).toBe('peer');
  });
});
