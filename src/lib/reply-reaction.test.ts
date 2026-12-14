import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseReplyReaction, toggleReplyReaction } from './reply-reaction';

const meta = '<meta name="csrf-token" content="fixture-reaction-token">';
const button = '<button class="o-reply-like-btn" type="button" data-react-key="plus1" aria-pressed="false"><span class="o-reply-like-count" hidden></span></button>';
const footer = (control = button, type = 'reply', id = '41') =>
  '<div class="o-reply-footer"><div class="o-reply-reactions" data-reply-reactions data-topic="99" data-target-type="' + type +
  '" data-target-id="' + id + '" data-visibility="3">' + control + '</div></div>';
const row = (tools = footer(), id = 'reply-41', content = '留言') =>
  '<article class="o-reply" id="' + id + '"><div class="o-reply-body-col"><div class="o-content">' + content + '</div>' + tools + '</div></article>';
function parse(html = row(), id = 'reply-41', head = meta) {
  const doc = new DOMParser().parseFromString(head + '<main>' + html + '</main>', 'text/html');
  return parseReplyReaction(doc.getElementById(id)!, '99');
}
const signal = () => new AbortController().signal;
const liked = { ok: true, reactions: [{ key: 'plus1', count: '7', active: true }] };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('按楼层点赞', () => {
  it('只读取本楼可用按钮，且序列化时没有令牌或提交字段', () => {
    expect(parse()).toEqual({ active: false, count: 0 });
    const active = button.replace('false', 'true').replace(' hidden></span>', '>18</span>');
    const html = row('<div class="o-nested">' + row(footer(active, 'hui', '8'), 'hui-8') + '</div>');
    expect(parse(html)).toBeUndefined();
    const child = parse(html, 'hui-8');
    expect(child).toEqual({ active: true, count: 18 });
    expect(JSON.parse(JSON.stringify(child))).toEqual({ active: true, count: 18 });
  });

  it('排除游客静态数、伪控件、禁用、重复和错位目标', () => {
    const guest = '<span class="o-reply-like-btn is-static"><span class="o-reply-like-count">3</span></span>';
    for (const html of [
      row(footer(guest)), row('', 'reply-41', footer()), '<blockquote>' + row() + '</blockquote>',
      '<div class="o-content">' + row() + '</div>', row(footer(button + button)), row() + row(),
      row().replace('type="button"', 'disabled'), row().replace('type="button"', 'aria-disabled="true"'),
      row().replace('type="button"', 'hidden'), row().replace('o-reply-like-btn', 'o-reply-like-btn is-static'),
      row().replace('plus1', 'other'), row().replace('data-topic="99"', 'data-topic="100"'),
      row(footer(button, 'hui')), row(footer(button, 'reply', '42')), row().replace('data-visibility="3"', ''),
      row().replace(' hidden></span>', '>-1</span>'), row().replace(' hidden></span>', '>1234567890123456789</span>'),
    ]) expect(parse(html)).toBeUndefined();
    expect(parse(row(), 'reply-41', '')).toBeUndefined();
    expect(parse(row(), 'reply-41', meta + meta)).toBeUndefined();
    expect(parse(row(), 'reply-41', meta.replace('fixture-reaction-token', '[REDACTED]'))).toBeUndefined();
  });

  it('提交当前子楼的七个字段，按服务端结果更新，取消最后一个赞后可再次操作', async () => {
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json(liked))
      .mockResolvedValueOnce(Response.json(liked)).mockResolvedValueOnce(Response.json({ reactions: [] }));
    vi.stubGlobal('fetch', request);
    const before = parse(row(footer(button, 'hui', '8'), 'hui-8'), 'hui-8')!;
    await expect(toggleReplyReaction({ ...before }, signal())).rejects.toMatchObject({ code: 'context_expired' });
    const next = await toggleReplyReaction(before, signal());
    expect(next).toEqual({ active: true, count: 7 });
    expect(before).toEqual({ active: false, count: 0 });
    await expect(toggleReplyReaction(before, signal())).rejects.toMatchObject({ code: 'context_expired' });
    const empty = await toggleReplyReaction(next, signal());
    expect(empty).toEqual({ active: false, count: 0 });
    await expect(toggleReplyReaction(empty, signal())).resolves.toEqual(next);
    expect(request).toHaveBeenCalledTimes(3);
    for (const [url, init] of request.mock.calls) {
      expect(url).toBe('/forum/actions/community');
      expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json' } });
      expect(Object.fromEntries((init.body as FormData).entries())).toEqual({
        _csrf: 'fixture-reaction-token', action: 'reply_react', topic_id: '99', target_type: 'hui', target_id: '8',
        reaction_key: 'plus1', expected_visibility_version: '3',
      });
    }
  });

  it('同一楼层即使被解析了两次也不并发提交，其他楼层不阻塞', async () => {
    const request = vi.fn(async () => Response.json(liked));
    vi.stubGlobal('fetch', request);
    const before = parse()!;
    const first = toggleReplyReaction(before, signal());
    const duplicate = toggleReplyReaction(parse()!, signal());
    const other = toggleReplyReaction(parse(row(footer(button, 'reply', '42'), 'reply-42'), 'reply-42')!, signal());
    await expect(duplicate).rejects.toMatchObject({ code: 'busy' });
    await Promise.all([first, other]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('拒绝未确认、格式不明或失败的回执，不泄漏原文且不重发', async () => {
    for (const response of [
      Response.json({ ok: false, ...{ reactions: liked.reactions } }), Response.json({ error: 'fixture-reaction-token', reactions: [] }),
      Response.json({ message: '已点赞' }), Response.json({ reactions: [null] }),
      Response.json({ reactions: [{ key: 'plus1', count: 1 }] }),
      Response.json({ reactions: [{ key: 'plus1', count: -1, active: 0 }] }),
      Response.json({ reactions: [...liked.reactions, ...liked.reactions] }),
      Response.json(liked, { status: 403 }), Response.json(liked, { status: 500 }),
      new Response('<html>登录</html>'), new Response('invalid', { headers: { 'Content-Type': 'application/json' } }),
    ]) {
      const request = vi.fn(async () => response);
      vi.stubGlobal('fetch', request);
      const before = parse()!;
      await expect(toggleReplyReaction(before, signal())).rejects.toMatchObject({ requiresReload: true, message: expect.not.stringContaining('fixture-reaction-token') });
      await expect(toggleReplyReaction(before, signal())).rejects.toMatchObject({ code: 'context_expired' });
      expect(request).toHaveBeenCalledTimes(1);
    }
  });

  it('发送前取消不发请求，发送后即使迟到的响应成功也不可覆盖或重发', async () => {
    const request = vi.fn(async () => Response.json(liked));
    vi.stubGlobal('fetch', request);
    const first = new AbortController(), second = new AbortController(), before = parse()!;
    first.abort();
    await expect(toggleReplyReaction(before, first.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).not.toHaveBeenCalled();
    const pending = toggleReplyReaction(before, second.signal);
    second.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(toggleReplyReaction(before, signal())).rejects.toMatchObject({ code: 'context_expired' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('网络中断和超时都不自动重试', async () => {
    vi.useFakeTimers();
    const request = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    })).mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', request);
    await expect(toggleReplyReaction(parse()!, signal())).rejects.toMatchObject({ code: 'uncertain' });
    const timeout = expect(toggleReplyReaction(parse()!, signal())).rejects.toMatchObject({ code: 'uncertain' });
    await vi.advanceTimersByTimeAsync(20_000);
    await timeout;
    expect(request).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
