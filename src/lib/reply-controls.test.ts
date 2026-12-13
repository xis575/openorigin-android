import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppPageError, parseAppPage, submitAppPageForm } from './app-page';
import { parsePost } from './post';

const atom = (name: string, value: string) => `<input type="hidden" name="${name}" value="${value}">`;
const report = (type: string, id: number, extra = '') => `<details class="o-${type === 'topic' ? 'topic' : 'reply'}-report">
  <summary>举报</summary><form data-v2-form method="post" action="/actions/community">
  ${atom('action', 'report')}${atom('operation_id', 'fixture-op-' + id)}${atom('target_type', type)}${atom('id', String(id))}${extra}
  <input type="text" required name="reason" maxlength="256"><button type="submit">提交举报</button></form></details>`;
const manage = (action: string) => `<form data-v2-form method="post" action="/actions/community">${atom('action', action)}<button type="submit">${action}</button></form>`;
const row = (id: string, tools: string, nested = '', body = '示例留言') => `<article id="${id}" class="o-reply ${id.startsWith('hui') ? 'o-reply-child' : ''}">
  <div class="o-reply-body-col"><div class="o-reply-head"><span class="o-reply-author-name">成员</span><span class="o-floor">#9</span></div>
  <div class="o-content">${body}</div><div class="o-reply-more">${tools}</div>${nested}</div></article>`;
const wrap = (rows: string) => `<meta name="csrf-token" content="fixture-page-csrf"><main>
  <article class="o-op-card"><div class="o-post-header"><h1>样例帖子</h1></div><div class="o-op-body"><div class="o-content">正文</div></div>${report('topic', 99)}</article>
  <section id="post-comments">${rows}<form data-v2-form data-reply-compose><textarea name="reply"></textarea></form></section></main>`;
const path = '/msg?id=99&reply_focus=41';
const two = wrap(row('reply-41', report('reply', 41) + manage('pin'), row('hui-8', report('hui', 8) + manage('edit'))) + row('reply-55', report('reply', 55)));
const submit = (page: ReturnType<typeof parseAppPage>, reason = '说明文字') => {
  const form = page.forms[0];
  return submitAppPageForm(page, form.key, { reason }, form.buttons[0].key);
};
afterEach(() => vi.unstubAllGlobals());

describe('逐条评论举报与管理', () => {
  it('全帖操作不再列出任何评论操作，单独管理按锚点过滤且不重复举报', () => {
    const labels = (url: string) => parseAppPage(two, url).forms.map(f => f.buttons[0].label);
    expect(labels(path)).toEqual(['提交举报']);
    expect(labels(path + '#reply-41')).toEqual(['pin']);
    expect(labels(path + '#hui-8')).toEqual(['edit']);
    expect(labels(path + '#reply-404')).toEqual([]);
  });
  it('楼中楼保留自己的目标、操作标识与限长，成功不重复请求，不泄漏到显示数据', async () => {
    const post = parsePost(two, path);
    const mock = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', mock);
    expect(post.replies.map(r => r.id)).toEqual(['reply-41', 'hui-8', 'reply-55']);
    expect(post.replies.every(r => !!r.report)).toBe(true);
    expect(JSON.stringify(post)).not.toMatch(/fixture-op-|fixture-page-csrf/);
    const selected = post.replies[1].report!;
    expect(selected.forms[0].fields).toMatchObject([{ name: 'reason', maxLength: 256, required: true }]);
    await expect(submit(selected, '')).rejects.toBeInstanceOf(AppPageError);
    await expect(submit(selected)).resolves.toMatchObject({ kind: 'confirmed' });
    await expect(submit(selected)).rejects.toMatchObject({ code: 'expired' });
    expect(mock).toHaveBeenCalledTimes(1);
    const fields = mock.mock.calls[0][1].body as FormData;
    expect(Object.fromEntries(fields.entries())).toMatchObject({ action: 'report', id: '8', target_type: 'hui', reason: '说明文字', operation_id: 'fixture-op-8' });
  });
  it('不把嵌套举报归给父行，不使用主楼、伪造内容、合成 ID、重复目标或错位 ID', () => {
    const source = wrap(row('reply-41', '', row('hui-8', report('hui', 8))) +
      row('reply-7', report('topic', 7)) + row('reply-51', report('reply', 4)) + row('', report('reply', 4)) +
      row('reply-21', report('reply', 21, atom('id', '42'))) + row('reply-22', '', '', report('reply', 22)) +
      row('reply-81', report('reply', 81)) + row('reply-81', report('reply', 81)));
    expect(parsePost(source, path).replies.filter(r => r.report).map(r => r.id)).toEqual(['hui-8']);
  });
  it('文字提示不是举报回执；未确认不标记成功，也不重发', async () => {
    const selected = parsePost(two, path).replies[0].report!;
    const mock = vi.fn(async () => Response.json({ message: '请稍后核对' }));
    vi.stubGlobal('fetch', mock);
    await expect(submit(selected)).rejects.toMatchObject({ code: 'uncertain' });
    await expect(submit(selected)).rejects.toMatchObject({ code: 'expired' });
    expect(mock).toHaveBeenCalledTimes(1);
  });
});
