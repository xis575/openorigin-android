import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addTopicReplyImages, mergeTopicReplyTargets, parseTopicActionContext, performTopicAction, uploadTopicReplyImage } from './community-actions';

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
