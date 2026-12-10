import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addTopicReplyImages, parseTopicActionContext, performTopicAction, removeTopicReplyImage, uploadTopicReplyImage, retainTopicReplyImages } from './community-actions';

const html = `<meta name="csrf-token" content="test-only-csrf-123456"><details class="o-account"></details><article class="o-op-card"></article><form data-reply-compose data-v2-form action="/actions/community"><input name="action" value="site_reply"><input name="id" value="42"><input name="expected_visibility_version" value="9"><input name="image_draft" value="test-only-draft"><input name="operation_id" value="test-only-reply-op"><textarea name="reply"></textarea><input type="file" data-reply-image-input><button type="submit">发表</button></form>`;
const context = () => parseTopicActionContext(html, '/msg?id=42');
const image = () => new File(['test-only-image-bytes'], 'test.png', { type: 'image/png' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const http = vi.fn<typeof fetch>();
beforeEach(() => { http.mockReset(); vi.stubGlobal('fetch', http); });
afterEach(() => vi.unstubAllGlobals());

describe('App回复图片的确认、重试和发表', () => {
  it('依据实际权限和输入限制添加图片，文件及操作字段不进入UI模型', () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    expect(item.state).toBe('queued');
    expect(JSON.stringify(item)).not.toContain('test-only-draft');
    expect(() => addTopicReplyImages(state, [image(), image(), image(), image()])).toThrow('最多');
    expect(() => addTopicReplyImages(state, [new File(['x'], 'test.svg', { type: 'image/svg+xml' })])).toThrow('JPEG');
    const unavailable = parseTopicActionContext(html.replace('name="image_draft"', 'name="other"'), '/msg?id=42');
    expect(() => addTopicReplyImages(unavailable, [image()])).toThrow('未提供');
    expect(http).not.toHaveBeenCalled();
  });

  it('上传等待确认前不允许发表，上传成功才支持纯图片回复', async () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    await expect(performTopicAction(state, 'reply', { reply: '' })).rejects.toThrow('未确认');
    http.mockResolvedValueOnce(json({ id: 12 }));
    await uploadTopicReplyImage(state, item);
    expect(item.state).toBe('done');
    const form = http.mock.calls[0][1]!.body as FormData;
    expect(form.get('action')).toBe('reply_image_upload'); expect(form.get('draft_key')).toBe('test-only-draft'); expect(form.get('expected_visibility_version')).toBe('9'); expect(form.get('file')).toBeInstanceOf(File);
    http.mockResolvedValueOnce(json({ ok: true, location: '/msg?id=42#reply-12' }));
    await performTopicAction(state, 'reply', { reply: '' });
    const reply = http.mock.calls[1][1]!.body as FormData;
    expect(reply.get('image_draft')).toBe('test-only-draft'); expect(reply.has('image_ids')).toBe(false);
  });

  it('网络中断后的重试复用原operation_id，缺少id不能假报成功', async () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    http.mockRejectedValueOnce(new TypeError('offline'));
    await expect(uploadTopicReplyImage(state, item)).rejects.toThrow('未确认');
    expect(item.state).toBe('failed');
    http.mockResolvedValueOnce(json({ ok: true }));
    await expect(uploadTopicReplyImage(state, item)).rejects.toThrow('未确认');
    http.mockResolvedValueOnce(json({ id: 14 })); await uploadTopicReplyImage(state, item);
    const operations = http.mock.calls.map(([, options]) => (options!.body as FormData).get('operation_id'));
    expect(new Set(operations).size).toBe(1); expect(String(operations[0])).toMatch(/^[a-f0-9]{32}$/); expect(item.state).toBe('done');
  });

  it('移除结果不明时保留图片，重试移除仍使用同一操作', async () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    http.mockResolvedValueOnce(json({ id: 16 })); await uploadTopicReplyImage(state, item);
    http.mockResolvedValueOnce(json({})); await expect(removeTopicReplyImage(state, item)).rejects.toThrow('未确认');
    expect(() => addTopicReplyImages(state, [image(), image(), image(), image()])).toThrow('最多');
    http.mockResolvedValueOnce(json({ ok: true })); await removeTopicReplyImage(state, item);
    const form = http.mock.calls[2][1]!.body as FormData;
    expect(form.get('action')).toBe('reply_image_remove'); expect(form.get('image_id')).toBe('16');
    await expect(performTopicAction(state, 'reply', { reply: '' })).rejects.toThrow('填写');
  });

  it('失败上传先用原operation确认id，再移除，避免遗留未确认图片', async () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    http.mockRejectedValueOnce(new TypeError('offline')); await expect(uploadTopicReplyImage(state, item)).rejects.toThrow();
    http.mockResolvedValueOnce(json({ id: 18 })).mockResolvedValueOnce(json({ ok: true }));
    await removeTopicReplyImage(state, item);
    const forms = http.mock.calls.map(([, options]) => options!.body as FormData);
    expect(forms.map(form => form.get('action'))).toEqual(['reply_image_upload', 'reply_image_upload', 'reply_image_remove']);
    expect(new Set(forms.map(form => form.get('operation_id'))).size).toBe(1);
  });

  it('另一个帖子的上下文不能上传或移除原图片', async () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    await expect(uploadTopicReplyImage(context(), item)).rejects.toThrow('上下文');
    expect(http).not.toHaveBeenCalled();
  });

  it('只读刷新只有在服务器仍提供同一草稿时接续图片，草稿变化拒绝混发', async () => {
    const state = context(), [item] = addTopicReplyImages(state, [image()]);
    http.mockResolvedValueOnce(json({ id: 24 })); await uploadTopicReplyImage(state, item);
    const changed = parseTopicActionContext(html.replace('test-only-draft', 'different-draft'), '/msg?id=42');
    expect(retainTopicReplyImages(state, changed)).toBe(false);
    const updated = context(); expect(retainTopicReplyImages(state, updated)).toBe(true);
    http.mockResolvedValueOnce(json({ ok: true }));
    await performTopicAction(updated, 'reply', { reply: '' });
    expect((http.mock.calls[1][1]!.body as FormData).get('image_draft')).toBe('test-only-draft');
  });
});
