import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addTopicReplyImages, mergeDiscussionReplyTargets, mergeTopicReplyTargets, parseTopicActionContext,
  performTopicAction, removeTopicReplyImage, replyImagesUseDifferentDraft, retainTopicReplyImages, uploadTopicReplyImage,
} from './community-actions';

const path = '/msg?id=42';
const fixture = (reply: number, options: { id?: string; csrf?: string; version?: string; draft?: string; action?: string; operation?: string } = {}) => {
  const id = options.id || '42';
  return `<meta name="csrf-token" content="${options.csrf || 'fixture-paged-reply-csrf'}"><details class="o-account"></details><article class="o-op-card"><form data-v2-form action="/actions/community"><input name="action" value="react"><input name="id" value="${id}"><input name="desired_state" value="1"><input name="expected_visibility_version" value="7"><button type="submit" aria-pressed="false">赞</button></form></article>
    <form data-v2-form data-reply-compose action="/actions/community"><input name="action" value="${options.action || 'site_reply'}"><input name="id" value="${id}"><input name="parent_id" value="0"><input name="quote_type" value=""><input name="quote_id" value="0"><input name="expected_visibility_version" value="${options.version || '7'}"><input name="image_draft" value="${options.draft || 'fixture-shared-draft'}"><input name="operation_id" value="${options.operation || 'fixture-original-operation'}"><textarea name="reply" maxlength="500"></textarea><input type="file" data-reply-image-input><button type="submit">发表</button></form>
    <article class="o-reply" id="reply-${reply}"><button data-reply-to="${reply}" data-parent="10" data-quote-type="reply" data-reply-label="回复成员${reply}">回复</button></article>`;
};
const parse = (reply: number, options: Parameters<typeof fixture>[1] = {}) => parseTopicActionContext(fixture(reply, options), `/msg?id=${options.id || '42'}`);
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const http = vi.fn<typeof fetch>();
beforeEach(() => { http.mockReset(); vi.stubGlobal('fetch', http); });
afterEach(() => vi.unstubAllGlobals());

describe('评论分页只补充同一权限与草稿的引用目标', () => {
  it('补充去重目标，提交仍采用原操作与图片草稿，并共享提交后的失效状态', async () => {
    const original = parse(1);
    const [image] = addTopicReplyImages(original, [new File(['fixture'], 'reply.png', { type: 'image/png' })]);
    http.mockResolvedValueOnce(json({ id: 12 })); await uploadTopicReplyImage(original, image);
    const page = parse(2, { operation: 'fixture-pagination-operation' });
    const merged = mergeTopicReplyTargets(mergeTopicReplyTargets(original, page), page);
    expect(merged.actions.reply.targets.map(target => target.anchorId)).toEqual(['reply-1', 'reply-2']);
    expect(original.actions.reply.targets.map(target => target.anchorId)).toEqual(['reply-1']);
    expect(JSON.stringify(merged)).not.toContain('fixture-shared-draft');
    http.mockResolvedValueOnce(json({ ok: true, location: '/msg?id=42#reply-3' }));
    await performTopicAction(merged, 'reply', { reply: '', replyTarget: 'reply:2:10' });
    const fields = http.mock.calls[1][1]!.body as FormData;
    expect(fields.get('parent_id')).toBe('10'); expect(fields.get('quote_type')).toBe('reply'); expect(fields.get('quote_id')).toBe('2');
    expect(fields.get('operation_id')).toBe('fixture-original-operation'); expect(fields.get('image_draft')).toBe('fixture-shared-draft');
    await expect(performTopicAction(original, 'reply', { reply: '不能重复发送' })).rejects.toMatchObject({ code: 'context_expired' });
    expect(http).toHaveBeenCalledTimes(2);
  });

  it.each([
    { id: '43' }, { csrf: 'different-session-csrf' }, { version: '8' }, { draft: 'different-draft' }, { action: 'other_reply' },
  ])('不同帖子/会话/版本/草稿/协议拒绝合并：%j', options => {
    const original = parse(1);
    expect(() => mergeTopicReplyTargets(original, parse(2, options))).toThrow('刷新核对');
    expect(original.actions.reply.targets).toHaveLength(1); expect(http).not.toHaveBeenCalled();
  });

  it('复制或未知的上下文没有原始提交权限，不能用于合并', () => {
    const original = parse(1), page = parse(2);
    expect(() => mergeTopicReplyTargets({ ...original }, page)).toThrow('刷新核对');
    expect(() => mergeTopicReplyTargets(original, { ...page })).toThrow('刷新核对');
  });

  it('同一评论锚点出现冲突引用字段时拒绝覆盖', () => {
    const original = parse(1);
    const conflict = parseTopicActionContext(fixture(1).replace('data-parent="10"', 'data-parent="99"'), path);
    expect(() => mergeTopicReplyTargets(original, conflict)).toThrow('刷新核对');
  });

  it('在途操作不能通过新目标包装获得另一套可提交状态', async () => {
    const original = parse(1);
    let finish!: (value: Response) => void; http.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = performTopicAction(original, 'like');
    expect(() => mergeTopicReplyTargets(original, parse(2))).toThrow('当前互动尚未确认');
    finish(json({ active: true })); await pending;
  });

  it('结果不确定和已经提交的回复上下文不能被分页重新启用', async () => {
    const original = parse(1);
    http.mockRejectedValueOnce(new TypeError('offline'));
    await expect(performTopicAction(original, 'reply', { reply: '保留输入' })).rejects.toMatchObject({ requiresReload: true });
    expect(() => mergeTopicReplyTargets(original, parse(2))).toThrow('刷新核对');
    const fresh = parse(1); http.mockResolvedValueOnce(json({ ok: true }));
    await performTopicAction(fresh, 'reply', { reply: '仅发表一次' });
    expect(() => mergeTopicReplyTargets(fresh, parse(2))).toThrow('刷新核对');
  });
});

