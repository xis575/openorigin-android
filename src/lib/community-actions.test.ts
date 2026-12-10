import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunityActionError, loadTopicActionContext, parseTopicActionContext, performTopicAction, type TopicActionFields } from './community-actions';

const csrf = 'c'.repeat(64);
const operation = 'd'.repeat(32);
const path = '/msg?id=42';
// Synthetic descriptors exercise the site JS contract without obtaining account credentials.
const fixture = (options: { guest?: boolean; ratingMode?: string; locked?: boolean } = {}) => `<html><head><meta name="csrf-token" content="${csrf}"></head><body>
${options.guest ? '<div class="o-header-actions"><a class="o-login" href="/login">登录</a></div>' : '<details class="o-account"></details>'}
<main><article class="o-op-card">${options.locked ? '<div class="o-locked-content">等级不足</div>' : ''}
${options.guest ? '<a data-guest-action="react" href="/login">登录后喜欢</a>' : ['react', 'bookmark'].map(action => `<form data-v2-form action="/actions/community" method="post"><input type="hidden" name="action" value="${action}"><input type="hidden" name="id" value="42"><input type="hidden" name="expected_visibility_version" value="9"><input type="hidden" name="desired_state" value="1"><input type="hidden" name="operation_id" value="${operation}"><input type="hidden" name="_csrf" value="${csrf}"><button type="submit" aria-pressed="false">${action}</button></form>`).join('')}
</article>
<div data-topic-rating data-mode="${options.ratingMode || (options.guest ? 'guest' : 'member')}" data-topic="42" data-visibility="9" data-my-score="2"><strong data-star-avg>3.5</strong><span data-star-cnt>· 2人评分</span><span class="o-star-hint">登录评分</span><button type="button" data-star="1">1星</button><button type="button" data-star="2">2星</button><div data-star-bar="5"><span class="o-star-bar-cnt">1</span></div></div>
${options.guest ? '' : `<section class="o-discussion"><form data-v2-form data-reply-compose action="/actions/community" method="post"><input type="hidden" name="action" value="rendered_reply_action"><input type="hidden" name="id" value="42"><input type="hidden" name="expected_visibility_version" value="9"><input type="hidden" name="_csrf" value="${csrf}"><input type="hidden" name="operation_id" value="${operation}"><input type="hidden" name="parent_id" value="0"><input type="hidden" name="quote_id" value="0"><input type="hidden" name="quote_type" value=""><input type="hidden" name="image_draft" value="draft-memory-only"><textarea name="reply" maxlength="500"></textarea><input type="file" data-reply-image-input><button type="submit" disabled>发表</button></form><button data-reply-to="17" data-parent="10" data-quote-type="reply" data-reply-label="回复测试成员">回复</button></section>`}
</main></body></html>`;
const json = (value: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe('帖子真实互动协议', () => {
  it('只暴露页面提供的能力，原始隐藏字段不进入可序列化 UI 状态', () => {
    const context = parseTopicActionContext(fixture(), path);
    expect(context).toMatchObject({ status: 'ready', topicId: '42', authenticated: true, actions: { like: { enabled: true, active: false }, bookmark: { enabled: true }, rate: { enabled: true, score: 2, average: 3.5, count: 2 }, reply: { enabled: true, maxLength: 500, supportsImages: true } } });
    expect(context.actions.reply.targets[0]).toMatchObject({ key: 'reply:17:10', parentId: '10', quoteId: '17' });
    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain(csrf);
    expect(serialized).not.toContain(operation);
    expect(serialized).not.toContain('draft-memory-only');
  });

  it('游客、等级锁和非 member 评分不会凭空获得操作权限', async () => {
    const guest = parseTopicActionContext(fixture({ guest: true, locked: true }), path);
    expect(guest).toMatchObject({ authenticated: false, locked: true });
    expect(Object.values(guest.actions).every(action => !action.enabled)).toBe(true);
    await expect(performTopicAction(guest, 'like')).rejects.toMatchObject({ code: 'login_required' });
    expect(parseTopicActionContext(fixture({ ratingMode: 'author' }), path).actions.rate.enabled).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('点赞保留原隐藏字段，确认响应后返回新状态并拒绝重用旧状态', async () => {
    const context = parseTopicActionContext(fixture(), path);
    fetchMock.mockImplementation(async (input, options) => {
      expect(String(input).endsWith('/actions/community')).toBe(true);
      expect(options).toMatchObject({ method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
      const body = options?.body as FormData;
      expect(body.get('action')).toBe('react');
      expect(body.get('id')).toBe('42');
      expect(body.get('_csrf')).toBe(csrf);
      expect(body.get('expected_visibility_version')).toBe('9');
      expect(body.get('operation_id')).toBe(operation);
      expect(body.get('desired_state')).toBe('1');
      return json({ active: true, count: 6, message: '已喜欢' });
    });
    const result = await performTopicAction(context, 'like', { desiredState: true });
    expect(result).toMatchObject({ status: 'confirmed', active: true, count: 6, refreshRequired: false, context: { actions: { like: { active: true } } } });
    expect(context.actions.like.active).toBe(false);
    await expect(performTopicAction(context, 'like')).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockImplementation(async (_input, options) => {
      expect((options?.body as FormData).get('desired_state')).toBe('0');
      return json({ active: false });
    });
    expect((await performTopicAction(result.context, 'like')).active).toBe(false);
  });

  it('收藏使用 bookmark action，不允许覆盖身份和 CSRF 字段', async () => {
    const context = parseTopicActionContext(fixture(), path);
    await expect(performTopicAction(context, 'bookmark', { _csrf: 'override' } as TopicActionFields)).rejects.toMatchObject({ code: 'invalid_input' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockImplementation(async (_input, options) => {
      expect((options?.body as FormData).get('action')).toBe('bookmark');
      return json({ active: true, error: '' });
    });
    expect((await performTopicAction(context, 'bookmark')).context.actions.bookmark.active).toBe(true);
  });

  it('评分发送精确版本字段，并读取 summary.my_score/avg/count/dist', async () => {
    const context = parseTopicActionContext(fixture(), path);
    await expect(performTopicAction(context, 'rate', { score: 6 })).rejects.toMatchObject({ code: 'invalid_input' });
    fetchMock.mockImplementation(async (_input, options) => {
      const body = options?.body as FormData;
      expect(body.get('action')).toBe('rate_topic');
      expect(body.get('topic_id')).toBe('42');
      expect(body.get('expected_visibility_version')).toBe('9');
      expect(body.get('score')).toBe('5');
      return json({ summary: { my_score: 5, avg: 4.5, count: 2, dist: { 4: 1, 5: 1 } } });
    });
    const result = await performTopicAction(context, 'rate', { score: 5 });
    expect(result.rating).toMatchObject({ score: 5, average: 4.5, count: 2, distribution: { 4: 1, 5: 1 } });
    expect(result.context.actions.rate.score).toBe(5);
  });

  it('回复使用原表单实际 action/隐藏字段以及页面提供的回复目标', async () => {
    const context = parseTopicActionContext(fixture(), path);
    fetchMock.mockImplementation(async (_input, options) => {
      const body = options?.body as FormData;
      expect(body.get('action')).toBe('rendered_reply_action');
      expect(body.get('reply')).toBe('真实协议的测试内容');
      expect(body.get('parent_id')).toBe('10');
      expect(body.get('quote_id')).toBe('17');
      expect(body.get('quote_type')).toBe('reply');
      expect(body.get('image_draft')).toBe('draft-memory-only');
      return json({ location: '/msg?id=42#reply-18', message: '已发表' });
    });
    const result = await performTopicAction(context, 'reply', { reply: '真实协议的测试内容', replyTarget: 'reply:17:10' });
    expect(result).toMatchObject({ status: 'confirmed', location: '/msg?id=42#reply-18', refreshRequired: true, context: { actions: { reply: { enabled: false } } } });
    await expect(performTopicAction(result.context, 'reply', { reply: '再次发表' })).rejects.toBeInstanceOf(CommunityActionError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('空回复、超长回复、任意回复目标在网络请求前失败', async () => {
    const context = parseTopicActionContext(fixture(), path);
    await expect(performTopicAction(context, 'reply', { reply: ' ' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(performTopicAction(context, 'reply', { reply: 'x'.repeat(501) })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(performTopicAction(context, 'reply', { reply: 'test', replyTarget: 'reply:999:999' })).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('网络不确定结果不自动重试，旧 context 再提交前必须重新核对', async () => {
    const context = parseTopicActionContext(fixture(), path);
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await expect(performTopicAction(context, 'like')).rejects.toMatchObject({ code: 'uncertain', requiresReload: true });
    await expect(performTopicAction(context, 'like')).rejects.toMatchObject({ code: 'context_expired' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('HTTP 200 HTML 或缺少 action 确认字段不会被误报成功', async () => {
    const context = parseTopicActionContext(fixture(), path);
    fetchMock.mockResolvedValue(new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(performTopicAction(context, 'bookmark')).rejects.toMatchObject({ code: 'uncertain' });
    const fresh = parseTopicActionContext(fixture(), path);
    fetchMock.mockResolvedValue(json({ message: 'unknown' }));
    await expect(performTopicAction(fresh, 'rate', { score: 1 })).rejects.toMatchObject({ code: 'uncertain' });
  });

  it('权限拒绝、版本冲突和限流保留服务器结论而不执行第二次 POST', async () => {
    for (const [status, code] of [[403, 'permission_denied'], [409, 'conflict'], [429, 'rate_limited']] as const) {
      const context = parseTopicActionContext(fixture(), path);
      fetchMock.mockResolvedValue(json({ error: '操作未获允许', code: 'role_required' }, status, { 'Retry-After': '12' }));
      await expect(performTopicAction(context, 'like')).rejects.toMatchObject({ code, serverCode: 'role_required', ...(status === 429 ? { retryAfter: 12 } : { requiresReload: true }) });
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('同一上下文只允许一项在途操作，伪造或拷贝的上下文不能携带权限', async () => {
    const context = parseTopicActionContext(fixture(), path);
    let finish: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const first = performTopicAction(context, 'like');
    await expect(performTopicAction(context, 'bookmark')).rejects.toMatchObject({ code: 'busy' });
    await expect(performTopicAction({ ...context }, 'bookmark')).rejects.toMatchObject({ code: 'context_expired' });
    finish(json({ active: true }));
    await first;
  });

  it('load helper 仅 GET 原帖；parse helper 本身不产生额外浏览请求', async () => {
    fetchMock.mockImplementation(async (input, options) => {
      expect(String(input).endsWith('/msg?id=42')).toBe(true);
      expect(options?.method).toBeUndefined();
      expect(options?.credentials).toBe('same-origin');
      return new Response(fixture(), { headers: { 'Content-Type': 'text/html' } });
    });
    expect((await loadTopicActionContext(path)).topicId).toBe('42');
    parseTopicActionContext(fixture(), path);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
