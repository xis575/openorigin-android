import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  alignEditorAsset, buildEditorData, editorAssetToken, editorBumpDisabled, editorImageAlignment, initialEditorValues,
  parseEditorPage, publishEditor, removeEditorAsset, uploadEditorFile, withoutEditorAsset,
} from './editor';

// Match the edit form's published images, not just draft cards with bare IDs.
const keys = Array.from({ length: 6 }, (_, i) => 'abcdef0123456789abcdef0' + i + '.jpg');
const markdown = keys.map(key => '![截图](oo-image:' + key + ')').join('\n\n');
const card = (key: string, kind = 'image', extra = '') =>
  `<div class="o-editor-asset" data-asset-key="${key}" data-asset-kind="${kind}">
    <button type="button" data-asset-insert>插入</button>
    <label><input data-asset-remove-on-save type="checkbox" name="remove_images[]" value="${key}">保存时移除</label>${extra}
  </div>`;
function form(assets = keys.map(key => card(key)).join(''), edit = true, extra = '') {
  return `<meta name="csrf-token" content="test-editor-csrf">
    <form data-editor method="post" action="/actions/community">
      <input type="hidden" name="action" value="${edit ? 'edit_post' : 'post'}">
      <input type="hidden" name="id" value="${edit ? '1067' : '0'}">
      <input type="hidden" name="img" value="11"><input type="hidden" name="draft_revision" value="7">
      <input type="hidden" name="expected_revision" value="25"><input type="hidden" name="expected_visibility_version" value="4">
      <input name="title" value="测试"><textarea name="content">${edit ? markdown : '新帖'}</textarea>
      ${edit ? '<label>修改说明<input name="reason" required maxlength="160"></label>' : ''}
      <input type="file" data-file-image><input type="file" data-file-txt><input type="file" data-file-zip>
      <div data-editor-assets>${assets}</div>${extra}
      <button type="submit" data-compose-submit>保存</button>
    </form>`;
}
const editPage = (html = form()) => parseEditorPage(html, '/add?id=1067');
const reply = (data: object) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('旧帖附件与编辑提交', () => {
  it('六张已发布的 JPG 允许预览和修改，保留附件、原帖 ID 和双版本字段', async () => {
    const ctx = editPage(), values = initialEditorValues(ctx);
    expect(ctx.reason).toBeUndefined();
    expect(ctx.assets.map(a => a.key)).toEqual(keys);
    expect(ctx.assets.every(a => a.canInsert && !a.canRemove && !!a.removeControl)).toBe(true);
    expect(buildEditorData(ctx, values, 'preview').get('content')).toBe(markdown);
    expect(() => buildEditorData(ctx, values, 'publish')).toThrow('修改说明');
    values[ctx.controls.find(c => c.name === 'reason')!.key] = '补充说明';
    values[ctx.bodyKey!] = markdown + '\n补充';
    const fetch = vi.fn().mockResolvedValue(reply({ location: '/msg?id=1067' }));
    vi.stubGlobal('fetch', fetch);
    await expect(publishEditor(ctx, values)).resolves.toMatchObject({ location: '/msg?id=1067' });
    const data = fetch.mock.calls[0][1].body as FormData;
    expect(Object.fromEntries(data)).toMatchObject({ action: 'edit_post', id: '1067', expected_revision: '25',
      expected_visibility_version: '4', content: values[ctx.bodyKey!], reason: '补充说明', img: '11' });
    expect(data.has('remove_images[]')).toBe(false);
  });
  it('按完整标识匹配对齐和删除，不改写相似图片、代码空行或其他文字', () => {
    const ctx = editPage(form(card('a.jpg'))), asset = ctx.assets[0];
    const text = '![图](oo-image:aXjpg){left}\n\n\n\n正文\n', image = '![图](oo-image:a.jpg){right}';
    expect(editorImageAlignment(text + image, 'a.jpg')).toBe('right');
    expect(editorImageAlignment(text, 'a.jpg')).toBe('center');
    expect(alignEditorAsset(text + image, asset, 'center')).toBe(text + image.replace('right', 'center'));
    expect(withoutEditorAsset(text + image, asset)).toBe(text);
    expect(withoutEditorAsset(text, asset)).toBe(text);
  });
  it('旧附件的保存时移除优先于即时删除，移除和附在帖末不同时提交，撤回后保留原值', async () => {
    const ctx = editPage(form(card('img1', 'image', '<button data-asset-remove type="button"></button><input type="checkbox" name="footer_images[]" value="img1" checked>')));
    const values = initialEditorValues(ctx), asset = ctx.assets[0];
    expect(asset.canRemove).toBe(false);
    await expect(removeEditorAsset(ctx, values, asset)).rejects.toThrow('发布时');
    values[asset.removeControl!] = true;
    const data = buildEditorData(ctx, values, 'preview');
    expect(data.getAll('remove_images[]')).toEqual(['img1']);
    expect(data.has('footer_images[]')).toBe(false);
    values[asset.removeControl!] = false;
    expect(buildEditorData(ctx, values, 'preview').getAll('footer_images[]')).toEqual(['img1']);
  });
  it('预览与保存都只移除选中的图片；撤销后原始文字和全部图片仍在', () => {
    const ctx = editPage(), values = initialEditorValues(ctx);
    values[ctx.controls.find(c => c.name === 'reason')!.key] = '删掉第三张图';
    const third = ctx.assets[2];
    values[third.removeControl!] = true;
    for (const action of ['preview', 'publish'] as const) {
      const data = buildEditorData(ctx, values, action);
      expect(data.get('content')).toBe(markdown.replace('![截图](oo-image:' + keys[2] + ')', ''));
      expect(data.getAll('remove_images[]')).toEqual([keys[2]]);
      expect(values[ctx.bodyKey!]).toBe(markdown);
    }
    values[third.removeControl!] = false;
    expect(buildEditorData(ctx, values, 'publish').get('content')).toBe(markdown);
  });
  it('无法操作的卡片原样保留，不能发送隐式移除或生成错误引用', () => {
    const ctx = editPage(form(card('one.md', 'txt') + card('zip.tar.gz', 'zip') +
      card('future', 'other', '<input name="footer_files[]" type="checkbox" value="future" checked>') +
      card('../a.jpg').replace('type="checkbox"', 'type="checkbox" checked') + card('a..jpg')));
    const values = initialEditorValues(ctx);
    expect(ctx.preservedAssetCount).toBe(3);
    expect(ctx.assets.map(a => a.key)).toEqual(['one.md', 'zip.tar.gz']);
    values[ctx.controls.find(c => c.name === 'reason')!.key] = '文字调整';
    const data = buildEditorData(ctx, values, 'publish');
    expect(data.has('remove_images[]')).toBe(false);
    expect(data.get('footer_files[]')).toBe('future');
  });
  it('编辑页退回新帖表单或其他帖子时，避免把修改作为新帖发出', () => {
    for (const html of [form('', false), form().replace('value="1067"', 'value="42"')]) {
      const ctx = editPage(html);
      expect(ctx.canPublish).toBe(false);
      expect(ctx.canDraft).toBe(false);
    }
  });
  it('仅因私密禁用的顶帖可在改公开时恢复，不主动顶帖就不发送站内提醒', () => {
    const ctx = editPage(form('', true, `<select name="visibility"><option value="author_only">私密</option><option value="public">公开</option></select>
      <div data-bump-box data-bump-server-allowed="0" data-bump-reason-code="private"><input data-bump-check disabled type="checkbox" name="bump_as_update" value="1">
      <input type="checkbox" checked name="bump_notify_watchers" value="1"></div>`));
    const values = initialEditorValues(ctx);
    expect(editorBumpDisabled(ctx, values)).toBe(true);
    values[ctx.visibilityKey!] = 'public';
    expect(editorBumpDisabled(ctx, values)).toBe(false);
    expect(buildEditorData(ctx, values, 'preview').has('bump_notify_watchers')).toBe(false);
    values[ctx.controls.find(c => c.bump)!.key] = true;
    expect(buildEditorData(ctx, values, 'preview').get('bump_notify_watchers')).toBe('1');
  });
});