describe('分页与静默刷新只读取引用对象，不切换编辑中的草稿', () => {
  const incoming = (reply = 2) => fixture(reply, { draft: 'next-page-draft', operation: 'next-page-operation' });
  const fromPage = (body: string) => parseTopicActionContext(body, path + '&reply_page=2');
  const fields = (index: number) => http.mock.calls[index][1]!.body as FormData;

  it.each([true, false])('不同 image_draft 与 operation_id 不误报；只在显式提交时使用原始字段（图片控件 %s）', async images => {
    const render = (body: string) => images ? body : body.replace('data-reply-image-input', '');
    const original = parseTopicActionContext(render(fixture(1)), path);
    const next = fromPage(render(incoming()));
    const first = mergeDiscussionReplyTargets(original, next);
    const merged = mergeDiscussionReplyTargets(first, fromPage(render(incoming().replace('next-page-draft', 'another-draft'))));
    expect(merged.actions.reply.targets.map(t => t.anchorId)).toEqual(['reply-1', 'reply-2']);
    expect(original.actions.reply.targets).toHaveLength(1);
    expect(merged.sourcePath).toBe(path);
    expect(JSON.stringify(merged)).not.toMatch(/next-page-draft|another-draft|fixture-shared-draft|fixture-paged-reply-csrf/);
    expect(http).not.toHaveBeenCalled();
    http.mockResolvedValueOnce(json({ ok: true }));
    await performTopicAction(merged, 'reply', { reply: '新回复', replyTarget: 'reply:2:10' });
    expect(Object.fromEntries(fields(0))).toMatchObject({
      action: 'site_reply', id: '42', reply: '新回复', quote_id: '2', quote_type: 'reply', parent_id: '10',
      expected_visibility_version: '7', operation_id: 'fixture-original-operation', image_draft: 'fixture-shared-draft',
    });
    await expect(performTopicAction(original, 'reply', { reply: '不重复发' })).rejects.toMatchObject({ code: 'context_expired' });
    expect(() => mergeDiscussionReplyTargets(first, next)).toThrow('刷新核对');
    expect(http).toHaveBeenCalledOnce();
  });

  it('已上传图片仍属原草稿，翻页不转移、不重传、不清空，可继续仅发图片', async () => {
    const original = parse(1), next = fromPage(incoming());
    const [image] = addTopicReplyImages(original, [new File(['first'], 'first.png', { type: 'image/png' })]);
    http.mockResolvedValueOnce(json({ id: 17 }));
    await uploadTopicReplyImage(original, image);
    const merged = mergeDiscussionReplyTargets(original, next);
    expect(replyImagesUseDifferentDraft(original, merged)).toBe(false);
    expect(replyImagesUseDifferentDraft(original, next)).toBe(true);
    expect(retainTopicReplyImages(original, merged)).toBe(true);
    expect(retainTopicReplyImages(merged, next)).toBe(false);
    expect(image.state).toBe('done');
    expect(http).toHaveBeenCalledOnce();
    http.mockResolvedValueOnce(json({ ok: true }));
    await performTopicAction(merged, 'reply', { reply: '', replyTarget: 'reply:2:10' });
    expect(fields(0).get('draft_key')).toBe('fixture-shared-draft');
    expect(fields(1).get('image_draft')).toBe('fixture-shared-draft');
    expect(fields(1).get('quote_id')).toBe('2');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('引用目标合并不接管另一页图片，新上传或移除仍引用当前操作', async () => {
    const original = parse(1), next = fromPage(incoming());
    const file = new File(['test'], 'photo.png', { type: 'image/png' });
    const [own] = addTopicReplyImages(original, [file]);
    const [foreign] = addTopicReplyImages(next, [file]);
    const merged = mergeDiscussionReplyTargets(original, next);
    await expect(uploadTopicReplyImage(merged, foreign)).rejects.toMatchObject({ code: 'context_expired' });
    expect(http).not.toHaveBeenCalled();
    http.mockResolvedValueOnce(json({ id: 23 })).mockResolvedValueOnce(json({ removed: true }));
    await uploadTopicReplyImage(merged, own);
    await removeTopicReplyImage(merged, own);
    expect(fields(0).get('draft_key')).toBe('fixture-shared-draft');
    expect(fields(1).get('draft_key')).toBe('fixture-shared-draft');
    expect(fields(1).get('image_id')).toBe('23');
    expect(fields(1).get('operation_id')).toBe(fields(0).get('operation_id'));
  });

  it('只允许同一账号；不同账号、失去权限、缺引用字段、丢失草稿或冲突锚点不可冒充正常轮换', () => {
    const member = (html: string) => '<meta name="xp-member" data-account="member-a">' +
      html.replace('<details class="o-account">', '<details class="o-account"><a href="/user?identity=sample-a">主页</a>');
    const original = parseTopicActionContext(member(fixture(1)), path);
    const next = member(incoming());
    const merged = mergeDiscussionReplyTargets(original, fromPage(next));
    expect(JSON.stringify(merged)).not.toMatch(/member-a|sample-a/);
    for (const bad of [
      next.replace('member-a', 'member-b'), next.replace('sample-a', 'sample-b'),
      next.replace('fixture-paged-reply-csrf', 'another-session-csrf'), next.replaceAll('value="7"', 'value="9"'),
      next.replace('site_reply', 'different_action'), next.replace('maxlength="500"', 'maxlength="20"'),
      next.replace('name="parent_id"', 'name="other"'), next.replace('data-reply-image-input', ''),
      next.replace('next-page-draft', ''), next.replace('name="reply"', 'name="reply" disabled'),
      next.replace('class="o-op-card">', 'class="o-op-card"><div class="o-locked-content"></div>'),
      next.replace('id="reply-2"', 'id="reply-1"'),
    ]) expect(() => mergeDiscussionReplyTargets(original, fromPage(bad))).toThrow('刷新核对');
    expect(() => mergeDiscussionReplyTargets(original, parse(2, { id: '90' }))).toThrow('刷新核对');
    expect(original.actions.reply.targets).toHaveLength(1);
    expect(http).not.toHaveBeenCalled();
  });

  it('在途或响应不确定的提交不会被静默刷新解锁，也不会自动再次提交', async () => {
    const original = parse(1), next = fromPage(incoming());
    let settle!: (response: Response) => void;
    http.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    const pending = performTopicAction(original, 'reply', { reply: '等待明确结果' });
    expect(() => mergeDiscussionReplyTargets(original, next)).toThrow('当前互动尚未确认');
    settle(json({}));
    await expect(pending).rejects.toMatchObject({ code: 'uncertain' });
    expect(() => mergeDiscussionReplyTargets(original, next)).toThrow('刷新核对');
    expect(http).toHaveBeenCalledOnce();
  });
});