describe('新帖校验与上传', () => {
  it.each(['title', 'content'])('即便模板遗漏 required，空白 %s 只能存草稿，不能直接发布', name => {
    const ctx = parseEditorPage(form('', false), '/add'), values = initialEditorValues(ctx);
    values[ctx.controls.find(c => c.name === name)!.key] = '  \n ';
    expect(() => buildEditorData(ctx, values, 'draft')).not.toThrow();
    expect(() => buildEditorData(ctx, values, 'publish')).toThrow(name === 'title' ? '标题' : '正文');
  });
  it.each([
    ['image', 'image.jpeg'], ['image', 'cover_2.webp'], ['image', 'IMG-1.PNG'],
    ['txt', 'sample.md'], ['txt', 'file.txt'], ['zip', 'bundle.tar.gz'], ['zip', 'archive_42'],
  ] as const)('识别 %s 上传结果 %s，引用与帖末选择保持一致', async (kind, key) => {
    const ctx = parseEditorPage(form('', false), '/add'), values = initialEditorValues(ctx);
    const file = new File(['blob'], key, { type: 'image/jpeg' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ kind, key, group: 77, url: '/uploads/' + key, file_name: key, byte_size: 4 })));
    const asset = await uploadEditorFile(ctx, values, file, kind);
    values[asset.footerControl!] = true;
    expect(editorAssetToken(asset)).toContain(':' + key + ')');
    const data = buildEditorData(ctx, values, 'publish');
    expect(data.get(kind === 'image' ? 'footer_images[]' : 'footer_files[]')).toBe(key);
    expect(data.get('img')).toBe(kind === 'image' ? '77' : '11');
  });
  it('超过 1000 片的文件按站点约定由服务器合并清单', async () => {
    const ctx = parseEditorPage(form('', false), '/add');
    const url = 'https://storage.example.test/part';
    const urls = Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [index + 1, url]));
    let count = 0, finish: FormData | undefined;
    vi.stubGlobal('fetch', async (_url: string, { method, body }: { method: string; body: FormData }) => {
      if (method === 'PUT') { count++; return reply({ etag: 'part-' + count }); }
      if (body.get('phase') === 'start') return reply({ partSize: 1, totalParts: 1001, urls });
      finish = body;
      return reply({ kind: 'zip', key: 'large.zip', file_name: 'large.zip', byte_size: 1001 });
    });
    const file = new File(['a'.repeat(1001)], 'large.zip');
    const asset = await uploadEditorFile(ctx, initialEditorValues(ctx), file, 'zip');
    expect(asset.key).toBe('large.zip');
    expect(count).toBe(1001);
    expect(finish?.get('phase')).toBe('finish');
    expect(finish?.has('etags')).toBe(false);
  });
  it.each(['a..png', '.png', 'a.', 'x/y', 'a.jpg)', 'a'.repeat(161)])('拒绝异常上传标识，不把路径或不完整文件名作为正文引用：%s', async key => {
    const ctx = parseEditorPage(form('', false), '/add');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply({ kind: 'image', key, group: 1, url: '/photo' })));
    await expect(uploadEditorFile(ctx, initialEditorValues(ctx), new File(['x'], 'photo.png', { type: 'image/png' }), 'image')).rejects.toMatchObject({ code: 'uncertain' });
    expect(ctx.assets).toHaveLength(0);
  });
});
